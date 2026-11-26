import { createRealtimeBpmAnalyzer, type BpmAnalyzer } from 'realtime-bpm-analyzer';

const STORAGE_AUDIO = 'rh-audio';
const BGM_BASE_PATH = 'assets/audio/backgroundMusic';
const DEFAULT_MASTER_GAIN = 0.85;
const DEFAULT_MUSIC_VOLUME = 1;
const DEFAULT_SFX_VOLUME = 0.9;
const BGM_ACTIVE_LEVEL = 0.42;
const PREVIEW_ACTIVE_LEVEL = 0.68;

const BGM_TRACKS: readonly string[] = [
    'batchbug-better-day.mp3',
    'liqwyd-let-go.mp3',
    'roa-music-skywish.mp3',
    'tubebackr-get-away.mp3',
    'vtemo-massive.mp3',
];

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

const SFX_CONFIG = {
    tick: { type: 'sine', notes: [{ f: 1180, to: 640, dur: 0.032, peak: 0.08, delay: 0 }] },
    blip: { type: 'sine', notes: [{ f: 1180, to: 640, dur: 0.032, peak: 0.08, delay: 0 }] },
    switch: { type: 'triangle', notes: [{ f: 520, to: 920, dur: 0.048, peak: 0.075, delay: 0 }] },
    back: { type: 'sine', notes: [{ f: 480, to: 240, dur: 0.085, peak: 0.075, delay: 0 }] },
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

export type SfxName = keyof typeof SFX_CONFIG;

export interface Song {
    id: string;
    audio?: string | null;
    previewStart?: number | string | null;
    previewDuration?: number | string | null;
}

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

function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

class AudioEngine {
    ctx: AudioContext | null = null;
    masterGain: GainNode | null = null;
    musicGain: GainNode | null = null;
    bgmGain: GainNode | null = null;
    previewGain: GainNode | null = null;
    sfxGain: GainNode | null = null;
    vizGain: GainNode | null = null;
    analyser: AnalyserNode | null = null;

    vizBoostGain = 1.6;
    muted: boolean;
    musicVolume: number;
    sfxVolume: number;

    bgmTracks: string[] = [];
    failedBgmUrls = new Set<string>();
    currentBgmIndex = -1;
    bgmSource: AudioBufferSourceNode | null = null;
    bgmBufferCache = new Map<string, AudioBuffer>();
    bgmWanted = true;
    bgmPlaySeq = 0;

    bufferCache = new Map<string, AudioBuffer>();
    previewSource: AudioBufferSourceNode | null = null;
    previewSongId: string | null = null;
    previewSeq = 0;
    previewOffset = 0;
    previewStartedAt = 0;
    previewActive = false;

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

    constructor(bgmTracks: readonly string[] = BGM_TRACKS) {
        const saved = this.loadSettings();
        this.muted = saved.muted;
        this.musicVolume = saved.musicVolume;
        this.sfxVolume = saved.sfxVolume;
        this.setBgmTracks(bgmTracks);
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

    normalizeBgmUrl(entry: string | null | undefined): string | null {
        if (!entry) return null;
        if (/^(\.\/|\.\.\/|\/|https?:\/\/|app:\/\/|file:\/\/)/.test(entry)) {
            return entry;
        }
        const clean = entry.replace(/^\/+/, '');
        return clean.startsWith(`${BGM_BASE_PATH}/`) ? clean : `${BGM_BASE_PATH}/${clean}`;
    }

    setBgmTracks(tracks: readonly string[] = []): void {
        this.failedBgmUrls.clear();
        this.bgmTracks = Array.from(
            new Set(
                (Array.isArray(tracks) ? tracks : [])
                    .map((t) => this.normalizeBgmUrl(t))
                    .filter((url): url is string => Boolean(url))
            )
        );
    }

    getAvailableBgmTracks(): string[] {
        return this.bgmTracks.filter((url) => !this.failedBgmUrls.has(url));
    }

    pickNextBgmIndex(availableCount: number): number {
        if (availableCount <= 0) return -1;
        if (availableCount === 1) return 0;
        let next = Math.floor(Math.random() * availableCount);
        if (next === this.currentBgmIndex) {
            next = (next + 1 + Math.floor(Math.random() * (availableCount - 1))) % availableCount;
        }
        return next;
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

            this.bgmGain = this.ctx.createGain();
            this.bgmGain.gain.value = 0;

            this.previewGain = this.ctx.createGain();
            this.previewGain.gain.value = 0;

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

            this.bgmGain.connect(this.musicGain);
            this.previewGain.connect(this.musicGain);
            this.musicGain.connect(this.analyser);
            this.musicGain.connect(this.beatAnalyser);
            this.musicGain.connect(this.vizGain);
            this.musicGain.connect(this.masterGain);

            // SFX routing (isolated from analyser, beatAnalyser, and vizGain)
            this.sfxGain.connect(this.masterGain);

            // Output
            this.masterGain.connect(this.ctx.destination);

            void this.initBpmAnalyzer(this.ctx);
        }

        if (this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => { });
        }
        return this.ctx;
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
                    const hasMusic = !this.muted && this.musicVolume > 0 && Boolean(this.bgmSource || this.previewActive);
                    if (!hasMusic) return;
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

    unlock(): void {
        const ctx = this.ensureContext();
        if (ctx && this.bgmWanted && !this.bgmSource) {
            this.startMenuBgm();
        }
    }

    destroy(): void {
        this.bgmWanted = false;
        this.bgmPlaySeq++;
        this.previewSeq++;
        this.previewActive = false;

        this.stopSourceNode(this.bgmSource, this.bgmGain, true);
        this.stopSourceNode(this.previewSource, this.previewGain, true);
        this.bgmSource = null;
        this.previewSource = null;

        try { this.bpmAnalyzer?.stop(); } catch { }
        this.bpmAnalyzer = null;
        this.beatListeners.clear();

        const ctx = this.ctx;
        this.ctx = null;
        ctx?.close().catch(() => { });
    }

    stopSourceNode(
        node: AudioBufferSourceNode | null,
        gainNode: GainNode | null,
        immediate = false
    ): void {
        if (!node) return;
        node.onended = null;

        if (immediate || !this.ctx || !gainNode) {
            try { node.stop(); } catch { }
            try { node.disconnect(); } catch { }
            return;
        }

        const now = this.ctx.currentTime;
        gainNode.gain.cancelScheduledValues(now);
        gainNode.gain.setTargetAtTime(0.0001, now, 0.06);
        setTimeout(() => {
            try { node.stop(); } catch { }
            try { node.disconnect(); } catch { }
        }, 220);
    }

    async fetchDecodedBuffer(
        cache: Map<string, AudioBuffer>,
        key: string,
        url: string
    ): Promise<AudioBuffer | null> {
        const cached = cache.get(key);
        if (cached) return cached;
        const ctx = this.ensureContext();
        if (!ctx) return null;

        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const arrayBuf = await res.arrayBuffer();
        const audioBuf = await ctx.decodeAudioData(arrayBuf);
        cache.set(key, audioBuf);
        return audioBuf;
    }

    async playRandomBgmTrack(seq: number = ++this.bgmPlaySeq): Promise<void> {
        const available = this.getAvailableBgmTracks();
        if (!this.bgmWanted || available.length === 0) return;

        const ctx = this.ensureContext();
        const bgmGain = this.bgmGain;
        if (!ctx || !bgmGain) return;

        const idx = this.pickNextBgmIndex(available.length);
        if (idx < 0) return;
        this.currentBgmIndex = idx;
        const url = available[idx]!;

        try {
            const buffer = await this.fetchDecodedBuffer(this.bgmBufferCache, url, url);
            if (seq !== this.bgmPlaySeq || !this.bgmWanted || !buffer) return;

            this.stopSourceNode(this.bgmSource, bgmGain, true);
            this.bgmSource = null;
            this.resetBeatTracking();

            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = available.length === 1;
            source.connect(bgmGain);
            source.onended = () => {
                if (!source.loop && seq === this.bgmPlaySeq && this.bgmWanted && !this.previewActive) {
                    void this.playRandomBgmTrack(this.bgmPlaySeq);
                }
            };

            if (!this.previewActive) {
                const now = ctx.currentTime;
                bgmGain.gain.cancelScheduledValues(now);
                bgmGain.gain.setValueAtTime(0.001, now);
                bgmGain.gain.setTargetAtTime(BGM_ACTIVE_LEVEL, now, 0.25);
            }

            source.start();
            this.bgmSource = source;
        } catch (err) {
            if (seq === this.bgmPlaySeq && this.bgmWanted) {
                console.warn('Could not load BGM track:', url, errorMessage(err));
                this.failedBgmUrls.add(url);
                if (this.getAvailableBgmTracks().length > 0) {
                    void this.playRandomBgmTrack(seq);
                }
            }
        }
    }

    startMenuBgm(): void {
        this.bgmWanted = true;
        const ctx = this.ensureContext();
        if (!ctx) return;

        if (!this.previewActive) {
            this.setGainTarget(this.bgmGain, BGM_ACTIVE_LEVEL, 0.25);
        }
        if (!this.bgmSource) {
            void this.playRandomBgmTrack(++this.bgmPlaySeq);
        }
    }

    fadeBgmTo(level: number, tc = 0.2): void {
        this.setGainTarget(this.bgmGain, level, tc);
    }

    stopMenuBgm(immediate = false): void {
        this.bgmWanted = false;
        this.bgmPlaySeq++;
        this.stopSourceNode(this.bgmSource, this.bgmGain, immediate);
        this.bgmSource = null;
        this.resetBeatTracking();

        if (this.ctx && this.bgmGain) {
            const now = this.ctx.currentTime;
            this.bgmGain.gain.cancelScheduledValues(now);
            if (immediate) this.bgmGain.gain.setValueAtTime(0, now);
            else this.bgmGain.gain.setTargetAtTime(0, now, 0.08);
        }
    }

    getPreviewPosition(): number | null {
        if (!this.previewActive || !this.ctx) return null;
        return this.previewOffset + Math.max(0, this.ctx.currentTime - this.previewStartedAt);
    }

    async playSongPreview(song: Song | null | undefined): Promise<void> {
        if (!song?.audio) {
            this.stopSongPreview({ restoreBgm: true });
            return;
        }
        if (this.previewActive && this.previewSongId === song.id && this.previewSource) {
            return;
        }

        const seq = ++this.previewSeq;
        const ctx = this.ensureContext();
        const previewGain = this.previewGain;
        if (!ctx || !previewGain) return;

        const srcUrl = `songs/${song.id}/${song.audio}`;
        const startSec = Number.isFinite(Number(song.previewStart)) ? Number(song.previewStart) : 25;
        const durSec = Number.isFinite(Number(song.previewDuration)) ? Number(song.previewDuration) : 24;

        this.fadeBgmTo(0, 0.18);
        this.stopSourceNode(this.previewSource, previewGain, true);
        this.previewSource = null;
        this.previewSongId = song.id;
        this.previewActive = true;
        this.resetBeatTracking();

        try {
            const buffer = await this.fetchDecodedBuffer(this.bufferCache, song.id, srcUrl);
            if (seq !== this.previewSeq || !this.previewActive || !buffer) return;

            const safeStart = Math.min(startSec, Math.max(0, buffer.duration - 6));
            const safeEnd = Math.min(buffer.duration - 0.1, safeStart + Math.max(6, durSec));

            const node = ctx.createBufferSource();
            node.buffer = buffer;
            node.loop = true;
            node.loopStart = safeStart;
            node.loopEnd = safeEnd;
            node.connect(previewGain);

            const now = ctx.currentTime;
            previewGain.gain.cancelScheduledValues(now);
            previewGain.gain.setValueAtTime(0.001, now);
            previewGain.gain.linearRampToValueAtTime(PREVIEW_ACTIVE_LEVEL, now + 0.45);

            node.start(now, safeStart);
            this.previewSource = node;
            this.previewOffset = safeStart;
            this.previewStartedAt = now;
        } catch (err) {
            if (seq === this.previewSeq) {
                console.warn('Could not play song preview:', errorMessage(err));
                this.stopSongPreview({ restoreBgm: true });
            }
        }
    }

    stopSongPreview({
        restoreBgm = false,
        immediate = false,
    }: { restoreBgm?: boolean; immediate?: boolean } = {}): void {
        this.previewSeq++;
        this.previewActive = false;
        this.previewSongId = null;
        this.stopSourceNode(this.previewSource, this.previewGain, immediate);
        this.previewSource = null;
        this.resetBeatTracking();

        if (restoreBgm && this.bgmWanted) {
            if (!this.bgmSource) this.startMenuBgm();
            else this.fadeBgmTo(BGM_ACTIVE_LEVEL, 0.28);
        }
    }

    suspendForGameplay(): void {
        this.stopSongPreview({ restoreBgm: false, immediate: true });
        this.fadeBgmTo(0, 0.06);
    }

    resumeAfterGameplay(screenName: string, currentSong?: Song | null): void {
        this.bgmWanted = true;
        if (screenName === 'songs' && currentSong) {
            void this.playSongPreview(currentSong);
        } else {
            this.startMenuBgm();
        }
    }

    playSfx(kind: SfxName = 'tick'): void {
        const spec: SfxSpec | undefined = SFX_CONFIG[kind];
        if (!spec) return;

        try {
            const ctx = this.ensureContext();
            const sfxGain = this.sfxGain;
            if (!ctx || !sfxGain || this.muted || this.sfxVolume <= 0) return;
            const now = ctx.currentTime;

            for (const note of spec.notes) {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                const t0 = now + note.delay;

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
                    osc.connect(lp).connect(gain).connect(sfxGain);
                } else {
                    osc.connect(gain).connect(sfxGain);
                }

                osc.start(t0);
                osc.stop(t0 + note.dur + 0.02);
            }
        } catch { }
    }

    getSpectrum(outArray: Uint8Array<ArrayBuffer>): boolean {
        const hasMusic = Boolean(this.bgmSource || this.previewActive);
        if (!this.analyser || this.muted || this.musicVolume <= 0 || !hasMusic) {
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
        const hasMusic = !this.muted && this.musicVolume > 0 && Boolean(this.bgmSource || this.previewActive);
        const ctx = this.ctx;
        const analyser = this.beatAnalyser;
        const data = this.beatData;
        if (!ctx || !analyser || !data || !hasMusic) {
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

export type { AudioEngine };
export const audioEngine = new AudioEngine(BGM_TRACKS);