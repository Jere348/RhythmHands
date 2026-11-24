// Pure chart/judgement logic (no DOM). Tested by tools/test-chart.mjs
export const WINDOWS = { perfect: 0.09, great: 0.15, good: 0.22 }; // seconds, either side
export const POINTS = { perfect: 300, great: 200, good: 100 };

// song: song.json, chart: {notes:[[beat,lane,type]]} -> sorted note objects; every peace note gets a bomb behind it.
export function buildNotes(song, chart) {
  const spb = 60 / song.bpm;
  const gap = song.bombGap ?? 1;
  const notes = [];
  for (const [beat, lane, type] of chart.notes) {
    const n = { t: (song.offset || 0) + beat * spb, lane, type, state: 'pending' };
    notes.push(n);
    if (type === 'peace') notes.push(n.bomb = { t: n.t + gap * spb, lane, type: 'bomb', state: 'pending', parent: n });
  }
  return notes.sort((a, b) => a.t - b.t);
}

// Nearest pending note of this type in this lane within the widest window, or null.
export function judge(notes, lane, type, t) {
  let best = null;
  for (const n of notes) {
    if (n.t - t > WINDOWS.good) break;
    if (n.state !== 'pending' || n.lane !== lane || n.type !== type) continue;
    const d = Math.abs(n.t - t);
    if (d <= WINDOWS.good && (!best || d < Math.abs(best.t - t))) best = n;
  }
  if (!best) return null;
  const d = Math.abs(best.t - t);
  return { note: best, rating: d <= WINDOWS.perfect ? 'perfect' : d <= WINDOWS.great ? 'great' : 'good', offset: t - best.t };
}
