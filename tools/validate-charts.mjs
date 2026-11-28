#!/usr/bin/env node
/**
 * Chart validator for RythimHands.
 * Reads songs/index.json, validates each song's metadata, assets, and melody chart
 * using src/engine/level.ts and src/engine/melody.ts, prints a per-song summary,
 * and exits 1 on any violation.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseChart, parseSongMeta, SONG_FILES } from '../src/engine/level.ts';
import { buildMelodyChart } from '../src/engine/melody.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SONGS_DIR = path.resolve(__dirname, '../songs');

function validateSong(songId) {
  const violations = [];
  const songDir = path.join(SONGS_DIR, songId);

  for (const requiredFile of [SONG_FILES.meta, SONG_FILES.chart, SONG_FILES.audio, SONG_FILES.cover]) {
    const filePath = path.join(songDir, requiredFile);
    if (!fs.existsSync(filePath)) {
      violations.push(`${songId}: missing required file ${requiredFile}`);
    }
  }

  const metaPath = path.join(songDir, SONG_FILES.meta);
  const chartPath = path.join(songDir, SONG_FILES.chart);
  if (!fs.existsSync(metaPath) || !fs.existsSync(chartPath)) {
    return { violations, summary: null };
  }

  let songMeta;
  try {
    const rawMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    songMeta = parseSongMeta(rawMeta);
  } catch (err) {
    violations.push(`${songId}/${SONG_FILES.meta}: ${err instanceof Error ? err.message : String(err)}`);
    return { violations, summary: null };
  }

  let chartData;
  try {
    const rawChart = JSON.parse(fs.readFileSync(chartPath, 'utf8'));
    chartData = parseChart(rawChart);
  } catch (err) {
    violations.push(`${songId}/${SONG_FILES.chart}: ${err instanceof Error ? err.message : String(err)}`);
    return { violations, summary: null };
  }

  if (chartData.notes.length === 0) {
    violations.push(`${songId}/${SONG_FILES.chart}: chart has no notes`);
  }

  for (let i = 0; i < chartData.notes.length; i++) {
    const note = chartData.notes[i];
    if (note.kind === 'orb') {
      if (note.beat < 0) {
        violations.push(`${songId}/${SONG_FILES.chart} @ notes[${i}]: orb beat must be >= 0 (got ${note.beat})`);
      }
      if (note.pitch !== undefined && (note.pitch < 0 || note.pitch > 1)) {
        violations.push(`${songId}/${SONG_FILES.chart} @ notes[${i}]: orb pitch must be in [0, 1] (got ${note.pitch})`);
      }
    } else if (note.kind === 'ribbon') {
      let prevBeat = -Infinity;
      for (let j = 0; j < note.points.length; j++) {
        const [beat, pitch] = note.points[j];
        if (beat < 0) {
          violations.push(`${songId}/${SONG_FILES.chart} @ notes[${i}].points[${j}]: beat must be >= 0 (got ${beat})`);
        }
        if (pitch < 0 || pitch > 1) {
          violations.push(`${songId}/${SONG_FILES.chart} @ notes[${i}].points[${j}]: pitch must be in [0, 1] (got ${pitch})`);
        }
        if (beat <= prevBeat) {
          violations.push(`${songId}/${SONG_FILES.chart} @ notes[${i}].points[${j}]: ribbon beats must strictly increase (${beat} <= ${prevBeat})`);
        }
        prevBeat = beat;
      }
    }
  }

  const built = buildMelodyChart(songMeta, chartData);
  const counts = { orb: 0, ribbon: 0, left: 0, right: 0 };
  let maxTime = 0;

  for (const item of built.items) {
    counts[item.kind]++;
    counts[item.hand]++;
    if (item.endT > maxTime) maxTime = item.endT;
    if (item.kind === 'ribbon' && item.endT <= item.t) {
      violations.push(`${songId}/${SONG_FILES.chart}: ribbon at t=${item.t.toFixed(2)}s has non-positive duration`);
    }
  }

  if (counts.left === 0 || counts.right === 0) {
    violations.push(`${songId}/${SONG_FILES.chart}: melody chart must include notes for both hands (left=${counts.left}, right=${counts.right})`);
  }

  const nps = maxTime > 0 ? built.items.length / maxTime : 0;

  return {
    violations,
    summary: {
      chartLabel: `${songId}/${SONG_FILES.chart} (${songMeta.difficulty})`,
      totalItems: built.items.length,
      totalJudgements: built.totalJudgements,
      counts,
      durationSec: maxTime,
      nps,
    },
  };
}

function main() {
  const indexPath = path.join(SONGS_DIR, 'index.json');
  const songIds = JSON.parse(fs.readFileSync(indexPath, 'utf8'));

  const allViolations = [];
  const summaries = [];

  if (!Array.isArray(songIds) || songIds.length === 0) {
    allViolations.push('songs/index.json must be a non-empty array of song IDs');
  } else {
    for (const songId of songIds) {
      const { violations, summary } = validateSong(songId);
      if (summary) summaries.push(summary);
      allViolations.push(...violations);
    }
  }

  console.log('=== Chart Validation Summary ===');
  for (const s of summaries) {
    console.log(
      `${s.chartLabel}: ${s.totalItems} items ` +
        `(orb: ${s.counts.orb}, ribbon: ${s.counts.ribbon} | left: ${s.counts.left}, right: ${s.counts.right}) | ` +
        `judgements: ${s.totalJudgements} | duration: ${s.durationSec.toFixed(1)}s | NPS: ${s.nps.toFixed(2)}`
    );
  }

  if (summaries.length === 0 && allViolations.length === 0) {
    allViolations.push('No charts were validated');
  }

  if (allViolations.length > 0) {
    console.error(`\nFound ${allViolations.length} violation(s):`);
    for (const v of allViolations) {
      console.error(`  - ${v}`);
    }
    process.exit(1);
  } else {
    console.log(`\nAll ${summaries.length} chart(s) passed validation (0 violations).`);
  }
}

main();
