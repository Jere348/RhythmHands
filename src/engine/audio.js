// Studio Audio Engine for RhythmHands:
//   - Original procedural electronic-lounge Menu BGM ("Obsidian Pulse", 116 BPM, zero external assets)
//   - Refined tactile UI sound effects (scroll tick, hover, select, confirm, back, fanfare)
//   - Live Song Preview streamer with smooth crossfade + real-time AnalyserNode spectrum for Song Select

const STORAGE_AUDIO = 'rh-audio';

// Musical chord sequence (C minor 9 -> Ab major 7 -> F minor 9 -> G7sus4) in Hz
const CHORDS = [
  [130.81, 261.63, 311.13, 392.00, 466.16, 587.33], // Cm9
  [103.83, 207.65, 261.63, 311.13, 392.00, 523.25], // Abmaj7
  [87.31,  174.61, 261.63, 311.13, 415.30, 523.25], // Fm9
  [98.00,  196.00, 261.63, 293.66, 392.00, 466.16], // G7sus4
];
const ARP_PATTERN = [1, 2, 3, 5, 4, 3, 2, 4, 1, 3, 5, 4, 2, 3, 4, 5];

class StudioAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.previewGain = null;
    this.vizGain = null;
    this.vizBoostGain = 1.6;
    this.analyser = null;

    this.muted = this.loadMuted();
    this.bgmRunning = false;
    this.bgmWanted = true;
    this.bgmTimer = null;
    this.stepIdx = 0;
    this.nextStepTime = 0;

    // Song preview WebAudio BufferSource (sample-accurate seeking to previewStart on app:// and http://)
    this.bufferCache = new Map();
    this.previewSource = null;
    this.previewSongId = null;
    this.previewSeq = 0;
    this.previewOffset = 0;
    this.previewStartedAt = 0;
    this.previewActive = false;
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
    } catch {}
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
      this.ctx.resume().catch(() => {});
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

  // ---------- Procedural Menu BGM ("Obsidian Pulse", 116 BPM) ----------
  startMenuBgm() {
    this.bgmWanted = true;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    if (!this.previewActive) {
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setTargetAtTime(0.42, now, 0.25);
    }

    if (this.bgmRunning) return;
    this.bgmRunning = true;
    this.stepIdx = 0;
    this.nextStepTime = now + 0.08;

    const stepDur = 60 / 116 / 4; // 16th-note grid at 116 BPM (~0.129s)
    this.bgmTimer = setInterval(() => {
      if (!this.ctx || !this.bgmRunning) return;
      if (this.ctx.state !== 'running') return;
      while (this.nextStepTime < this.ctx.currentTime + 0.22) {
        this.scheduleBgmStep(this.stepIdx, this.nextStepTime, stepDur);
        this.nextStepTime += stepDur;
        this.stepIdx++;
      }
    }, 50);
  }

  fadeBgmTo(level, tc = 0.2) {
    if (!this.ctx || !this.bgmGain) return;
    const now = this.ctx.currentTime;
    this.bgmGain.gain.cancelScheduledValues(now);
    this.bgmGain.gain.setTargetAtTime(level, now, tc);
  }

  stopMenuBgm(immediate = false) {
    this.bgmWanted = false;
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.bgmRunning = false;
    if (this.ctx && this.bgmGain) {
      const now = this.ctx.currentTime;
      this.bgmGain.gain.cancelScheduledValues(now);
      if (immediate) this.bgmGain.gain.setValueAtTime(0, now);
      else this.bgmGain.gain.setTargetAtTime(0, now, 0.08);
    }
  }

  scheduleBgmStep(step, t, stepDur) {
    const ctx = this.ctx;
    const barStep = step % 16;
    const chord = CHORDS[Math.floor(step / 16) % CHORDS.length];

    // 1. Warm filtered chord pad on beat 1 of each bar
    if (barStep === 0) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(620, t);
      filter.frequency.linearRampToValueAtTime(1150, t + stepDur * 8);
      filter.frequency.linearRampToValueAtTime(520, t + stepDur * 16);

      const padGain = ctx.createGain();
      padGain.gain.setValueAtTime(0.001, t);
      padGain.gain.linearRampToValueAtTime(0.085, t + stepDur * 2.5);
      padGain.gain.setValueAtTime(0.075, t + stepDur * 12);
      padGain.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 16.4);
      filter.connect(padGain).connect(this.bgmGain);

      for (const freq of chord.slice(1, 5)) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        osc.connect(filter);
        osc.start(t);
        osc.stop(t + stepDur * 16.6);
      }
    }

    // 2. Deep pulsing sub-bass on 0, 6, 10
    if (barStep === 0 || barStep === 6 || barStep === 10) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(chord[0], t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.24, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 3.6);
      osc.connect(gain).connect(this.bgmGain);
      osc.start(t);
      osc.stop(t + stepDur * 3.8);
    }

    // 3. Soft studio kick on beats 1 and 3 (steps 0, 8) + ghost on 14
    if (barStep === 0 || barStep === 8 || barStep === 14) {
      const accent = barStep === 14 ? 0.10 : 0.20;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(115, t);
      osc.frequency.exponentialRampToValueAtTime(40, t + 0.09);
      gain.gain.setValueAtTime(accent, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(gain).connect(this.bgmGain);
      osc.start(t);
      osc.stop(t + 0.15);
    }

    // 4. Crisp off-beat metallic hi-hat pulse (gives presence in upper logarithmic bands)
    if (barStep % 2 === 1) {
      const accent = barStep % 4 === 2 ? 0.052 : 0.028;
      const osc = ctx.createOscillator();
      const hp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(5600 + (step % 4) * 580, t);
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(4200, t);
      gain.gain.setValueAtTime(accent, t);
      gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.045);
      osc.connect(hp).connect(gain).connect(this.bgmGain);
      osc.start(t);
      osc.stop(t + 0.05);
    }

    // 5. Delicate glassy pluck arpeggio on alternating 16ths (spans mid & upper-mid octaves)
    if (barStep % 2 === 0) {
      const noteFreq = chord[ARP_PATTERN[barStep]] * (barStep === 12 || barStep === 4 ? 2 : 1);
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(noteFreq, t);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(5200, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.068, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + stepDur * 2.4);
      osc.connect(lp).connect(gain).connect(this.bgmGain);
      osc.start(t);
      osc.stop(t + stepDur * 2.6);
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
      try { node.stop(); } catch {}
      try { node.disconnect(); } catch {}
    } else {
      const now = this.ctx.currentTime;
      this.previewGain.gain.cancelScheduledValues(now);
      this.previewGain.gain.setTargetAtTime(0.0001, now, 0.06);
      setTimeout(() => {
        try { node.stop(); } catch {}
        try { node.disconnect(); } catch {}
      }, 220);
    }
  }

  stopSongPreview({ restoreBgm = false, immediate = false } = {}) {
    this.previewSeq++;
    this.previewActive = false;
    this.previewSongId = null;
    this.stopPreviewNode(immediate);

    if (restoreBgm && this.bgmWanted) {
      if (!this.bgmRunning) this.startMenuBgm();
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
    } catch {}
  }
}

export const studioAudio = new StudioAudio();
