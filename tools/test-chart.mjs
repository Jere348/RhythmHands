// Self-check for js/chart.js. Run: node tools/test-chart.mjs
import assert from 'node:assert/strict';
import { buildNotes, judge } from '../src/engine/chart.js';

const song = { bpm: 120, offset: 0.5, bombGap: 1 }; // 0.5 s per beat
const notes = buildNotes(song, { notes: [[4, 0, 'fist'], [6, 2, 'peace'], [8, 0, 'open']] });

assert.equal(notes.length, 4, 'peace adds a bomb');
const bomb = notes.find(n => n.type === 'bomb');
assert.equal(bomb.lane, 2);
assert.equal(bomb.t, 0.5 + 7 * 0.5, 'bomb is bombGap beats behind');
assert.equal(bomb.parent.type, 'peace');

assert.equal(judge(notes, 0, 'fist', 2.5).rating, 'perfect');
assert.equal(judge(notes, 0, 'fist', 2.62).rating, 'great');
assert.equal(judge(notes, 0, 'fist', 2.3).rating, 'good');
assert.equal(judge(notes, 0, 'fist', 2.8), null, 'outside window');
assert.equal(judge(notes, 0, 'open', 2.5), null, 'wrong gesture');
assert.equal(judge(notes, 1, 'fist', 2.5), null, 'wrong lane');
notes[0].state = 'hit';
assert.equal(judge(notes, 0, 'fist', 2.5), null, 'already hit');

console.log('chart: all checks passed');
