import { average } from 'color.js';

export interface CoverPalette {
    averageHex: string;
    accentHex: string;
    glowRgba: string;
}

const FALLBACK: CoverPalette = {
    averageHex: '#7730f2',
    accentHex: '#c8a8ff',
    glowRgba: 'rgba(119, 48, 242, 0.35)',
};

type Rgb = [number, number, number];

const isRgb = (v: unknown): v is Rgb =>
    Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number');

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function rgbToHex(r: number, g: number, b: number): string {
    const h = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
    return `#${h(r)}${h(g)}${h(b)}`;
}

const SAMPLE = 20;

async function averageRgb(src: string): Promise<Rgb> {
    try {
        const out = await average(src, { sample: SAMPLE });
        if (isRgb(out)) return out;
    } catch {
    }

    const res = await fetch(src);
    if (!res.ok) throw new Error(`Cover request failed (${res.status})`);
    const blobUrl = URL.createObjectURL(await res.blob());
    try {
        const out = await average(blobUrl, { sample: SAMPLE });
        if (isRgb(out)) return out;
        throw new Error('Unexpected color.js output');
    } finally {
        URL.revokeObjectURL(blobUrl);
    }
}

function buildPalette([r0, g0, b0]: Rgb): CoverPalette {
    let r = r0;
    let g = g0;
    let b = b0;
    const averageHex = rgbToHex(r, g, b);

    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (luminance < 95) {
        const boost = 115 / Math.max(24, luminance);
        r = clamp(r * boost, 40, 255);
        g = clamp(g * boost, 40, 255);
        b = clamp(b * boost, 40, 255);
    }

    return {
        averageHex,
        accentHex: rgbToHex(r, g, b),
        glowRgba: `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, 0.34)`,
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
        const palette = buildPalette(await averageRgb(src));
        cache.set(src, palette);
        return palette;
    } catch {
        return FALLBACK;
    }
}