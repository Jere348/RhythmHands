// Pure 2-finger melody chart & continuous pitch judgement engine (no DOM, testable in Node).
// Supports:
//   - "orb": single rhythmic pitch target at (beat, pitch) on 'left' or 'right' finger
//   - "ribbon": continuous hold or rising/falling melodic slide across [[beat, pitch], ...]

export const MELODY_TOL = {
  perfect: 0.125, // vertical normalized pitch distance (on 0..1 staff)
  great: 0.205,
  good: 0.285,
};

export const MELODY_TIME = {
  early: 0.10, // seconds before beat where entering sweet spot can snap-hit
  late: 0.13,  // seconds after beat before resolving/missing an orb
};

export const MELODY_POINTS = {
  orb: { perfect: 300, great: 200, good: 100 },
  tick: { perfect: 120, great: 80, good: 40 },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Smooth cosine interpolation between ribbon keyframes for liquid melodic curves.
export function sampleRibbonPitch(points, t) {
  if (!points.length) return 0.5;
  if (t <= points[0].t) return points[0].pitch;
  const last = points[points.length - 1];
  if (t >= last.t) return last.pitch;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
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

// Builds runtime melody items from a melody chart JSON:
//   chart = { mode: 'melody', notes: [{ hand, kind:'orb', beat, pitch } | { hand, kind:'ribbon', points:[[beat,pitch],...] }] }
export function buildMelodyChart(song, chart) {
  const spb = 60 / song.bpm;
  const off = song.offset || 0;
  const items = [];
  let totalJudgements = 0;

  for (const raw of chart.notes || []) {
    const hand = raw.hand === 'right' ? 'right' : 'left';
    if (raw.kind === 'ribbon' && Array.isArray(raw.points) && raw.points.length >= 2) {
      const pts = raw.points
        .map(([beat, pitch]) => ({
          beat,
          t: off + beat * spb,
          pitch: clamp(Number(pitch), 0.06, 0.94),
        }))
        .sort((a, b) => a.t - b.t);
      const startBeat = pts[0].beat;
      const endBeat = pts[pts.length - 1].beat;
      const ticks = [];
      // Place scoring checkpoints every 0.5 beat along the ribbon (inclusive of start & end)
      const step = 0.5;
      for (let b = startBeat; b <= endBeat + 1e-6; b += step) {
        const tb = Math.min(b, endBeat);
        const t = off + tb * spb;
        ticks.push({
          t,
          pitch: sampleRibbonPitch(pts, t),
          state: 'pending',
          rating: null,
        });
      }
      totalJudgements += ticks.length;
      items.push({
        hand,
        kind: 'ribbon',
        t: pts[0].t,
        endT: pts[pts.length - 1].t,
        pitch: pts[0].pitch,
        endPitch: pts[pts.length - 1].pitch,
        points: pts,
        ticks,
        state: 'pending',   // 'pending' | 'active' | 'done'
        tracking: false,    // true on frames where finger is currently riding inside the ribbon
        accuracyDist: 1,
      });
    } else {
      const beat = Number(raw.beat);
      const pitch = clamp(Number(raw.pitch ?? 0.5), 0.08, 0.92);
      totalJudgements += 1;
      items.push({
        hand,
        kind: 'orb',
        t: off + beat * spb,
        endT: off + beat * spb,
        pitch,
        state: 'pending',   // 'pending' | 'hit' | 'miss'
        bestDist: Infinity,
        bestRating: null,
      });
    }
  }

  items.sort((a, b) => (a.t !== b.t ? a.t - b.t : (a.hand < b.hand ? -1 : 1)));

  // Mark simultaneous dual-hand moments so the renderer can draw harmonic tethers between Left & Right!
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (items[j].t - items[i].t > 0.04) break;
      if (items[i].hand !== items[j].hand) {
        items[i].paired = items[j];
        items[j].paired = items[i];
      }
    }
  }

  return { items, totalJudgements };
}

// Fallback converter so any custom song mod that only ships classic [beat, lane, type] charts still plays great in 2-finger mode.
export function convertClassicToMelody(song, classicChart) {
  const raw = classicChart?.notes || [];
  const pitchMap = {
    fist: [0.22, 0.34, 0.24, 0.36],
    open: [0.46, 0.62, 0.48, 0.64],
    peace: [0.80, 0.88, 0.82, 0.90],
  };
  const notes = [];
  for (let i = 0; i < raw.length; i++) {
    const [beat, lane, type] = raw[i];
    const hand = lane < 2 ? 'left' : 'right';
    const pitch = (pitchMap[type] || pitchMap.open)[lane] ?? 0.5;
    // Turn peace notes into exciting rising melody ribbons!
    if (type === 'peace') {
      notes.push({
        hand,
        kind: 'ribbon',
        points: [[beat, Math.max(0.32, pitch - 0.35)], [beat + 1.0, pitch]],
      });
    } else {
      notes.push({ hand, kind: 'orb', beat, pitch });
    }
  }
  return buildMelodyChart(song, { mode: 'melody', notes });
}

export function ratePitchDistance(dist) {
  if (dist <= MELODY_TOL.perfect) return 'perfect';
  if (dist <= MELODY_TOL.great) return 'great';
  if (dist <= MELODY_TOL.good) return 'good';
  return null;
}

// Steps melody judgement forward for one frame.
// Returns array of events: { kind:'hit'|'miss'|'tick', hand, rating, pitch, x?, item, isRibbon }
export function evaluateMelodyFrame(items, evalTime, fingers) {
  const events = [];

  for (const item of items) {
    if (item.t - evalTime > 0.4) break;
    const finger = fingers[item.hand];
    const active = Boolean(finger?.active);

    if (item.kind === 'orb') {
      if (item.state !== 'pending') continue;
      const dt = evalTime - item.t; // negative = early, positive = late

      if (dt >= -MELODY_TIME.early && dt <= MELODY_TIME.late) {
        if (active) {
          const dist = Math.abs(finger.pitch - item.pitch);
          if (dist < item.bestDist) {
            item.bestDist = dist;
            item.bestRating = ratePitchDistance(dist);
          }
          // Immediate juicy PERFECT snap once we are right on the beat!
          if (dist <= MELODY_TOL.perfect && Math.abs(dt) <= 0.065) {
            item.state = 'hit';
            events.push({ kind: 'hit', hand: item.hand, rating: 'perfect', pitch: item.pitch, item, isRibbon: false });
            continue;
          }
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
    } else if (item.kind === 'ribbon') {
      if (item.state === 'done') continue;

      const inRibbon = evalTime >= item.t - 0.05 && evalTime <= item.endT + 0.06;
      if (inRibbon) {
        item.state = 'active';
        const targetPitch = sampleRibbonPitch(item.points, clamp(evalTime, item.t, item.endT));
        const dist = active ? Math.abs(finger.pitch - targetPitch) : 1;
        item.accuracyDist = dist;
        item.tracking = active && dist <= MELODY_TOL.good;
      } else {
        item.tracking = false;
      }

      for (const tk of item.ticks) {
        if (tk.state !== 'pending') continue;
        if (evalTime < tk.t) break;
        const dist = active ? Math.abs(finger.pitch - tk.pitch) : 1;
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
