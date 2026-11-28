import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FingerTracker, computeFingerPitch, OneEuroFilter } from '../src/engine/fingers.ts';
import {
  buildMelodyChart,
  evaluateMelodyFrame,
  sampleRibbonPitch,
} from '../src/engine/melody.ts';
import { parseChart, parseSongMeta, SONG_FILES } from '../src/engine/level.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function makeHandLm(rawX, tipY, mcpY = tipY) {
  const lm = Array.from({ length: 21 }, () => ({ x: rawX, y: mcpY, z: 0 }));
  lm[5] = { x: rawX, y: mcpY, z: 0 };
  lm[8] = { x: rawX, y: tipY, z: 0 };
  return lm;
}

// 1. Ergonomic fingertip pitch mapping (high / mid / low + tilt sensitivity)
{
  const highUp = computeFingerPitch(makeHandLm(0.25, 0.16, 0.26));
  const midFlat = computeFingerPitch(makeHandLm(0.25, 0.47, 0.47));
  const lowDown = computeFingerPitch(makeHandLm(0.25, 0.72, 0.64));
  assert.ok(highUp > 0.9, `expected high > 0.9, got ${highUp}`);
  assert.ok(midFlat > 0.42 && midFlat < 0.58, `expected mid ~0.5, got ${midFlat}`);
  assert.ok(lowDown < 0.12, `expected low < 0.12, got ${lowDown}`);

  // Tilting index up vs horizontal at same knuckle height raises pitch
  const tiltUp = computeFingerPitch(makeHandLm(0.25, 0.40, 0.52));
  const flat = computeFingerPitch(makeHandLm(0.25, 0.52, 0.52));
  assert.ok(tiltUp > flat + 0.18, `tilt up (${tiltUp}) should be clearly above flat (${flat})`);
}

// 2. Independent Left & Right FingerTracker assignment (mirror ON & OFF) + grace hold
{
  const ft = new FingerTracker();
  // Mirror ON: rawX=0.80 -> screenX=0.20 (LEFT), rawX=0.20 -> screenX=0.80 (RIGHT)
  // Left finger HIGH (0.18), Right finger LOW (0.72) simultaneously!
  const leftHigh = makeHandLm(0.80, 0.18, 0.26);
  const rightLow = makeHandLm(0.20, 0.72, 0.65);

  const f1 = ft.update([{ lm: leftHigh }, { lm: rightLow }], 1000, true);
  assert.equal(f1.left.active, true);
  assert.equal(f1.right.active, true);
  assert.ok(f1.left.pitch > 0.85, 'left finger should be high');
  assert.ok(f1.right.pitch < 0.15, 'right finger should be low');

  // Brief tracking flicker keeps finger active via 320ms grace hold
  const f2 = ft.update([{ lm: leftHigh }], 1250, true);
  assert.equal(f2.right.active, true, 'brief flicker within 320ms should remain active');
  // Long disappearance marks inactive
  const f3 = ft.update([{ lm: leftHigh }], 1420, true);
  assert.equal(f3.right.active, false, 'long absence (>320ms) should deactivate right finger');
  assert.equal(f3.left.active, true, 'left finger remains independent and active');

  // Duplicate overlapping detection on the same physical hand must NOT populate both sides
  const ftDup = new FingerTracker();
  const dup = ftDup.update([
    { lm: leftHigh },
    { lm: makeHandLm(0.79, 0.19, 0.27), rescued: true },
  ], 1000, true);
  assert.equal(dup.left.active, true);
  assert.equal(dup.right.active, false, 'duplicate detection near left hand must not fake right hand');

  // Single-hand temporal continuity: drifting slightly past center keeps same hand slot
  const ftCont = new FingerTracker();
  ftCont.update([{ lm: makeHandLm(0.58, 0.45, 0.45) }], 1000, true); // screenX = 0.42 -> left
  const cont = ftCont.update([{ lm: makeHandLm(0.47, 0.45, 0.45) }], 1050, true); // screenX = 0.53 -> stays left!
  assert.equal(cont.left.active, true, 'single hand drifting slightly across 0.5 stays assigned to left');
  assert.equal(cont.right.active, false);
}

// 3. OneEuroFilter tracks fast jumps without huge lag
{
  const filt = new OneEuroFilter();
  filt.filter(0.2, 0);
  let val = 0.2;
  for (let t = 16; t <= 160; t += 16) val = filt.filter(0.85, t);
  assert.ok(val > 0.72, `expected fast jump response > 0.72, got ${val}`);
}

// 4. Melody chart evaluation: independent orbs + curved ribbons + dual simultaneous chords
{
  const song = { bpm: 120, offset: 0 }; // 0.5s per beat
  const { items, totalJudgements } = buildMelodyChart(song, {
    mode: 'melody',
    notes: [
      { hand: 'left', kind: 'ribbon', points: [[2, 0.2], [4, 0.8]] }, // t=1.0..2.0, ticks at 1.0, 1.25, 1.5, 1.75, 2.0
      { hand: 'right', kind: 'orb', beat: 2, pitch: 0.8 },            // t=1.0 (paired with left!)
      { hand: 'right', kind: 'orb', beat: 4, pitch: 0.2 },            // t=2.0 (right low while left climbed high!)
    ],
  });

  assert.equal(items.length, 3);
  assert.equal(totalJudgements, 7);
  assert.ok(items[0].paired === items[1], 'simultaneous left & right items should be paired');

  // Midpoint of cosine ribbon from 0.2 to 0.8 is 0.5
  assert.ok(Math.abs(sampleRibbonPitch(items[0].points, 1.5) - 0.5) < 0.01);

  const hits = [];
  for (let ms = 900; ms <= 2200; ms += 50) {
    const t = ms / 1000;
    // Left tracks the rising ribbon smoothly while Right stays HIGH for beat 2 then drops LOW for beat 4!
    const leftPitch = sampleRibbonPitch(items[0].points, Math.max(1.0, Math.min(2.0, t)));
    const rightPitch = t < 1.5 ? 0.8 : 0.2;
    const evs = evaluateMelodyFrame(items, t, {
      left: { active: true, pitch: leftPitch },
      right: { active: true, pitch: rightPitch },
    });
    hits.push(...evs);
  }

  assert.equal(hits.length, 7);
  assert.ok(hits.every((e) => e.rating === 'perfect'), `expected all perfect, got ${hits.map((e) => e.rating)}`);
}

// 5. All songs in songs/index.json pass level.ts parsers and build melody items for both hands
{
  const songsDir = path.resolve(__dirname, '../songs');
  const songIds = JSON.parse(fs.readFileSync(path.join(songsDir, 'index.json'), 'utf8'));
  assert.ok(Array.isArray(songIds) && songIds.length > 0, 'songs/index.json must list at least one song');

  for (const songId of songIds) {
    const songDir = path.join(songsDir, songId);
    const metaPath = path.join(songDir, SONG_FILES.meta);
    const chartPath = path.join(songDir, SONG_FILES.chart);
    assert.ok(fs.existsSync(metaPath), `${songId}: missing ${SONG_FILES.meta}`);
    assert.ok(fs.existsSync(chartPath), `${songId}: missing ${SONG_FILES.chart}`);

    const rawMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const rawChart = JSON.parse(fs.readFileSync(chartPath, 'utf8'));
    const meta = parseSongMeta(rawMeta);
    const chart = parseChart(rawChart);

    const built = buildMelodyChart(meta, chart);
    assert.ok(built.items.length > 0, `${songId}: chart produced no melody items`);
    assert.ok(built.totalJudgements > 0, `${songId}: chart produced no judgements`);

    const hasLeft = built.items.some((i) => i.hand === 'left');
    const hasRight = built.items.some((i) => i.hand === 'right');
    assert.ok(hasLeft && hasRight, `${songId}: melody chart must have items for both hands`);

    for (const item of built.items) {
      assert.ok(item.pitch >= 0.05 && item.pitch <= 0.95, `${songId}: pitch out of bounds (${item.pitch})`);
      if (item.kind === 'ribbon') {
        assert.ok(item.endT > item.t, `${songId}: ribbon duration must be positive`);
      }
    }
  }
}

// 6. A stalled frame only scores ribbon ticks within the late window
{
  const { items } = buildMelodyChart({ bpm: 120 }, {
    notes: [{ kind: 'ribbon', points: [[2, 0.5], [7, 0.5]] }],
  });
  const fingers = { left: { active: true, pitch: 0.5 } };
  evaluateMelodyFrame(items, 1, fingers);
  const events = evaluateMelodyFrame(items, 3.5, fingers);
  assert.deepEqual(events.map((e) => e.rating), [...Array(9).fill('miss'), 'perfect']);
}

console.log('melody: all checks passed');
