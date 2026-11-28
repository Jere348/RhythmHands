import { FingerTracker, type FingersState } from './fingers.ts';
import type { DelegatePref, FromWorker, ResultMsg, ToWorker } from './hands-protocol.ts';
import type { WifiCameraVideoStats } from './wifi-camera.ts';

export type TargetFpsOption = 'max' | 240 | 120 | 60 | 30 | number;

export interface CameraConfig {
  deviceId: string;
  targetFps: TargetFpsOption;
  mirror: boolean;
}

export interface CameraStats {
  deviceLabel: string;
  width: number;
  height: number;
  delegate: 'GPU' | 'CPU' | '';
  fps: number;
  ms: number;
  cameraFps: number | null;
  requestedFps: number | null;
  exposureMs: number | null;
  bufferMs?: number | null;
}

export interface RemoteCameraSource {
  stream: MediaStream;
  targetFps: number;
  getStats: () => WifiCameraVideoStats;
}

export interface ConfigureCameraOptions {
  restartWorker?: boolean;
  source?: RemoteCameraSource;
}

export interface HandsOptions {
  onStreamStatus?: (status: unknown) => void;
}

export interface ConfigureCameraResult {
  cancelled?: boolean;
  stats?: CameraStats;
  stream?: MediaStream | null;
}

const baseHref = typeof document !== 'undefined' ? document.baseURI : import.meta.url;
const WASM = new URL('node_modules/@mediapipe/tasks-vision/wasm', baseHref).href;
const MODEL = new URL('assets/models/hand_landmarker.task', baseHref).href;
const BASE_VIDEO_SIZE: MediaTrackConstraints = {
  width: { min: 480, ideal: 640, max: 1280 },
  height: { min: 270, ideal: 480, max: 720 },
};

const MAX_RECOVERY_ATTEMPTS = 3;
const RECOVERY_BACKOFF_MS = [0, 500, 1500];
const HUNG_FRAME_MS = 2500;
const MAX_CONSECUTIVE_FRAME_ERRORS = 5;

const INIT_TIMEOUT_MS = 20000;
const MUTE_GRACE_MS = 1500;

type FrameProcessorConstructor = new (options: { track: MediaStreamTrack; maxBufferSize: number }) => {
  readable: ReadableStream<VideoFrame>;
};

const withTimeout = <T>(p: Promise<T>, ms: number, what: string): Promise<T> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} tardó demasiado`)), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export const DEFAULT_CAMERA_CONFIG: Readonly<CameraConfig> = {
  deviceId: '',
  targetFps: 'max',
  mirror: true,
};

// Quick A/B switches without rebuilding, e.g. in the console:
//   localStorage.setItem('rh-delegate', 'CPU'); localStorage.setItem('rh-roi', 'off'); location.reload()
function readDelegatePref(): DelegatePref {
  try {
    const v = localStorage.getItem('rh-delegate')?.toUpperCase();
    return v === 'GPU' || v === 'CPU' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

function readRoiPref(): boolean {
  try {
    return localStorage.getItem('rh-roi') !== 'off';
  } catch {
    return true;
  }
}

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

export class Hands {
  private readonly video: HTMLVideoElement;
  private readonly onStreamStatus?: (status: unknown) => void;
  private readonly fingerTracker = new FingerTracker();

  fingers: FingersState;
  mirror = true;
  ready = false;
  stats: CameraStats = {
    deviceLabel: '',
    width: 0,
    height: 0,
    delegate: '',
    fps: 0,
    ms: 0,
    cameraFps: null,
    requestedFps: null,
    exposureMs: null,
  };

  // --- inference worker ---
  private worker: Worker | null = null;
  private workerReady: Promise<void> | null = null;
  private modelReady = false;
  /** One inference in flight, with at most the newest unprocessed Wi-Fi frame waiting. */
  private inFlight = false;
  private inFlightSince = 0;
  private pendingFrame: { frame: VideoFrame; now: number } | null = null;
  private recovering = false;
  private recoveryAttempts = 0;
  private frameErrors = 0;
  /** Sticky after a failed GPU session: stay on CPU until reload. */
  private forceCpu = false;

  private frames: number[] = [];
  private webcamFrames: number[] = [];
  private msAvg = 0;
  private lastVideoTime = -1;
  private vfcId: number | null = null;
  private frameReader: ReadableStreamDefaultReader<VideoFrame> | null = null;
  private remoteSource: RemoteCameraSource | null = null;
  private unwatchTrack: (() => void) | null = null;
  private switchSeq = 0;
  private activeConfig: CameraConfig = { ...DEFAULT_CAMERA_CONFIG };

  private dbg = { detect: 0, rescue: 0, lag: 0, n: 0, skipped: 0 };
  private dbgLast = 0;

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
    const now = performance.now();
    while (this.frames.length && now - this.frames[0]! > 1000) this.frames.shift();
    const stats = { ...this.stats, fps: this.frames.length };
    const remote = this.remoteSource?.getStats();
    if (!remote) return stats;
    while (this.webcamFrames.length && now - this.webcamFrames[0]! > 1000) this.webcamFrames.shift();
    return {
      ...stats,
      cameraFps: remote.fps ?? (this.webcamFrames.length || null),
      width: remote.width || stats.width,
      height: remote.height || stats.height,
      bufferMs: remote.bufferMs,
    };
  }

  private send(msg: ToWorker, transfer: Transferable[] = []): void {
    this.worker?.postMessage(msg, transfer);
  }

  async initModel(): Promise<void> {
    if (this.workerReady) return this.workerReady;

    let worker: Worker | null = null;
    this.workerReady = withTimeout(new Promise<void>((resolve, reject) => {
      // The literal `new Worker(new URL(...))` form is what lets Vite bundle the worker.
      const w = new Worker(new URL('./hands.worker.ts', import.meta.url), { name: 'hands-landmarker' });
      worker = w;
      this.worker = w;

      w.onmessage = (e: MessageEvent<FromWorker>) => {
        if (this.worker !== w) return; // ignore a terminated worker's late messages
        const m = e.data;
        if (m.type === 'ready') {
          this.modelReady = true;
          this.stats.delegate = m.delegate;
          resolve();
        } else if (m.type === 'result') {
          this.onWorkerResult(m);
        } else if (m.type === 'error') {
          if (!this.modelReady) {
            reject(new Error(m.message));
          } else {
            console.warn('[hands] worker frame error:', m.message);
            if (m.seq === this.switchSeq) {
              this.inFlight = false;
              if (++this.frameErrors >= MAX_CONSECUTIVE_FRAME_ERRORS) {
                void this.recoverWorker('repeated frame errors');
              }
            }
          }
        }
      };

      w.onerror = (e) => {
        if (this.worker !== w) return;
        const err = new Error(e.message || 'Hands worker crashed');
        console.error('[hands] worker error:', e);
        if (!this.modelReady) reject(err);
        else void this.recoverWorker('worker crashed');
      };

      this.send({
        type: 'init',
        wasmUrl: WASM,
        modelUrl: MODEL,
        delegate: this.forceCpu ? 'CPU' : readDelegatePref(),
        roi: readRoiPref(),
      });
    }), INIT_TIMEOUT_MS, 'Cargar el modelo').catch((err) => {
      if (this.worker === worker) this.disposeWorker();
      else worker?.terminate();
      throw err;
    });

    return this.workerReady;
  }

  private disposeWorker(): void {
    this.worker?.terminate();
    this.worker = null;
    this.workerReady = null;
    this.modelReady = false;
    this.inFlight = false;
    this.clearPendingFrame();
  }

  /** Call when the whole Hands instance is no longer needed. */
  dispose(): void {
    void this.stopVideoSource();
    this.disposeWorker();
  }

  private async recoverWorker(reason: string): Promise<void> {
    if (this.recovering || !this.ready) return;
    const seq = this.switchSeq;
    this.recovering = true;
    console.warn(`[hands] recovering worker (${reason})`);
    this.onStreamStatus?.({ state: 'recovering', message: 'Reiniciando el seguimiento de manos…' });

    try {
      while (this.recoveryAttempts < MAX_RECOVERY_ATTEMPTS) {
        const attempt = this.recoveryAttempts++;
        if (attempt >= 1) this.forceCpu = true;

        this.disposeWorker();
        await sleep(RECOVERY_BACKOFF_MS[attempt] ?? 1500);
        if (seq !== this.switchSeq || !this.ready) return;

        try {
          await this.initModel();
          if (seq !== this.switchSeq || !this.ready) return;
          this.fingerTracker.reset();
          this.fingers = this.fingerTracker.update([], 0, this.mirror);
          this.frameErrors = 0;
          console.info(`[hands] worker recovered · delegate=${this.stats.delegate}`);
          this.onStreamStatus?.({ state: 'recovered', message: 'Seguimiento de manos restaurado.' });
          return;
        } catch (err) {
          console.warn(`[hands] recovery attempt ${attempt + 1} failed:`, err);
        }
      }

      if (seq === this.switchSeq) {
        this.ready = false;
        this.onStreamStatus?.({
          state: 'failed',
          message: 'No se pudo restaurar el seguimiento de manos. Reinicia la cámara.',
        });
      }
    } finally {
      this.recovering = false;
    }
  }

  async stopVideoSource(): Promise<void> {
    this.ready = false;
    this.inFlight = false;
    this.clearPendingFrame();
    this.frames = [];
    this.webcamFrames = [];
    this.stats.fps = 0;
    this.stats.cameraFps = null;
    this.stats.exposureMs = null;
    this.remoteSource = null;
    this.unwatchTrack?.();
    this.unwatchTrack = null;

    const reader = this.frameReader;
    this.frameReader = null;
    if (reader) void reader.cancel().catch(() => {});

    if (this.vfcId != null && this.video.cancelVideoFrameCallback) {
      try { this.video.cancelVideoFrameCallback(this.vfcId); } catch { }
    }
    this.vfcId = null;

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
    this.send({ type: 'reset' });
  }

  async start(config: CameraConfig = DEFAULT_CAMERA_CONFIG): Promise<ConfigureCameraResult> {
    return this.configureCamera(config);
  }

  async configureCamera(
    rawConfig: Partial<CameraConfig> = {},
    { restartWorker = false, source }: ConfigureCameraOptions = {},
  ): Promise<ConfigureCameraResult> {
    const config: CameraConfig = { ...DEFAULT_CAMERA_CONFIG, ...rawConfig };
    const seq = ++this.switchSeq;
    this.activeConfig = config;
    this.mirror = config.mirror !== false;

    await this.stopVideoSource();
    if (seq !== this.switchSeq) return { cancelled: true };

    if (restartWorker) {
      this.disposeWorker();
      this.forceCpu = false;       // give the GPU another chance
      this.recoveryAttempts = 0;
    }

    try {
      if (source) await this.startRemoteCamera(source, seq);
      else await this.startWebcam(config, seq);
    } catch (err) {
      if (seq === this.switchSeq) await this.stopVideoSource();
      throw err;
    }

    if (seq !== this.switchSeq) return { cancelled: true };

    try {
      await this.initModel();
    } catch (err) {
      // Don't leave the camera light on if the model failed to load.
      if (seq === this.switchSeq) await this.stopVideoSource();
      throw err;
    }
    if (seq !== this.switchSeq) return { cancelled: true };

    this.ready = true;

    if (!source || !this.startFrameReader(source.stream.getVideoTracks()[0]!, seq)) this.startVideoCallbacks(seq);
    return { stats: this.getStats(), stream: this.getStream() };
  }

  private startVideoCallbacks(seq: number): void {
    if (this.video.requestVideoFrameCallback) {
      const onFrame: VideoFrameRequestCallback = (now) => {
        if (seq !== this.switchSeq) return;
        this.vfcId = this.video.requestVideoFrameCallback(onFrame);
        this.webcamFrames.push(now);
        while (this.webcamFrames.length && now - this.webcamFrames[0]! > 1000) this.webcamFrames.shift();
        this.pump(now);
      };
      this.vfcId = this.video.requestVideoFrameCallback(onFrame);
    }
  }

  private startFrameReader(track: MediaStreamTrack, seq: number): boolean {
    const Processor = (globalThis as { MediaStreamTrackProcessor?: FrameProcessorConstructor }).MediaStreamTrackProcessor;
    if (!Processor) return false;
    try {
      const reader = new Processor({ track, maxBufferSize: 1 }).readable.getReader();
      this.frameReader = reader;
      void this.readFrames(reader, seq);
      return true;
    } catch {
      return false;
    }
  }

  private async readFrames(reader: ReadableStreamDefaultReader<VideoFrame>, seq: number): Promise<void> {
    try {
      while (this.frameReader === reader) {
        const { done, value } = await reader.read();
        if (done) break;
        if (this.frameReader !== reader || seq !== this.switchSeq) {
          value.close();
          break;
        }
        const now = performance.now();
        this.webcamFrames.push(now);
        while (this.webcamFrames.length && now - this.webcamFrames[0]! > 1000) this.webcamFrames.shift();
        this.pump(now, value);
      }
    } catch (error) {
      console.warn('[hands] No se pudo leer la pista de video:', error);
    } finally {
      reader.releaseLock();
      if (this.frameReader === reader) {
        this.frameReader = null;
        if (seq === this.switchSeq && this.ready) this.startVideoCallbacks(seq);
      }
    }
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
    this.watchTrack(track, seq);

    const settings = await withTimeout(tuneWebcamTrack(track, config.targetFps), 6000, 'Ajustar la cámara')
      .catch(() => track.getSettings?.() ?? {});
    if (seq !== this.switchSeq) return;

    await withTimeout(this.video.play(), 5000, 'Reproducir video');
    if (seq !== this.switchSeq) return;

    const extSettings = settings as MediaTrackSettings & { exposureTime?: number };
    this.stats.deviceLabel = track.label || 'Webcam';
    this.stats.width = settings.width || this.video.videoWidth || 0;
    this.stats.height = settings.height || this.video.videoHeight || 0;
    this.stats.cameraFps = settings.frameRate ?? null;
    this.stats.requestedFps = config.targetFps === 'max' ? (settings.frameRate || 60) : Number(config.targetFps) || 60;
    this.stats.exposureMs = typeof extSettings.exposureTime === 'number' && Number.isFinite(extSettings.exposureTime)
      ? extSettings.exposureTime / 10
      : null;
  }

  private async startRemoteCamera(source: RemoteCameraSource, seq: number): Promise<void> {
    const track = source.stream.getVideoTracks()[0];
    if (!track || track.readyState !== 'live') throw new Error('El celular dejó de enviar video.');
    this.remoteSource = source;
    this.video.srcObject = source.stream;
    this.watchTrack(track, seq);
    await withTimeout(this.video.play(), 5000, 'Reproducir video del celular');
    if (seq !== this.switchSeq) return;
    this.stats.deviceLabel = 'Celular por Wi-Fi';
    this.stats.width = this.video.videoWidth;
    this.stats.height = this.video.videoHeight;
    this.stats.requestedFps = source.targetFps;
  }

  private watchTrack(track: MediaStreamTrack, seq: number): void {
    let muteTimer: ReturnType<typeof setTimeout> | null = null;
    let stalled = false;
    const clearMuteTimer = () => {
      if (muteTimer) { clearTimeout(muteTimer); muteTimer = null; }
    };

    const onMute = () => {
      if (seq !== this.switchSeq || muteTimer) return;
      muteTimer = setTimeout(() => {
        muteTimer = null;
        if (seq !== this.switchSeq || !track.muted) return;
        stalled = true;
        this.fingerTracker.reset();
        this.fingers = this.fingerTracker.update([], 0, this.mirror);
        this.onStreamStatus?.({ state: 'stalled', message: 'Sin señal de la cámara…' });
      }, MUTE_GRACE_MS);
    };

    const onUnmute = () => {
      clearMuteTimer();
      if (seq !== this.switchSeq || !stalled) return;
      stalled = false;
      this.inFlight = false;
      this.onStreamStatus?.({ state: 'resumed', message: 'Cámara restablecida.' });
    };

    const onEnded = () => {
      clearMuteTimer();
      if (seq !== this.switchSeq) return;
      this.switchSeq++;
      void this.stopVideoSource();
      this.onStreamStatus?.({ state: 'disconnected', message: 'Cámara desconectada.' });
    };
    track.addEventListener('mute', onMute);
    track.addEventListener('unmute', onUnmute);
    track.addEventListener('ended', onEnded);
    this.unwatchTrack = () => {
      clearMuteTimer();
      track.removeEventListener('mute', onMute);
      track.removeEventListener('unmute', onUnmute);
      track.removeEventListener('ended', onEnded);
    };
  }

  /** Fallback driver for browsers without requestVideoFrameCallback. */
  tick(now: number): void {
    if (
      this.vfcId !== null
      || this.frameReader !== null
      || !this.ready
      || this.video.readyState < 2
      || this.video.currentTime === this.lastVideoTime
    ) {
      return;
    }
    this.lastVideoTime = this.video.currentTime;
    this.pump(now);
  }

  /** Grab the current video frame and hand it to the worker, unless it is still busy. */
  private pump(now: number, frame?: VideoFrame): void {
    const worker = this.worker;
    if (!this.ready || !this.modelReady || !worker) {
      frame?.close();
      return;
    }
    if (this.inFlight) {
      if (performance.now() - this.inFlightSince > HUNG_FRAME_MS) {
        frame?.close();
        void this.recoverWorker('worker hung');
      } else if (frame) {
        if (this.pendingFrame) this.dbg.skipped++;
        this.clearPendingFrame();
        this.pendingFrame = { frame, now };
      } else {
        this.dbg.skipped++;
      }
      return;
    }
    const v = this.video;
    if (!frame && (v.readyState < 2 || !v.videoWidth || !v.videoHeight)) return;

    this.inFlight = true;
    this.inFlightSince = performance.now();
    this.clearPendingFrame();
    const seq = this.switchSeq;
    const submit = (image: ImageBitmap | VideoFrame) => {
      if (seq !== this.switchSeq || this.worker !== worker || !this.ready) {
        image.close();
        return;
      }
      try {
        worker.postMessage({ type: 'frame', image, ts: now, seq } satisfies ToWorker, [image]);
      } catch (error) {
        image.close();
        this.inFlight = false;
        console.warn('[hands] No se pudo enviar el fotograma:', error);
      }
    };
    if (frame) submit(frame);
    else void createImageBitmap(v).then(submit).catch((err) => {
      if (seq === this.switchSeq && this.worker === worker) this.inFlight = false;
      console.warn('[hands] createImageBitmap failed:', err);
    });
  }

  private clearPendingFrame(): void {
    this.pendingFrame?.frame.close();
    this.pendingFrame = null;
  }

  private onWorkerResult(m: ResultMsg): void {
    if (m.seq !== this.switchSeq) return;
    this.inFlight = false;
    this.frameErrors = 0;
    this.recoveryAttempts = 0;

    const done = performance.now();
    this.stats.width = this.video.videoWidth || this.stats.width;
    this.stats.height = this.video.videoHeight || this.stats.height;

    // Capture time, not arrival time, so smoothing/velocity math isn't skewed by worker latency.
    this.fingers = this.fingerTracker.update(m.hands, m.ts, this.mirror);

    this.msAvg = this.msAvg * 0.9 + (m.detectMs + m.rescueMs) * 0.1;
    this.frames.push(done);
    while (this.frames.length && done - this.frames[0]! > 1000) this.frames.shift();
    this.stats.fps = this.frames.length;
    this.stats.ms = Math.round(this.msAvg);

    if (this.webcamFrames.length > 0 && this.stats.cameraFps == null) {
      this.stats.cameraFps = this.webcamFrames.length;
    }

    const d = this.dbg;
    d.detect += m.detectMs;
    d.rescue += m.rescueMs;
    d.lag += done - m.ts;
    d.n++;
    if (done - this.dbgLast > 3000 && d.n) {
      this.dbgLast = done;
      console.info(
        `[perf] n=${d.n} detect=${(d.detect / d.n).toFixed(1)}ms rescue=${(d.rescue / d.n).toFixed(1)}ms ` +
        `lag(capture→result)=${(d.lag / d.n).toFixed(0)}ms skipped=${d.skipped} ` +
        `cam=${this.webcamFrames.length}fps ${this.stats.delegate} ${this.stats.width}x${this.stats.height}`,
      );
      this.dbg = { detect: 0, rescue: 0, lag: 0, n: 0, skipped: 0 };
    }

    const pending = this.pendingFrame;
    if (pending) {
      this.pendingFrame = null;
      this.pump(pending.now, pending.frame);
    }
  }
}
