// Camera (PC/USB webcam or USB-cable Android phone) + MediaPipe HandLandmarker (2 hands)
// with hybrid Square-ROI missing-hand rescue so profile/pointing hands & both hands track reliably.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { HandTracker } from './gestures.js';
import { FingerTracker } from './fingers.js';
import { PhoneCameraStream } from './phone-stream.js';

const baseHref = typeof document !== 'undefined' ? document.baseURI : import.meta.url;
const WASM = new URL('node_modules/@mediapipe/tasks-vision/wasm', baseHref).href;
const MODEL = new URL('assets/models/hand_landmarker.task', baseHref).href;
const BASE_VIDEO_SIZE = { width: { min: 480, ideal: 640, max: 1280 }, height: { min: 270, ideal: 480, max: 720 } };
const MOTION_WIDTH = 96, MOTION_HEIGHT = 54;
const ROI_SIZE = 256;

export const DEFAULT_CAMERA_CONFIG = {
  source: 'webcam',     // 'webcam' | 'phone'
  deviceId: '',         // '' = auto default webcam
  phoneCameraId: 'auto',
  phoneFacing: 'front', // 'front' | 'back'
  phoneTorch: true,     // turn on rear LED flashlight automatically when using rear camera
  targetFps: 'max',     // 'max' | 240 | 120 | 60 | 30
  rotation: 0,          // 0 | 90 | 180 | 270 (phone hardware rotation)
  mirror: true,
};

function desiredFpsValue(targetFps, capMax) {
  if (targetFps === 'max' || !Number.isFinite(Number(targetFps)) || Number(targetFps) <= 0) {
    return capMax && capMax >= 60 ? capMax : Math.max(60, capMax || 120);
  }
  const n = Number(targetFps);
  return capMax ? Math.min(n, capMax) : n;
}

async function tuneWebcamTrack(track, targetFps = 'max') {
  const capabilities = track.getCapabilities?.() ?? {};
  const initial = track.getSettings?.() ?? {};
  const capMax = capabilities.frameRate?.max || 0;
  const wantFps = desiredFpsValue(targetFps, capMax);

  const sizeProfiles = [
    { width: { ideal: 640, max: 1280 }, height: { ideal: 480, max: 720 } },
    { width: { ideal: 1280 }, height: { ideal: 720 } },
    { width: { ideal: 640 }, height: { ideal: 360 } },
  ];

  const minFps = wantFps >= 60 && capMax >= 55 ? Math.min(55, wantFps) : undefined;
  let best = initial;

  for (const size of sizeProfiles) {
    const fpsConstraint = minFps ? { ideal: wantFps, min: minFps } : { ideal: wantFps };
    try {
      await track.applyConstraints({ ...size, frameRate: fpsConstraint });
      const cur = track.getSettings?.() ?? initial;
      if ((cur.frameRate || 0) >= (best.frameRate || 0)) best = cur;
      if ((cur.frameRate || 0) >= wantFps - 2) break;
    } catch {
      try {
        await track.applyConstraints({ ...size, frameRate: { ideal: wantFps } });
        const cur = track.getSettings?.() ?? initial;
        if ((cur.frameRate || 0) >= (best.frameRate || 0)) best = cur;
        if ((cur.frameRate || 0) >= wantFps - 2) break;
      } catch {}
    }
  }

  const settings = track.getSettings?.() ?? best;
  console.info('Cámara webcam:', { capabilities, initial, settings, wantFps });
  return settings;
}

function motionCentroid(newer, older, { left, right, top, bottom }, visibleBoxes) {
  let area = 0, energy = 0, count = 0, x = 0, y = 0;
  for (let row = top; row < bottom; row++) {
    for (let col = left, i = row * MOTION_WIDTH + left; col < right; col++, i++) {
      if (visibleBoxes.some((box) => col >= box.left && col < box.right && row >= box.top && row < box.bottom)) continue;
      area++;
      const weight = Math.abs(newer[i] - older[i]) - 12;
      if (weight <= 0) continue;
      energy += weight;
      count++;
      x += col * weight;
      y += row * weight;
    }
  }
  return { energy: energy / (area || 1), coverage: count / (area || 1), x: x / (energy || 1), y: y / (energy || 1) };
}

function sourceDimensions(source) {
  if (!source) return { width: 0, height: 0 };
  if (source.videoWidth) return { width: source.videoWidth, height: source.videoHeight };
  if (source.displayWidth) return { width: source.displayWidth, height: source.displayHeight };
  return { width: source.width || 0, height: source.height || 0 };
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export class Hands {
  constructor(video, onGesture, { onStreamStatus } = {}) {
    this.video = video;
    this.onGesture = onGesture;
    this.onStreamStatus = onStreamStatus;
    this.tracker = new HandTracker();
    this.fingerTracker = new FingerTracker();
    this.hands = [];       // for classic drawing: [{id, lm, pose, center}]
    this.fingers = { left: { active: false, pitch: 0.5 }, right: { active: false, pitch: 0.5 } };
    this.mirror = true;
    this.trackingMode = 'melody'; // 'melody' skips classic GPU->CPU motion readback for higher FPS
    this.ready = false;
    this.stats = {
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
    this.frames = [];
    this.webcamFrames = [];
    this.msAvg = 0;
    this.lastDetectTs = 0;
    this.modelPromise = null;
    this.phoneStream = null;
    this.vfcId = null;
    this.switchSeq = 0;
    this.activeConfig = { ...DEFAULT_CAMERA_CONFIG };

    // Missing-hand square-ROI rescue state (fixes 2nd-hand starvation on 16:9 frames & profile poses)
    this.roiCanvas = null;
    this.roiCtx = null;
    this.roiLm = null;
    this.roiFrameCounter = 0;
    this.roiLastHit = { left: -1e9, right: -1e9 };
    this.roiVariant = { left: 0, right: 0 };
  }

  get speed() { return this.tracker.speed; }
  set speed(v) { this.tracker.speed = v; }
  setMirror(mirror) { this.mirror = Boolean(mirror); }
  setFingerRange(scale) { this.fingerTracker.rangeScale = scale; }
  setTrackingMode(mode) { this.trackingMode = mode === 'classic' ? 'classic' : 'melody'; }

  getStream() {
    return this.video.srcObject || null;
  }

  getStats() {
    if (this.phoneStream) {
      const measured = this.phoneStream.getFps();
      if (measured > 0) this.stats.cameraFps = measured;
    }
    return { ...this.stats };
  }

  async initModel() {
    if (this.lm) return;
    if (!this.modelPromise) {
      this.modelPromise = (async () => {
        if (typeof OffscreenCanvas !== 'undefined' && !this.motionCtx) {
          this.motionCtx = new OffscreenCanvas(MOTION_WIDTH, MOTION_HEIGHT).getContext('2d', { willReadFrequently: true });
          this.grayFrames = Array.from({ length: 3 }, () => new Uint8Array(MOTION_WIDTH * MOTION_HEIGHT));
          this.grayCount = 0;
          this.readMotion = this.measureMotion.bind(this);
        }
        if (!this.roiCanvas) {
          this.roiCanvas = makeCanvas(ROI_SIZE, ROI_SIZE);
          this.roiCtx = this.roiCanvas.getContext('2d');
        }

        const vision = await FilesetResolver.forVisionTasks(WASM);
        // Lowered thresholds keep pointing/profile fingers locked and detect both hands reliably.
        const primaryOpts = (delegate) => ({
          baseOptions: { modelAssetPath: MODEL, delegate },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.18,
          minHandPresenceConfidence: 0.20,
          minTrackingConfidence: 0.20,
        });
        const roiOpts = (delegate) => ({
          baseOptions: { modelAssetPath: MODEL, delegate },
          runningMode: 'IMAGE',
          numHands: 1,
          minHandDetectionConfidence: 0.14,
          minHandPresenceConfidence: 0.18,
          minTrackingConfidence: 0.18,
        });

        try {
          this.lm = await HandLandmarker.createFromOptions(vision, primaryOpts('GPU'));
          this.stats.delegate = 'GPU';
        } catch (e) {
          console.warn('GPU no disponible para MediaPipe, uso CPU:', e);
          this.lm = await HandLandmarker.createFromOptions(vision, primaryOpts('CPU'));
          this.stats.delegate = 'CPU';
        }
        try {
          this.roiLm = await HandLandmarker.createFromOptions(vision, roiOpts(this.stats.delegate));
        } catch (e) {
          console.warn('No se pudo inicializar detector ROI secundario:', e);
          this.roiLm = null;
        }
        console.info('MediaPipe delegate:', this.stats.delegate, 'ROI rescue:', Boolean(this.roiLm));
      })().catch((err) => {
        this.modelPromise = null;
        throw err;
      });
    }
    await this.modelPromise;
  }

  async stopVideoSource() {
    this.ready = false;
    this.hands = [];
    this.frames = [];
    this.webcamFrames = [];
    this.stats.fps = 0;
    this.stats.cameraFps = null;
    this.stats.exposureMs = null;
    this.stats.highSpeed = false;
    this.stats.torch = false;

    if (this.vfcId != null && this.video.cancelVideoFrameCallback) {
      try { this.video.cancelVideoFrameCallback(this.vfcId); } catch {}
      this.vfcId = null;
    }

    if (this.phoneStream) {
      const ps = this.phoneStream;
      this.phoneStream = null;
      await ps.stop();
    }

    const oldStream = this.video.srcObject;
    if (oldStream && typeof oldStream.getTracks === 'function') {
      for (const track of oldStream.getTracks()) {
        try { track.stop(); } catch {}
      }
    }
    this.video.srcObject = null;
    this.lastVideoTime = -1;
    this.grayCount = 0;
    this.tracker = new HandTracker(this.speed);
    this.fingerTracker.reset();
    this.fingers = { left: { active: false, pitch: 0.5 }, right: { active: false, pitch: 0.5 } };
    this.roiLastHit = { left: -1e9, right: -1e9 };
  }

  async start(config = DEFAULT_CAMERA_CONFIG) {
    return this.configureCamera(config);
  }

  async configureCamera(rawConfig = {}) {
    const config = { ...DEFAULT_CAMERA_CONFIG, ...rawConfig };
    const seq = ++this.switchSeq;
    this.activeConfig = config;
    this.mirror = config.mirror !== false;

    await this.stopVideoSource();
    if (seq !== this.switchSeq) return { cancelled: true };

    if (config.source === 'phone') {
      await this.startPhoneCamera(config, seq);
    } else {
      await this.startWebcam(config, seq);
    }
    if (seq !== this.switchSeq) return { cancelled: true };

    await this.initModel();
    if (seq !== this.switchSeq) return { cancelled: true };

    this.ready = true;

    if (!this.phoneStream && this.video.requestVideoFrameCallback) {
      const onFrame = (now) => {
        if (seq !== this.switchSeq) return;
        this.vfcId = this.video.requestVideoFrameCallback(onFrame);
        this.webcamFrames.push(now);
        while (this.webcamFrames.length && now - this.webcamFrames[0] > 1000) this.webcamFrames.shift();
        this.processFrameSource(this.video, now);
      };
      this.vfcId = this.video.requestVideoFrameCallback(onFrame);
    }

    return { stats: this.getStats(), stream: this.getStream() };
  }

  async startWebcam(config, seq) {
    const initialFps = config.targetFps === 'max' ? 120 : Number(config.targetFps) || 60;
    const baseVideo = { ...BASE_VIDEO_SIZE, frameRate: { ideal: initialFps } };

    let stream;
    if (config.deviceId) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { ...baseVideo, deviceId: { exact: config.deviceId } },
          audio: false,
        });
      } catch (err) {
        console.warn('Dispositivo de cámara guardado no disponible, usando predeterminado:', err.message);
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
    const track = stream.getVideoTracks()[0];
    const settings = await tuneWebcamTrack(track, config.targetFps);
    if (seq !== this.switchSeq) return;

    await this.video.play();
    this.stats.source = 'webcam';
    this.stats.deviceLabel = track.label || 'Webcam';
    this.stats.width = settings.width || this.video.videoWidth || 0;
    this.stats.height = settings.height || this.video.videoHeight || 0;
    this.stats.cameraFps = settings.frameRate ?? null;
    this.stats.requestedFps = config.targetFps === 'max' ? (settings.frameRate || 60) : Number(config.targetFps) || 60;
    this.stats.highSpeed = (settings.frameRate || 0) > 60;
    this.stats.torch = false;
    this.stats.exposureMs = Number.isFinite(settings.exposureTime) ? settings.exposureTime / 10 : null;
  }

  async startPhoneCamera(config, seq) {
    const phoneStream = new PhoneCameraStream({
      onFrame: (frame, now) => {
        if (seq !== this.switchSeq || !this.ready || !this.lm) return;
        this.stats.cameraFps = phoneStream.getFps() || this.stats.cameraFps;
        this.processFrameSource(frame, now);
      },
      onStatus: (status) => {
        if (seq !== this.switchSeq) return;
        this.onStreamStatus?.(status);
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

    if (seq !== this.switchSeq || result?.cancelled) {
      await phoneStream.stop();
      return;
    }

    const { stream, info } = result;
    this.video.srcObject = stream;
    this.video.play().catch(() => {});

    const facingName = info.facing === 'back' ? 'Trasera' : info.facing === 'front' ? 'Frontal' : `Cám ${info.cameraId}`;
    this.stats.source = 'phone';
    this.stats.deviceLabel = `${info.deviceName || 'Celular USB'} (${facingName}${info.torch ? ' · Luz' : ''})`;
    this.stats.width = info.width || this.video.videoWidth || 0;
    this.stats.height = info.height || this.video.videoHeight || 0;
    this.stats.cameraFps = phoneStream.getFps() || info.requestedFps || 60;
    this.stats.requestedFps = info.requestedFps || 60;
    this.stats.highSpeed = Boolean(info.highSpeed) || (info.requestedFps || 0) > 60;
    this.stats.torch = Boolean(info.torch);
    this.stats.exposureMs = null;
  }

  tick(now) {
    if (this.phoneStream || this.video.requestVideoFrameCallback || !this.ready || this.video.readyState < 2 || this.video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.video.currentTime;
    this.processFrameSource(this.video, now);
  }

  captureMotionFrame(source) {
    const ctx = this.motionCtx;
    ctx.drawImage(source, 0, 0, MOTION_WIDTH, MOTION_HEIGHT);
    const { data } = ctx.getImageData(0, 0, MOTION_WIDTH, MOTION_HEIGHT);
    const gray = this.grayFrames[this.grayCount++ % 3];
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      gray[i] = (77 * data[p] + 150 * data[p + 1] + 29 * data[p + 2]) >> 8;
    }
  }

  measureMotion(palm, direction, visibleHands) {
    if (this.grayCount < 2) return null;
    const vw = this.stats.width || this.video.videoWidth || 16;
    const vh = this.stats.height || this.video.videoHeight || 9;
    const x = palm.x * MOTION_WIDTH, y = palm.y * MOTION_HEIGHT;
    const w = Math.max(2, palm.w * MOTION_WIDTH);
    const h = Math.max(2, palm.w * vw / vh * MOTION_HEIGHT);
    const bounds = {
      left: Math.max(0, Math.floor(x - 1.4 * w)),
      right: Math.min(MOTION_WIDTH, Math.ceil(x + 1.4 * w)),
      top: Math.max(0, Math.floor(y - (direction < 0 ? 3.8 : 0.85) * h)),
      bottom: Math.min(MOTION_HEIGHT, Math.ceil(y + (direction > 0 ? 3.8 : 0.85) * h)),
    };
    if (bounds.left >= bounds.right || bounds.top >= bounds.bottom) return null;
    const visibleBoxes = visibleHands.map((lm) => {
      const xs = lm.map((p) => p.x * MOTION_WIDTH);
      const ys = lm.map((p) => p.y * MOTION_HEIGHT);
      return {
        left: Math.floor(Math.min(...xs)), right: Math.floor(Math.max(...xs)) + 1,
        top: Math.floor(Math.min(...ys)), bottom: Math.floor(Math.max(...ys)) + 1,
      };
    });
    const frame = (age) => this.grayFrames[(this.grayCount - 1 - age) % 3];
    const measure = (a, b) => {
      const result = motionCentroid(frame(a), frame(b), bounds, visibleBoxes);
      return { ...result, x: (result.x - x) / w, y: (result.y - y) / h };
    };
    return {
      current: measure(0, 1),
      previous: this.grayCount >= 3 ? measure(1, 2) : { energy: 0 },
    };
  }

  // Runs a focused 256x256 square-padded ROI detection on a raw side ('left' | 'right')
  // to rescue a second hand that 16:9 full-frame palm detection missed (e.g. profile pointing hand).
  detectMissingSideROI(source, srcW, srcH, rawSide, variantIdx) {
    if (!this.roiLm || !this.roiCtx) return null;
    // Rotate across 3 proven crop/contrast variants when searching, and stay sticky on the winner while tracking!
    const variants = rawSide === 'left'
      ? [
        { x0: 0.0,  x1: 0.52, filter: 'none' },
        { x0: 0.0,  x1: 0.46, filter: 'contrast(1.3) brightness(0.94)' },
        { x0: 0.0,  x1: 0.54, filter: 'contrast(1.3) brightness(0.94)' },
      ]
      : [
        { x0: 0.48, x1: 1.0,  filter: 'none' },
        { x0: 0.54, x1: 1.0,  filter: 'contrast(1.3) brightness(0.94)' },
        { x0: 0.46, x1: 1.0,  filter: 'contrast(1.3) brightness(0.94)' },
      ];
    const v = variants[variantIdx % variants.length];
    const sx = Math.round(srcW * v.x0);
    const sw = Math.max(16, Math.round(srcW * (v.x1 - v.x0)));
    const sy = 0;
    const sh = srcH;

    const ctx = this.roiCtx;
    ctx.save();
    ctx.filter = 'none';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, ROI_SIZE, ROI_SIZE);
    if (v.filter !== 'none') ctx.filter = v.filter;

    const scale = Math.min(ROI_SIZE / sw, ROI_SIZE / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    const dx = (ROI_SIZE - dw) / 2;
    const dy = (ROI_SIZE - dh) / 2;
    ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
    ctx.restore();

    const r = this.roiLm.detect(this.roiCanvas);
    if (!r.landmarks?.length) return null;

    const mapPoint = (p) => ({
      x: (sx + ((p.x * ROI_SIZE - dx) / dw) * sw) / srcW,
      y: (sy + ((p.y * ROI_SIZE - dy) / dh) * sh) / srcH,
      z: p.z,
    });
    return {
      lm: r.landmarks[0].map(mapPoint),
      world: r.worldLandmarks?.[0],
      rescued: true,
    };
  }

  rescueMissingHands(source, srcW, srcH, rawHands, now) {
    if (!this.roiLm || rawHands.length >= 2) return rawHands;

    const hasRawLeft = rawHands.some((h) => h.lm[8].x < 0.5);
    const hasRawRight = rawHands.some((h) => h.lm[8].x >= 0.5);
    const missing = [];
    if (!hasRawLeft) missing.push('left');
    if (!hasRawRight) missing.push('right');
    if (!missing.length) return rawHands;

    this.roiFrameCounter++;
    // Pick at most ONE missing side per frame so rescue never doubles per-frame GPU cost.
    const side = missing.length === 1 ? missing[0] : (this.roiFrameCounter % 2 === 0 ? 'left' : 'right');
    const recentlyTracked = now - this.roiLastHit[side] < 600;

    // When actively rescuing a visible 2nd hand, update every 2nd frame (30-60 Hz while keeping primary 60+ FPS);
    // when idle (truly absent), probe every 4th frame so it costs near-zero GPU time.
    const stride = recentlyTracked ? 2 : 4;
    if (this.roiFrameCounter % stride !== 0) return rawHands;

    const found = this.detectMissingSideROI(source, srcW, srcH, side, this.roiVariant[side]);
    if (found) {
      const tipX = found.lm[8].x;
      const tipY = found.lm[8].y;
      const duplicate = rawHands.some((h) => Math.hypot(h.lm[8].x - tipX, h.lm[8].y - tipY) < 0.095);
      if (!duplicate) {
        this.roiLastHit[side] = now;
        return [...rawHands, found];
      }
    }
    // Rotate crop/contrast variant if this pass didn't lock onto a hand.
    this.roiVariant[side] = (this.roiVariant[side] + 1) % 3;
    return rawHands;
  }

  processFrameSource(source, now) {
    if (!this.lm || !this.ready) return;
    const { width, height } = sourceDimensions(source);
    if (!width || !height) return;
    this.stats.width = width;
    this.stats.height = height;

    const useMotion = this.trackingMode === 'classic' && Boolean(this.motionCtx);
    if (useMotion) this.captureMotionFrame(source);

    const detectTs = Math.max(Math.round(now), this.lastDetectTs + 1);
    this.lastDetectTs = detectTs;

    const t0 = performance.now();
    const res = this.lm.detectForVideo(source, detectTs);
    let rawHands = res.landmarks.map((lm, i) => ({ lm, world: res.worldLandmarks?.[i] }));
    rawHands = this.rescueMissingHands(source, width, height, rawHands, now);

    this.msAvg = this.msAvg * 0.9 + (performance.now() - t0) * 0.1;
    this.frames.push(now);
    while (this.frames.length && now - this.frames[0] > 1000) this.frames.shift();
    this.stats.fps = this.frames.length;
    this.stats.ms = Math.round(this.msAvg);

    if (!this.phoneStream && this.webcamFrames.length > 0 && this.stats.cameraFps == null) {
      this.stats.cameraFps = this.webcamFrames.length;
    }

    if (now - (this.lastLog || 0) > 10000) {
      this.lastLog = now;
      console.info('Manos:', JSON.stringify(this.getStats()), `${width}x${height}`);
    }

    this.fingers = this.fingerTracker.update(rawHands, now, this.mirror);
    if (this.trackingMode === 'classic') {
      const out = this.tracker.update(rawHands, now, useMotion ? this.readMotion : undefined);
      this.hands = out.hands;
      for (const e of out.events) this.onGesture(e);
    } else {
      this.hands = [];
    }
  }
}
