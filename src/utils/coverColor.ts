import { average, prominent } from 'color.js';

export interface CoverPalette {
    averageHex: string;
    prominentHex: string;
    accentHex: string;
    glowRgba: string;
}

const FALLBACK: CoverPalette = {
    averageHex: '#7730f2',
    prominentHex: '#7ce89a',
    accentHex: '#c8a8ff',
    glowRgba: 'rgba(119, 48, 242, 0.35)',
};

type Rgb = [number, number, number];

const isRgb = (v: unknown): v is Rgb =>
    Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number');

const isRgbList = (v: unknown): v is Rgb[] =>
    Array.isArray(v) && v.length > 0 && v.every(isRgb);

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function rgbToHex(r: number, g: number, b: number): string {
    const h = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
    return `#${h(r)}${h(g)}${h(b)}`;
}

function luminance([r, g, b]: Rgb): number {
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function saturation([r, g, b]: Rgb): number {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    return max === 0 ? 0 : (max - min) / max;
}

function boostIfDark([r0, g0, b0]: Rgb, minLum = 115): Rgb {
    let r = r0;
    let g = g0;
    let b = b0;
    const lum = luminance([r, g, b]);
    if (lum < 95) {
        const boost = minLum / Math.max(24, lum);
        r = clamp(r * boost, 40, 255);
        g = clamp(g * boost, 40, 255);
        b = clamp(b * boost, 40, 255);
    }
    return [r, g, b];
}

const SAMPLE = 20;
const PROMINENT_OPTS = { amount: 5, group: 25, sample: SAMPLE } as const;

async function extractRawColors(src: string): Promise<{ avg: Rgb; promList: Rgb[] }> {
    try {
        const [avgOut, promOut] = await Promise.all([
            average(src, { sample: SAMPLE }),
            prominent(src, PROMINENT_OPTS),
        ]);
        if (isRgb(avgOut) && isRgbList(promOut)) {
            return { avg: avgOut, promList: promOut };
        }
    } catch {
        // Fall through to blob URL approach
    }

    const res = await fetch(src);
    if (!res.ok) throw new Error(`Cover request failed (${res.status})`);
    const blobUrl = URL.createObjectURL(await res.blob());
    try {
        const [avgOut, promOut] = await Promise.all([
            average(blobUrl, { sample: SAMPLE }),
            prominent(blobUrl, PROMINENT_OPTS),
        ]);
        if (isRgb(avgOut) && isRgbList(promOut)) {
            return { avg: avgOut, promList: promOut };
        }
        throw new Error('Unexpected color.js output');
    } finally {
        URL.revokeObjectURL(blobUrl);
    }
}

function pickVisualizerColor(candidates: Rgb[]): Rgb {
    // Score candidates slightly favoring saturation so a near-white/gray background doesn't wash out the visualizer
    let best = candidates[0];
    let bestScore = -Infinity;

    candidates.forEach((rgb, idx) => {
        const sat = saturation(rgb);
        const lum = luminance(rgb);
        const rankBonus = (candidates.length - idx) * 0.08;
        const darkPenalty = lum < 45 ? -0.35 : 0;
        const score = sat * 0.85 + rankBonus + darkPenalty;
        if (score > bestScore) {
            bestScore = score;
            best = rgb;
        }
    });

    return best;
}

function buildPalette(avgRgb: Rgb, promList: Rgb[]): CoverPalette {
    const averageHex = rgbToHex(avgRgb[0], avgRgb[1], avgRgb[2]);
    const rawProminent = pickVisualizerColor(promList);
    const prominentHex = rgbToHex(rawProminent[0], rawProminent[1], rawProminent[2]);

    const [ar, ag, ab] = boostIfDark(avgRgb);
    const [gr, gg, gb] = boostIfDark(rawProminent, 125);

    return {
        averageHex,
        prominentHex,
        accentHex: rgbToHex(ar, ag, ab),
        glowRgba: `rgba(${Math.round(gr)}, ${Math.round(gg)}, ${Math.round(gb)}, 0.36)`,
    };
}

const cache = new Map<string, CoverPalette>();

export async function extractCoverPalette(
    source: HTMLImageElement | string | null | undefined,
): Promise<CoverPalette> {
    const src = typeof source === 'string' ? source : source?.currentSrc || source?.src;
    if (!src) return FALLBACK;

    const cached = cache.get(src);
    if (cached) return cached;

    try {
        const { avg, promList } = await extractRawColors(src);
        const palette = buildPalette(avg, promList);
        cache.set(src, palette);
        return palette;
    } catch {
        return FALLBACK;
    }
}