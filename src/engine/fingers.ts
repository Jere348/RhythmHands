export interface Landmark {
  x: number;
  y: number;
  z?: number;
}

export interface RawHandInput {
  lm?: readonly Landmark[] | null;
  world?: readonly Landmark[];
  rescued?: boolean;
}

export interface FingerTip {
  x: number;
  y: number;
  rawX: number;
}

export interface FingerState {
  active: boolean;
  pitch: number;
  rawPitch: number;
  tip: FingerTip | null;
  lm: readonly Landmark[] | null;
  ageMs: number;
}

export type HandSide = 'left' | 'right';
export type FingersState = Record<HandSide, FingerState>;

export interface OneEuroOptions {
  minCutoff?: number;
  beta?: number;
  dCutoff?: number;
}

interface CandidateHand {
  lm: readonly Landmark[];
  tip: FingerTip;
  screenX: number;
  palmX: number;
  palmY: number;
  rawPitch: number;
  rescued: boolean;
}

interface FingerSlot {
  filter: OneEuroFilter;
  active: boolean;
  pitch: number;
  rawPitch: number;
  tip: FingerTip | null;
  lm: readonly Landmark[] | null;
  seenAt: number;
}

const HOLD_GRACE_MS = 320;
const CONTINUITY_MS = 450;

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

const emptyFingers = (): FingersState => ({
  left: { active: false, pitch: 0.5, rawPitch: 0.5, tip: null, lm: null, ageMs: Infinity },
  right: { active: false, pitch: 0.5, rawPitch: 0.5, tip: null, lm: null, ageMs: Infinity },
});

export class OneEuroFilter {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;
  private xPrev: number | null = null;
  private dxPrev = 0;
  private tPrev: number | null = null;

  constructor({ minCutoff = 2.8, beta = 0.18, dCutoff = 1.6 }: OneEuroOptions = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }

  private static alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  filter(x: number, tMs: number): number {
    if (this.xPrev === null || this.tPrev === null) {
      this.xPrev = x;
      this.dxPrev = 0;
      this.tPrev = tMs;
      return x;
    }
    const dt = Math.max(1 / 240, Math.min(0.15, (tMs - this.tPrev) / 1000));
    this.tPrev = tMs;

    const dx = (x - this.xPrev) / dt;
    const dxHat = OneEuroFilter.alpha(this.dCutoff, dt) * dx + (1 - OneEuroFilter.alpha(this.dCutoff, dt)) * this.dxPrev;
    this.dxPrev = dxHat;

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const xHat = OneEuroFilter.alpha(cutoff, dt) * x + (1 - OneEuroFilter.alpha(cutoff, dt)) * this.xPrev;
    this.xPrev = xHat;
    return xHat;
  }
}

export function computeFingerPitch(lm: readonly Landmark[], rangeScale = 1.0): number {
  const tip = lm[8]!;
  const mcp = lm[5] || lm[0]!;
  const tilt = mcp.y - tip.y;
  const effectiveY = tip.y - tilt * 0.45;
  const span = clamp(0.56 * rangeScale, 0.28, 0.85);
  return clamp(0.5 + (0.47 - effectiveY) / span, 0, 1);
}

export function deduplicateHands(candidates: readonly CandidateHand[]): CandidateHand[] {
  const kept: CandidateHand[] = [];
  for (const cand of candidates) {
    const isDup = kept.some((other) => {
      const tipDist = Math.hypot(cand.screenX - other.screenX, cand.tip.y - other.tip.y);
      const palmDist = Math.hypot(cand.palmX - other.palmX, cand.palmY - other.palmY);
      return tipDist < 0.095 || palmDist < 0.085;
    });
    if (!isDup) kept.push(cand);
  }
  return kept;
}

export class FingerTracker {
  rangeScale: number;
  private slots: Record<HandSide, FingerSlot>;

  constructor({ rangeScale = 1.0 } = {}) {
    this.rangeScale = rangeScale;
    this.slots = { left: this.makeSlot(), right: this.makeSlot() };
  }

  private makeSlot(): FingerSlot {
    return {
      filter: new OneEuroFilter({ minCutoff: 2.8, beta: 0.18, dCutoff: 1.6 }),
      active: false,
      pitch: 0.5,
      rawPitch: 0.5,
      tip: null,
      lm: null,
      seenAt: -1e9,
    };
  }

  reset(): void {
    this.slots.left = this.makeSlot();
    this.slots.right = this.makeSlot();
  }

  update(rawHands: readonly RawHandInput[] | null | undefined, nowMs: number, mirror = true): FingersState {
    const rawCandidates: CandidateHand[] = (rawHands ?? [])
      .filter((h): h is RawHandInput & { lm: readonly Landmark[] } => Boolean(h?.lm && h.lm.length >= 10))
      .map((h) => {
        const tip = h.lm[8]!;
        const palm = h.lm[9] || h.lm[0]!;
        const screenX = mirror ? 1 - tip.x : tip.x;
        const palmX = mirror ? 1 - palm.x : palm.x;
        return {
          lm: h.lm,
          tip: { x: screenX, y: tip.y, rawX: tip.x },
          screenX,
          palmX,
          palmY: palm.y,
          rawPitch: computeFingerPitch(h.lm, this.rangeScale),
          rescued: Boolean(h.rescued),
        };
      })
      .sort((a, b) => Number(a.rescued) - Number(b.rescued));

    const candidates = deduplicateHands(rawCandidates);
    const assigned: Record<HandSide, CandidateHand | null> = { left: null, right: null };

    if (candidates.length >= 2) {
      candidates.sort((a, b) => a.screenX - b.screenX);
      assigned.left = candidates[0]!;
      assigned.right = candidates[candidates.length - 1]!;
    } else if (candidates.length === 1) {
      const only = candidates[0]!;
      const leftRecent = nowMs - this.slots.left.seenAt < CONTINUITY_MS && Boolean(this.slots.left.tip);
      const rightRecent = nowMs - this.slots.right.seenAt < CONTINUITY_MS && Boolean(this.slots.right.tip);

      if (leftRecent && !rightRecent && Math.abs(only.screenX - this.slots.left.tip!.x) < 0.24) {
        assigned.left = only;
      } else if (rightRecent && !leftRecent && Math.abs(only.screenX - this.slots.right.tip!.x) < 0.24) {
        assigned.right = only;
      } else if (leftRecent && rightRecent) {
        const dL = Math.abs(only.screenX - this.slots.left.tip!.x);
        const dR = Math.abs(only.screenX - this.slots.right.tip!.x);
        const side: HandSide = Math.abs(dL - dR) > 0.08 ? (dL < dR ? 'left' : 'right') : (only.screenX < 0.5 ? 'left' : 'right');
        assigned[side] = only;
      } else {
        assigned[only.screenX < 0.5 ? 'left' : 'right'] = only;
      }
    }

    const out = emptyFingers();
    for (const side of ['left', 'right'] as const) {
      const slot = this.slots[side];
      const match = assigned[side];
      if (match) {
        if (nowMs - slot.seenAt > 500) slot.filter.reset();
        slot.pitch = clamp(slot.filter.filter(match.rawPitch, nowMs), 0, 1);
        slot.rawPitch = match.rawPitch;
        slot.tip = match.tip;
        slot.lm = match.lm;
        slot.active = true;
        slot.seenAt = nowMs;
      } else {
        slot.active = nowMs - slot.seenAt <= HOLD_GRACE_MS;
        slot.lm = null;
      }

      out[side] = {
        active: slot.active,
        pitch: slot.pitch,
        rawPitch: slot.rawPitch,
        tip: slot.tip,
        lm: slot.lm,
        ageMs: nowMs - slot.seenAt,
      };
    }

    return out;
  }
}