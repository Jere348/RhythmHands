// Replays recorded MediaPipe landmarks through the real gesture code (js/gestures.js HandTracker, same as the game).
// Input JSON: {fps, frames:[{t, hands:[{lm:[[x,y,z]x21], world:[[x,y,z]x21]}]}]}
// Run: node tools/replay-gestures.mjs landmarks.json [strength=1.4]
import fs from 'node:fs';
import { HandTracker } from '../src/engine/gestures.js';

const [file, strength = '1.4'] = process.argv.slice(2);
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const P = (a) => a.map(([x, y, z]) => ({ x, y, z }));
const tracker = new HandTracker(Number(strength));
const events = [];
for (const f of data.frames) {
  for (const e of tracker.update(f.hands.map((h) => ({ lm: P(h.lm), world: P(h.world) })), f.t).events) {
    events.push({ ...e, lane: Math.min(3, Math.max(0, Math.floor((1 - e.x) * 4))) });
  }
}
const counts = events.reduce((c, e) => ((c[e.type] = (c[e.type] || 0) + 1), c), {});
console.log(`strength ${strength}: ${events.length} gestures`, counts);
for (const e of events) console.log(`  ${(e.t / 1000).toFixed(2)}s hand${e.hand} ${e.type} lane${e.lane}`);
