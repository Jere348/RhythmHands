// Self-check for js/gestures.js with synthetic landmarks. Run: node tools/test-gestures.mjs
import assert from 'node:assert/strict';
import { classifyPose, SwipeDetector, HandTracker } from '../src/engine/gestures.js';

// Upright hand centered at (cx, cy); ext = [index, middle, ring, pinky] extended?
function hand(cx, cy, ext) {
  const lm = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  lm[0] = { x: cx, y: cy + 0.1, z: 0 };
  [5, 9, 13, 17].forEach((mcp, i) => {
    const x = cx - 0.03 + i * 0.02;
    lm[mcp] = { x, y: cy, z: 0 };
    lm[mcp + 1] = { x, y: cy - 0.04, z: 0 };          // PIP
    lm[mcp + 2] = { x, y: ext[i] ? cy - 0.06 : cy - 0.02, z: 0 };
    lm[mcp + 3] = { x, y: ext[i] ? cy - 0.08 : cy + 0.01, z: 0 }; // tip
  });
  return lm;
}
const FIST = [0, 0, 0, 0], OPEN = [1, 1, 1, 1], PEACE = [1, 1, 0, 0];

assert.equal(classifyPose(hand(0.5, 0.5, FIST)), 'fist');
assert.equal(classifyPose(hand(0.5, 0.5, OPEN)), 'open');
assert.equal(classifyPose(hand(0.5, 0.5, PEACE)), 'peace');
assert.equal(classifyPose(hand(0.5, 0.5, [1, 0, 0, 0])), 'fist', 'one straight finger is tolerated as a misread fist');

// Moves the hand from y0 to y1 over ms at 30fps after holding still; returns fired events.
function swing(det, ext, y0, y1, ms, t0 = 0) {
  const ev = [];
  let t = t0;
  for (; t < t0 + 300; t += 33) { const e = det.update(hand(0.2, y0, ext), t); if (e) ev.push(e); }
  for (let k = 0; k <= ms; k += 33, t += 33) { const e = det.update(hand(0.2, y0 + (y1 - y0) * k / ms, ext), t); if (e) ev.push(e); }
  for (let k = 0; k < 10; k++, t += 33) { const e = det.update(hand(0.2, y1, ext), t); if (e) ev.push(e); }
  return { ev, t };
}

let d = new SwipeDetector(1.4);
let r = swing(d, FIST, 0.3, 0.7, 165);
assert.deepEqual(r.ev.map(e => e.type), ['fist'], 'fast fist down fires once');
r = swing(d, FIST, 0.7, 0.3, 165, r.t);
assert.equal(r.ev.length, 0, 'raising a fist back up fires nothing');
r = swing(d, OPEN, 0.3, 0.7, 165, r.t);
assert.deepEqual(r.ev.map(e => e.type), ['open'], 'second swing re-armed');

d = new SwipeDetector(1.4);
assert.deepEqual(swing(d, PEACE, 0.7, 0.3, 165).ev.map(e => e.type), ['peace'], 'peace up fires');
d = new SwipeDetector(1.4);
assert.equal(swing(d, PEACE, 0.3, 0.7, 165).ev.length, 0, 'peace down fires nothing');
d = new SwipeDetector(1.4);
assert.equal(swing(d, FIST, 0.3, 0.45, 700).ev.length, 0, 'slow move fires nothing');
d = new SwipeDetector(1.4);
assert.equal(swing(d, FIST, 0.3, 0.3, 100).ev.length, 0, 'still hand fires nothing');

// Pose changed just before the swing: the new pose wins over the 300 ms majority.
d = new SwipeDetector(1.4);
for (let t = 0; t < 300; t += 33) d.update(hand(0.2, 0.3, FIST), t);
let fired = [];
for (let k = 0, t = 300; k < 12; k++, t += 33) {
  const y = k < 3 ? 0.3 : 0.3 + (k - 3) * 0.08; // 3 still frames with open hand, then a fast swing
  const e = d.update(hand(0.2, y, OPEN), t); if (e) fired.push(e.type);
}
assert.deepEqual(fired, ['open'], 'fresh pose change is used');

// 8 FPS (CPU fallback): samples 125 ms apart still produce a velocity.
d = new SwipeDetector(1.4);
fired = [];
[0.3, 0.3, 0.3, 0.55, 0.8].forEach((y, k) => { const e = d.update(hand(0.2, y, FIST), k * 125); if (e) fired.push(e.type); });
assert.deepEqual(fired, ['fist'], 'low frame rate still fires');

// Open hand tilted toward the camera (fingers along z): 3D world landmarks keep it "open".
const tilted = hand(0.5, 0.5, OPEN).map((p) => ({ x: p.x, y: 0.5 + (p.y - 0.5) * 0.2, z: p.y - 0.5 }));
assert.equal(classifyPose(tilted), 'open', 'tilted open hand');

// A fist with one finger misread as straight is still a fist.
assert.equal(classifyPose(hand(0.5, 0.5, [0, 0, 0, 1])), 'fist', 'fist tolerates one misread finger');
assert.equal(classifyPose(hand(0.5, 0.5, [1, 0, 0, 1])), null, 'two straight fingers is not a fist');

// Blurry swing: fist held still, then the frames during the fast swing are misread as an open hand.
d = new SwipeDetector(1.4);
for (let t = 0; t < 300; t += 33) d.update(hand(0.2, 0.3, FIST), t);
fired = [];
for (let k = 1, t = 300; k <= 8; k++, t += 33) { const e = d.update(hand(0.2, 0.3 + k * 0.08, OPEN), t); if (e) fired.push(e.type); }
assert.deepEqual(fired, ['fist'], 'held pose beats blurry swing frames');

// Pose changed while still for 2 frames, then swing: the new pose wins over the older held one.
d = new SwipeDetector(1.4);
for (let t = 0; t < 300; t += 33) d.update(hand(0.2, 0.3, FIST), t);
fired = [];
for (let k = 0, t = 300; k < 10; k++, t += 33) {
  const y = k < 2 ? 0.3 : 0.3 + (k - 1) * 0.08;
  const e = d.update(hand(0.2, y, OPEN), t); if (e) fired.push(e.type);
}
assert.deepEqual(fired, ['open'], 'two still frames replace the held pose');

// Codex review cases.
const run = (d, steps) => { const ev = []; for (const [t, y, ext] of steps) { const e = d.update(hand(0.2, y, ext), t); if (e) ev.push(e.type); } return ev; };
const path = (t0, t1, y0, y1, ext) => { const out = []; for (let t = t0; t <= t1; t += 33) out.push([t, y0 + (y1 - y0) * (t - t0) / (t1 - t0), ext]); return out; };
// 1. two fast strikes with the same hand both count
d = new SwipeDetector(1.4);
assert.deepEqual(run(d, [...path(0, 200, 0.3, 0.3, FIST), ...path(233, 330, 0.3, 0.5, FIST), ...path(363, 450, 0.5, 0.3, FIST), ...path(483, 600, 0.3, 0.5, FIST)]), ['fist', 'fist'], 'fast consecutive strikes');
// 4. a peace held earlier doesn't let a raised fist fire peace
d = new SwipeDetector(1.4);
assert.ok(!run(d, [...path(0, 300, 0.5, 0.5, PEACE), ...path(333, 450, 0.5, 0.5, FIST), ...path(483, 600, 0.5, 0.3, FIST)]).includes('peace'), 'no peace from stale held pose');
// 2 + 3. tracker: crossing hands and re-entry at the bottom edge don't fire
const frameOf = (hs) => hs.map(([x, y, ext]) => ({ lm: hand(x, y, ext) }));
let tk = new HandTracker(1.4), evs = [];
for (let t = 0; t <= 300; t += 33) evs.push(...tk.update(frameOf([[0.4, 0.25, FIST], [0.6, 0.6, FIST]]), t).events);
for (let t = 333, k = 1; k <= 3; k++, t += 33) { const a = 0.4 + 0.2 * k / 3; evs.push(...tk.update(frameOf([[a, 0.25, FIST], [1 - a, 0.6, FIST]]), t).events); }
assert.equal(evs.length, 0, 'crossing hands');
tk = new HandTracker(1.4); evs = [];
for (let t = 0; t <= 300; t += 33) evs.push(...tk.update(frameOf([[0.5, 0.2, FIST]]), t).events);
for (let t = 650; t <= 800; t += 33) evs.push(...tk.update(frameOf([[0.5, 0.9, FIST]]), t).events);
assert.equal(evs.length, 0, 're-entry at bottom edge');
// a blurred strike that drops the hand for 150 ms mid-frame still counts
tk = new HandTracker(1.4); evs = [];
for (let t = 0; t <= 300; t += 33) evs.push(...tk.update(frameOf([[0.5, 0.4, FIST]]), t).events);
for (let t = 450; t <= 550; t += 33) evs.push(...tk.update(frameOf([[0.5, 0.78, FIST]]), t).events);
assert.deepEqual(evs.map((e) => e.type), ['fist'], 'strike across a tracking gap');
assert.equal(evs[0].t, 330, 'gap strike is dated one frame after its last visible sample at 297 ms');
d = new SwipeDetector(1.4);
d.update(hand(0.5, 0.4, FIST), 0);
assert.equal(d.update(hand(0.5, 0.6, FIST), 60).t, 60, 'exactly 60 ms keeps the current sample time');
d = new SwipeDetector(1.4);
d.update(hand(0.5, 0.4, FIST), 0);
assert.equal(d.update(hand(0.5, 0.6, FIST), 500).t, 320, 'long gap backdates by at most 180 ms');

const motion = (y, previousY = 0, current = {}, previous = {}) => ({
  current: { energy: 5, coverage: 0.2, x: 0, y, ...current },
  previous: { energy: 3, x: 0, y: previousY, ...previous },
});
const hold = (tracker, ext, x = 0.25, y = 0.4) => {
  for (let t = 0; t <= 99; t += 33) tracker.update(frameOf([[x, y, ext]]), t);
};
tk = new HandTracker(1.4);
hold(tk, FIST);
const missingFist = tk.update([], 132, (palm, direction) => {
  assert.equal(palm.x, 0.25, 'motion region uses raw camera x');
  assert.equal(direction, 1);
  return motion(1.2, 0, {}, { energy: 0 }); // first missing frame, previous frame was still
});
assert.deepEqual(missingFist.events, [], 'a single active frame difference does not fire');
assert.deepEqual(tk.update([], 165, () => motion(1.8, 1.2)).events, [{ type: 'fist', t: 165, x: 0.25, hand: 1 }], 'two successive differences with downward motion fire');
assert.deepEqual(tk.update([], 198, () => motion(2.4, 1.8)).events, [], 'already disarmed during the gap');
assert.deepEqual(tk.update(frameOf([[0.25, 0.9, OPEN]]), 297).events, [], 'edge reappearance does not fire');
assert.deepEqual(tk.update(frameOf([[0.25, 0.98, OPEN]]), 330).events, [], 'reappearing hand stays disarmed through follow-through');
assert.deepEqual(tk.update(frameOf([[0.25, 0.81, OPEN]]), 363).events, [], 'hand return rearms without firing');
assert.deepEqual(tk.update(frameOf([[0.25, 0.96, OPEN]]), 396).events.map(e => e.type), ['open'], 'next strike fires normally');

tk = new HandTracker(1.4);
hold(tk, FIST);
tk.update([], 132, () => motion(1.2));
const fastReturn = tk.update(frameOf([[0.25, 0.8, FIST]]), 165);
assert.deepEqual(fastReturn.hands.map(h => h.id), [1], 'quick reappearance far below keeps the disarmed track');
assert.deepEqual(fastReturn.events, []);
assert.deepEqual(tk.update(frameOf([[0.25, 0.95, FIST]]), 198).events, [], 'quick follow-through does not fire twice');

tk = new HandTracker(1.4);
hold(tk, PEACE);
assert.deepEqual(tk.update([], 132, () => motion(1.2)).events, [], 'peace ignores down motion');
assert.deepEqual(tk.update([], 165, () => motion(-1.2, -0.6, { energy: 1 })).events, [], 'weak motion');
assert.deepEqual(tk.update([], 198, () => motion(-1.2, -0.6, { x: 1.4 })).events, [], 'mostly sideways motion');
assert.deepEqual(tk.update([], 231, () => motion(-1.2, -1.1)).events, [], 'strong motion without a moving centroid');
assert.deepEqual(tk.update([], 264, () => motion(-1.2, -0.6, { coverage: 0.9 })).events, [], 'broad brightness change');
assert.deepEqual(tk.update([], 297, (_palm, direction) => {
  assert.equal(direction, -1);
  return motion(-1.2, -0.6);
}).events.map(e => e.type), ['peace'], 'upward motion fires peace');

tk = new HandTracker(1.4);
hold(tk, FIST);
tk.update(frameOf([[0.25, 0.4, OPEN]]), 132);
assert.deepEqual(tk.update([], 165, () => motion(1.2, 0.6)).events.map(e => e.type), ['fist'], 'pose history wins over a blurry last frame');

tk = new HandTracker(1.4);
tk.update(frameOf([[0.25, 0.4, PEACE]]), 0);
assert.deepEqual(tk.update([], 33, () => motion(-1.2, -0.6)).events, [], 'one peace frame does not fire');

tk = new HandTracker(1.4);
hold(tk, PEACE);
tk.update(frameOf([[0.25, 0.4, [1, 0, 0, 1]]]), 250);
assert.deepEqual(tk.update([], 283, () => motion(-1.2, -0.6)).events, [], 'a stale held peace pose does not fire');

tk = new HandTracker(1.4);
hold(tk, OPEN);
assert.deepEqual(tk.update([], 400, () => assert.fail('stale hands skip motion sampling')).events, []);

tk = new HandTracker(1.4);
for (let t = 0; t <= 99; t += 33) tk.update(frameOf([[0.25, 0.4, OPEN], [0.75, 0.4, FIST]]), t);
const visible = frameOf([[0.75, 0.4, FIST]]);
const oneMissing = tk.update(visible, 132, (palm, _direction, visibleHands) => {
  assert.equal(palm.x, 0.25, 'only the missing hand gets motion sampling');
  assert.deepEqual(visibleHands, [visible[0].lm], 'motion sampling receives only the currently visible landmarks');
  return motion(1.2, 0.6);
});
assert.deepEqual(oneMissing.events, [{ type: 'open', t: 132, x: 0.25, hand: 1 }]);
assert.deepEqual(oneMissing.hands.map(h => h.id), [2], 'visible hand keeps its identity');

console.log('gestures: all checks passed');
