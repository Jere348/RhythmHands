#!/usr/bin/env node
/**
 * Generates expressive 2-finger independent melody charts for "Beethoven Virus" (156 BPM).
 * Writes songs/beethoven-virus/melody-{easy,normal,hard}.json.
 *
 * Pitch values are normalized in [0.10 .. 0.90] (0.10 = low/grave, 0.50 = mid, 0.90 = high/agudo).
 * Left hand (cyan) plays basslines, harmonic holds, counter-melodies & mirror answers.
 * Right hand (pink) plays the soaring Beethoven Pathétique Rondo lead melody & runs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SONG_DIR = path.resolve(__dirname, '../songs/beethoven-virus');

const r2 = (v) => Math.round(v * 100) / 100;

function makeBuilder() {
  const notes = [];
  const orb = (hand, beat, pitch) => notes.push({ hand, kind: 'orb', beat, pitch: r2(pitch) });
  const ribbon = (hand, points) => notes.push({
    hand,
    kind: 'ribbon',
    points: points.map(([b, p]) => [b, r2(p)]),
  });
  const finish = () => {
    notes.sort((a, b) => {
      const ba = a.kind === 'ribbon' ? a.points[0][0] : a.beat;
      const bb = b.kind === 'ribbon' ? b.points[0][0] : b.beat;
      return ba !== bb ? ba - bb : (a.hand < b.hand ? -1 : 1);
    });
    return { mode: 'melody', notes };
  };
  return { orb, ribbon, finish };
}

// ============================================================================
// EASY — Smooth, readable melodies & gentle 2-finger waves (great first play!)
// ============================================================================
function buildMelodyEasy() {
  const { orb, ribbon, finish } = makeBuilder();

  // 1. Intro (8..30): warm alternating melodic arches
  ribbon('left', [[8, 0.28], [11, 0.48]]);
  ribbon('right', [[12, 0.52], [15, 0.78]]);
  ribbon('left', [[16, 0.35], [19, 0.22]]);
  ribbon('right', [[20, 0.65], [23, 0.85]]);
  orb('left', 24, 0.30);
  orb('right', 26, 0.60);
  ribbon('left', [[28, 0.32], [30, 0.55]]);
  ribbon('right', [[28, 0.68], [30, 0.85]]);

  // 2. Build-up (32..62): bass anchor on left + climbing melody on right
  ribbon('left', [[32, 0.22], [36, 0.22]]);
  orb('right', 32, 0.55);
  orb('right', 35, 0.72);
  ribbon('right', [[38, 0.78], [41, 0.48]]);
  ribbon('left', [[42, 0.26], [46, 0.44]]);
  orb('right', 44, 0.65);
  orb('right', 47, 0.82);
  ribbon('left', [[48, 0.24], [52, 0.24]]);
  ribbon('right', [[50, 0.84], [54, 0.50]]);
  orb('left', 56, 0.30);
  orb('right', 56, 0.70);
  ribbon('left', [[58, 0.30], [62, 0.65]]);
  ribbon('right', [[58, 0.60], [62, 0.88]]);

  // 3. Main Theme A (64..126): iconic Pathétique melody arches
  for (const base of [64, 84, 104]) {
    ribbon('left', [[base + 0, 0.25], [base + 4, 0.25]]);
    ribbon('right', [[base + 0, 0.84], [base + 3, 0.68], [base + 6, 0.45]]);
    orb('left', base + 8, 0.35);
    ribbon('right', [[base + 8, 0.52], [base + 11, 0.86]]);
    ribbon('left', [[base + 12, 0.40], [base + 16, 0.24]]);
    orb('right', base + 14, 0.70);
    orb('right', base + 17, 0.50);
  }
  ribbon('left', [[124, 0.28], [126, 0.55]]);
  ribbon('right', [[124, 0.72], [126, 0.88]]);

  // 4. Virtuoso Runs (128..206): fun alternating up/down waves
  for (const base of [128, 152, 176]) {
    ribbon('right', [[base + 0, 0.42], [base + 4, 0.86]]);
    orb('left', base + 2, 0.26);
    ribbon('left', [[base + 6, 0.24], [base + 10, 0.72]]);
    orb('right', base + 8, 0.76);
    // Gentle contrary wave (left down, right up)
    ribbon('left', [[base + 12, 0.70], [base + 16, 0.25]]);
    ribbon('right', [[base + 12, 0.35], [base + 16, 0.82]]);
    orb('left', base + 19, 0.45);
    orb('right', base + 21, 0.62);
  }
  ribbon('left', [[200, 0.30], [204, 0.60]]);
  ribbon('right', [[200, 0.75], [204, 0.45]]);

  // 5. Breakdown (208..238): floating harmonic ribbons
  ribbon('left', [[208, 0.35], [214, 0.62], [220, 0.38]]);
  ribbon('right', [[210, 0.75], [216, 0.48], [222, 0.80]]);
  ribbon('left', [[224, 0.28], [230, 0.54]]);
  ribbon('right', [[226, 0.72], [232, 0.86]]);
  orb('left', 235, 0.40);
  orb('right', 237, 0.68);

  // 6. Final Climax (240..276): energetic sweeping finale
  ribbon('left', [[240, 0.24], [244, 0.52]]);
  ribbon('right', [[240, 0.78], [244, 0.52]]);
  orb('left', 246, 0.30);
  orb('right', 248, 0.74);
  ribbon('left', [[250, 0.22], [254, 0.70]]);
  ribbon('right', [[250, 0.82], [254, 0.36]]);
  orb('left', 257, 0.50);
  orb('right', 259, 0.78);
  ribbon('left', [[262, 0.28], [266, 0.64]]);
  ribbon('right', [[262, 0.62], [266, 0.88]]);
  orb('left', 269, 0.40);
  orb('right', 271, 0.72);
  // Grand dual climb to beat 276!
  ribbon('left', [[273, 0.30], [276, 0.86]]);
  ribbon('right', [[273, 0.30], [276, 0.86]]);

  return finish();
}

// ============================================================================
// NORMAL — True 2-finger independence: left bass/harmony vs right soaring lead
// ============================================================================
function buildMelodyNormal() {
  const { orb, ribbon, finish } = makeBuilder();

  // 1. Intro (8..30): expressive call & response building into dual harmony
  ribbon('left', [[8, 0.24], [11, 0.46]]);
  orb('right', 12, 0.62);
  ribbon('right', [[14, 0.68], [17, 0.86], [19, 0.54]]);
  ribbon('left', [[16, 0.22], [20, 0.34]]);
  orb('left', 22, 0.48);
  orb('right', 22, 0.78);
  orb('left', 24, 0.24);
  orb('right', 25, 0.64);
  orb('left', 26, 0.38);
  ribbon('right', [[27, 0.58], [30, 0.88]]);
  ribbon('left', [[28, 0.25], [30, 0.55]]);

  // 2. Build-up (32..62): left finger drives low bass ribbons while right plays melodies!
  for (const base of [32, 42, 52]) {
    ribbon('left', [[base + 0, 0.20], [base + 4, 0.20]]);
    orb('right', base + 0, 0.62);
    orb('right', base + 1.5, 0.76);
    orb('right', base + 3, 0.88);
    ribbon('right', [[base + 4.5, 0.82], [base + 7, 0.44]]);
    orb('left', base + 5.5, 0.38);
    orb('left', base + 7.5, 0.52);
    orb('right', base + 8.5, 0.66);
  }
  ribbon('left', [[60, 0.24], [62.5, 0.68]]);
  ribbon('right', [[60, 0.52], [62.5, 0.90]]);

  // 3. Main Theme A (64..126): authentic Pathétique melody contour (high C6->B5->A5->E5->G5->C6!)
  for (const base of [64, 80, 96]) {
    // Left holds low Ab2/C2/G2 bass pulse while right traces high descending melody
    ribbon('left', [[base + 0, 0.24], [base + 5, 0.24]]);
    ribbon('right', [[base + 0, 0.88], [base + 2, 0.80], [base + 4, 0.66], [base + 6, 0.44]]);
    orb('left', base + 6.5, 0.16);
    orb('right', base + 7.5, 0.30);

    // Rising answer: left climbs smoothly while right hops high peaks
    ribbon('left', [[base + 8, 0.22], [base + 11, 0.56]]);
    orb('right', base + 8, 0.76);
    orb('right', base + 9.5, 0.58);
    orb('right', base + 11, 0.88);

    // Independent counterpoint
    orb('left', base + 12.5, 0.32);
    ribbon('right', [[base + 12.5, 0.74], [base + 15, 0.48]]);
    orb('left', base + 14.5, 0.46);
  }
  // Theme A climax (112..126): twin contrary motion!
  ribbon('left', [[112, 0.20], [115, 0.76]]);
  ribbon('right', [[112, 0.86], [115, 0.34]]);
  orb('left', 117, 0.62);
  orb('right', 117, 0.58);
  ribbon('left', [[119, 0.74], [122, 0.24]]);
  ribbon('right', [[119, 0.38], [122, 0.88]]);
  orb('left', 124, 0.42);
  orb('right', 124, 0.74);
  ribbon('left', [[125, 0.30], [126.5, 0.66]]);
  ribbon('right', [[125, 0.60], [126.5, 0.90]]);

  // 4. Virtuoso Runs (128..206): independent alternating waves & arpeggio climbs!
  for (const base of [128, 144, 160, 176]) {
    // Left holds high harmonic ribbon while right plays rising bass/mid orbs!
    ribbon('left', [[base + 0, 0.78], [base + 4, 0.62]]);
    orb('right', base + 0, 0.24);
    orb('right', base + 1.5, 0.44);
    orb('right', base + 3, 0.68);
    orb('right', base + 4.5, 0.86);

    // Swap roles! Right holds soaring high ribbon while left dances below!
    ribbon('right', [[base + 6, 0.86], [base + 10, 0.70]]);
    orb('left', base + 6, 0.20);
    orb('left', base + 7.5, 0.42);
    orb('left', base + 9, 0.26);
    orb('left', base + 10.5, 0.54);

    // Mirror contrary wave crossing!
    ribbon('left', [[base + 12, 0.24], [base + 14.5, 0.80]]);
    ribbon('right', [[base + 12, 0.82], [base + 14.5, 0.28]]);
  }
  // Runs climax (192..206)
  orb('left', 192, 0.24); orb('right', 192, 0.84);
  orb('left', 194, 0.52); orb('right', 194, 0.52);
  orb('left', 196, 0.82); orb('right', 196, 0.24);
  ribbon('left', [[198, 0.72], [201, 0.32], [204, 0.64]]);
  ribbon('right', [[198, 0.32], [201, 0.78], [204, 0.42]]);
  orb('left', 206, 0.46);
  orb('right', 206, 0.72);

  // 5. Breakdown (208..238): dreamy floating dual sine waves
  ribbon('left', [[208, 0.30], [212, 0.64], [216, 0.36], [220, 0.70]]);
  ribbon('right', [[208, 0.76], [212, 0.44], [216, 0.84], [220, 0.50]]);
  ribbon('left', [[224, 0.26], [228, 0.52], [232, 0.28]]);
  ribbon('right', [[224, 0.68], [228, 0.88], [232, 0.62]]);
  orb('left', 235, 0.38);
  orb('right', 236, 0.78);
  orb('left', 237.5, 0.54);
  orb('right', 238.5, 0.86);

  // 6. Final Climax (240..276): exhilarating 2-finger symphony finale!
  for (const base of [240, 252]) {
    ribbon('left', [[base + 0, 0.22], [base + 4, 0.48]]);
    orb('right', base + 0, 0.84);
    orb('right', base + 1.5, 0.62);
    orb('right', base + 3, 0.88);
    ribbon('right', [[base + 5, 0.86], [base + 8, 0.40]]);
    orb('left', base + 5.5, 0.72);
    orb('left', base + 7, 0.36);
    orb('left', base + 9, 0.24);
    orb('right', base + 9, 0.74);
    ribbon('left', [[base + 10, 0.26], [base + 11.5, 0.64]]);
    ribbon('right', [[base + 10, 0.72], [base + 11.5, 0.88]]);
  }
  // Coda (264..276)
  ribbon('left', [[264, 0.76], [267, 0.26]]);
  ribbon('right', [[264, 0.28], [267, 0.84]]);
  orb('left', 269, 0.35); orb('right', 269, 0.70);
  orb('left', 270.5, 0.55); orb('right', 270.5, 0.55);
  orb('left', 272, 0.25); orb('right', 272, 0.84);
  // Epic synchronized ascent to beat 276!
  ribbon('left', [[273.5, 0.26], [276, 0.90]]);
  ribbon('right', [[273.5, 0.26], [276, 0.90]]);

  return finish();
}

// ============================================================================
// HARD — Virtuoso independent 2-finger counterpoint, rapid runs & dual waves
// ============================================================================
function buildMelodyHard() {
  const { orb, ribbon, finish } = makeBuilder();

  // 1. Intro (8..30): crisp alternating melodies + early 2-hand independence
  ribbon('left', [[8, 0.24], [11, 0.50]]);
  orb('right', 10, 0.72);
  orb('right', 12, 0.86);
  ribbon('right', [[13, 0.82], [16, 0.42]]);
  orb('left', 13, 0.30);
  orb('left', 15, 0.20);
  ribbon('left', [[16.5, 0.22], [19.5, 0.66]]);
  orb('right', 17.5, 0.60);
  orb('right', 19, 0.84);
  orb('left', 21, 0.42); orb('right', 21, 0.68);
  orb('left', 22.5, 0.22); orb('right', 23.5, 0.88);
  ribbon('left', [[24.5, 0.28], [27, 0.62]]);
  ribbon('right', [[24.5, 0.84], [27, 0.44]]);
  ribbon('left', [[28, 0.25], [30.5, 0.72]]);
  ribbon('right', [[28, 0.55], [30.5, 0.90]]);

  // 2. Build-up (32..62): rapid melody hops while opposite finger rides wave ribbons
  for (const base of [32, 42, 52]) {
    ribbon('left', [[base + 0, 0.20], [base + 2.5, 0.42], [base + 5, 0.20]]);
    orb('right', base + 0, 0.64);
    orb('right', base + 1, 0.78);
    orb('right', base + 2, 0.90);
    orb('right', base + 3, 0.72);
    orb('right', base + 4, 0.54);
    ribbon('right', [[base + 5.5, 0.86], [base + 8.5, 0.40]]);
    orb('left', base + 6, 0.30);
    orb('left', base + 7, 0.52);
    orb('left', base + 8, 0.74);
    orb('left', base + 9, 0.36);
    orb('right', base + 9.5, 0.78);
  }
  ribbon('left', [[62, 0.22], [63.5, 0.68]]);
  ribbon('right', [[62, 0.58], [63.5, 0.90]]);

  // 3. Main Theme A (64..126): full Beethoven Pathétique lead + independent bass counterpoint
  for (const base of [64, 80, 96]) {
    // High dramatic descent on right + pulsing bass ribbon/orbs on left
    ribbon('left', [[base + 0, 0.24], [base + 3, 0.16], [base + 6, 0.30]]);
    ribbon('right', [[base + 0, 0.90], [base + 1.5, 0.82], [base + 3, 0.70], [base + 4.5, 0.52], [base + 6, 0.32]]);
    orb('left', base + 7, 0.48);
    orb('right', base + 7, 0.66);

    // Rapid arpeggio climb on right while left sweeps downward
    ribbon('left', [[base + 8, 0.72], [base + 11.5, 0.22]]);
    orb('right', base + 8, 0.42);
    orb('right', base + 9, 0.60);
    orb('right', base + 10, 0.78);
    orb('right', base + 11, 0.90);

    // Opposite swap: right holds high trill-wave while left taps rhythmic bass jumps
    ribbon('right', [[base + 12, 0.84], [base + 13.5, 0.66], [base + 15, 0.86]]);
    orb('left', base + 12.5, 0.20);
    orb('left', base + 13.5, 0.46);
    orb('left', base + 14.5, 0.24);
    orb('left', base + 15.5, 0.58);
  }
  // Theme A climax (112..126)
  ribbon('left', [[112, 0.20], [114.5, 0.84], [117, 0.28]]);
  ribbon('right', [[112, 0.88], [114.5, 0.26], [117, 0.86]]);
  orb('left', 118.5, 0.56); orb('right', 118.5, 0.56);
  orb('left', 119.5, 0.24); orb('right', 119.5, 0.86);
  orb('left', 120.5, 0.78); orb('right', 120.5, 0.28);
  ribbon('left', [[122, 0.74], [124.5, 0.24]]);
  ribbon('right', [[122, 0.34], [124.5, 0.88]]);
  orb('left', 126, 0.44); orb('right', 126, 0.76);

  // 4. Virtuoso Runs (128..206): fast 1-beat independent runs & weaving double ribbons!
  for (const base of [128, 144, 160, 176]) {
    // Left rides high wave while right runs rapid scale up & down
    ribbon('left', [[base + 0, 0.80], [base + 2.5, 0.58], [base + 5, 0.82]]);
    orb('right', base + 0, 0.22);
    orb('right', base + 1, 0.38);
    orb('right', base + 2, 0.56);
    orb('right', base + 3, 0.74);
    orb('right', base + 4, 0.90);
    orb('right', base + 5, 0.64);

    // Swap: right rides high wave while left plays staccato bass run!
    ribbon('right', [[base + 6.5, 0.88], [base + 9, 0.62], [base + 11.5, 0.86]]);
    orb('left', base + 6.5, 0.20);
    orb('left', base + 7.5, 0.42);
    orb('left', base + 8.5, 0.24);
    orb('left', base + 9.5, 0.58);
    orb('left', base + 10.5, 0.32);
    orb('left', base + 11.5, 0.72);

    // Fast scissor cross!
    ribbon('left', [[base + 13, 0.22], [base + 15, 0.86]]);
    ribbon('right', [[base + 13, 0.86], [base + 15, 0.22]]);
  }
  // Runs climax (192..206)
  for (let i = 0; i < 6; i++) {
    const b = 192 + i * 1.5;
    orb('left', b, i % 2 === 0 ? 0.22 : 0.78);
    orb('right', b, i % 2 === 0 ? 0.84 : 0.28);
  }
  ribbon('left', [[201, 0.24], [203.5, 0.76], [206, 0.34]]);
  ribbon('right', [[201, 0.84], [203.5, 0.32], [206, 0.82]]);

  // 5. Breakdown (208..238): intricate floating counterpoint ribbons
  ribbon('left', [[208, 0.28], [211, 0.68], [214, 0.34], [217, 0.76], [220, 0.40]]);
  ribbon('right', [[208, 0.80], [211, 0.42], [214, 0.86], [217, 0.48], [220, 0.88]]);
  ribbon('left', [[223, 0.22], [226, 0.56], [229, 0.26], [232, 0.66]]);
  ribbon('right', [[223, 0.66], [226, 0.90], [229, 0.52], [232, 0.84]]);
  orb('left', 234, 0.30); orb('right', 234.5, 0.74);
  orb('left', 235.5, 0.54); orb('right', 236, 0.88);
  orb('left', 237, 0.24); orb('right', 237.5, 0.64);
  orb('left', 238.5, 0.68); orb('right', 238.5, 0.86);

  // 6. Final Climax (240..276): full virtuoso showdown!
  for (const base of [240, 252]) {
    ribbon('left', [[base + 0, 0.20], [base + 2, 0.52], [base + 4, 0.24]]);
    orb('right', base + 0, 0.86);
    orb('right', base + 1, 0.64);
    orb('right', base + 2, 0.88);
    orb('right', base + 3, 0.52);
    orb('right', base + 4, 0.76);

    ribbon('right', [[base + 5.5, 0.88], [base + 7.5, 0.44], [base + 9.5, 0.84]]);
    orb('left', base + 5.5, 0.78);
    orb('left', base + 6.5, 0.48);
    orb('left', base + 7.5, 0.22);
    orb('left', base + 8.5, 0.60);
    orb('left', base + 9.5, 0.30);

    orb('left', base + 10.5, 0.24); orb('right', base + 10.5, 0.86);
    orb('left', base + 11.25, 0.66); orb('right', base + 11.25, 0.44);
  }
  // Coda (264..276)
  ribbon('left', [[264, 0.82], [266.5, 0.22]]);
  ribbon('right', [[264, 0.22], [266.5, 0.86]]);
  orb('left', 268, 0.30); orb('right', 268, 0.82);
  orb('left', 269, 0.56); orb('right', 269, 0.56);
  orb('left', 270, 0.82); orb('right', 270, 0.30);
  orb('left', 271, 0.24); orb('right', 271, 0.86);
  orb('left', 272, 0.48); orb('right', 272, 0.68);
  // Grand finale double sweep to peak!
  ribbon('left', [[273, 0.20], [274.5, 0.58], [276, 0.92]]);
  ribbon('right', [[273, 0.20], [274.5, 0.58], [276, 0.92]]);

  return finish();
}

function main() {
  const charts = {
    'melody-easy.json': buildMelodyEasy(),
    'melody-normal.json': buildMelodyNormal(),
    'melody-hard.json': buildMelodyHard(),
  };
  for (const [filename, data] of Object.entries(charts)) {
    const outPath = path.join(SONG_DIR, filename);
    fs.writeFileSync(outPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
    const orbs = data.notes.filter((n) => n.kind === 'orb').length;
    const ribbons = data.notes.filter((n) => n.kind === 'ribbon').length;
    console.log(`Wrote ${outPath} (${data.notes.length} items: ${orbs} orbs, ${ribbons} ribbons)`);
  }
}

main();
