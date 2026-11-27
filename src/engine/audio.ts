import { createRealtimeBpmAnalyzer, type BpmAnalyzer } from 'realtime-bpm-analyzer';

const STORAGE_AUDIO = 'rh-audio';
const DEFAULT_MASTER_GAIN = 0.85;
const DEFAULT_MUSIC_VOLUME = 1;
const DEFAULT_SFX_VOLUME = 0.9;
const MAX_CACHED_BUFFERS = 8;

//?========================================================================================================================================
//? TYPES
//?========================================================================================================================================

interface SfxNote {
    f: number;
    to?: number;
    dur: number;
    peak: number;
    delay: number;
}

interface SfxSpec {
    type: OscillatorType;
    lowpass?: number;
    notes: SfxNote[];
}

export type SfxName = keyof typeof SFX_CONFIG;

export type BeatSource = 'library' | 'fallback';
export type BpmStatus = BpmAnalyzer['state']['status'];

export interface BeatDetail {
    time?: number;
    energy?: number;
    bpm?: number | null;
    source?: BeatSource;
}

export interface BeatPayload {
    time: number;
    count: number;
    energy: number;
    bpm: number | null;
    source: BeatSource;
}

export type BeatListener = (beat: BeatPayload) => void;

export interface BeatState {
    pulse: number;
    bpm: number | null;
    lockedBpm: number | null;
    status: BpmStatus;
    count: number;
    lastBeatTime: number;
    libraryKicks: number;
    fallbackBeats: number;
}

export interface MusicPlayOptions {
    buffer: AudioBuffer;
    startAt?: number;
    offset?: number;
    loop?: boolean | { start: number; end: number };
    level?: number;
    fadeIn?: number;
    onEnded?: () => void;
}

interface StoredAudioSettings {
    muted?: boolean;
    musicVolume?: number;
    sfxVolume?: number;
}

function clamp01(value: unknown, fallback: number): number {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(0, Math.min(1, num));
}

interface MusicEntry {
    source: AudioBufferSourceNode;
    gain: GainNode;
}

//?========================================================================================================================================
//? CONSTANTS
//?========================================================================================================================================

const SFX_CONFIG = {
    tick: { type: 'sine', notes: [{ f: 1180, to: 640, dur: 0.032, peak: 0.08, delay: 0 }] },
    blip: { type: 'sine', notes: [{ f: 1180, to: 640, dur: 0.032, peak: 0.08, delay: 0 }] },
    switch: { type: 'triangle', notes: [{ f: 520, to: 920, dur: 0.048, peak: 0.075, delay: 0 }] },
    back: { type: 'sine', notes: [{ f: 480, to: 240, dur: 0.085, peak: 0.075, delay: 0 }] },
    click: { type: 'sine', notes: [{ f: 880, dur: 0.05, peak: 0.15, delay: 0 }] },
    clickAccent: { type: 'sine', notes: [{ f: 1320, dur: 0.05, peak: 0.15, delay: 0 }] },
    confirm: {
        type: 'triangle',
        lowpass: 3200,
        notes: [
            { f: 523.25, dur: 0.22, peak: 0.09, delay: 0 },
            { f: 783.99, dur: 0.22, peak: 0.09, delay: 0.028 },
            { f: 1174.66, dur: 0.22, peak: 0.09, delay: 0.056 },
        ],
    },
    fanfare: {
        type: 'triangle',
        notes: [
            { f: 523.25, dur: 0.34, peak: 0.095, delay: 0 },
            { f: 659.25, dur: 0.34, peak: 0.095, delay: 0.055 },
            { f: 783.99, dur: 0.34, peak: 0.095, delay: 0.11 },
            { f: 1046.5, dur: 0.34, peak: 0.095, delay: 0.165 },
            { f: 1318.5, dur: 0.34, peak: 0.095, delay: 0.22 },
        ],
    },
} satisfies Record<string, SfxSpec>;

//?========================================================================================================================================
//? TRACKS
//?========================================================================================================================================

class MusicTrack {
    private readonly engine: AudioEngine;
    private current: MusicEntry | null = null;
    private startedAt: number | null = null;

    constructor(engine: AudioEngine) {
        this.engine = engine;
    }

    get isPlaying(): boolean {
        return this.current !== null;
    }

    /**
     * AudioContext time at which buffer position `offset` was scheduled to start
     * (the t0 actually passed to source.start). Use this as the origin of any chart clock
     * instead of the `startAt` you asked for: play() clamps it to ctx.currentTime.
     */
    get startTime(): number | null {
        return this.current ? this.startedAt : null;
    }

    play(options: MusicPlayOptions): boolean {
        const ctx = this.engine.ensureContext();
        const bus = this.engine.musicGain;
        if (!ctx || !bus) return false;

        this.stop({ fade: 0.05 });

        const { buffer, startAt, offset = 0, loop = false, level = 1, fadeIn = 0, onEnded } = options;
        const t0 = Math.max(startAt ?? 0, ctx.currentTime);
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();

        source.buffer = buffer;
        if (loop) {
            source.loop = true;
            if (typeof loop === 'object') {
                source.loopStart = loop.start;
                source.loopEnd = loop.end;
            }
        }

        if (fadeIn > 0) {
            gain.gain.setValueAtTime(0.001, t0);
            gain.gain.linearRampToValueAtTime(level, t0 + fadeIn);
        } else {
            gain.gain.setValueAtTime(level, t0);
        }

        source.connect(gain).connect(bus);

        const entry: MusicEntry = { source, gain };
        source.onended = () => {
            if (this.current === entry) this.current = null;
            try { source.disconnect(); } catch { }
            try { gain.disconnect(); } catch { }
            onEnded?.();
        };

        source.start(t0, offset);
        this.current = entry;
        this.startedAt = t0;
        this.engine.resetBeatTracking();
        return true;
    }

    stop({ fade = 0 }: { fade?: number } = {}): void {
        const entry = this.current;
        if (!entry) return;
        this.current = null;

        const { source, gain } = entry;
        const ctx = this.engine.ctx;
        const release = () => {
            try { source.disconnect(); } catch { }
            try { gain.disconnect(); } catch { }
        };
        source.onended = release;

        if (!ctx || fade <= 0) {
            try { source.stop(); } catch { }
            release();
        } else {
            const now = ctx.currentTime;
            gain.gain.cancelScheduledValues(now);
            gain.gain.setTargetAtTime(0.0001, now, fade / 3);
            try { source.stop(now + fade); } catch { }
        }

        this.engine.resetBeatTracking();
    }

    fadeTo(level: number, timeConstant = 0.2): void {
        const entry = this.current;
        if (entry) this.engine.setGainTarget(entry.gain, level, timeConstant);
    }
}

class SfxTrack {
    private readonly engine: AudioEngine;

    constructor(engine: AudioEngine) {
        this.engine = engine;
    }

    play(kind: SfxName = 'tick', at?: number): void {
        const spec: SfxSpec | undefined = SFX_CONFIG[kind];
        if (!spec) return;

        try {
            const ctx = this.engine.ensureContext();
            const bus = this.engine.sfxGain;
            if (!ctx || !bus || this.engine.muted || this.engine.sfxVolume <= 0) return;
            const start = Math.max(at ?? 0, ctx.currentTime);

            for (const note of spec.notes) {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                const t0 = start + note.delay;

                osc.type = spec.type;
                osc.frequency.setValueAtTime(note.f, t0);
                if (note.to) {
                    osc.frequency.exponentialRampToValueAtTime(note.to, t0 + note.dur * 0.85);
                }

                gain.gain.setValueAtTime(0.001, t0);
                gain.gain.linearRampToValueAtTime(note.peak, t0 + 0.01);
                gain.gain.exponentialRampToValueAtTime(0.0008, t0 + note.dur);

                if (spec.lowpass) {
                    const lp = ctx.createBiquadFilter();
                    lp.type = 'lowpass';
                    lp.frequency.setValueAtTime(spec.lowpass, t0);
                    osc.connect(lp).connect(gain).connect(bus);
                } else {
                    osc.connect(gain).connect(bus);
                }

                osc.start(t0);
                osc.stop(t0 + note.dur + 0.02);
            }
        } catch { }
    }
}

//?========================================================================================================================================
//? ENGINE
//?========================================================================================================================================

class AudioEngine {
    ctx: AudioContext | null = null;
    masterGain: GainNode | null = null;
    musicGain: GainNode | null = null;
    sfxGain: GainNode | null = null;
    vizGain: GainNode | null = null;
    analyser: AnalyserNode | null = null;

    readonly music: MusicTrack = new MusicTrack(this);
    readonly sfx: SfxTrack = new SfxTrack(this);

    vizBoostGain = 1.6;
    /** Extra manual delay (seconds) between the audio clock and what the player actually hears. */
    private syncOffset = 0;
    muted: boolean;
    musicVolume: number;
    sfxVolume: number;

    private buffers = new Map<string, AudioBuffer>();
    private pendingBuffers = new Map<string, Promise<AudioBuffer>>();

    bpmAnalyzer: BpmAnalyzer | null = null;
    bpmAnalyzerInitPromise: Promise<BpmAnalyzer | null> | null = null;
    bpm: number | null = null;
    lockedBpm: number | null = null;
    bpmStatus: BpmStatus = 'listening';

    beatAnalyser: AnalyserNode | null = null;
    beatData: Float32Array<ArrayBuffer> | null = null;
    beatThreshold = 0.5;
    beatAvg: number | null = null;
    beatDev = 0;
    lastKickTime = 0;
    libraryKicks = 0;
    fallbackBeats = 0;
    beatListeners = new Set<BeatListener>();
    beatPulse = 0;
    beatCount = 0;
    lastBeatTime = 0;
    lastBeatUpdateTime = 0;

    constructor() {
        const saved = this.loadSettings();
        this.muted = saved.muted;
        this.musicVolume = saved.musicVolume;
        this.sfxVolume = saved.sfxVolume;
    }

    destroy(): void {
        this.music.stop();
        this.buffers.clear();
        this.pendingBuffers.clear();

        try { this.bpmAnalyzer?.stop(); } catch { }
        this.bpmAnalyzer = null;
        this.beatListeners.clear();

        const ctx = this.ctx;
        this.ctx = null;
        ctx?.close().catch(() => { });
    }

    private loadSettings(): { muted: boolean; musicVolume: number; sfxVolume: number } {
        try {
            const raw = JSON.parse(localStorage.getItem(STORAGE_AUDIO) || '{}') as StoredAudioSettings;
            return {
                muted: raw.muted === true,
                musicVolume: clamp01(raw.musicVolume, DEFAULT_MUSIC_VOLUME),
                sfxVolume: clamp01(raw.sfxVolume, DEFAULT_SFX_VOLUME),
            };
        } catch {
            return {
                muted: false,
                musicVolume: DEFAULT_MUSIC_VOLUME,
                sfxVolume: DEFAULT_SFX_VOLUME,
            };
        }
    }

    private saveSettings(): void {
        try {
            const payload: StoredAudioSettings = {
                muted: this.muted,
                musicVolume: this.musicVolume,
                sfxVolume: this.sfxVolume,
            };
            localStorage.setItem(STORAGE_AUDIO, JSON.stringify(payload));
        } catch { }
    }

    get currentTime(): number {
        return this.ctx?.currentTime ?? 0;
    }

    /** Manual audio-delay calibration in ms. Positive = sound reaches the player later than the clock says. */
    setSyncOffsetMs(ms: number): void {
        const n = Number(ms);
        this.syncOffset = Number.isFinite(n) ? n / 1000 : 0;
    }

    /** What the browser reports for the output path (seconds). Often 0 on Linux or Bluetooth, hence the manual offset. */
    getReportedOutputLatency(): number {
        const ctx = this.ctx;
        if (!ctx) return 0;
        const out = (ctx as AudioContext & { outputLatency?: number }).outputLatency;
        return (ctx.baseLatency || 0) + (Number.isFinite(out) ? out! : 0);
    }

    /**
     * Position (in AudioContext-time) of the sample the player is hearing *right now*,
     * i.e. ctx.currentTime minus the output latency, minus the manual offset.
     *
     * ctx.currentTime is the time the graph is being *rendered*; the sound only leaves the
     * speakers outputLatency later. getOutputTimestamp() maps the device's real output position
     * onto performance.now(), which also removes the coarse stepping of currentTime
     * (it advances in whole audio-buffer chunks, not smoothly per frame).
     */
    getPlaybackTime(): number {
        const ctx = this.ctx;
        if (!ctx) return 0;

        let t: number | null = null;
        try {
            const ts = ctx.getOutputTimestamp();
            if (ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.performanceTime > 0) {
                const est = Math.min(
                    ctx.currentTime,
                    ts.contextTime + (performance.now() - ts.performanceTime) / 1000,
                );
                if (est > ctx.currentTime - 1) t = est; // sanity: reject stale/garbage timestamps
            }
        } catch { }

        if (t === null) t = ctx.currentTime - this.getReportedOutputLatency();
        return t - this.syncOffset;
    }

    /** For logging: how far "heard time" currently lags the render clock, in ms. */
    getSyncDebug(): { baseMs: number; outputMs: number; heardLagMs: number; manualMs: number } {
        const ctx = this.ctx;
        const out = ctx ? (ctx as AudioContext & { outputLatency?: number }).outputLatency : 0;
        return {
            baseMs: Math.round((ctx?.baseLatency || 0) * 1000),
            outputMs: Math.round((Number.isFinite(out) ? out! : 0) * 1000),
            heardLagMs: ctx ? Math.round((ctx.currentTime - (this.getPlaybackTime() + this.syncOffset)) * 1000) : 0,
            manualMs: Math.round(this.syncOffset * 1000),
        };
    }

    isMuted(): boolean {
        return this.muted;
    }

    getMusicVolume(): number {
        return this.musicVolume;
    }

    getSfxVolume(): number {
        return this.sfxVolume;
    }

    setMusicVolume(volume: number): number {
        this.musicVolume = clamp01(volume, DEFAULT_MUSIC_VOLUME);
        this.saveSettings();
        this.setGainTarget(this.musicGain, this.musicVolume, 0.04);
        return this.musicVolume;
    }

    setSfxVolume(volume: number): number {
        this.sfxVolume = clamp01(volume, DEFAULT_SFX_VOLUME);
        this.saveSettings();
        this.setGainTarget(this.sfxGain, this.sfxVolume, 0.04);
        return this.sfxVolume;
    }

    ensureContext(): AudioContext | null {
        if (!this.ctx) {
            const AudioCtx =
                window.AudioContext ||
                (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!AudioCtx) return null;

            this.ctx = new AudioCtx();

            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.value = this.muted ? 0 : DEFAULT_MASTER_GAIN;

            this.musicGain = this.ctx.createGain();
            this.musicGain.gain.value = this.musicVolume;

            this.sfxGain = this.ctx.createGain();
            this.sfxGain.gain.value = this.sfxVolume;

            this.analyser = this.ctx.createAnalyser();
            this.analyser.fftSize = 2048;
            this.analyser.smoothingTimeConstant = 0.75;

            this.vizGain = this.ctx.createGain();
            this.vizGain.gain.value = this.muted ? 0 : this.vizBoostGain;

            this.beatAnalyser = this.ctx.createAnalyser();
            this.beatAnalyser.fftSize = 1024;
            this.beatAnalyser.smoothingTimeConstant = 0;
            this.beatData = new Float32Array(this.beatAnalyser.frequencyBinCount);

            this.musicGain.connect(this.analyser);
            this.musicGain.connect(this.beatAnalyser);
            this.musicGain.connect(this.vizGain);
            this.musicGain.connect(this.masterGain);

            this.sfxGain.connect(this.masterGain);
            this.masterGain.connect(this.ctx.destination);

            void this.initBpmAnalyzer(this.ctx);
        }

        if (this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => { });
        }
        return this.ctx;
    }

    unlock(): void {
        this.ensureContext();
    }

    async loadBuffer(url: string): Promise<AudioBuffer> {
        const cached = this.buffers.get(url);
        if (cached) {
            this.buffers.delete(url);
            this.buffers.set(url, cached);
            return cached;
        }

        const ctx = this.ensureContext();
        if (!ctx) throw new Error('AudioContext unavailable');

        let job = this.pendingBuffers.get(url);
        if (!job) {
            job = (async () => {
                const res = await fetch(url);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
                this.buffers.set(url, buffer);
                while (this.buffers.size > MAX_CACHED_BUFFERS) {
                    const oldest = this.buffers.keys().next().value;
                    if (oldest === undefined) break;
                    this.buffers.delete(oldest);
                }
                return buffer;
            })().finally(() => {
                this.pendingBuffers.delete(url);
            });
            this.pendingBuffers.set(url, job);
        }
        return job;
    }

    async initBpmAnalyzer(ctx: AudioContext): Promise<BpmAnalyzer | null> {
        if (this.bpmAnalyzer) return this.bpmAnalyzer;
        if (this.bpmAnalyzerInitPromise) return this.bpmAnalyzerInitPromise;

        this.bpmAnalyzerInitPromise = (async () => {
            try {
                const analyzer = await createRealtimeBpmAnalyzer(ctx);
                const { musicGain } = this;
                if (this.ctx !== ctx || !musicGain) {
                    analyzer.stop();
                    return null;
                }

                musicGain.connect(analyzer.input);

                analyzer.on('reading', (reading) => {
                    if (typeof reading?.bpm === 'number') this.bpm = reading.bpm;
                });

                analyzer.on('statechange', ({ to }) => {
                    this.bpmStatus = to.status;
                    if (to.status === 'locked' && typeof to.reading?.bpm === 'number') {
                        this.bpm = this.lockedBpm = to.reading.bpm;
                    }
                });

                analyzer.on('kick', (kick) => {
                    if (!this.hasMusic()) return;
                    const now = performance.now();
                    this.lastKickTime = now;
                    this.libraryKicks++;
                    this.emitBeat({
                        time: now,
                        energy: Math.min(1, Math.max(0.2, Number(kick?.strength) || 1)),
                        source: 'library',
                    });
                });

                this.bpmAnalyzer = analyzer;
                return analyzer;
            } catch (err) {
                console.warn('Could not initialize realtime-bpm-analyzer:', err);
                return null;
            } finally {
                this.bpmAnalyzerInitPromise = null;
            }
        })();

        return this.bpmAnalyzerInitPromise;
    }

    private hasMusic(): boolean {
        return !this.muted && this.musicVolume > 0 && this.music.isPlaying;
    }

    resetBeatTracking(): void {
        this.bpm = null;
        this.lockedBpm = null;
        this.beatAvg = null;
        this.beatDev = 0;
        if (this.bpmAnalyzer && this.bpmStatus !== 'stopped') {
            try { this.bpmAnalyzer.reset(); } catch { }
        }
    }

    setGainTarget(gainNode: GainNode | null, value: number, tc = 0.04): void {
        if (!this.ctx || !gainNode) return;
        const now = this.ctx.currentTime;
        gainNode.gain.cancelScheduledValues(now);
        gainNode.gain.setTargetAtTime(value, now, tc);
    }

    setMuted(muted: boolean): boolean {
        this.muted = Boolean(muted);
        this.saveSettings();
        this.setGainTarget(this.masterGain, this.muted ? 0 : DEFAULT_MASTER_GAIN, 0.04);
        this.setGainTarget(this.vizGain, this.muted ? 0 : this.vizBoostGain, 0.04);
        return this.muted;
    }

    toggleMute(): boolean {
        this.ensureContext();
        return this.setMuted(!this.muted);
    }

    setVisualizerGain(gain: number | string): void {
        const parsed = Number(gain);
        this.vizBoostGain = Number.isFinite(parsed) ? Math.max(0.1, Math.min(8, parsed)) : 1.6;
        if (!this.muted) {
            this.setGainTarget(this.vizGain, this.vizBoostGain, 0.05);
        }
    }

    getVisualizerSource(): { audioCtx: AudioContext; source: GainNode } | null {
        const ctx = this.ensureContext();
        if (!ctx || !this.vizGain) return null;
        return { audioCtx: ctx, source: this.vizGain };
    }

    playSfx(kind: SfxName = 'tick'): void {
        this.sfx.play(kind);
    }

    getSpectrum(outArray: Uint8Array<ArrayBuffer>): boolean {
        if (!this.analyser || !this.hasMusic()) {
            outArray.fill(0);
            return false;
        }
        this.analyser.getByteFrequencyData(outArray);
        return true;
    }

    onBeat(callback: BeatListener): () => void {
        if (typeof callback !== 'function') return () => { };
        this.beatListeners.add(callback);
        return () => {
            this.beatListeners.delete(callback);
        };
    }

    emitBeat(detail: BeatDetail = {}): void {
        const payload: BeatPayload = {
            time: detail.time ?? performance.now(),
            count: ++this.beatCount,
            energy: detail.energy ?? 1,
            bpm: detail.bpm ?? this.bpm,
            source: detail.source ?? 'fallback',
        };
        this.beatPulse = Math.max(this.beatPulse, Math.min(1, payload.energy));
        this.lastBeatTime = payload.time;

        for (const fn of this.beatListeners) {
            try { fn(payload); } catch { }
        }
    }

    detectBeat(now: number, dt: number): void {
        const ctx = this.ctx;
        const analyser = this.beatAnalyser;
        const data = this.beatData;
        if (!ctx || !analyser || !data || !this.hasMusic()) {
            this.beatAvg = null;
            return;
        }

        analyser.getFloatFrequencyData(data);
        const binHz = ctx.sampleRate / analyser.fftSize;
        const lo = Math.max(1, Math.round(40 / binHz));
        const hi = Math.max(lo + 1, Math.round(150 / binHz));

        let sum = 0;
        for (let i = lo; i <= hi; i++) sum += 10 ** (data[i]! / 20);
        const energy = sum / (hi - lo + 1);

        if (this.beatAvg === null) {
            this.beatAvg = energy;
            return;
        }

        const avg = this.beatAvg;
        const gap = this.bpm ? Math.min(350, Math.max(180, 30000 / this.bpm)) : 250;
        const audible = energy > 0.001 && avg > 0.0005;

        const libraryQuiet = now - this.lastKickTime > 1500;

        if (
            libraryQuiet &&
            audible &&
            energy > avg * this.beatThreshold &&
            energy > avg + 1.5 * this.beatDev &&
            now - this.lastBeatTime > gap
        ) {
            this.fallbackBeats++;
            this.emitBeat({ time: now, energy: 0.4 + (energy / avg - 1) * 0.5, source: 'fallback' });
        }

        const a = 1 - Math.exp(-dt / 0.8);
        this.beatAvg += (energy - avg) * a;
        this.beatDev += (Math.abs(energy - this.beatAvg) - this.beatDev) * a;
    }

    updateBeat(now: number = performance.now()): BeatState {
        if (now === this.lastBeatUpdateTime) return this.getBeatState();

        const dt = this.lastBeatUpdateTime
            ? Math.min(0.1, (now - this.lastBeatUpdateTime) / 1000)
            : 1 / 60;
        this.lastBeatUpdateTime = now;

        this.beatPulse *= Math.exp(-dt * 5.5);
        this.detectBeat(now, dt);
        return this.getBeatState();
    }

    getBeatState(): BeatState {
        return {
            pulse: this.beatPulse,
            bpm: this.bpm,
            lockedBpm: this.lockedBpm,
            status: this.bpmStatus,
            count: this.beatCount,
            lastBeatTime: this.lastBeatTime,
            libraryKicks: this.libraryKicks,
            fallbackBeats: this.fallbackBeats,
        };
    }
}

export type { AudioEngine, MusicTrack, SfxTrack };
export const audioEngine = new AudioEngine();