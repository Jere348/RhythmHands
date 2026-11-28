import type { AnalysisOptions, CanvasStyle } from '../engine/visualizer.ts';

export const VIZ_AUDIO_GAIN = 1.75;

export const palette = {
    low: '#fff',
    mid: '#fff',
    high: '#fff',
    radial: '#fff',
} as const;

const base: Partial<AnalysisOptions> = {
    frequencyScale: 'log',
    fftSize: 8192,
    ansiBands: true,
    minFreq: 30,
    maxFreq: 16000,
    minDecibels: -88,
    maxDecibels: -22,
    smoothing: 0.72,
    weightingFilter: 'B',
    linearAmplitude: true,
    showPeaks: true,
    fadePeaks: true,
};

const gradient: Pick<CanvasStyle, 'gradientStops' | 'gradientDir'> = {
    gradientStops: [
        { pos: 0, color: palette.low },
        { pos: 0.56, color: palette.mid },
        { pos: 1, color: palette.high },
    ],
    gradientDir: 'h',
};

export const horizonViz = {
    ...base,
    ...gradient,
    mode: 5,
    linearBoost: 2.55,
    barSpace: 0.3,
    roundBars: true,
    reflexRatio: 0.24,
    reflexAlpha: 0.28,
    fillAlpha: 0.9,
} satisfies Partial<AnalysisOptions & CanvasStyle>;
export const HORIZON_BOOST_TITLE = 3.15;

export const previewViz = {
    ...horizonViz,
    mode: 4,
    ledBars: true,
    barSpace: 0.26,
    linearBoost: 2.85,
    reflexRatio: 0.2,
} satisfies Partial<AnalysisOptions & CanvasStyle>;

export const gameplayViz = {
    ...base,
    fftSize: 4096,
    mode: 5,
    linearBoost: 2.75,
    inputGain: VIZ_AUDIO_GAIN,
} satisfies Partial<AnalysisOptions>;
export const GAMEPLAY_STYLE = { alpha: 0.44, heightFrac: 0.17 } as const;

export const radialViz = {
    ...base,
    mode: 4,
    linearBoost: 2,
    inputGain: 2.5,
} satisfies Partial<AnalysisOptions>;