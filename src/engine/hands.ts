import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { FingerTracker, type FingersState, type HandSide, type Landmark, type RawHandInput } from './fingers.ts';
import { PhoneCameraStream } from './phone-stream.ts';

export type CameraSourceType = 'webcam' | 'phone';
export type TargetFpsOption = 'max' | 240 | 120 | 60 | 30 | number;

export interface CameraConfig {
  source: CameraSourceType;
  deviceId: string;
  phoneCameraId: string;
  phoneFacing: 'front' | 'back' | string;
  phoneTorch: boolean;
  targetFps: TargetFpsOption;
  rotation: number;
  mirror: boolean;
}

export interface CameraStats {
  source: CameraSourceType;
  deviceLabel: string;
  width: number;
  height: number;
  delegate: 'GPU' | 'CPU' | '';
  fps: number;
  ms: number;
  cameraFps: number | null;
  requestedFps: number | null;
  highSpeed: boolean;
  torch: boolean;
  exposureMs: number | null;
}

export interface HandsOptions {
  onStreamStatus?: (status: unknown) => void;
}

export interface ConfigureCameraResult {
  cancelled?: boolean;
  stats?: CameraStats;
  stream?: MediaStream | null;
}

type FrameSource = HTMLVideoElement | VideoFrame | HTMLCanvasElement | OffscreenCanvas;

interface RoiVariant {
  x0: number;
  x1: number;
  filter: string;
}

const baseHref = typeof document !== 'undefined' ? document.baseURI : import.meta.url;
const WASM = new URL('node_modules/@mediapipe/tasks-vision/wasm', baseHref).href;
const MODEL = new URL('assets/models/hand_landmarker.task', baseHref).href;
const BASE_VIDEO_SIZE: MediaTrackConstraints = {
  width: { min: 480, ideal: 640, max: 1280 },
  height: { min: 270, ideal: 480, max: 720 },
};
const ROI_SIZE = 256;

export const DEFAULT_CAMERA_CONFIG: Readonly<CameraConfig> = {
  source: 'webcam',
  deviceId: '',
  phoneCameraId: 'auto',
  phoneFacing: 'front',
  phoneTorch: true,
  targetFps: 'max',
  rotation: 0,
  mirror: true,
};

function desiredFpsValue(targetFps: TargetFpsOption, capMax: number): number {
  if (targetFps === 'max' || !Number.isFinite(Number(targetFps)) || Number(targetFps) <= 0) {
    return capMax >= 60 ? capMax : Math.max(60, capMax || 120);
  }
  const n = Number(targetFps);
  return capMax ? Math.min(n, capMax) : n;
}

async function tuneWebcamTrack(track: MediaStreamTrack, targetFps: TargetFpsOption = 'max'): Promise<MediaTrackSettings> {
  const capabilities = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & {
    frameRate?: { max?: number };
  };
  const initial = track.getSettings?.() ?? {};
  const capMax = capabilities.frameRate?.max || 0;
  const wantFps = desiredFpsValue(targetFps, capMax);

  const sizeProfiles: MediaTrackConstraints[] = [
    { width: { ideal: 640, max: 1280 }, height: { ideal: 480, max: 720 } },
    { width: { ideal: 1280 }, height: { ideal: 720 } },
    { width: { ideal: 640 }, height: { ideal: 360 } },
  ];

  const minFps = wantFps >= 60 && capMax >= 55 ? Math.min(55, wantFps) : undefined;
  let best = initial;

  for (const size of sizeProfiles) {
    for (const fpsConstraint of [
      minFps ? { ideal: wantFps, min: minFps } : { ideal: wantFps },
      { ideal: wantFps },
    ]) {
      try {
        await track.applyConstraints({ ...size, frameRate: fpsConstraint });
        const cur = track.getSettings?.() ?? initial;
        if ((cur.frameRate || 0) >= (best.frameRate || 0)) best = cur;
        if ((cur.frameRate || 0) >= wantFps - 2) return track.getSettings?.() ?? best;
        break;
      } catch { }
    }
  }

  return track.getSettings?.() ?? best;
}

function sourceDimensions(source: FrameSource | null | undefined): { width: number; height: number } {
  if (!source) return { width: 0, height: 0 };
  if ('videoWidth' in source && source.videoWidth) {
    return { width: source.videoWidth, height: source.videoHeight };
  }
  if ('displayWidth' in source && source.displayWidth) {
    return { width: source.displayWidth, height: source.displayHeight };
  }
  if ('codedWidth' in source && source.codedWidth) {
    return { width: source.codedWidth, height: source.codedHeight };
  }

  //? here source its assumed to have width and height, if not when ggs lmao
  //@ts-ignore
  return { width: source.width, height: source.height };
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export class Hands {
  private readonly video: HTMLVideoElement;
  private readonly onStreamStatus?: (status: unknown) => void;
  private readonly fingerTracker = new FingerTracker();

  fingers: FingersState;
  mirror = true;
  ready = false;
  stats: CameraStats = {
    source: 'webcam',
    deviceLabel: '',
    width: 0,
    height: 0,
    delegate: '',
    fps: 0,
    ms: 0,
    cameraFps: null,
    requestedFps: null,
    highSpeed: false,
    torch: false,
    exposureMs: null,
  };

  private lm: HandLandmarker | null = null;
  private roiLm: HandLandmarker | null = null;
  private roiCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  private roiCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
  private roiFrameCounter = 0;
  private roiLastHit: Record<HandSide, number> = { left: -1e9, right: -1e9 };
  private roiVariant: Record<HandSide, number> = { left: 0, right: 0 };

  private frames: number[] = [];
  private webcamFrames: number[] = [];
  private msAvg = 0;
  private lastDetectTs = 0;
  private lastVideoTime = -1;
  private lastLog = 0;
  private modelPromise: Promise<void> | null = null;
  private phoneStream: PhoneCameraStream | null = null;
  private vfcId: number | null = null;
  private switchSeq = 0;
  private activeConfig: CameraConfig = { ...DEFAULT_CAMERA_CONFIG };

  constructor(video: HTMLVideoElement, { onStreamStatus }: HandsOptions = {}) {
    this.video = video;
    this.onStreamStatus = onStreamStatus;
    this.fingers = this.fingerTracker.update([], 0, this.mirror);
  }

  get speed(): number {
    return this.fingerTracker.rangeScale * 1.2;
  }

  set speed(v: number) {
    this.fingerTracker.rangeScale = v / 1.2;
  }

  setMirror(mirror: boolean): void {
    this.mirror = Boolean(mirror);
  }

  setFingerRange(scale: number): void {
    this.fingerTracker.rangeScale = scale;
  }

  getStream(): MediaStream | null {
    return (this.video.srcObject as MediaStream | null) ?? null;
  }

  getStats(): CameraStats {
    if (this.phoneStream) {
      const measured = this.phoneStream.getFps();
      if (measured > 0) this.stats.cameraFps = measured;
    }
    return { ...this.stats };
  }

  async initModel(): Promise<void> {
    if (this.lm) return;
    if (!this.modelPromise) {
      this.modelPromise = (async () => {
        if (!this.roiCanvas) {
          this.roiCanvas = makeCanvas(ROI_SIZE, ROI_SIZE);
          this.roiCtx = this.roiCanvas.getContext('2d') as
            | CanvasRenderingContext2D
            | OffscreenCanvasRenderingContext2D
            | null;
        }

        const vision = await FilesetResolver.forVisionTasks(WASM);
        const primaryOpts = (delegate: 'GPU' | 'CPU') => ({
          baseOptions: { modelAssetPath: MODEL, delegate },
          runningMode: 'VIDEO' as const,
          numHands: 2,
          minHandDetectionConfidence: 0.18,
          minHandPresenceConfidence: 0.20,
          minTrackingConfidence: 0.20,
        });
        const roiOpts = (delegate: 'GPU' | 'CPU') => ({
          baseOptions: { modelAssetPath: MODEL, delegate },
          runningMode: 'IMAGE' as const,
          numHands: 1,
          minHandDetectionConfidence: 0.14,
          minHandPresenceConfidence: 0.18,
          minTrackingConfidence: 0.18,
        });

        try {
          this.lm = await HandLandmarker.createFromOptions(vision, primaryOpts('GPU'));
          this.stats.delegate = 'GPU';
        } catch (err) {
          console.warn('No GPU available, using CPU:', err);
          this.lm = await HandLandmarker.createFromOptions(vision, primaryOpts('CPU'));
          this.stats.delegate = 'CPU';
        }

        if (this.stats.delegate) {
          try {
            this.roiLm = await HandLandmarker.createFromOptions(vision, roiOpts(this.stats.delegate));
          } catch (err) {
            console.warn('Could not initialize secondary ROI:', err);
            this.roiLm = null;
          }
        }
      })().catch((err) => {
        this.modelPromise = null;
        throw err;
      });
    }
    await this.modelPromise;
  }

  async stopVideoSource(): Promise<void> {
    this.ready = false;
    this.frames = [];
    this.webcamFrames = [];
    this.stats.fps = 0;
    this.stats.cameraFps = null;
    this.stats.exposureMs = null;
    this.stats.highSpeed = false;
    this.stats.torch = false;

    if (this.vfcId != null && this.video.cancelVideoFrameCallback) {
      try { this.video.cancelVideoFrameCallback(this.vfcId); } catch { }
      this.vfcId = null;
    }

    if (this.phoneStream) {
      const ps = this.phoneStream;
      this.phoneStream = null;
      await ps.stop();
    }

    const oldStream = this.video.srcObject as MediaStream | null;
    if (oldStream && typeof oldStream.getTracks === 'function') {
      for (const track of oldStream.getTracks()) {
        try { track.stop(); } catch { }
      }
    }
    this.video.srcObject = null;
    this.lastVideoTime = -1;
    this.fingerTracker.reset();
    this.fingers = this.fingerTracker.update([], 0, this.mirror);
    this.roiLastHit = { left: -1e9, right: -1e9 };
  }

  async start(config: CameraConfig = DEFAULT_CAMERA_CONFIG): Promise<ConfigureCameraResult> {
    return this.configureCamera(config);
  }

  async configureCamera(rawConfig: Partial<CameraConfig> = {}): Promise<ConfigureCameraResult> {
    const config: CameraConfig = { ...DEFAULT_CAMERA_CONFIG, ...rawConfig };
    const seq = ++this.switchSeq;
    this.activeConfig = config;
    this.mirror = config.mirror !== false;

    await this.stopVideoSource();
    if (seq !== this.switchSeq) return { cancelled: true };

    if (config.source === 'phone') await this.startPhoneCamera(config, seq);
    else await this.startWebcam(config, seq);
    if (seq !== this.switchSeq) return { cancelled: true };

    await this.initModel();
    if (seq !== this.switchSeq) return { cancelled: true };

    this.ready = true;

    if (!this.phoneStream && this.video.requestVideoFrameCallback) {
      const onFrame: VideoFrameRequestCallback = (now) => {
        if (seq !== this.switchSeq) return;
        this.vfcId = this.video.requestVideoFrameCallback(onFrame);
        this.webcamFrames.push(now);
        while (this.webcamFrames.length && now - this.webcamFrames[0]! > 1000) this.webcamFrames.shift();
        this.processFrameSource(this.video, now);
      };
      this.vfcId = this.video.requestVideoFrameCallback(onFrame);
    }

    return { stats: this.getStats(), stream: this.getStream() };
  }

  private async startWebcam(config: CameraConfig, seq: number): Promise<void> {
    const initialFps = config.targetFps === 'max' ? 120 : Number(config.targetFps) || 60;
    const baseVideo: MediaTrackConstraints = { ...BASE_VIDEO_SIZE, frameRate: { ideal: initialFps } };

    let stream: MediaStream | undefined;
    if (config.deviceId) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { ...baseVideo, deviceId: { exact: config.deviceId } },
          audio: false,
        });
      } catch (err) {
        console.warn('Saved camera device not available, using default:', (err as Error).message);
      }
    }
    if (!stream) {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', ...baseVideo },
        audio: false,
      });
    }

    if (seq !== this.switchSeq) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }

    this.video.srcObject = stream;
    const track = stream.getVideoTracks()[0]!;
    const settings = await tuneWebcamTrack(track, config.targetFps);
    if (seq !== this.switchSeq) return;

    await this.video.play();
    const extSettings = settings as MediaTrackSettings & { exposureTime?: number };
    this.stats.source = 'webcam';
    this.stats.deviceLabel = track.label || 'Webcam';
    this.stats.width = settings.width || this.video.videoWidth || 0;
    this.stats.height = settings.height || this.video.videoHeight || 0;
    this.stats.cameraFps = settings.frameRate ?? null;
    this.stats.requestedFps = config.targetFps === 'max' ? (settings.frameRate || 60) : Number(config.targetFps) || 60;
    this.stats.highSpeed = (settings.frameRate || 0) > 60;
    this.stats.torch = false;
    this.stats.exposureMs = typeof extSettings.exposureTime === 'number' && Number.isFinite(extSettings.exposureTime)
      ? extSettings.exposureTime / 10
      : null;
  }

  private async startPhoneCamera(config: CameraConfig, seq: number): Promise<void> {
    const phoneStream = new PhoneCameraStream({
      onFrame: (frame, now) => {
        if (seq !== this.switchSeq || !this.ready || !this.lm) return;
        this.stats.cameraFps = phoneStream.getFps() || this.stats.cameraFps;
        this.processFrameSource(frame, now);
      },
      onStatus: (status) => {
        if (seq === this.switchSeq) this.onStreamStatus?.(status);
      },
    });
    this.phoneStream = phoneStream;

    const result = await phoneStream.start({
      cameraId: config.phoneCameraId || 'auto',
      facing: config.phoneFacing || 'front',
      targetFps: config.targetFps ?? 'max',
      rotation: config.rotation || 0,
      torch: config.phoneTorch !== false,
    });

    if (seq !== this.switchSeq || result?.cancelled || !result?.stream) {
      await phoneStream.stop();
      return;
    }

    const { stream, info } = result;
    this.video.srcObject = stream;
    this.video.play().catch(() => { });

    const facingName = info?.facing === 'back' ? 'Trasera' : info?.facing === 'front' ? 'Frontal' : `Cám ${info?.cameraId ?? ''}`;
    this.stats.source = 'phone';
    this.stats.deviceLabel = `${info?.deviceName || 'Celular USB'} (${facingName}${info?.torch ? ' · Luz' : ''})`;
    this.stats.width = info?.width || this.video.videoWidth || 0;
    this.stats.height = info?.height || this.video.videoHeight || 0;
    this.stats.cameraFps = phoneStream.getFps() || info?.requestedFps || 60;
    this.stats.requestedFps = info?.requestedFps || 60;
    this.stats.highSpeed = Boolean(info?.highSpeed) || (info?.requestedFps || 0) > 60;
    this.stats.torch = Boolean(info?.torch);
    this.stats.exposureMs = null;
  }

  tick(now: number): void {
    if (
      this.phoneStream
      || !this.ready
      || this.video.readyState < 2
      || this.video.currentTime === this.lastVideoTime
    ) {
      return;
    }
    this.lastVideoTime = this.video.currentTime;
    this.processFrameSource(this.video, now);
  }

  private detectMissingSideROI(
    source: FrameSource,
    srcW: number,
    srcH: number,
    rawSide: HandSide,
    variantIdx: number,
  ): RawHandInput | null {
    if (!this.roiLm || !this.roiCtx || !this.roiCanvas) return null;

    const variants: readonly RoiVariant[] = rawSide === 'left'
      ? [
        { x0: 0.0, x1: 0.52, filter: 'none' },
        { x0: 0.0, x1: 0.46, filter: 'contrast(1.3) brightness(0.94)' },
        { x0: 0.0, x1: 0.54, filter: 'contrast(1.3) brightness(0.94)' },
      ]
      : [
        { x0: 0.48, x1: 1.0, filter: 'none' },
        { x0: 0.54, x1: 1.0, filter: 'contrast(1.3) brightness(0.94)' },
        { x0: 0.46, x1: 1.0, filter: 'contrast(1.3) brightness(0.94)' },
      ];

    const v = variants[variantIdx % variants.length]!;
    const sx = Math.round(srcW * v.x0);
    const sw = Math.max(16, Math.round(srcW * (v.x1 - v.x0)));
    const scale = Math.min(ROI_SIZE / sw, ROI_SIZE / srcH);
    const dw = sw * scale;
    const dh = srcH * scale;
    const dx = (ROI_SIZE - dw) / 2;
    const dy = (ROI_SIZE - dh) / 2;

    const ctx = this.roiCtx;
    ctx.save();
    ctx.filter = 'none';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, ROI_SIZE, ROI_SIZE);
    if (v.filter !== 'none') ctx.filter = v.filter;
    ctx.drawImage(source as CanvasImageSource, sx, 0, sw, srcH, dx, dy, dw, dh);
    ctx.restore();

    const r = this.roiLm.detect(this.roiCanvas as HTMLCanvasElement);
    if (!r.landmarks?.length) return null;

    const mapPoint = (p: Landmark): Landmark => ({
      x: (sx + ((p.x * ROI_SIZE - dx) / dw) * sw) / srcW,
      y: (dy + ((p.y * ROI_SIZE - dy) / dh) * shOrHeight(srcH)) / srcH,
      z: p.z,
    });

    return {
      lm: r.landmarks[0]!.map(mapPoint),
      world: r.worldLandmarks?.[0],
      rescued: true,
    };
  }

  private rescueMissingHands(
    source: FrameSource,
    srcW: number,
    srcH: number,
    rawHands: RawHandInput[],
    now: number,
  ): RawHandInput[] {
    if (!this.roiLm || rawHands.length >= 2) return rawHands;

    const missing: HandSide[] = [];
    if (!rawHands.some((h) => h.lm![8]!.x < 0.5)) missing.push('left');
    if (!rawHands.some((h) => h.lm![8]!.x >= 0.5)) missing.push('right');
    if (!missing.length) return rawHands;

    this.roiFrameCounter++;
    const side: HandSide = missing.length === 1
      ? missing[0]!
      : (this.roiFrameCounter % 2 === 0 ? 'left' : 'right');
    const stride = now - this.roiLastHit[side] < 600 ? 2 : 4;
    if (this.roiFrameCounter % stride !== 0) return rawHands;

    const found = this.detectMissingSideROI(source, srcW, srcH, side, this.roiVariant[side]);
    if (found?.lm) {
      const tipX = found.lm[8]!.x;
      const tipY = found.lm[8]!.y;
      const duplicate = rawHands.some((h) => Math.hypot(h.lm![8]!.x - tipX, h.lm![8]!.y - tipY) < 0.095);
      if (!duplicate) {
        this.roiLastHit[side] = now;
        return [...rawHands, found];
      }
    }

    this.roiVariant[side] = (this.roiVariant[side] + 1) % 3;
    return rawHands;
  }

  private processFrameSource(source: FrameSource, now: number): void {
    if (!this.lm || !this.ready) return;
    const { width, height } = sourceDimensions(source);
    if (!width || !height) return;
    this.stats.width = width;
    this.stats.height = height;

    const detectTs = Math.max(Math.round(now), this.lastDetectTs + 1);
    this.lastDetectTs = detectTs;

    const t0 = performance.now();
    const res = this.lm.detectForVideo(source as HTMLVideoElement, detectTs);
    let rawHands: RawHandInput[] = res.landmarks.map((lm, i) => ({
      lm,
      world: res.worldLandmarks?.[i],
    }));
    rawHands = this.rescueMissingHands(source, width, height, rawHands, now);

    this.msAvg = this.msAvg * 0.9 + (performance.now() - t0) * 0.1;
    this.frames.push(now);
    while (this.frames.length && now - this.frames[0]! > 1000) this.frames.shift();
    this.stats.fps = this.frames.length;
    this.stats.ms = Math.round(this.msAvg);

    if (!this.phoneStream && this.webcamFrames.length > 0 && this.stats.cameraFps == null) {
      this.stats.cameraFps = this.webcamFrames.length;
    }

    if (now - this.lastLog > 10000) {
      this.lastLog = now;
      console.info('Manos:', JSON.stringify(this.getStats()), `${width}x${height}`);
    }

    this.fingers = this.fingerTracker.update(rawHands, now, this.mirror);
  }
}

const shOrHeight = (h: number): number => h;