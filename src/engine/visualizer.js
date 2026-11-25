// Logarithmic Audio Spectrum Visualizers powered by audioMotion-analyzer.
// Every visual & acoustic parameter is read dynamically from global :root CSS variables (--viz-*).

import AudioMotionAnalyzer from 'audiomotion-analyzer';

const VALID_SCALES = new Set(['log', 'bark', 'mel', 'linear']);
const VALID_WEIGHTING = new Set(['', 'A', 'B', 'C', 'D', '468']);
const VALID_FFT = new Set([1024, 2048, 4096, 8192, 16384, 32768]);

function readRootStyle() {
  return getComputedStyle(document.documentElement);
}

function cssStr(cs, name, fallback) {
  const v = cs.getPropertyValue(name)?.trim();
  return v ? v.replace(/^['"]|['"]$/g, '') : fallback;
}

function cssNum(cs, name, fallback) {
  const raw = cs.getPropertyValue(name)?.trim();
  if (!raw) return fallback;
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

function cssBool(cs, name, fallback) {
  const raw = cs.getPropertyValue(name)?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === '1' || raw === 'true' || raw === 'yes') return true;
  if (raw === '0' || raw === 'false' || raw === 'no') return false;
  return fallback;
}

export function readVizConfig() {
  const cs = readRootStyle();
  const rawScale = cssStr(cs, '--viz-freq-scale', 'log').toLowerCase();
  const frequencyScale = VALID_SCALES.has(rawScale) ? rawScale : 'log';

  const rawWeight = cssStr(cs, '--viz-weighting', 'B').toUpperCase();
  const weightingFilter = VALID_WEIGHTING.has(rawWeight) ? rawWeight : 'B';

  const rawFft = Math.round(cssNum(cs, '--viz-fft-size', 8192));
  const fftSize = VALID_FFT.has(rawFft) ? rawFft : 8192;

  const rawGameFft = Math.round(cssNum(cs, '--viz-game-fft-size', 4096));
  const gameFftSize = VALID_FFT.has(rawGameFft) ? rawGameFft : 4096;

  const gradDirRaw = cssStr(cs, '--viz-gradient-dir', 'h').toLowerCase();
  const gradientDir = gradDirRaw === 'h' ? 'h' : undefined;

  return {
    frequencyScale,
    fftSize,
    mode: Math.round(cssNum(cs, '--viz-mode', 5)),
    ansiBands: cssBool(cs, '--viz-ansi-bands', true),
    minFreq: Math.max(20, cssNum(cs, '--viz-min-freq', 30)),
    maxFreq: Math.min(22000, cssNum(cs, '--viz-max-freq', 16000)),
    minDecibels: cssNum(cs, '--viz-min-db', -88),
    maxDecibels: cssNum(cs, '--viz-max-db', -22),
    smoothing: Math.max(0, Math.min(0.95, cssNum(cs, '--viz-smoothing', 0.72))),
    weightingFilter,
    linearAmplitude: cssBool(cs, '--viz-linear-amplitude', true),
    linearBoost: Math.max(1, cssNum(cs, '--viz-boost', 2.4)),
    audioGain: Math.max(0.2, cssNum(cs, '--viz-audio-gain', 1.6)),
    barSpace: Math.max(0, Math.min(0.9, cssNum(cs, '--viz-bar-space', 0.3))),
    roundBars: cssBool(cs, '--viz-round-bars', true),
    ledBars: cssBool(cs, '--viz-led-bars', false),
    lumiBars: cssBool(cs, '--viz-lumi-bars', false),
    showPeaks: cssBool(cs, '--viz-show-peaks', true),
    fadePeaks: cssBool(cs, '--viz-fade-peaks', true),
    reflexRatio: Math.max(0, Math.min(0.9, cssNum(cs, '--viz-reflex-ratio', 0.24))),
    reflexAlpha: Math.max(0, Math.min(1, cssNum(cs, '--viz-reflex-alpha', 0.28))),
    fillAlpha: Math.max(0.05, Math.min(1, cssNum(cs, '--viz-fill-alpha', 0.88))),
    colorLow: cssStr(cs, '--viz-color-low', '#24e0ff'),
    colorMid: cssStr(cs, '--viz-color-mid', '#f5c84c'),
    colorHigh: cssStr(cs, '--viz-color-high', '#ff2e55'),
    gradientDir,

    // Per-screen boost multiplier (amplifies start/title screen extra boldly)
    titleBoost: Math.max(1, cssNum(cs, '--viz-boost-title', 2.9)),

    // Song Select Track Hero preview spectrum
    previewMode: Math.round(cssNum(cs, '--viz-preview-mode', 4)),
    previewLedBars: cssBool(cs, '--viz-preview-led-bars', true),
    previewRoundBars: cssBool(cs, '--viz-preview-round-bars', true),
    previewBarSpace: Math.max(0, Math.min(0.9, cssNum(cs, '--viz-preview-bar-space', 0.26))),
    previewBoost: Math.max(1, cssNum(cs, '--viz-preview-boost', 2.65)),
    previewReflexRatio: Math.max(0, Math.min(0.9, cssNum(cs, '--viz-preview-reflex-ratio', 0.18))),

    // Gameplay stage horizon spectrum (headless AudioMotionAnalyzer -> canvas 2D blit)
    gameFftSize,
    gameMode: Math.round(cssNum(cs, '--viz-game-mode', 5)),
    gameBoost: Math.max(1, cssNum(cs, '--viz-game-boost', 2.5)),
    gameAlpha: Math.max(0.05, Math.min(1, cssNum(cs, '--viz-game-alpha', 0.42))),
    gameHeightFrac: Math.max(0.04, Math.min(0.45, cssNum(cs, '--viz-game-height-frac', 0.16))),

    radialMode: Math.round(cssNum(cs, '--viz-radial-mode', 4)),
    radialBoost: Math.max(1, cssNum(cs, '--viz-radial-boost', 2.9)),
    radialAlpha: Math.max(0.05, Math.min(1, cssNum(cs, '--viz-radial-alpha', 0.5))),
    radialFocusGain: Math.max(1, cssNum(cs, '--viz-radial-focus-gain', 1.7)),
    radialIdleGain: Math.max(0, Math.min(1, cssNum(cs, '--viz-radial-idle-gain', 0.55))),
    radialFocusSpread: Math.max(2, cssNum(cs, '--viz-radial-focus-spread', 16)),
    radialGain: Math.max(0.1, Math.min(16, cssNum(cs, '--viz-radial-gain', 2.5))),
    radialColor: cssStr(cs, '--viz-radial-color', '#24e0ff'),
    radialDisc: cssStr(cs, '--viz-radial-disc', 'rgba(36,224,255,0.1)'),
    radialInner: Math.max(20, cssNum(cs, '--viz-radial-inner', 150)),
    radialBar: Math.max(10, cssNum(cs, '--viz-radial-bar', 100)),
    radialBlock: Math.max(2, cssNum(cs, '--viz-radial-block', 9)),
    radialGap: Math.max(0, cssNum(cs, '--viz-radial-gap', 3)),
  };
}

function registerStudioGradient(instance, name, cfg) {
  const opts = {
    colorStops: [
      { pos: 0, color: cfg.colorLow },
      { pos: 0.56, color: cfg.colorMid },
      { pos: 1, color: cfg.colorHigh },
    ],
  };
  if (cfg.gradientDir === 'h') opts.dir = 'h';
  instance.registerGradient(name, opts);
}

function buildBaseOptions(cfg, overrides = {}) {
  return {
    frequencyScale: cfg.frequencyScale,
    fftSize: cfg.fftSize,
    mode: cfg.mode,
    ansiBands: cfg.ansiBands,
    minFreq: cfg.minFreq,
    maxFreq: cfg.maxFreq,
    minDecibels: cfg.minDecibels,
    maxDecibels: cfg.maxDecibels,
    smoothing: cfg.smoothing,
    weightingFilter: cfg.weightingFilter,
    linearAmplitude: cfg.linearAmplitude,
    linearBoost: cfg.linearBoost,
    barSpace: cfg.barSpace,
    roundBars: cfg.roundBars,
    ledBars: cfg.ledBars,
    lumiBars: cfg.lumiBars,
    showPeaks: cfg.showPeaks,
    fadePeaks: cfg.fadePeaks,
    reflexRatio: cfg.reflexRatio,
    reflexAlpha: cfg.reflexAlpha,
    reflexBright: 1,
    fillAlpha: cfg.fillAlpha,
    overlay: true,
    showBgColor: false,
    bgAlpha: 0,
    showScaleX: false,
    showScaleY: false,
    connectSpeakers: false,
    ...overrides,
  };
}

function attachResizeSync(el, instance) {
  if (typeof ResizeObserver === 'undefined' || !el) return null;
  const ro = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const w = Math.floor(entry.contentRect.width);
      const h = Math.floor(entry.contentRect.height);
      if (w > 4 && h > 4 && !instance.isDestroyed) {
        instance.setCanvasSize(w, h);
      }
    }
  });
  ro.observe(el);
  return ro;
}

class VisualizerManager {
  constructor() {
    this.bgViz = null;
    this.bgEl = null;
    this.bgRo = null;

    this.previewViz = null;
    this.previewEl = null;
    this.previewRo = null;

    this.audioBinding = null;
    this.currentScreen = 'title';
    this.gameRunning = false;
  }

  ensureBg(containerEl, studioAudio) {
    if (!containerEl) return null;
    this.bgEl = containerEl;
    if (this.bgViz && !this.bgViz.isDestroyed) return this.bgViz;

    const binding = studioAudio.getVisualizerSource();
    if (!binding) return null;
    this.audioBinding = { studioAudio, ...binding };

    const cfg = readVizConfig();
    studioAudio.setVisualizerGain(cfg.audioGain);

    const boost = this.currentScreen === 'title' ? cfg.titleBoost : cfg.linearBoost;
    const rect = containerEl.getBoundingClientRect();
    this.bgViz = new AudioMotionAnalyzer(containerEl, {
      audioCtx: binding.audioCtx,
      source: binding.source,
      width: Math.max(320, Math.floor(rect.width || window.innerWidth)),
      height: Math.max(80, Math.floor(rect.height || window.innerHeight * 0.34)),
      ...buildBaseOptions(cfg, { linearBoost: boost }),
    });
    registerStudioGradient(this.bgViz, 'rh-bg', cfg);
    this.bgViz.gradient = 'rh-bg';
    this.bgRo = attachResizeSync(containerEl, this.bgViz);
    return this.bgViz;
  }

  ensurePreview(containerEl, studioAudio) {
    if (!containerEl) return null;
    this.previewEl = containerEl;
    const rect = containerEl.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return null;

    if (this.previewViz && !this.previewViz.isDestroyed) {
      this.previewViz.setCanvasSize(Math.floor(rect.width), Math.floor(rect.height));
      return this.previewViz;
    }

    const binding = studioAudio.getVisualizerSource();
    if (!binding) return null;
    this.audioBinding = { studioAudio, ...binding };

    const cfg = readVizConfig();
    studioAudio.setVisualizerGain(cfg.audioGain);

    this.previewViz = new AudioMotionAnalyzer(containerEl, {
      audioCtx: binding.audioCtx,
      source: binding.source,
      width: Math.floor(rect.width),
      height: Math.floor(rect.height),
      ...buildBaseOptions(cfg, {
        mode: cfg.previewMode,
        ledBars: cfg.previewLedBars,
        roundBars: cfg.previewRoundBars,
        barSpace: cfg.previewBarSpace,
        linearBoost: cfg.previewBoost,
        reflexRatio: cfg.previewReflexRatio,
      }),
    });
    registerStudioGradient(this.previewViz, 'rh-preview', cfg);
    this.previewViz.gradient = 'rh-preview';
    this.previewRo = attachResizeSync(containerEl, this.previewViz);
    return this.previewViz;
  }

  setScreen(screenName, { previewEl, studioAudio } = {}) {
    this.currentScreen = screenName;
    if (this.bgViz && !this.bgViz.isDestroyed) {
      const cfg = readVizConfig();
      this.bgViz.linearBoost = screenName === 'title' ? cfg.titleBoost : cfg.linearBoost;
      // Resize after CSS [data-screen] height rules apply
      requestAnimationFrame(() => {
        if (!this.bgEl || !this.bgViz || this.bgViz.isDestroyed) return;
        const r = this.bgEl.getBoundingClientRect();
        if (r.width > 4 && r.height > 4) this.bgViz.setCanvasSize(Math.floor(r.width), Math.floor(r.height));
      });
    }

    if (screenName === 'songs' && !this.gameRunning) {
      requestAnimationFrame(() => {
        if (this.currentScreen !== 'songs' || this.gameRunning) return;
        const el = previewEl || this.previewEl;
        const audio = studioAudio || this.audioBinding?.studioAudio;
        if (el && audio) {
          const pv = this.ensurePreview(el, audio);
          if (pv && !pv.isOn) pv.start();
        }
      });
    } else if (this.previewViz && !this.previewViz.isDestroyed && this.previewViz.isOn) {
      this.previewViz.stop();
    }
  }

  setGameRunning(running) {
    this.gameRunning = Boolean(running);
    if (this.gameRunning) {
      if (this.bgViz && !this.bgViz.isDestroyed && this.bgViz.isOn) this.bgViz.stop();
      if (this.previewViz && !this.previewViz.isDestroyed && this.previewViz.isOn) this.previewViz.stop();
    } else {
      if (this.bgViz && !this.bgViz.isDestroyed && !this.bgViz.isOn) this.bgViz.start();
      if (this.currentScreen === 'songs' && this.previewViz && !this.previewViz.isDestroyed && !this.previewViz.isOn) {
        this.previewViz.start();
      }
    }
  }

  reloadTheme() {
    const cfg = readVizConfig();
    if (this.audioBinding?.studioAudio) {
      this.audioBinding.studioAudio.setVisualizerGain(cfg.audioGain);
    }
    if (this.bgViz && !this.bgViz.isDestroyed) {
      registerStudioGradient(this.bgViz, 'rh-bg', cfg);
      const boost = this.currentScreen === 'title' ? cfg.titleBoost : cfg.linearBoost;
      this.bgViz.setOptions(buildBaseOptions(cfg, { linearBoost: boost, gradient: 'rh-bg' }));
    }
    if (this.previewViz && !this.previewViz.isDestroyed) {
      registerStudioGradient(this.previewViz, 'rh-preview', cfg);
      this.previewViz.setOptions(buildBaseOptions(cfg, {
        mode: cfg.previewMode,
        ledBars: cfg.previewLedBars,
        roundBars: cfg.previewRoundBars,
        barSpace: cfg.previewBarSpace,
        linearBoost: cfg.previewBoost,
        reflexRatio: cfg.previewReflexRatio,
        gradient: 'rh-preview',
      }));
    }
    return cfg;
  }

  getDiagnostics() {
    return {
      library: `audioMotion-analyzer ${AudioMotionAnalyzer.version}`,
      bg: this.bgViz ? {
        isOn: this.bgViz.isOn,
        frequencyScale: this.bgViz.frequencyScale,
        mode: this.bgViz.mode,
        fftSize: this.bgViz.fftSize,
        linearBoost: this.bgViz.linearBoost,
        minDecibels: this.bgViz.minDecibels,
        maxDecibels: this.bgViz.maxDecibels,
        width: this.bgViz.canvas?.width || 0,
        height: this.bgViz.canvas?.height || 0,
        barsCount: this.bgViz.getBars().length,
        maxBarValue: Math.max(0, ...this.bgViz.getBars().map((b) => b.value?.[0] || 0)),
      } : null,
      preview: this.previewViz ? {
        isOn: this.previewViz.isOn,
        frequencyScale: this.previewViz.frequencyScale,
        mode: this.previewViz.mode,
        ledBars: this.previewViz.ledBars,
        linearBoost: this.previewViz.linearBoost,
        width: this.previewViz.canvas?.width || 0,
        height: this.previewViz.canvas?.height || 0,
        barsCount: this.previewViz.getBars().length,
        maxBarValue: Math.max(0, ...this.previewViz.getBars().map((b) => b.value?.[0] || 0)),
      } : null,
    };
  }
}

export const vizManager = new VisualizerManager();

// Headless logarithmic AudioMotionAnalyzer for 60/120 FPS gameplay stage renderers
export function createGameplayAnalyzer(audioCtx, sourceNode) {
  if (!audioCtx || !sourceNode) return null;
  const cfg = readVizConfig();
  const tapGain = audioCtx.createGain();
  tapGain.gain.value = cfg.audioGain;
  sourceNode.connect(tapGain);

  const analyzer = new AudioMotionAnalyzer({
    audioCtx,
    source: tapGain,
    useCanvas: false,
    connectSpeakers: false,
    frequencyScale: cfg.frequencyScale,
    fftSize: cfg.gameFftSize,
    mode: cfg.gameMode,
    ansiBands: cfg.ansiBands,
    minFreq: cfg.minFreq,
    maxFreq: cfg.maxFreq,
    minDecibels: cfg.minDecibels,
    maxDecibels: cfg.maxDecibels,
    smoothing: cfg.smoothing,
    weightingFilter: cfg.weightingFilter,
    linearAmplitude: cfg.linearAmplitude,
    linearBoost: cfg.gameBoost,
    showPeaks: true,
    fadePeaks: true,
  });

  return {
    analyzer,
    style: {
      colorLow: cfg.colorLow,
      colorMid: cfg.colorMid,
      colorHigh: cfg.colorHigh,
      alpha: cfg.gameAlpha,
      heightFrac: cfg.gameHeightFrac,
    },
    getBars: () => (analyzer.isDestroyed ? [] : analyzer.getBars()),
    destroy: () => {
      try { analyzer.destroy(); } catch { }
      try { sourceNode.disconnect(tapGain); } catch { }
      try { tapGain.disconnect(); } catch { }
    },
  };
}

export function createRadialAnalyzer(studioAudio) {
  const binding = studioAudio.getVisualizerSource();
  if (!binding) return null;
  const cfg = readVizConfig();
  studioAudio.setVisualizerGain(cfg.audioGain);

  const tapGain = binding.audioCtx.createGain();
  tapGain.gain.value = cfg.radialGain;
  binding.source.connect(tapGain);

  const analyzer = new AudioMotionAnalyzer({
    audioCtx: binding.audioCtx,
    source: tapGain,
    useCanvas: false,
    connectSpeakers: false,
    frequencyScale: cfg.frequencyScale,
    fftSize: cfg.fftSize,
    mode: cfg.radialMode,
    ansiBands: cfg.ansiBands,
    minFreq: cfg.minFreq,
    maxFreq: cfg.maxFreq,
    minDecibels: cfg.minDecibels,
    maxDecibels: cfg.maxDecibels,
    smoothing: cfg.smoothing,
    weightingFilter: cfg.weightingFilter,
    linearAmplitude: cfg.linearAmplitude,
    linearBoost: cfg.radialBoost,
    showPeaks: true,
    fadePeaks: true,
  });

  return {
    cfg,
    getBars: () => (analyzer.isDestroyed ? [] : analyzer.getBars()),
    destroy: () => {
      try { analyzer.destroy(); } catch { }
      try { binding.source.disconnect(tapGain); } catch { }
      try { tapGain.disconnect(); } catch { }
    },
  };
}