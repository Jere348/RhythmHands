// Studio Audio Engine for RhythmHands:
//   - Random BGM playlist from assets/audio/backgroundMusic/
//   - Refined tactile UI sound effects (scroll tick, hover, select, confirm, back, fanfare)
//   - Live Song Preview streamer with smooth crossfade + real-time AnalyserNode spectrum for Song Select

import BeatBeatJs from 'beat-beat-js';

const STORAGE_AUDIO = 'rh-audio';
const BGM_BASE_PATH = 'assets/audio/backgroundMusic';

// Add/remove filenames here to match the audio files in assets/audio/backgroundMusic/
const BGM_TRACKS = [
  'batchbug-better-day.mp3',
  'liqwyd-let-go.mp3',
  'roa-music-skywish.mp3',
  'tubebackr-get-away.mp3',
  'vtemo-massive.mp3'
];

class StudioAudio {
  constructor(bgmTracks = BGM_TRACKS, beatDetectorLib = null) {
    this.ctx = null;
    this.masterGain = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.previewGain = null;
    this.vizGain = null;
    this.vizBoostGain = 1.6;
    this.analyser = null;

    this.muted = this.loadMuted();

    // BGM playlist state
    this.bgmTracks = [];
    this.currentBgmIndex = -1;
    this.bgmSource = null;
    this.bgmBufferCache = new Map();
    this.bgmRunning = false;
    this.bgmWanted = true;
    this.bgmPlaySeq = 0;

    // Song preview WebAudio BufferSource
    this.bufferCache = new Map();
    this.previewSource = null;
    this.previewSongId = null;
    this.previewSeq = 0;
    this.previewOffset = 0;
    this.previewStartedAt = 0;
    this.previewActive = false;

    // Beat detection state
    this.beatLib = beatDetectorLib;
    this.beatListeners = new Set();
    this.beatAnalyzerInstance = null;
    this.spectrumBuffer = null;
    this.beatAvg = 0;
    this.beatLevel = 0;
    this.beatPulse = 0;
    this.beatCount = 0;
    this.lastBeatTime = 0;
    this.lastBeatUpdateTime = 0;

    this.setBgmTracks(bgmTracks);
  }

  normalizeBgmUrl(entry) {
    if (!entry) return null;
    if (
      entry.startsWith('./') ||
      entry.startsWith('../') ||
      entry.startsWith('/') ||
      entry.startsWith('http://') ||
      entry.startsWith('https://') ||
      entry.startsWith('app://') ||
      entry.startsWith('file://')
    ) {
      return entry;
    }
    const clean = entry.replace(/^\/+/, '');
    return clean.startsWith('assets/audio/backgroundMusic/')
      ? clean
      : `${BGM_BASE_PATH}/${clean}`;
  }

  setBgmTracks(tracks = []) {
    this.bgmTracks = Array.from(
      new Set(
        (Array.isArray(tracks) ? tracks : [])
          .map((t) => this.normalizeBgmUrl(t))
          .filter(Boolean)
      )
    );
  }

  pickNextBgmIndex() {
    const len = this.bgmTracks.length;
    if (len === 0) return -1;
    if (len === 1) return 0;

    let nextIdx = Math.floor(Math.random() * len);
    if (nextIdx === this.currentBgmIndex) {
      nextIdx = (nextIdx + 1 + Math.floor(Math.random() * (len - 1))) % len;
    }
    return nextIdx;
  }

  loadMuted() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_AUDIO) || '{}').muted === true;
    } catch {
      return false;
    }
  }

  saveMuted() {
    try {
      localStorage.setItem(STORAGE_AUDIO, JSON.stringify({ muted: this.muted }));
    } catch { }
  }

  isMuted() {
    return this.muted;
  }

  ensureContext() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.85;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.75;

      this.vizGain = this.ctx.createGain();
      this.vizGain.gain.value = this.muted ? 0 : this.vizBoostGain;

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0;

      this.previewGain = this.ctx.createGain();
      this.previewGain.gain.value = 0;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.9;

      // Audio to speakers
      this.bgmGain.connect(this.analyser);
      this.previewGain.connect(this.analyser);
      this.analyser.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Amplified music-only tap for logarithmic audioMotion-analyzer visualizers
      this.bgmGain.connect(this.vizGain);
      this.previewGain.connect(this.vizGain);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => { });
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.saveMuted();
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.85, now, 0.04);
    }
    if (this.ctx && this.vizGain) {
      const now = this.ctx.currentTime;
      this.vizGain.gain.cancelScheduledValues(now);
      this.vizGain.gain.setTargetAtTime(this.muted ? 0 : this.vizBoostGain, now, 0.04);
    }
    return this.muted;
  }

  setVisualizerGain(gain) {
    const safe = Number.isFinite(Number(gain)) ? Math.max(0.1, Math.min(8, Number(gain))) : 1.6;
    this.vizBoostGain = safe;
    if (this.ctx && this.vizGain && !this.muted) {
      const now = this.ctx.currentTime;
      this.vizGain.gain.cancelScheduledValues(now);
      this.vizGain.gain.setTargetAtTime(safe, now, 0.05);
    }
  }

  getVisualizerSource() {
    const ctx = this.ensureContext();
    if (!ctx || !this.vizGain) return null;
    return { audioCtx: ctx, source: this.vizGain };
  }

  toggleMute() {
    this.ensureContext();
    return this.setMuted(!this.muted);
  }

  // Unlock audio on first user gesture and start menu music automatically
  unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (this.bgmWanted && !this.bgmRunning) {
      this.startMenuBgm();
    }
  }

  // ---------- Random BGM Playlist (assets/audio/backgroundMusic/) ----------
  async loadBgmBuffer(url) {
    if (this.bgmBufferCache.has(url)) return this.bgmBufferCache.get(url);
    const ctx = this.ensureContext();
    if (!ctx) return null;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const arrayBuf = await res.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arrayBuf);
    this.bgmBufferCache.set(url, audioBuf);
    return audioBuf;
  }

  stopBgmSource(immediate = false) {
    const node = this.bgmSource;
    this.bgmSource = null;
    if (!node) return;
    node.onended = null;
    if (immediate || !this.ctx) {
      try { node.stop(); } catch { }
      try { node.disconnect(); } catch { }
    } else {
      const now = this.ctx.currentTime;
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setTargetAtTime(0.0001, now, 0.08);
      setTimeout(() => {
        try { node.stop(); } catch { }
        try { node.disconnect(); } catch { }
      }, 240);
    }
  }

  async playRandomBgmTrack(seq = ++this.bgmPlaySeq) {
    if (!this.bgmWanted || this.bgmTracks.length === 0) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const idx = this.pickNextBgmIndex();
    if (idx < 0) return;
    this.currentBgmIndex = idx;
    const url = this.bgmTracks[idx];

    try {
      const buffer = await this.loadBgmBuffer(url);
      if (seq !== this.bgmPlaySeq || !this.bgmWanted || !buffer) return;

      this.stopBgmSource(true);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = this.bgmTracks.length === 1;
      source.connect(this.bgmGain);

      source.onended = () => {
        if (source.loop) return;
        if (seq === this.bgmPlaySeq && this.bgmWanted && this.bgmRunning && !this.previewActive) {
          this.playRandomBgmTrack(this.bgmPlaySeq);
        }
      };

      const now = ctx.currentTime;
      if (!this.previewActive) {
        this.bgmGain.gain.cancelScheduledValues(now);
        this.bgmGain.gain.setValueAtTime(0.001, now);
        this.bgmGain.gain.setTargetAtTime(0.42, now, 0.25);
      }

      source.start(now);
      this.bgmSource = source;
      this.bgmRunning = true;
    } catch (err) {
      if (seq === this.bgmPlaySeq && this.bgmWanted) {
        console.warn('No se pudo cargar pista de BGM:', url, err.message);
        this.bgmTracks.splice(idx, 1);
        if (this.bgmTracks.length > 0) {
          this.playRandomBgmTrack(seq);
        } else {
          this.bgmRunning = false;
        }
      }
    }
  }

  startMenuBgm() {
    this.bgmWanted = true;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    if (!this.previewActive) {
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setTargetAtTime(0.42, now, 0.25);
    }

    if (this.bgmRunning && this.bgmSource) return;
    this.bgmRunning = true;
    this.playRandomBgmTrack(++this.bgmPlaySeq);
  }

  fadeBgmTo(level, tc = 0.2) {
    if (!this.ctx || !this.bgmGain) return;
    const now = this.ctx.currentTime;
    this.bgmGain.gain.cancelScheduledValues(now);
    this.bgmGain.gain.setTargetAtTime(level, now, tc);
  }

  stopMenuBgm(immediate = false) {
    this.bgmWanted = false;
    this.bgmPlaySeq++;
    this.bgmRunning = false;
    this.stopBgmSource(immediate);

    if (this.ctx && this.bgmGain) {
      const now = this.ctx.currentTime;
      this.bgmGain.gain.cancelScheduledValues(now);
      if (immediate) this.bgmGain.gain.setValueAtTime(0, now);
      else this.bgmGain.gain.setTargetAtTime(0, now, 0.08);
    }
  }

  // ---------- Live Song Preview Streamer (sample-accurate chorus seek via WebAudio) ----------
  async loadSongBuffer(songId, srcUrl) {
    if (this.bufferCache.has(songId)) return this.bufferCache.get(songId);
    const ctx = this.ensureContext();
    if (!ctx) return null;
    const res = await fetch(srcUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const arrayBuf = await res.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arrayBuf);
    this.bufferCache.set(songId, audioBuf);
    return audioBuf;
  }

  getPreviewPosition() {
    if (!this.previewActive || !this.ctx) return null;
    return this.previewOffset + Math.max(0, this.ctx.currentTime - this.previewStartedAt);
  }

  async playSongPreview(song) {
    if (!song?.audio) {
      this.stopSongPreview({ restoreBgm: true });
      return;
    }
    if (this.previewActive && this.previewSongId === song.id && this.previewSource) {
      return;
    }

    const seq = ++this.previewSeq;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const srcUrl = `songs/${song.id}/${song.audio}`;
    const startSec = Number.isFinite(Number(song.previewStart)) ? Number(song.previewStart) : 25;
    const durSec = Number.isFinite(Number(song.previewDuration)) ? Number(song.previewDuration) : 24;

    // Duck Menu BGM & stop any prior preview source cleanly
    this.fadeBgmTo(0, 0.18);
    this.stopPreviewNode(true);
    this.previewSongId = song.id;
    this.previewActive = true;

    try {
      const buffer = await this.loadSongBuffer(song.id, srcUrl);
      if (seq !== this.previewSeq || !this.previewActive || !buffer) return;

      const safeStart = Math.min(startSec, Math.max(0, buffer.duration - 6));
      const safeEnd = Math.min(buffer.duration - 0.1, safeStart + Math.max(6, durSec));

      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.loop = true;
      node.loopStart = safeStart;
      node.loopEnd = safeEnd;
      node.connect(this.previewGain);

      const now = ctx.currentTime;
      this.previewGain.gain.cancelScheduledValues(now);
      this.previewGain.gain.setValueAtTime(0.001, now);
      this.previewGain.gain.linearRampToValueAtTime(0.68, now + 0.45);

      node.start(now, safeStart);
      this.previewSource = node;
      this.previewOffset = safeStart;
      this.previewStartedAt = now;
    } catch (err) {
      if (seq === this.previewSeq) {
        console.warn('No se pudo reproducir vista previa:', err.message);
        this.stopSongPreview({ restoreBgm: true });
      }
    }
  }

  stopPreviewNode(immediate = false) {
    const node = this.previewSource;
    this.previewSource = null;
    if (!node) return;
    if (immediate || !this.ctx) {
      try { node.stop(); } catch { }
      try { node.disconnect(); } catch { }
    } else {
      const now = this.ctx.currentTime;
      this.previewGain.gain.cancelScheduledValues(now);
      this.previewGain.gain.setTargetAtTime(0.0001, now, 0.06);
      setTimeout(() => {
        try { node.stop(); } catch { }
        try { node.disconnect(); } catch { }
      }, 220);
    }
  }

  stopSongPreview({ restoreBgm = false, immediate = false } = {}) {
    this.previewSeq++;
    this.previewActive = false;
    this.previewSongId = null;
    this.stopPreviewNode(immediate);

    if (restoreBgm && this.bgmWanted) {
      if (!this.bgmRunning || !this.bgmSource) this.startMenuBgm();
      else this.fadeBgmTo(0.42, 0.28);
    }
  }

  // Stop ALL menu audio cleanly before entering active gameplay
  suspendForGameplay() {
    this.stopSongPreview({ restoreBgm: false, immediate: true });
    this.fadeBgmTo(0, 0.06);
  }

  resumeAfterGameplay(screenName, currentSong) {
    this.bgmWanted = true;
    if (screenName === 'songs' && currentSong) {
      this.playSongPreview(currentSong);
    } else {
      this.startMenuBgm();
    }
  }

  // Live FFT spectrum array (0..255) for audio-reactive UI visualizers
  getSpectrum(outArray) {
    if (!this.analyser || this.muted || (!this.bgmRunning && !this.previewActive)) {
      outArray.fill(0);
      return false;
    }
    this.analyser.getByteFrequencyData(outArray);
    return true;
  }

  // ---------- Crisp Studio UI Sound Effects ----------
  playSfx(kind = 'tick') {
    try {
      const ctx = this.ensureContext();
      if (!ctx || this.muted) return;
      const now = ctx.currentTime;

      if (kind === 'tick' || kind === 'blip') {
        // Precision mechanical wheel tick
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1180, now);
        osc.frequency.exponentialRampToValueAtTime(640, now + 0.028);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.032);
        osc.connect(gain).connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.036);
      } else if (kind === 'switch') {
        // Tactile hardware toggle click
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(920, now + 0.04);
        gain.gain.setValueAtTime(0.075, now);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.048);
        osc.connect(gain).connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.052);
      } else if (kind === 'confirm') {
        // Sleek layered studio chord chime (C5 + G5 + D6)
        const freqs = [523.25, 783.99, 1174.66];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const lp = ctx.createBiquadFilter();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(3200, now);
          const t0 = now + idx * 0.028;
          osc.frequency.setValueAtTime(f, t0);
          gain.gain.setValueAtTime(0.001, t0);
          gain.gain.linearRampToValueAtTime(0.09, t0 + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.22);
          osc.connect(lp).connect(gain).connect(this.sfxGain);
          osc.start(t0);
          osc.stop(t0 + 0.24);
        });
      } else if (kind === 'back') {
        // Subtle descending muted sweep
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(480, now);
        osc.frequency.exponentialRampToValueAtTime(240, now + 0.08);
        gain.gain.setValueAtTime(0.075, now);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);
        osc.connect(gain).connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.09);
      } else if (kind === 'fanfare') {
        // Bright studio completion flourish
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          const t0 = now + idx * 0.055;
          osc.frequency.setValueAtTime(f, t0);
          gain.gain.setValueAtTime(0.001, t0);
          gain.gain.linearRampToValueAtTime(0.095, t0 + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.34);
          osc.connect(gain).connect(this.sfxGain);
          osc.start(t0);
          osc.stop(t0 + 0.36);
        });
      }
    } catch { }
  }

  setBeatDetector(lib) {
    this.beatLib = lib;
    this.beatAnalyzerInstance = null;
  }

  onBeat(callback) {
    if (typeof callback !== 'function') return () => { };
    this.beatListeners.add(callback);
    return () => this.beatListeners.delete(callback);
  }

  emitBeat(detail = {}) {
    const payload = {
      time: detail.time ?? performance.now(),
      count: ++this.beatCount,
      energy: detail.energy ?? 1,
      bpm: detail.bpm ?? null,
      source: detail.source ?? 'realtime',
    };
    this.beatPulse = 1;
    this.lastBeatTime = payload.time;
    for (const fn of this.beatListeners) {
      try {
        fn(payload);
      } catch { }
    }
  }

  async analyzeAudioBufferBeats(audioBuffer) {
    const lib = this.beatLib || globalThis.BeatBeatJs || globalThis.beatBeatJs;
    if (!lib || !audioBuffer) return null;

    if (typeof lib.analyze === 'function') {
      return await lib.analyze(audioBuffer);
    }
    if (typeof lib === 'function') {
      const instance = new lib(audioBuffer);
      if (typeof instance.analyze === 'function') return await instance.analyze();
      if (typeof instance.getBeats === 'function') return await instance.getBeats();
      return instance;
    }
    return null;
  }

  updateBeat(now = performance.now(), sensitivity = 1.2, dt = 1 / 60) {
    // Avoid double-stepping if called multiple times on the same animation frame
    if (now === this.lastBeatUpdateTime) {
      return this.getBeatState();
    }
    const delta = this.lastBeatUpdateTime ? Math.min(0.1, (now - this.lastBeatUpdateTime) / 1000) : dt;
    this.lastBeatUpdateTime = now;

    const lib = this.beatLib || globalThis.BeatBeatJs || globalThis.beatBeatJs;
    let handledByLib = false;

    if (lib && this.analyser && !this.muted && (this.bgmRunning || this.previewActive)) {
      try {
        if (!this.beatAnalyzerInstance && typeof lib === 'function') {
          this.beatAnalyzerInstance = new lib(this.ctx, this.analyser);
        }
        const target = this.beatAnalyzerInstance || lib;
        if (typeof target.update === 'function') {
          const res = target.update(now);
          handledByLib = true;
          if (res && (res.beat || res.isBeat || res.detected)) {
            this.emitBeat({
              time: now,
              energy: res.energy ?? res.intensity ?? 1,
              bpm: res.bpm ?? null,
              source: 'beat-beat-js',
            });
          }
        } else if (typeof target.detect === 'function') {
          const res = target.detect();
          handledByLib = true;
          if (res && (res.beat || res.isBeat || res.detected)) {
            this.emitBeat({
              time: now,
              energy: res.energy ?? res.intensity ?? 1,
              bpm: res.bpm ?? null,
              source: 'beat-beat-js',
            });
          }
        }
      } catch {
        handledByLib = false;
      }
    }

    if (!handledByLib) {
      if (!this.spectrumBuffer && this.analyser) {
        this.spectrumBuffer = new Uint8Array(this.analyser.frequencyBinCount);
      }
      const live = this.spectrumBuffer ? this.getSpectrum(this.spectrumBuffer) : false;

      if (live) {
        let low = 0;
        for (let i = 1; i <= 8; i++) low += this.spectrumBuffer[i];
        low /= 8 * 255;

        let all = 0;
        for (let i = 1; i < 256; i++) all += this.spectrumBuffer[i];
        all /= 255 * 255;

        this.beatLevel += (all - this.beatLevel) * 0.2;

        const isBeat =
          low * sensitivity > this.beatAvg * 1.18 + 0.04 &&
          low > 0.2 &&
          now - this.lastBeatTime > 180;

        this.beatAvg += (low - this.beatAvg) * 0.06;

        if (isBeat) {
          this.emitBeat({
            time: now,
            energy: Math.min(1, low * sensitivity),
            source: 'low-band',
          });
        }
      } else {
        this.beatLevel += (0 - this.beatLevel) * 0.1;
        this.beatAvg *= 0.95;
      }
    }

    this.beatPulse *= Math.exp(-delta * 5.5);
    return this.getBeatState();
  }

  getBeatState() {
    return {
      pulse: this.beatPulse,
      level: this.beatLevel,
      count: this.beatCount,
      lastBeatTime: this.lastBeatTime,
    };
  }
}

export const studioAudio = new StudioAudio(BGM_TRACKS, BeatBeatJs);