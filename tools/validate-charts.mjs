#!/usr/bin/env node
/**
 * Chart validator for RythimHands.
 * Reads songs/index.json, each songs/<id>/song.json and every chart it lists,
 * enforces R1..R6, prints a per-chart summary, and exits 1 on any violation.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SONGS_DIR = path.resolve(__dirname, '../songs');

const VALID_TYPES = new Set(['fist', 'open', 'peace']);

function validateChart(chartLabel, difficulty, chartData, songMeta) {
  const violations = [];
  const bpm = songMeta.bpm;
  const bombGap = songMeta.bombGap ?? 1;
  const isEasy = difficulty === 'easy';

  if (!chartData || !Array.isArray(chartData.notes)) {
    violations.push(`${chartLabel} @ beat ?: Chart must have a "notes" array`);
    return { violations, summary: null };
  }

  const notes = chartData.notes;
  const counts = { fist: 0, open: 0, peace: 0 };

  // Track previous note per hand: { beat, type, lane }
  const prevByHand = { left: null, right: null };
  // Track latest peace note beat per lane
  const lastPeaceBeatByLane = [null, null, null, null];

  let prevBeat = -Infinity;
  let prevLane = -Infinity;

  for (let i = 0; i < notes.length; i++) {
    const entry = notes[i];
    if (!Array.isArray(entry) || entry.length !== 3) {
      violations.push(`${chartLabel} @ index ${i}: Note entry must be [beat, lane, type]`);
      continue;
    }

    const [beat, lane, type] = entry;

    // R1: format & sorted check
    const isBeatValid = typeof beat === 'number' && Number.isFinite(beat) && beat >= 4 && (beat * 2) % 1 === 0;
    const isLaneValid = Number.isInteger(lane) && lane >= 0 && lane <= 3;
    const isTypeValid = VALID_TYPES.has(type);

    if (!isBeatValid) {
      violations.push(`${chartLabel} @ beat ${beat}: R1 violation - beat must be a number >= 4 and a multiple of 0.5`);
    }
    if (!isLaneValid) {
      violations.push(`${chartLabel} @ beat ${beat}: R1 violation - lane (${lane}) must be an integer in 0..3`);
    }
    if (!isTypeValid) {
      violations.push(`${chartLabel} @ beat ${beat}: R1 violation - invalid note type "${type}"`);
    }

    if (beat < prevBeat || (beat === prevBeat && lane <= prevLane)) {
      violations.push(
        `${chartLabel} @ beat ${beat}: R1 violation - notes not strictly sorted by beat then lane (after [${prevBeat}, ${prevLane}])`
      );
    }
    prevBeat = beat;
    prevLane = lane;

    if (!isBeatValid || !isLaneValid || !isTypeValid) {
      continue;
    }

    counts[type]++;

    // R5: bomb lane clear: no other note in the same lane in (peaceBeat, peaceBeat + bombGap + 0.5]
    const lastPeaceBeat = lastPeaceBeatByLane[lane];
    if (lastPeaceBeat !== null) {
      const clearUntil = lastPeaceBeat + bombGap + 0.5;
      if (beat > lastPeaceBeat && beat <= clearUntil) {
        violations.push(
          `${chartLabel} @ beat ${beat}: R5 violation - lane ${lane} has note at beat ${beat} within bomb window (${lastPeaceBeat}, ${clearUntil}] of peace note at beat ${lastPeaceBeat}`
        );
      }
    }

    const hand = lane < 2 ? 'left' : 'right';
    const prevHandNote = prevByHand[hand];

    if (prevHandNote !== null) {
      const gap = beat - prevHandNote.beat;

      // R2: no two notes at the same beat in the same hand
      if (gap === 0) {
        violations.push(
          `${chartLabel} @ beat ${beat}: R2 violation - two simultaneous notes in ${hand} hand (lanes ${prevHandNote.lane} and ${lane})`
        );
      } else {
        // R3 & R6: same hand consecutive gap >= 1 beat (easy: >= 2 beats)
        const minGap = isEasy ? 2 : 1;
        if (gap < minGap) {
          violations.push(
            `${chartLabel} @ beat ${beat}: R3 violation - ${hand} hand gap is ${gap} beats (< ${minGap} for ${difficulty}) since beat ${prevHandNote.beat}`
          );
        }

        // R4 & R6: same hand consecutive gap if either is "peace" >= 1.5 beats (easy: >= 3)
        if (type === 'peace' || prevHandNote.type === 'peace') {
          const minPeaceGap = isEasy ? 3 : 1.5;
          if (gap < minPeaceGap) {
            violations.push(
              `${chartLabel} @ beat ${beat}: R4 violation - ${hand} hand peace gap is ${gap} beats (< ${minPeaceGap} for ${difficulty}) between beat ${prevHandNote.beat} (${prevHandNote.type}) and ${beat} (${type})`
            );
          }
        }
      }
    }

    prevByHand[hand] = { beat, lane, type };
    if (type === 'peace') {
      lastPeaceBeatByLane[lane] = beat;
    }
  }

  const maxBeat = notes.length > 0 ? notes[notes.length - 1][0] : 0;
  const durationSec = (songMeta.offset ?? 0) + (maxBeat * 60) / bpm;
  const nps = durationSec > 0 ? notes.length / durationSec : 0;

  return {
    violations,
    summary: {
      chartLabel,
      difficulty,
      totalNotes: notes.length,
      counts,
      durationSec,
      nps,
    },
  };
}

function main() {
  const indexPath = path.join(SONGS_DIR, 'index.json');
  const songIds = JSON.parse(fs.readFileSync(indexPath, 'utf8'));

  const allViolations = [];
  const summaries = [];

  for (const songId of songIds) {
    const songDir = path.join(SONGS_DIR, songId);
    const songJsonPath = path.join(songDir, 'song.json');
    const songMeta = JSON.parse(fs.readFileSync(songJsonPath, 'utf8'));

    for (const [difficulty, chartFile] of Object.entries(songMeta.charts || {})) {
      const chartPath = path.join(songDir, chartFile);
      const chartLabel = `${songId}/${chartFile} (${difficulty})`;
      if (!fs.existsSync(chartPath)) {
        allViolations.push(`${chartLabel} @ beat ?: File not found at ${chartPath}`);
        continue;
      }

      const chartData = JSON.parse(fs.readFileSync(chartPath, 'utf8'));
      const { violations, summary } = validateChart(chartLabel, difficulty, chartData, songMeta);
      if (summary) summaries.push(summary);
      allViolations.push(...violations);
    }
  }

  console.log('=== Chart Validation Summary ===');
  for (const s of summaries) {
    const peacePct = s.totalNotes > 0 ? ((s.counts.peace / s.totalNotes) * 100).toFixed(1) : '0.0';
    console.log(
      `${s.chartLabel}: ${s.totalNotes} notes ` +
        `(fist: ${s.counts.fist}, open: ${s.counts.open}, peace: ${s.counts.peace} [${peacePct}%]) | ` +
        `duration: ${s.durationSec.toFixed(1)}s | NPS: ${s.nps.toFixed(2)}`
    );
  }

  if (allViolations.length > 0) {
    console.error(`\nFound ${allViolations.length} violation(s):`);
    for (const v of allViolations) {
      console.error(`  - ${v}`);
    }
    process.exit(1);
  } else {
    console.log('\nAll charts passed validation (0 violations).');
  }
}

main();
