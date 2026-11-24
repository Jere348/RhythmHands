#!/usr/bin/env node
/**
 * Deterministic chart generator for "Beethoven Virus" (BanYa, 156 BPM).
 * Writes songs/beethoven-virus/{easy,normal,hard}.json.
 *
 * Musical structure (beats 8..276, 4/4 time, song ends at 280):
 *   1. Intro (8..30)            — Quiet, sparse pulse (energy rising at 16)
 *   2. Build-up (32..62)        — Full energy entry, rising rhythmic drive
 *   3. Main Theme A (64..126)   — Iconic minor melody & strong accents
 *   4. Virtuoso Runs (128..206) — Fast alternating figures & phrase highlights
 *   5. Breakdown (208..238)     — Quieter legato interlude (mostly open-palm, sparse)
 *   6. Final Climax (240..276)  — Dense rebuild & finale ending on downbeat 276
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SONG_DIR = path.resolve(__dirname, '../songs/beethoven-virus');

function finalizeNotes(rawNotes) {
  const sorted = [...rawNotes].sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  return { notes: sorted };
}

// ============================================================================
// EASY CHART (Target: 60-90 notes, ~8% peace, no simultaneous notes,
// same-hand gap >= 2, same-hand peace gap >= 3, bomb lane clear > beat+1.5)
// ============================================================================
function buildEasy() {
  const notes = [];
  const add = (beat, lane, type) => notes.push([beat, lane, type]);

  // 1. Intro (beats 8..30): sparse hits on downbeats, rising slightly at 16 (7 notes)
  add(8, 0, 'open');
  add(12, 3, 'open');
  add(16, 1, 'fist');
  add(20, 2, 'open');
  add(24, 0, 'fist');
  add(28, 3, 'open');
  add(30, 1, 'peace');

  // 2. Build-up (beats 32..62): steady 3-4 beat pulse (9 notes)
  add(32, 2, 'fist');
  add(36, 0, 'open');
  add(40, 3, 'open');
  add(44, 1, 'fist');
  add(48, 2, 'open');
  add(52, 0, 'open');
  add(56, 3, 'fist');
  add(60, 1, 'fist');
  add(62, 2, 'peace');

  // 3. Main Theme A (beats 64..126): active melody on strong beats (22 notes)
  for (const base of [64, 84, 104]) {
    add(base + 0, 0, 'fist');
    add(base + 2, 2, 'open');
    add(base + 4, 1, 'fist');
    add(base + 8, 3, 'open');
    add(base + 10, 0, 'fist');
    add(base + 12, 2, 'open');
    add(base + 16, 1, 'fist');
  }
  add(124, 3, 'peace');

  // 4. Virtuoso Runs (beats 128..206): flowing 2-4 beat alternation (23 notes)
  for (const base of [128, 148, 168]) {
    add(base + 0, 0, 'fist');
    add(base + 2, 3, 'open');
    add(base + 4, 1, 'fist');
    add(base + 8, 2, 'open');
    add(base + 10, 0, 'open');
    add(base + 12, 3, 'fist');
    add(base + 16, 1, 'fist');
  }
  add(188, 2, 'peace');
  add(192, 0, 'fist');
  add(196, 3, 'open');
  add(200, 1, 'fist');
  add(204, 2, 'peace');

  // 5. Breakdown (beats 208..238): lighter, mostly open-palm, sparse (8 notes)
  add(208, 0, 'open');
  add(212, 3, 'open');
  add(216, 1, 'open');
  add(220, 2, 'open');
  add(224, 0, 'open');
  add(228, 3, 'open');
  add(232, 1, 'open');
  add(236, 2, 'open');

  // 6. Final Climax (beats 240..276): dense energetic finish ending on downbeat 276 (13 notes)
  add(240, 0, 'fist');
  add(244, 3, 'open');
  add(246, 1, 'fist');
  add(248, 2, 'open');
  add(252, 0, 'fist');
  add(256, 3, 'fist');
  add(258, 1, 'open');
  add(260, 2, 'fist');
  add(264, 0, 'peace');
  add(268, 3, 'fist');
  add(270, 1, 'open');
  add(272, 2, 'fist');
  add(276, 0, 'fist'); // Downbeat 276 finish

  return finalizeNotes(notes);
}

// ============================================================================
// NORMAL CHART (Target: 130-180 notes, some two-hand pairs on accents, ~12% peace,
// same-hand gap >= 1, same-hand peace gap >= 1.5, bomb lane clear > beat+1.5)
// ============================================================================
function buildNormal() {
  const notes = [];
  const add = (beat, lane, type) => notes.push([beat, lane, type]);
  const addPair = (beat, leftLane, rightLane, leftType, rightType = leftType) => {
    notes.push([beat, leftLane, leftType]);
    notes.push([beat, rightLane, rightType]);
  };

  // 1. Intro (beats 8..30): quiet sparse opening, rising at 16 (10 notes)
  add(8, 0, 'open');
  add(12, 2, 'open');
  add(14, 1, 'open');
  addPair(16, 0, 3, 'fist');
  add(20, 1, 'open');
  add(22, 2, 'peace');
  add(24, 0, 'fist');
  add(28, 3, 'open');
  add(30, 1, 'fist');

  // 2. Build-up (beats 32..62): steady rhythmic drive (22 notes)
  for (const base of [32, 40, 48]) {
    add(base + 0, 0, 'fist');
    add(base + 1.5, 2, 'open');
    add(base + 2, 1, 'open');
    add(base + 3, 3, 'fist');
    add(base + 4, 0, 'fist');
    add(base + 6, 2, 'peace');
  }
  addPair(56, 1, 3, 'fist');
  add(60, 0, 'open');
  add(62, 2, 'peace');

  // 3. Main Theme A (beats 64..126): melodic pattern + accent pairs (45 notes)
  for (const base of [64, 80, 96]) {
    addPair(base + 0, 0, 3, 'fist');
    add(base + 2, 1, 'open');
    add(base + 4, 2, 'open');
    add(base + 6, 0, 'peace');
    addPair(base + 8, 1, 3, 'fist');
    add(base + 10, 0, 'open');
    add(base + 11, 2, 'open');
    add(base + 12, 1, 'fist');
    add(base + 14, 3, 'open');
  }
  addPair(112, 0, 2, 'fist');
  add(114, 1, 'open');
  add(115, 3, 'open');
  addPair(116, 1, 2, 'fist');
  add(118, 0, 'peace');
  add(120, 3, 'fist');
  add(122, 1, 'open');
  addPair(124, 0, 2, 'fist');
  add(126, 3, 'peace');

  // 4. Virtuoso Runs (beats 128..206): brisk 1-beat hand alternation (52 notes)
  for (const base of [128, 144, 160, 176]) {
    add(base + 0, 0, 'fist');
    add(base + 1, 2, 'open');
    add(base + 2, 1, 'fist');
    add(base + 3, 3, 'open');
    add(base + 4, 0, 'fist');
    add(base + 6, 2, 'peace');
    add(base + 8, 1, 'fist');
    add(base + 9, 3, 'open');
    add(base + 10, 0, 'fist');
    add(base + 11, 2, 'open');
    add(base + 12, 1, 'fist');
    add(base + 14, 3, 'open');
  }
  addPair(192, 0, 3, 'fist');
  add(194, 1, 'open');
  add(196, 2, 'peace');
  add(198, 0, 'open');
  addPair(200, 1, 3, 'fist');
  add(202, 0, 'open');
  add(204, 2, 'fist');
  add(206, 1, 'peace');

  // 5. Breakdown (beats 208..238): lighter, mostly open-palm, sparse weave (12 notes)
  add(208, 0, 'open');
  add(210, 2, 'open');
  add(212, 1, 'open');
  add(216, 3, 'open');
  add(218, 0, 'open');
  add(220, 2, 'peace');
  add(224, 1, 'open');
  add(226, 3, 'open');
  add(228, 0, 'open');
  add(232, 2, 'open');
  add(234, 1, 'open');
  add(236, 3, 'peace');

  // 6. Final Climax (beats 240..276): strong paired accents & finale on 276 (25 notes)
  addPair(240, 0, 2, 'fist');
  add(242, 1, 'open');
  add(243, 3, 'open');
  add(244, 0, 'fist');
  add(246, 2, 'peace');

  addPair(248, 1, 3, 'fist');
  add(250, 0, 'open');
  add(251, 2, 'open');
  add(252, 1, 'fist');
  add(254, 3, 'peace');

  addPair(256, 0, 2, 'fist');
  add(258, 1, 'open');
  add(259, 3, 'fist');
  addPair(260, 0, 2, 'fist');
  add(262, 1, 'peace');

  add(264, 3, 'fist');
  add(266, 0, 'open');
  addPair(268, 1, 2, 'fist');
  add(270, 3, 'open');
  add(272, 0, 'peace');
  add(274, 2, 'fist');
  addPair(276, 1, 3, 'fist'); // Grand finale pair on beat 276

  return finalizeNotes(notes);
}

// ============================================================================
// HARD CHART (Target: 220-300 notes, alternating hands on half-beats in fast
// runs, frequent pairs, ~15% peace, R1-R5 compliant)
// ============================================================================
function buildHard() {
  const notes = [];
  const add = (beat, lane, type) => notes.push([beat, lane, type]);
  const addPair = (beat, leftLane, rightLane, leftType, rightType = leftType) => {
    notes.push([beat, leftLane, leftType]);
    notes.push([beat, rightLane, rightType]);
  };

  // 1. Intro (beats 8..30): sparse & quiet early, rising at beat 16 (15 notes)
  add(8, 0, 'open');
  add(10, 2, 'open');
  add(12, 1, 'peace');
  add(14, 3, 'open');
  addPair(16, 0, 2, 'fist');
  add(18, 1, 'open');
  add(18.5, 3, 'open');
  add(20, 2, 'peace');
  add(22, 0, 'open');
  add(22.5, 3, 'open');
  addPair(24, 1, 2, 'fist');
  add(26, 0, 'open');
  add(28, 3, 'peace');
  add(30, 1, 'fist');

  // 2. Build-up (beats 32..62): driving pulse accelerating into half-beat runs (30 notes)
  for (const base of [32, 40, 48]) {
    addPair(base + 0, 0, 2, 'fist');
    add(base + 1.5, 1, 'open');
    add(base + 2, 3, 'open');
    add(base + 2.5, 0, 'fist');
    add(base + 3, 2, 'open');
    add(base + 3.5, 1, 'fist');
    add(base + 4, 3, 'fist');
    add(base + 6, 0, 'peace');
  }
  addPair(56, 1, 2, 'fist');
  add(57.5, 0, 'open');
  add(58, 3, 'fist');
  addPair(60, 1, 2, 'peace');
  add(62, 0, 'fist');

  // 3. Main Theme A (beats 64..126): intense main theme with alternating half-beats & pairs (69 notes)
  for (const base of [64, 80, 96]) {
    addPair(base + 0, 0, 2, 'fist');
    add(base + 1, 1, 'open');
    add(base + 1.5, 3, 'open');
    add(base + 2, 0, 'fist');
    add(base + 2.5, 2, 'open');
    add(base + 3, 1, 'fist');
    add(base + 3.5, 3, 'open');
    addPair(base + 4.5, 0, 2, 'fist');
    add(base + 6, 1, 'peace');
    add(base + 6.5, 3, 'peace');

    addPair(base + 8, 0, 2, 'fist');
    add(base + 9.5, 1, 'open');
    add(base + 10, 3, 'open');
    add(base + 11, 0, 'fist');
    add(base + 11.5, 2, 'open');
    addPair(base + 12.5, 1, 3, 'fist');
    add(base + 14, 1, 'peace');
  }
  // Theme A Climax (112..126)
  addPair(112, 0, 2, 'fist');
  add(113.5, 1, 'open');
  add(114, 3, 'open');
  add(115, 0, 'fist');
  add(115.5, 2, 'fist');
  addPair(117, 1, 3, 'fist');
  addPair(120, 0, 2, 'fist');
  add(121.5, 1, 'open');
  add(122, 3, 'fist');
  addPair(124, 0, 2, 'peace');
  add(126, 3, 'fist');

  // 4. Virtuoso Runs (beats 128..206): fast half-beat hand alternation (L-R-L-R every 0.5 beat) (103 notes)
  for (const base of [128, 144, 160, 176]) {
    add(base + 0.0, 1, 'fist');
    add(base + 0.5, 3, 'open');
    add(base + 1.0, 0, 'open');
    add(base + 1.5, 2, 'open');
    add(base + 2.0, 1, 'fist');
    add(base + 2.5, 3, 'open');
    add(base + 3.0, 0, 'open');
    add(base + 3.5, 2, 'fist');
    addPair(base + 4.5, 1, 3, 'fist');
    add(base + 6.0, 0, 'peace');
    add(base + 6.5, 2, 'peace');

    add(base + 8.0, 1, 'fist');
    add(base + 8.5, 3, 'open');
    add(base + 9.0, 0, 'open');
    add(base + 9.5, 2, 'open');
    add(base + 10.0, 1, 'fist');
    add(base + 10.5, 3, 'open');
    addPair(base + 12.0, 0, 2, 'fist');
    add(base + 14.0, 1, 'peace');
    add(base + 14.5, 3, 'fist');
  }
  // Runs Climax (192..206)
  addPair(192, 0, 2, 'fist');
  add(193.5, 1, 'open');
  add(194, 3, 'open');
  add(195, 0, 'fist');
  add(195.5, 2, 'fist');
  addPair(197, 1, 3, 'peace');
  addPair(200, 0, 2, 'fist');
  add(201.5, 1, 'open');
  add(202, 3, 'open');
  add(203, 0, 'fist');
  add(203.5, 2, 'fist');
  addPair(205, 1, 3, 'peace');

  // 5. Breakdown (beats 208..238): lighter, mostly open-palm, sparse legato interlude (16 notes)
  add(208, 0, 'open');
  add(210, 2, 'open');
  add(212, 1, 'open');
  add(214, 3, 'open');
  add(216, 0, 'peace');
  add(218, 2, 'open');
  add(220, 1, 'open');
  add(222, 3, 'open');
  add(224, 0, 'open');
  add(226, 2, 'peace');
  add(228, 1, 'open');
  add(230, 3, 'open');
  add(232, 0, 'open');
  add(234, 2, 'open');
  add(236, 1, 'open');
  add(238, 3, 'open');

  // 6. Final Climax (beats 240..276): dense rebuild ending on strong downbeat 276 (46 notes)
  for (const base of [240, 252]) {
    addPair(base + 0, 1, 3, 'fist');
    add(base + 1, 0, 'open');
    add(base + 1.5, 2, 'open');
    add(base + 2, 1, 'fist');
    add(base + 2.5, 3, 'open');
    add(base + 3, 0, 'fist');
    add(base + 3.5, 2, 'fist');
    addPair(base + 5, 1, 3, 'peace');
    addPair(base + 7, 0, 2, 'fist');
    add(base + 8.5, 1, 'open');
    add(base + 9, 3, 'fist');
    addPair(base + 10.5, 0, 2, 'fist');
  }
  // Coda (264..276)
  addPair(264, 1, 3, 'peace');
  add(266, 0, 'fist');
  add(266.5, 2, 'open');
  add(267, 1, 'open');
  add(267.5, 3, 'open');
  add(268, 0, 'fist');
  add(268.5, 2, 'open');
  add(269, 1, 'fist');
  add(269.5, 3, 'fist');
  addPair(271, 0, 2, 'peace');
  add(273, 1, 'fist');
  add(273.5, 3, 'fist');
  add(274, 0, 'fist');
  add(274.5, 2, 'fist');
  addPair(276, 1, 3, 'fist'); // Downbeat 276 finish

  return finalizeNotes(notes);
}

function main() {
  const charts = {
    'easy.json': buildEasy(),
    'normal.json': buildNormal(),
    'hard.json': buildHard(),
  };

  for (const [filename, data] of Object.entries(charts)) {
    const outPath = path.join(SONG_DIR, filename);
    fs.writeFileSync(outPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
    console.log(`Wrote ${outPath} (${data.notes.length} notes)`);
  }
}

main();
