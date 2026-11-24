// Pure gesture logic (no DOM) so it can be tested in Node: node tools/test-gestures.mjs
// and replayed on recorded MediaPipe data: node tools/replay-gestures.mjs landmarks.json
const FINGERS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]]; // index..pinky: MCP, PIP, DIP, tip
const PALM = [0, 5, 9, 13, 17];
// Total finger bend in degrees. Measured on a real player: open hand 20-100 (pinky bends most), fist 145-230.
const EXTENDED = 110, CURLED = 140;

// Bend at joint b in degrees: 0 = a-b-c in a straight line, 180 = folded back on itself.
function bend(a, b, c) {
  const ux = a.x - b.x, uy = a.y - b.y, uz = (a.z || 0) - (b.z || 0);
  const vx = c.x - b.x, vy = c.y - b.y, vz = (c.z || 0) - (b.z || 0);
  const cos = (ux * vx + uy * vy + uz * vz) / (Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz) || 1);
  return 180 - (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

// Curl of each finger = bend at MCP + PIP + DIP. Angles don't depend on hand size, distance or rotation
// (use the 3D world landmarks so fingers pointing at the camera aren't foreshortened).
export const fingerCurls = (lm) => FINGERS.map(([m, p, d, t]) => bend(lm[0], lm[m], lm[p]) + bend(lm[m], lm[p], lm[d]) + bend(lm[p], lm[d], lm[t]));

export function classifyPose(lm) {
  const curls = fingerCurls(lm);
  const ext = curls.map((c) => c < EXTENDED), cur = curls.map((c) => c > CURLED);
  const nExt = ext.filter(Boolean).length, nCur = cur.filter(Boolean).length;
  if (ext[0] && ext[1] && !ext[2] && !ext[3]) return 'peace';
  if (nCur >= 3) return 'fist'; // tolerate one misread finger: MediaPipe often guesses one finger wrong in a fist
  if (nExt >= 3 && nCur === 0) return 'open';
  return null;
}

export function palmCenter(lm) {
  let x = 0, y = 0;
  for (const i of PALM) { x += lm[i].x; y += lm[i].y; }
  return { x: x / PALM.length, y: y / PALM.length };
}

const WINDOW_MS = 250;   // a strike is measured from where the hand was up to this long ago
const MAX_GAP_MS = 700;  // fast strikes blur and MediaPipe drops the hand for a few frames: bridge gaps this long
const BACKDATE_GAP_MS = 60;
const MAX_BACKDATE_MS = 180;
const FRAME_MS = 33;
const MOTION_MAX_AGE_MS = 300;
const POSE_MS = 900;     // pose history kept to look up the pose at the start of a strike
const HELD_MS = 900;     // fallback: a pose held still this recently
// Strike size in palm widths (index knuckle -> pinky knuckle: unlike hand length it doesn't shrink when the hand
// tilts toward the camera). Measured on a real player: idle jitter <= 0.3 palm / ~0.4 flick, real strikes 1.3-7.5.
const MOVE = 1.1;        // whole hand drops (fist punch down)
const FLICK = 0.9;       // hand pitches down around the wrist (open-palm slap) or up (two-finger flick)
// Pitch signal mixes knuckles and fingertips relative to the wrist: in a slap the whole hand rotates (knuckles move),
// while just closing the hand into a fist moves only the fingertips and must not look like a slap.
const pitchOf = (lm) => 0.7 * (lm[9].y - lm[0].y) + 0.3 * ((lm[8].y + lm[12].y) / 2 - lm[0].y);

// One tracked hand. Fires on a short strike: the whole hand drops or the fingers flip down around the wrist
// -> fist/open; the same upward with two fingers -> peace.
export class SwipeDetector {
  // speed: strike strength from settings (default 1.4); higher = bigger movement needed
  constructor(speed = 1.4) { this.speed = speed; this.pts = []; this.poses = []; this.armed = true; this.lastFire = -1e9; }

  // Pose at the start of the strike (sharp, before blur and before fingers point at the camera), else held, else recent.
  pose(from, to, allowed, min = 1) {
    const c = {};
    let best = null, n = 0;
    for (const p of this.poses) { // chronological, so on a tie the most recent pose wins
      if (p.t < from || p.t > to || !allowed.includes(p.pose)) continue;
      c[p.pose] = (c[p.pose] || 0) + 1;
      if (c[p.pose] >= n) { best = p.pose; n = c[p.pose]; }
    }
    if (n >= min) return best;
    if (min > 1) return null; // a stale held pose must not stand in for the frames we asked for
    return this.held && to - this.heldT < HELD_MS && allowed.includes(this.held) ? this.held : null;
  }

  fire(type, x, t, observedAt, direction) {
    this.armed = false;
    this.lastFire = observedAt;
    this.fired = direction;
    this.pts = this.pts.slice(-1);
    return { type, x, t };
  }

  // sampleMotion measures the same region in two successive frame differences.
  // Its offsets are relative to the last palm center, in palm widths.
  updateMotion(t, sampleMotion) {
    const last = this.pts.at(-1);
    if (!this.armed || !last || t - last.t > MOTION_MAX_AGE_MS) return null;
    const from = last.t - 120;
    const type = this.pose(from, last.t, ['peace'], 2) ?? this.pose(from, last.t, ['fist', 'open']);
    if (!type) return null;
    const sign = type === 'peace' ? -1 : 1;
    const motion = sampleMotion(last, sign);
    if (!motion) return null;
    const { current, previous } = motion;
    const k = this.speed / 1.4;
    if (previous.energy < 1 || current.energy < 2 * k || current.coverage > 0.65) return null;

    const dx = current.x - previous.x;
    const dy = sign * (current.y - previous.y);
    if (sign * current.y < 0.3 || dy < 0.35 * k || dy < Math.abs(dx)) return null;

    const event = this.fire(type, last.x, t, t, sign > 0 ? 'down' : 'up');
    this.pts = []; // the next visible sample establishes where the strike ended
    return event;
  }

  // lm: 21 normalized image landmarks, world: 3D world landmarks (optional), t: ms.
  // Returns {type, x, t} when a gesture fires, else null.
  update(lm, t, world = lm) {
    const c = palmCenter(lm);
    const w = Math.hypot(lm[5].x - lm[17].x, lm[5].y - lm[17].y) || 0.05;
    const tip = pitchOf(lm); // very negative = hand/fingers pointing up
    const prev = this.pts.at(-1);
    if (prev && t - prev.t > MAX_GAP_MS) { this.pts = []; this.poses = []; }
    this.pts.push({ t, x: c.x, y: c.y, tip, w });
    this.poses.push({ t, pose: classifyPose(world) });
    // keep one sample from before the window: across a tracking gap it's where the strike started
    while (this.pts.length > 2 && t - this.pts[1].t > WINDOW_MS) this.pts.shift();
    while (this.poses.length > 1 && t - this.poses[0].t > POSE_MS) this.poses.shift();
    if (prev && t - prev.t < 100 && Math.abs(c.y - prev.y) < 0.1 * w && Math.abs(tip - prev.tip) < 0.15 * w) {
      const last = this.poses.slice(-2).map((p) => p.pose); // hand still: remember a pose seen 2 frames in a row
      if (last.length === 2 && last[0] && last[0] === last[1]) { this.held = last[0]; this.heldT = t; }
    }
    let top = this.pts[0], bottom = top, tipMin = top, tipMax = top, ww = 0;
    for (const p of this.pts) {
      // <= / >= keep the latest extreme: the moment the strike actually started
      if (p.y <= top.y) top = p;
      if (p.y >= bottom.y) bottom = p;
      if (p.tip <= tipMin.tip) tipMin = p;
      if (p.tip >= tipMax.tip) tipMax = p;
      ww += p.w;
    }
    ww /= this.pts.length;
    const vertical = (p) => Math.abs(c.x - p.x) < Math.abs(c.y - p.y); // ignore sideways jumps (e.g. lane changes)
    const palmDown = vertical(top) ? (c.y - top.y) / ww / MOVE : 0, flickDown = (tip - tipMin.tip) / ww / FLICK;
    const palmUp = vertical(bottom) ? (bottom.y - c.y) / ww / MOVE : 0, flickUp = (tipMax.tip - tip) / ww / FLICK;
    const down = Math.max(palmDown, flickDown), up = Math.max(palmUp, flickUp);
    const k = this.speed / 1.4; // >= k fires
    if (!this.armed) {
      // history was reset at the strike, so this measures from where it ended: hand came back, or settled
      const back = this.fired === 'down' ? up : down;
      if (t - this.lastFire > 150 && (back >= k * 0.5 || (t - this.lastFire > 300 && down < k * 0.5 && up < k * 0.5))) {
        this.armed = true;
        this.pts = [this.pts.at(-1)];
      }
      return null;
    }
    let type = null;
    if (down >= k) {
      const start = palmDown >= flickDown ? top.t : tipMin.t;
      type = this.pose(start - 70, start + 40, ['fist', 'open']);
    } else if (up >= k) {
      const start = palmUp >= flickUp ? bottom.t : tipMax.t;
      type = this.pose(start - 100, t, ['peace'], 2);
    }
    if (!type) return null;
    const gap = prev ? t - prev.t : 0;
    const strikeTime = gap > BACKDATE_GAP_MS && gap <= MAX_GAP_MS
      ? Math.max(prev.t + FRAME_MS, t - MAX_BACKDATE_MS) : t;
    return this.fire(type, c.x, strikeTime, t, down >= k ? 'down' : 'up');
  }
}

// Follows up to 2 hands across frames and runs a SwipeDetector per hand.
// Matching mostly by horizontal position: strikes are vertical, and a blurred hand can reappear far below.
export class HandTracker {
  constructor(speed = 1.4) { this.speed = speed; this.tracks = []; this.nextId = 0; }

  // hands: [{lm, world}] for one frame at time t (ms). sampleMotion is optional for landmark-only callers.
  // Returns {hands:[{id, lm, pose, center}], events:[{type, x, t, hand}]}.
  update(hands, t, sampleMotion) {
    const found = hands.map((h) => ({ ...h, world: h.world || h.lm, center: palmCenter(h.lm) }));
    const pairs = [];
    found.forEach((f, i) => this.tracks.forEach((tr, j) => {
      // seen last frame: plain distance keeps identities when hands cross; after a gap, allow big vertical jumps
      const bridgingStrike = tr.motionStrike || t - tr.seen >= 100;
      const dy = Math.abs(f.center.y - tr.pos.y) * (bridgingStrike ? 0.25 : 1);
      const d = Math.abs(f.center.x - tr.pos.x) + dy;
      if (d < 0.22) pairs.push([d, i, j]);
    }));
    pairs.sort((a, b) => a[0] - b[0]);
    const takenF = new Set(), takenT = new Set();
    for (const [, i, j] of pairs) {
      if (takenF.has(i) || takenT.has(j)) continue;
      takenF.add(i); takenT.add(j); found[i].tr = this.tracks[j];
    }
    const out = { hands: [], events: [] };
    for (const f of found) {
      if (!f.tr) this.tracks.push(f.tr = { det: new SwipeDetector(this.speed), id: ++this.nextId });
      const tr = f.tr;
      const { x, y } = f.center; // back after a gap at the frame edge = entering the frame, not a strike
      if (!tr.motionStrike && t - tr.seen >= 100 && (y > 0.88 || y < 0.08 || x < 0.04 || x > 0.96)) tr.det = new SwipeDetector(this.speed);
      tr.motionStrike = false;
      tr.det.speed = this.speed;
      tr.seen = t;
      tr.pos = f.center;
      const ev = tr.det.update(f.lm, t, f.world);
      out.hands.push({ id: tr.id, lm: f.lm, pose: classifyPose(f.world), center: f.center });
      if (ev) out.events.push({ ...ev, hand: tr.id });
    }
    this.tracks = this.tracks.filter((tr) => t - tr.seen <= MAX_GAP_MS);
    if (sampleMotion) {
      const visibleHands = found.map((f) => f.lm);
      const sampleMissing = (palm, direction) => sampleMotion(palm, direction, visibleHands);
      for (const tr of this.tracks) {
        if (tr.seen === t) continue;
        tr.det.speed = this.speed;
        const event = tr.det.updateMotion(t, sampleMissing);
        if (!event) continue;
        tr.motionStrike = true;
        out.events.push({ ...event, hand: tr.id });
      }
    }
    return out;
  }
}
