import type { FingersState, HandSide } from './fingers.ts';

export type PitchRating = 'perfect' | 'great' | 'good';
export type JudgementRating = PitchRating | 'miss';
export type ClassicGestureType = 'fist' | 'open' | 'peace';

export interface MelodySongMeta {
  bpm: number;
  offset?: number;
}

export type RawMelodyNote =
  | { hand?: HandSide; kind: 'orb'; beat: number; pitch?: number }
  | { hand?: HandSide; kind: 'ribbon'; points: readonly (readonly [number, number])[] };

export interface MelodyChartInput {
  mode?: 'melody';
  notes?: readonly RawMelodyNote[];
}

export interface ClassicChartInput {
  notes?: readonly (readonly [number, number, ClassicGestureType])[];
}

export interface RibbonPoint {
  beat: number;
  t: number;
  pitch: number;
}

export interface RibbonTick {
  t: number;
  pitch: number;
  state: 'pending' | 'hit' | 'miss';
  rating: JudgementRating | null;
}

export interface MelodyOrbItem {
  hand: HandSide;
  kind: 'orb';
  t: number;
  endT: number;
  pitch: number;
  state: 'pending' | 'hit' | 'miss';
  bestDist: number;
  bestRating: PitchRating | null;
  paired?: MelodyItem;
}

export interface MelodyRibbonItem {
  hand: HandSide;
  kind: 'ribbon';
  t: number;
  endT: number;
  pitch: number;
  endPitch: number;
  points: RibbonPoint[];
  ticks: RibbonTick[];
  state: 'pending' | 'active' | 'done';
  tracking: boolean;
  accuracyDist: number;
  paired?: MelodyItem;
}

export type MelodyItem = MelodyOrbItem | MelodyRibbonItem;

export interface BuiltMelodyChart {
  items: MelodyItem[];
  totalJudgements: number;
}

export interface MelodyFrameEvent {
  kind: 'hit' | 'miss' | 'tick';
  hand: HandSide;
  rating: JudgementRating;
  pitch: number;
  item: MelodyItem;
  isRibbon: boolean;
}

export const MELODY_TOL: Readonly<Record<PitchRating, number>> = {
  perfect: 0.125,
  great: 0.205,
  good: 0.285,
};

export const MELODY_TIME = {
  early: 0.10,
  late: 0.13,
} as const;

export const MELODY_POINTS: Readonly<Record<'orb' | 'tick', Record<PitchRating, number>>> = {
  orb: { perfect: 300, great: 200, good: 100 },
  tick: { perfect: 120, great: 80, good: 40 },
};

export interface MelodySongInfo extends MelodySongMeta {
  id: string;
  title?: string;
  artist?: string;
  audio?: string | null;
}

export interface MelodyAudioVizHandle {
  getBars: () => Array<{ value?: readonly (number | undefined)[] }>;
  destroy: () => void;
  style?: {
    colorLow?: string;
    colorMid?: string;
    colorHigh?: string;
    alpha?: number;
    heightFrac?: number;
  };
}

export interface MelodyRunState {
  mode: 'melody';
  song: MelodySongInfo;
  diff: string;
  speed: number;
  score: number;
  combo: number;
  health: number;
  end: number;
  noAudio: boolean;
  melodyItems?: MelodyItem[];
  audioViz?: MelodyAudioVizHandle | null;
}

export interface MelodyCursorFinger {
  active: boolean;
  pitch: number;
  tip?: { x: number; y: number };
  lm?: ReadonlyArray<{ x: number; y: number; z?: number }>;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

export function sampleRibbonPitch(points: readonly RibbonPoint[], t: number): number {
  if (!points.length) return 0.5;
  if (t <= points[0]!.t) return points[0]!.pitch;
  const last = points[points.length - 1]!;
  if (t >= last.t) return last.pitch;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (t >= a.t && t <= b.t) {
      const span = b.t - a.t;
      if (span <= 1e-6) return b.pitch;
      const u = (t - a.t) / span;
      const s = 0.5 - 0.5 * Math.cos(Math.PI * u);
      return a.pitch + (b.pitch - a.pitch) * s;
    }
  }
  return last.pitch;
}

export function buildMelodyChart(song: MelodySongMeta, chart: MelodyChartInput): BuiltMelodyChart {
  const spb = 60 / song.bpm;
  const off = song.offset || 0;
  const items: MelodyItem[] = [];
  let totalJudgements = 0;

  for (const raw of chart.notes ?? []) {
    const hand: HandSide = raw.hand === 'right' ? 'right' : 'left';
    if (raw.kind === 'ribbon' && Array.isArray(raw.points) && raw.points.length >= 2) {
      const pts: RibbonPoint[] = raw.points
        .map(([beat, pitch]) => ({
          beat,
          t: off + beat * spb,
          pitch: clamp(Number(pitch), 0.06, 0.94),
        }))
        .sort((a, b) => a.t - b.t);

      const startBeat = pts[0]!.beat;
      const endBeat = pts[pts.length - 1]!.beat;
      const ticks: RibbonTick[] = [];
      for (let b = startBeat; b <= endBeat + 1e-6; b += 0.5) {
        const t = off + Math.min(b, endBeat) * spb;
        ticks.push({ t, pitch: sampleRibbonPitch(pts, t), state: 'pending', rating: null });
      }
      totalJudgements += ticks.length;

      items.push({
        hand,
        kind: 'ribbon',
        t: pts[0]!.t,
        endT: pts[pts.length - 1]!.t,
        pitch: pts[0]!.pitch,
        endPitch: pts[pts.length - 1]!.pitch,
        points: pts,
        ticks,
        state: 'pending',
        tracking: false,
        accuracyDist: 1,
      });
    } else {
      const beat = Number((raw as { beat?: number }).beat);
      const pitch = clamp(Number((raw as { pitch?: number }).pitch ?? 0.5), 0.08, 0.92);
      const t = off + beat * spb;
      totalJudgements += 1;
      items.push({
        hand,
        kind: 'orb',
        t,
        endT: t,
        pitch,
        state: 'pending',
        bestDist: Infinity,
        bestRating: null,
      });
    }
  }

  items.sort((a, b) => (a.t !== b.t ? a.t - b.t : a.hand < b.hand ? -1 : 1));

  for (let i = 0; i < items.length; i++) {
    const a = items[i]!;
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j]!;
      if (b.t - a.t > 0.04) break;
      if (a.hand !== b.hand) {
        a.paired = b;
        b.paired = a;
      }
    }
  }

  return { items, totalJudgements };
}

export function convertClassicToMelody(song: MelodySongMeta, classicChart: ClassicChartInput | null | undefined): BuiltMelodyChart {
  const raw = classicChart?.notes ?? [];
  const pitchMap: Record<ClassicGestureType, readonly number[]> = {
    fist: [0.22, 0.34, 0.24, 0.36],
    open: [0.46, 0.62, 0.48, 0.64],
    peace: [0.80, 0.88, 0.82, 0.90],
  };

  const notes: RawMelodyNote[] = raw.map(([beat, lane, type]) => {
    const hand: HandSide = lane < 2 ? 'left' : 'right';
    const pitch = (pitchMap[type] ?? pitchMap.open)[lane] ?? 0.5;
    return type === 'peace'
      ? { hand, kind: 'ribbon', points: [[beat, Math.max(0.32, pitch - 0.35)], [beat + 1.0, pitch]] }
      : { hand, kind: 'orb', beat, pitch };
  });

  return buildMelodyChart(song, { mode: 'melody', notes });
}

export function ratePitchDistance(dist: number): PitchRating | null {
  if (dist <= MELODY_TOL.perfect) return 'perfect';
  if (dist <= MELODY_TOL.great) return 'great';
  if (dist <= MELODY_TOL.good) return 'good';
  return null;
}

export function evaluateMelodyFrame(
  items: readonly MelodyItem[],
  evalTime: number,
  fingers: Partial<Record<HandSide, Pick<FingersState[HandSide], 'active' | 'pitch'>>>,
): MelodyFrameEvent[] {
  const events: MelodyFrameEvent[] = [];

  for (const item of items) {
    if (item.t - evalTime > 0.4) break;
    const finger = fingers[item.hand];
    const active = Boolean(finger?.active);

    if (item.kind === 'orb') {
      if (item.state !== 'pending') continue;
      const dt = evalTime - item.t;

      if (dt >= -MELODY_TIME.early && dt <= MELODY_TIME.late && active) {
        const dist = Math.abs(finger!.pitch - item.pitch);
        if (dist < item.bestDist) {
          item.bestDist = dist;
          item.bestRating = ratePitchDistance(dist);
        }
        if (dist <= MELODY_TOL.perfect && Math.abs(dt) <= 0.065) {
          item.state = 'hit';
          events.push({ kind: 'hit', hand: item.hand, rating: 'perfect', pitch: item.pitch, item, isRibbon: false });
          continue;
        }
      }

      if (dt > MELODY_TIME.late) {
        if (item.bestRating) {
          item.state = 'hit';
          events.push({ kind: 'hit', hand: item.hand, rating: item.bestRating, pitch: item.pitch, item, isRibbon: false });
        } else {
          item.state = 'miss';
          events.push({ kind: 'miss', hand: item.hand, rating: 'miss', pitch: item.pitch, item, isRibbon: false });
        }
      }
    } else {
      if (item.state === 'done') continue;

      const inRibbon = evalTime >= item.t - 0.05 && evalTime <= item.endT + 0.06;
      if (inRibbon) {
        item.state = 'active';
        const targetPitch = sampleRibbonPitch(item.points, clamp(evalTime, item.t, item.endT));
        const dist = active ? Math.abs(finger!.pitch - targetPitch) : 1;
        item.accuracyDist = dist;
        item.tracking = active && dist <= MELODY_TOL.good;
      } else {
        item.tracking = false;
      }

      for (const tk of item.ticks) {
        if (tk.state !== 'pending') continue;
        if (evalTime < tk.t) break;
        const dist = active ? Math.abs(finger!.pitch - tk.pitch) : 1;
        const rating = ratePitchDistance(dist);
        if (rating) {
          tk.state = 'hit';
          tk.rating = rating;
          events.push({ kind: 'tick', hand: item.hand, rating, pitch: tk.pitch, item, isRibbon: true });
        } else {
          tk.state = 'miss';
          tk.rating = 'miss';
          events.push({ kind: 'miss', hand: item.hand, rating: 'miss', pitch: tk.pitch, item, isRibbon: true });
        }
      }

      if (evalTime > item.endT + 0.08) {
        item.tracking = false;
        item.state = 'done';
      }
    }
  }

  return events;
}