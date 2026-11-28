import type { HandSide } from './fingers.ts';
import type { MelodyChartInput, PerfectZoneInput, RawMelodyNote } from './melody.ts';

export const SONG_FILES = {
    meta: 'song.json',
    chart: 'chart.json',
    cover: 'cover.png',
    audio: 'audio.mp3',
    lyrics: 'lyrics.lrc',
    ttml: 'lyrics.ttml',
} as const;

export const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export interface LyricWord {
    text: string;
    start: number;
    end: number;
}

export interface LrcLine {
    /** Timestamp in seconds */
    time: number;
    endTime?: number;
    text: string;
    words?: LyricWord[];
}

export interface LrcMetadata {
    title?: string;
    artist?: string;
    album?: string;
    by?: string;
    offsetMs?: number;
}

export interface LrcData {
    lines: LrcLine[];
    meta: LrcMetadata;
}

export interface SongMeta {
    title: string;
    artist: string;
    bpm: number;
    difficulty: Difficulty;
    offset?: number;
    previewStart?: number;
    previewDuration?: number;
}

export interface SongEntry extends SongMeta {
    id: string;
    audio: typeof SONG_FILES.audio;
    cover: typeof SONG_FILES.cover;
}

export interface Level {
    song: SongEntry;
    chart: MelodyChartInput;
}

export class LevelError extends Error {
    constructor(songId: string, reason: string) {
        super(`${songId}: ${reason}`);
        this.name = 'LevelError';
    }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isNum = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value);

const TIME_TAG_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const META_TAG_RE = /^\[(ti|ar|al|by|offset):(.*)\]$/i;

function parseTtmlTimestamp(raw: string | null): number | null {
    if (!raw) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    // Clock format: HH:MM:SS.mmm or MM:SS.mmm or SS.mmm
    const parts = trimmed.split(':').map(Number);
    if (parts.some((n) => !Number.isFinite(n))) return null;

    if (parts.length === 3) {
        return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
    }
    if (parts.length === 2) {
        return parts[0]! * 60 + parts[1]!;
    }
    if (parts.length === 1) {
        return parts[0]!;
    }
    return null;
}

export function parseTtml(ttmlText: string): LrcData {
    const parser = new DOMParser();
    const doc = parser.parseFromString(ttmlText, 'application/xml');

    if (doc.querySelector('parsererror')) {
        throw new Error('Invalid TTML XML');
    }

    const lines: LrcLine[] = [];
    const paragraphs = Array.from(doc.getElementsByTagNameNS('*', 'p'));

    for (const p of paragraphs) {
        const begin = parseTtmlTimestamp(p.getAttribute('begin'));
        if (begin === null) continue;
        const end = parseTtmlTimestamp(p.getAttribute('end')) ?? undefined;

        const spans = Array.from(p.getElementsByTagNameNS('*', 'span'));
        const words: LyricWord[] = [];

        if (spans.length > 0) {
            for (const span of spans) {
                const text = (span.textContent ?? '').trim();
                if (!text) continue;
                const wStart = parseTtmlTimestamp(span.getAttribute('begin')) ?? begin;
                const wEnd = parseTtmlTimestamp(span.getAttribute('end')) ?? end ?? wStart;
                words.push({ text, start: wStart, end: wEnd });
            }
        }

        const lineText =
            words.length > 0
                ? words.map((w) => w.text).join(' ')
                : (p.textContent ?? '').replace(/\s+/g, ' ').trim();

        if (!lineText && words.length === 0) continue;

        lines.push({
            time: begin,
            endTime: end,
            text: lineText,
            words: words.length > 0 ? words : undefined,
        });
    }

    lines.sort((a, b) => a.time - b.time);
    return { lines, meta: {} };
}

export function parseLrc(lrcText: string): LrcData {
    const meta: LrcMetadata = {};
    const lines: LrcLine[] = [];

    for (const rawLine of lrcText.split(/\r?\n/)) {
        const trimmed = rawLine.trim();
        if (!trimmed) continue;

        const timestamps: number[] = [];
        TIME_TAG_RE.lastIndex = 0;
        let match: RegExpExecArray | null;
        let lastIndex = 0;

        while ((match = TIME_TAG_RE.exec(trimmed)) !== null) {
            const minutes = Number(match[1]);
            const seconds = Number(match[2]);
            const fracRaw = match[3] ?? '0';
            const fracSeconds = Number(fracRaw) / Math.pow(10, fracRaw.length);
            timestamps.push(minutes * 60 + seconds + fracSeconds);
            lastIndex = TIME_TAG_RE.lastIndex;
        }

        if (timestamps.length > 0) {
            const text = trimmed.slice(lastIndex).trim();
            for (const time of timestamps) {
                lines.push({ time, text });
            }
            continue;
        }

        const metaMatch = META_TAG_RE.exec(trimmed);
        if (metaMatch) {
            const key = metaMatch[1]!.toLowerCase();
            const value = metaMatch[2]!.trim();
            if (key === 'ti') meta.title = value;
            else if (key === 'ar') meta.artist = value;
            else if (key === 'al') meta.album = value;
            else if (key === 'by') meta.by = value;
            else if (key === 'offset') {
                const parsedOffset = Number(value);
                if (Number.isFinite(parsedOffset)) meta.offsetMs = parsedOffset;
            }
        }
    }

    lines.sort((a, b) => a.time - b.time);
    return { lines, meta };
}

export function parseSongMeta(raw: unknown): SongMeta {
    if (!isRecord(raw)) throw new Error(`${SONG_FILES.meta} must be an object`);
    const { title, artist, bpm, difficulty, offset, previewStart, previewDuration } = raw;

    if (typeof title !== 'string' || !title.trim()) throw new Error('"title" must be a non-empty string');
    if (typeof artist !== 'string' || !artist.trim()) throw new Error('"artist" must be a non-empty string');
    if (!isNum(bpm) || bpm <= 0) throw new Error('"bpm" must be a number greater than 0');
    if (!DIFFICULTIES.includes(difficulty as Difficulty)) {
        throw new Error(`"difficulty" must be one of ${DIFFICULTIES.join(', ')}`);
    }

    const meta: SongMeta = { title, artist, bpm, difficulty: difficulty as Difficulty };

    if (offset !== undefined) {
        if (!isNum(offset)) throw new Error('"offset" must be a number');
        meta.offset = offset;
    }
    if (previewStart !== undefined) {
        if (!isNum(previewStart) || previewStart < 0) throw new Error('"previewStart" must be a number >= 0');
        meta.previewStart = previewStart;
    }
    if (previewDuration !== undefined) {
        if (!isNum(previewDuration) || previewDuration <= 0) throw new Error('"previewDuration" must be a number > 0');
        meta.previewDuration = previewDuration;
    }
    return meta;
}

function parseNote(raw: unknown, index: number): RawMelodyNote {
    const at = `notes[${index}]`;
    if (!isRecord(raw)) throw new Error(`${at} must be an object`);

    const hand = raw.hand;
    if (hand !== undefined && hand !== 'left' && hand !== 'right') {
        throw new Error(`${at}.hand must be "left" or "right"`);
    }
    const side = hand as HandSide | undefined;

    if (raw.kind === 'orb') {
        if (!isNum(raw.beat)) throw new Error(`${at}.beat must be a number`);
        if (raw.pitch !== undefined && !isNum(raw.pitch)) throw new Error(`${at}.pitch must be a number`);
        return { hand: side, kind: 'orb', beat: raw.beat, pitch: raw.pitch };
    }

    if (raw.kind === 'ribbon') {
        if (!Array.isArray(raw.points) || raw.points.length < 2) {
            throw new Error(`${at}.points must contain at least 2 [beat, pitch] pairs`);
        }
        const points = raw.points.map((point: unknown, j: number) => {
            if (!Array.isArray(point) || point.length !== 2 || !isNum(point[0]) || !isNum(point[1])) {
                throw new Error(`${at}.points[${j}] must be [beat, pitch] numbers`);
            }
            return [point[0], point[1]] as const;
        });
        return { hand: side, kind: 'ribbon', points };
    }

    throw new Error(`${at}.kind must be "orb" or "ribbon"`);
}

function parsePerfectZones(raw: unknown): PerfectZoneInput[] {
    if (raw === undefined) return [];
    if (!Array.isArray(raw)) throw new Error('"perfectZones" must be an array');

    const zones = raw.map((zone: unknown, index: number) => {
        const at = `perfectZones[${index}]`;
        if (!isRecord(zone) || !isNum(zone.start) || !isNum(zone.end)) {
            throw new Error(`${at} must be { "start": number, "end": number }`);
        }
        if (zone.end <= zone.start) throw new Error(`${at}.end must be greater than .start`);
        return { start: zone.start, end: zone.end };
    });

    zones.sort((a, b) => a.start - b.start);
    for (let i = 1; i < zones.length; i++) {
        const prev = zones[i - 1]!;
        const cur = zones[i]!;
        if (cur.start < prev.end) {
            throw new Error(
                `perfectZones overlap: [${prev.start}, ${prev.end}] and [${cur.start}, ${cur.end}]`,
            );
        }
    }
    return zones;
}

export function parseChart(raw: unknown): MelodyChartInput {
    if (!isRecord(raw)) throw new Error(`${SONG_FILES.chart} must be an object`);
    if (raw.mode !== undefined && raw.mode !== 'melody') throw new Error('"mode" must be "melody" when present');
    if (!Array.isArray(raw.notes)) throw new Error('"notes" must be an array');

    const notes = raw.notes.map((note: unknown, index: number) => parseNote(note, index));
    return { mode: 'melody', notes, perfectZones: parsePerfectZones(raw.perfectZones) };
}

const songUrl = (id: string, file: string): string => `songs/${id}/${file}`;

async function fetchJson(url: string): Promise<unknown> {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${url} could not be loaded (HTTP ${res.status})`);
    try {
        return await res.json();
    } catch {
        throw new Error(`${url} is not valid JSON`);
    }
}

async function fileExists(url: string): Promise<boolean> {
    try {
        const head = await fetch(url, { method: 'HEAD', cache: 'no-cache' });
        if (head.ok) return true;
        if (head.status !== 405 && head.status !== 501) return false;
    } catch { }

    const controller = new AbortController();
    try {
        const res = await fetch(url, { cache: 'no-cache', signal: controller.signal });
        return res.ok;
    } catch {
        return false;
    } finally {
        controller.abort();
    }
}

export async function getLrcText(id: string): Promise<LrcData> {
    const ttmlUrl = songUrl(id, SONG_FILES.ttml);
    const ttmlRes = await fetch(ttmlUrl, { cache: 'no-cache' });
    if (ttmlRes.ok) {
        const ttmlText = await ttmlRes.text();
        return parseTtml(ttmlText);
    }

    const lrcUrl = songUrl(id, SONG_FILES.lyrics);
    const lrcRes = await fetch(lrcUrl, { cache: 'no-cache' });
    if (!lrcRes.ok) {
        if (ttmlRes.status === 404 && lrcRes.status === 404) {
            throw new Error('no lyrics found');
        }
        throw new Error(`${lrcUrl} could not be loaded (HTTP ${lrcRes.status})`);
    }
    const lrcText = await lrcRes.text();
    return parseLrc(lrcText);
}

export async function loadLevel(id: string): Promise<Level> {
    try {
        const [rawMeta, rawChart, hasAudio, hasCover] = await Promise.all([
            fetchJson(songUrl(id, SONG_FILES.meta)),
            fetchJson(songUrl(id, SONG_FILES.chart)),
            fileExists(songUrl(id, SONG_FILES.audio)),
            fileExists(songUrl(id, SONG_FILES.cover)),
        ]);

        if (!hasAudio) throw new Error(`${SONG_FILES.audio} is missing`);
        if (!hasCover) throw new Error(`${SONG_FILES.cover} is missing`);

        const meta = parseSongMeta(rawMeta);
        const chart = parseChart(rawChart);

        return {
            song: { id, ...meta, audio: SONG_FILES.audio, cover: SONG_FILES.cover },
            chart,
        };
    } catch (err) {
        throw new LevelError(id, err instanceof Error ? err.message : String(err));
    }
}