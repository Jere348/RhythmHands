import AudioMotionAnalyzer from 'audiomotion-analyzer';

export type FrequencyScale = 'log' | 'bark' | 'mel' | 'linear';
export type WeightingFilter = '' | 'A' | 'B' | 'C' | 'D' | '468';
export type FftSize = 1024 | 2048 | 4096 | 8192 | 16384 | 32768;

export interface AudioSource {
    audioCtx: AudioContext;
    source: AudioNode;
}

export interface AnalysisOptions {
    frequencyScale: FrequencyScale;
    fftSize: FftSize;
    mode: number;
    ansiBands: boolean;
    minFreq: number;
    maxFreq: number;
    minDecibels: number;
    maxDecibels: number;
    smoothing: number;
    weightingFilter: WeightingFilter;
    linearAmplitude: boolean;
    linearBoost: number;
    showPeaks: boolean;
    fadePeaks: boolean;
    inputGain: number;
}

export interface GradientStop {
    pos: number;
    color: string;
}

export interface CanvasStyle {
    barSpace: number;
    roundBars: boolean;
    ledBars: boolean;
    lumiBars: boolean;
    reflexRatio: number;
    reflexAlpha: number;
    reflexBright: number;
    fillAlpha: number;
    gradientStops: readonly GradientStop[];
    gradientDir?: 'h';
}

export const DEFAULT_ANALYSIS: Readonly<AnalysisOptions> = {
    frequencyScale: 'log',
    fftSize: 8192,
    mode: 0,
    ansiBands: false,
    minFreq: 20,
    maxFreq: 22000,
    minDecibels: -85,
    maxDecibels: -25,
    smoothing: 0.5,
    weightingFilter: '',
    linearAmplitude: false,
    linearBoost: 1,
    showPeaks: true,
    fadePeaks: false,
    inputGain: 1,
};

export const DEFAULT_CANVAS_STYLE: Readonly<CanvasStyle> = {
    barSpace: 0.1,
    roundBars: false,
    ledBars: false,
    lumiBars: false,
    reflexRatio: 0,
    reflexAlpha: 0.15,
    reflexBright: 1,
    fillAlpha: 1,
    gradientStops: [
        { pos: 0, color: '#ffffff' },
        { pos: 1, color: '#ffffff' },
    ],
};

export interface AnalyzerHandle {
    readonly analyzer: AudioMotionAnalyzer;
    getBars: () => ReturnType<AudioMotionAnalyzer['getBars']>;
    setOptions: (patch: Partial<AnalysisOptions>) => void;
    inspect: () => AnalyzerSnapshot;
    destroy: () => void;
}

export interface CanvasAnalyzerHandle extends AnalyzerHandle {
    setStyle: (patch: Partial<CanvasStyle>) => void;
    start: () => void;
    stop: () => void;
    readonly isOn: boolean;
}

export interface AnalyzerSnapshot {
    isOn: boolean;
    mode: number;
    fftSize: number;
    linearBoost: number;
    width: number;
    height: number;
    barsCount: number;
    maxBarValue: number;
}

function tapSource(src: AudioSource, gain: number) {
    if (gain === 1) return { node: src.source, release: () => { } };
    const tap = src.audioCtx.createGain();
    tap.gain.value = gain;
    src.source.connect(tap);
    return {
        node: tap as AudioNode,
        release: () => {
            try { src.source.disconnect(tap); } catch { }
            try { tap.disconnect(); } catch { }
        },
    };
}

const ANALYSIS_KEYS = (Object.keys(DEFAULT_ANALYSIS) as (keyof AnalysisOptions)[]).filter(
    (k) => k !== 'inputGain'
);

function analysisToLib(o: Partial<AnalysisOptions>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const k of ANALYSIS_KEYS) {
        if (o[k] !== undefined) out[k] = o[k];
    }
    return out;
}

function styleToLib(s: CanvasStyle) {
    return {
        barSpace: s.barSpace,
        roundBars: s.roundBars,
        ledBars: s.ledBars,
        lumiBars: s.lumiBars,
        reflexRatio: s.reflexRatio,
        reflexAlpha: s.reflexAlpha,
        reflexBright: s.reflexBright,
        fillAlpha: s.fillAlpha,
    };
}

function registerGradient(viz: AudioMotionAnalyzer, style: CanvasStyle) {
    const opts: Parameters<AudioMotionAnalyzer['registerGradient']>[1] = {
        colorStops: style.gradientStops.map((s) => ({ pos: s.pos, color: s.color })),
    };
    if (style.gradientDir) opts.dir = style.gradientDir;
    viz.registerGradient('viz-gradient', opts);
    viz.gradient = 'viz-gradient';
}

function snapshot(viz: AudioMotionAnalyzer): AnalyzerSnapshot {
    const bars = viz.getBars();
    return {
        isOn: viz.isOn,
        mode: viz.mode,
        fftSize: viz.fftSize,
        linearBoost: viz.linearBoost,
        width: viz.canvas?.width ?? 0,
        height: viz.canvas?.height ?? 0,
        barsCount: bars.length,
        maxBarValue: Math.max(0, ...bars.map((b) => b.value?.[0] ?? 0)),
    };
}

export function createHeadlessAnalyzer(
    src: AudioSource,
    options: Partial<AnalysisOptions> = {}
): AnalyzerHandle {
    const opts = { ...DEFAULT_ANALYSIS, ...options };
    const tap = tapSource(src, opts.inputGain);

    const analyzer = new AudioMotionAnalyzer({
        audioCtx: src.audioCtx,
        source: tap.node,
        useCanvas: false,
        connectSpeakers: false,
        ...analysisToLib(opts),
    });

    return {
        analyzer,
        getBars: () => (analyzer.isDestroyed ? [] : analyzer.getBars()),
        setOptions: (patch) => analyzer.setOptions(analysisToLib(patch)),
        inspect: () => snapshot(analyzer),
        destroy: () => {
            try { analyzer.destroy(); } catch { }
            tap.release();
        },
    };
}

export function createCanvasAnalyzer(
    container: HTMLElement,
    src: AudioSource,
    options: Partial<AnalysisOptions> & Partial<CanvasStyle> = {}
): CanvasAnalyzerHandle {
    const {
        barSpace, roundBars, ledBars, lumiBars, reflexRatio, reflexAlpha,
        reflexBright, fillAlpha, gradientStops, gradientDir,
        ...analysisPart
    } = options;

    const opts = { ...DEFAULT_ANALYSIS, ...analysisPart };
    let style: CanvasStyle = {
        ...DEFAULT_CANVAS_STYLE,
        ...Object.fromEntries(
            Object.entries({
                barSpace, roundBars, ledBars, lumiBars, reflexRatio, reflexAlpha,
                reflexBright, fillAlpha, gradientStops, gradientDir,
            }).filter(([, v]) => v !== undefined)
        ),
    };

    const tap = tapSource(src, opts.inputGain);
    const rect = container.getBoundingClientRect();

    const analyzer = new AudioMotionAnalyzer(container, {
        audioCtx: src.audioCtx,
        source: tap.node,
        width: Math.max(1, Math.floor(rect.width)) || 300,
        height: Math.max(1, Math.floor(rect.height)) || 150,
        connectSpeakers: false,
        overlay: true,
        showBgColor: false,
        bgAlpha: 0,
        showScaleX: false,
        showScaleY: false,
        ...analysisToLib(opts),
        ...styleToLib(style),
    });
    registerGradient(analyzer, style);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver((entries) => {
            for (const entry of entries) {
                const w = Math.floor(entry.contentRect.width);
                const h = Math.floor(entry.contentRect.height);
                if (w > 4 && h > 4 && !analyzer.isDestroyed) analyzer.setCanvasSize(w, h);
            }
        });
        ro.observe(container);
    }

    return {
        analyzer,
        getBars: () => (analyzer.isDestroyed ? [] : analyzer.getBars()),
        setOptions: (patch) => analyzer.setOptions(analysisToLib(patch)),
        setStyle: (patch) => {
            style = { ...style, ...patch };
            analyzer.setOptions(styleToLib(style));
            if (patch.gradientStops || 'gradientDir' in patch) registerGradient(analyzer, style);
        },
        inspect: () => snapshot(analyzer),
        start: () => { if (!analyzer.isDestroyed && !analyzer.isOn) analyzer.start(); },
        stop: () => { if (!analyzer.isDestroyed && analyzer.isOn) analyzer.stop(); },
        get isOn() { return !analyzer.isDestroyed && analyzer.isOn; },
        destroy: () => {
            ro?.disconnect();
            try { analyzer.destroy(); } catch { }
            tap.release();
        },
    };
}