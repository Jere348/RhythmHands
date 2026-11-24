// Draws a running game: concert stage, 3D note highway, notes, effects, camera picture-in-picture and HUD.
// Pure presentation: game.js owns timing/judgement and calls start/stop/onGesture/onHit/onMiss/draw.
const LANES = 4;
const ZNEAR = -0.35, ZFAR = 9; // highway depth range (z = distance ahead of the hit line)
const FONT = "Impact, 'Arial Black', 'Liberation Sans', sans-serif";
const TYPE_COLOR = { fist: '#ff4a2e', open: '#2ec5ff', peace: '#7dff3a', bomb: '#ff8a1a' };
const LANE_COLOR = ['#24e0ff', '#f5c84c', '#2ee6a8', '#ff2e55'];
const HAND_COLOR = ['#24e0ff', '#ff2e55'];
const FALLBACK_MARK = { fist: 'P', open: 'A', peace: 'V', bomb: 'X' };
const MULT_COLOR = ['#ffffff', '#ffb52e', '#5dff8a', '#c77dff'];
const DIFF_NAME = { easy: 'FÁCIL', normal: 'MEDIO', hard: 'DIFÍCIL' };
const SPRITES = [ // [key, file, w, h]; pre-rasterized once so per-frame scaling is a cheap bitmap blit
  ['fist', 'note-fist', 256, 256], ['open', 'note-open', 256, 256], ['peace', 'note-peace', 256, 256], ['bomb', 'bomb', 256, 256],
  ['perfect', 'judge-perfect', 512, 160], ['great', 'judge-great', 512, 160], ['good', 'judge-good', 512, 160],
  ['miss', 'judge-miss', 512, 160], ['boom', 'judge-boom', 512, 160],
];
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Renderer {
  constructor(canvas, video) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.video = video;
    this.mirror = true;
    this.sprites = {};
    for (const [key, file, w, h] of SPRITES) {
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        this.sprites[key] = cv;
      };
      img.src = `assets/sprites/${file}.svg`;
    }
    this.dust = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), v: 0.01 + Math.random() * 0.03, r: 0.5 + Math.random() * 2 }));
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    this.W = this.c.width = innerWidth;
    this.H = this.c.height = innerHeight;
    const { W, H } = this;
    this.hitY = H * 0.84;
    this.horizonY = H * 0.17;
    this.span = this.hitY - this.horizonY;
    this.halfW = Math.min(W * 0.47, H * 0.9);
    this.baseR = Math.min(this.halfW * 2 / LANES * 0.34, H * 0.085);
    this.bg = this.makeBackdrop();
  }

  // ---------- lifecycle / events from game.js ----------
  start(run) {
    this.run = run;
    this.particles = []; this.rings = []; this.shots = [];
    this.beams = Array(LANES).fill(null); this.flash = Array(LANES).fill(null);
    this.judge = null; this.milestone = null; this.shake = 0; this.redFlash = 0; this.lastCombo = 0;
    this.zps = 2.4 * run.speed; // visual only: changes how fast notes travel, never when they must be hit
  }
  stop() { this.run = null; }
  setMirror(mirror) { this.mirror = Boolean(mirror); }
  mapX(x) { return this.mirror ? 1 - x : x; }

  onGesture(lane, type, now) { this.flash[lane] = { type, now }; }

  onHit(note, rating) {
    const p = this.P(this.laneU(note.lane), 0);
    this.beams[note.lane] = { color: TYPE_COLOR[note.type], born: performance.now() };
    this.burst(p.x, p.y, TYPE_COLOR[note.type], 26, 420);
    this.burst(p.x, p.y, '#ffffff', 10, 300);
    this.rings.push({ x: p.x, y: p.y, color: TYPE_COLOR[note.type], born: performance.now() });
    this.judge = { key: rating, born: performance.now() };
    if (note.bomb) this.shots.push({ note, z: 0 });
    const combo = this.run.combo;
    if (combo >= 25 && combo % 25 === 0) this.milestone = { text: `¡${combo} COMBO!`, born: performance.now() };
  }

  onMiss(note, kind) {
    const p = this.P(this.laneU(note.lane), 0);
    this.judge = { key: kind, born: performance.now() };
    this.flash[note.lane] = { type: 'miss', now: null, born: performance.now() };
    if (kind === 'boom') {
      this.burst(p.x, p.y, '#ff8a1a', 60, 700);
      this.burst(p.x, p.y, '#ffe14d', 30, 500);
      this.burst(p.x, p.y, '#555', 20, 250);
      this.rings.push({ x: p.x, y: p.y, color: '#ff8a1a', born: performance.now(), big: true });
      this.shake = 0.45; this.redFlash = 1;
    }
  }

  // ---------- projection ----------
  laneU(l) { return ((l + 0.5) / LANES) * 2 - 1; }
  P(u, z) {
    const s = 1 / (1 + z * 0.9);
    return { x: this.W / 2 + u * this.halfW * s, y: this.horizonY + this.span * s, s };
  }

  // ---------- main draw ----------
  draw(now, dt, hands, mult, stats) {
    const run = this.run;
    if (!run) return;
    const { g, W, H } = this;
    const spb = 60 / run.song.bpm, off = run.song.offset || 0;
    const beatPos = (now - off) / spb;
    const phase = beatPos - Math.floor(beatPos);
    const pulse = now > off ? Math.exp(-phase * 5) * (Math.floor(beatPos) % 4 === 0 ? 1 : 0.6) : 0;
    this.updateFx(now, dt);

    g.save();
    if (this.shake > 0) g.translate((Math.random() - 0.5) * 40 * this.shake, (Math.random() - 0.5) * 40 * this.shake);
    this.drawStage(now, pulse);
    this.drawBoard(now, spb, off, pulse, hands);
    this.drawReceptors(now);
    this.drawNotes(now);
    this.drawFx();
    this.drawHandMarkers(hands);
    g.restore();
    this.drawCamera(hands, stats);
    this.drawHud(now, mult, pulse);
  }

  updateFx(now, dt) {
    for (const p of this.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 700 * dt; p.vx *= 0.98; p.life -= dt; }
    this.particles = this.particles.filter((p) => p.life > 0);
    if (this.particles.length > 600) this.particles.splice(0, this.particles.length - 600);
    const pnow = performance.now();
    this.rings = this.rings.filter((r) => pnow - r.born < 500);
    for (const s of this.shots) { // peace note flies back up the lane into its bomb
      s.z += 16 * dt;
      const bz = (s.note.bomb.t - now) * this.zps;
      if (s.z >= bz) {
        s.done = true;
        s.note.bomb.destroyed = true;
        const p = this.P(this.laneU(s.note.lane), Math.max(bz, 0));
        this.burst(p.x, p.y, '#ffb02e', 45, 600 * p.s + 150);
        this.burst(p.x, p.y, TYPE_COLOR.peace, 25, 450 * p.s + 100);
        this.rings.push({ x: p.x, y: p.y, color: '#ffb02e', born: pnow, scale: p.s });
      }
    }
    this.shots = this.shots.filter((s) => !s.done);
    this.shake = Math.max(0, this.shake - dt);
    this.redFlash = Math.max(0, this.redFlash - dt * 2);
  }

  burst(x, y, color, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.6, v = speed * (0.3 + Math.random() * 0.7);
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.4 + Math.random() * 0.5, max: 0.9, color, size: 2 + Math.random() * 4 });
    }
  }

  // ---------- background ----------
  makeBackdrop() { // static layer: sky, stage truss, speaker stacks
    const { W, H } = this;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#0a0418'); sky.addColorStop(0.45, '#1a0830'); sky.addColorStop(1, '#05030c');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    // stage truss across the top
    g.strokeStyle = '#2a2440'; g.lineWidth = 3;
    const ty = H * 0.06;
    g.beginPath(); g.moveTo(0, ty); g.lineTo(W, ty); g.moveTo(0, ty + 18); g.lineTo(W, ty + 18);
    for (let x = 0; x < W; x += 24) { g.moveTo(x, ty); g.lineTo(x + 12, ty + 18); g.lineTo(x + 24, ty); }
    g.stroke();
    // speaker stacks on both sides
    for (const side of [-1, 1]) {
      const w = Math.min(W * 0.13, 180), x = side < 0 ? W * 0.02 : W * 0.98 - w;
      for (let k = 0; k < 3; k++) {
        const h = w * 0.9, y = H * 0.2 + k * (h + 8);
        g.fillStyle = '#100c1c'; g.fillRect(x, y, w, h);
        g.strokeStyle = '#2d2648'; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, w - 2, h - 2);
        g.fillStyle = '#05040a';
        g.beginPath(); g.arc(x + w / 2, y + h * 0.58, w * 0.32, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(x + w / 2, y + h * 0.17, w * 0.1, 0, Math.PI * 2); g.fill();
      }
    }
    return cv;
  }

  drawStage(now, pulse) {
    const { g, W, H } = this;
    const t = performance.now() / 1000;
    g.drawImage(this.bg, 0, 0);
    g.save();
    g.globalCompositeOperation = 'lighter';
    // big glow behind the vanishing point
    const r = H * (0.42 + pulse * 0.05);
    const glow = g.createRadialGradient(W / 2, this.horizonY, 0, W / 2, this.horizonY, r);
    glow.addColorStop(0, `rgba(255,60,180,${0.35 + pulse * 0.25})`); glow.addColorStop(0.5, 'rgba(120,40,255,0.12)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    // sweeping spotlights from the truss
    for (let i = 0; i < 6; i++) {
      const x0 = W * (0.1 + i * 0.16), ang = Math.sin(t * 0.7 + i * 1.7) * 0.55, len = H * 1.1, spread = 0.13;
      const hue = (t * 25 + i * 60) % 360;
      const grd = g.createLinearGradient(x0, 0, x0 + Math.sin(ang) * len, len);
      grd.addColorStop(0, `hsla(${hue},100%,65%,${0.22 + pulse * 0.12})`); grd.addColorStop(1, 'hsla(0,0%,0%,0)');
      g.fillStyle = grd;
      g.beginPath(); g.moveTo(x0, H * 0.07);
      g.lineTo(x0 + Math.sin(ang - spread) * len, Math.cos(ang - spread) * len);
      g.lineTo(x0 + Math.sin(ang + spread) * len, Math.cos(ang + spread) * len);
      g.fill();
    }
    // Logarithmic audio spectrum along the horizon (live audioMotion-analyzer bars)
    const audioBars = this.run?.audioViz?.getBars?.() || [];
    const vizStyle = this.run?.audioViz?.style;
    if (audioBars.length) {
      const count = audioBars.length;
      const bw = W / count;
      const maxH = H * (vizStyle?.heightFrac ?? 0.16);
      const grad = g.createLinearGradient(0, 0, W, 0);
      grad.addColorStop(0, vizStyle?.colorLow || '#24e0ff');
      grad.addColorStop(0.56, vizStyle?.colorMid || '#f5c84c');
      grad.addColorStop(1, vizStyle?.colorHigh || '#ff2e55');
      g.save();
      g.globalAlpha = vizStyle?.alpha ?? 0.45;
      g.fillStyle = grad;
      for (let i = 0; i < count; i++) {
        const val = clamp(audioBars[i].value?.[0] || 0, 0, 1);
        const h = Math.max(2, val * maxH);
        g.fillRect(i * bw + 1.5, this.horizonY - h, Math.max(2, bw - 3), h);
      }
      g.restore();
    } else {
      const bars = 48, bw = W / bars;
      for (let i = 0; i < bars; i++) {
        const n = Math.abs(Math.sin(i * 12.9898 + Math.floor(t * 8) * 0.7) * Math.sin(i * 0.37 + t * 2.1));
        const h = H * 0.11 * (0.15 + n * 0.85) * (0.6 + pulse * 0.6);
        const hue = 280 + (i / bars) * 120;
        g.fillStyle = `hsla(${hue % 360},100%,60%,0.35)`;
        g.fillRect(i * bw + 1, this.horizonY - h, bw - 2, h);
      }
    }
    // speaker cones pumping with the beat
    for (const side of [-1, 1]) {
      const w = Math.min(W * 0.13, 180), x = side < 0 ? W * 0.02 : W * 0.98 - w;
      for (let k = 0; k < 3; k++) {
        const h = w * 0.9, y = H * 0.2 + k * (h + 8);
        g.strokeStyle = `rgba(255,80,200,${0.25 + pulse * 0.5})`; g.lineWidth = 3;
        g.beginPath(); g.arc(x + w / 2, y + h * 0.58, w * (0.26 + pulse * 0.05), 0, Math.PI * 2); g.stroke();
      }
    }
    // drifting dust
    g.fillStyle = 'rgba(255,220,255,0.5)';
    for (const d of this.dust) {
      d.y -= d.v / 60; if (d.y < 0) { d.y = 1; d.x = Math.random(); }
      g.beginPath(); g.arc(d.x * W, d.y * H, d.r, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }

  // ---------- highway ----------
  poly(pts) { const g = this.g; g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (const p of pts.slice(1)) g.lineTo(p.x, p.y); g.closePath(); }

  drawBoard(now, spb, off, pulse, hands) {
    const { g } = this;
    const a = this.P(-1, ZNEAR), b = this.P(1, ZNEAR), c = this.P(1, ZFAR), d = this.P(-1, ZFAR);
    const body = g.createLinearGradient(0, d.y, 0, a.y);
    body.addColorStop(0, '#07050f'); body.addColorStop(0.6, '#15112a'); body.addColorStop(1, '#241d3d');
    this.poly([a, b, c, d]); g.fillStyle = body; g.fill();
    // lanes: tint, hand highlight, hit beam
    const handLanes = new Set(hands.map((h) => clamp(Math.floor(this.mapX(h.center.x) * LANES), 0, LANES - 1)));
    const pnow = performance.now();
    for (let l = 0; l < LANES; l++) {
      const u0 = (l / LANES) * 2 - 1, u1 = ((l + 1) / LANES) * 2 - 1;
      this.poly([this.P(u0, ZNEAR), this.P(u1, ZNEAR), this.P(u1, ZFAR), this.P(u0, ZFAR)]);
      g.fillStyle = LANE_COLOR[l] + (handLanes.has(l) ? '2e' : '10'); g.fill();
      const beam = this.beams[l], age = beam ? (pnow - beam.born) / 1000 : 9;
      if (age < 0.3) {
        g.save(); g.globalCompositeOperation = 'lighter';
        const p0 = this.P(u0, 0), p1 = this.P(u1, 0), p2 = this.P(u1, 4), p3 = this.P(u0, 4);
        const grd = g.createLinearGradient(0, p0.y, 0, p3.y);
        grd.addColorStop(0, beam.color + 'aa'); grd.addColorStop(1, beam.color + '00');
        g.globalAlpha = 1 - age / 0.3; this.poly([p0, p1, p2, p3]); g.fillStyle = grd; g.fill();
        g.restore();
      }
    }
    // beat lines scrolling toward the player (measure lines brighter)
    for (let k = Math.ceil((now - off) / spb - 0.15); ; k++) {
      const z = (off + k * spb - now) * this.zps;
      if (z > ZFAR) break;
      if (z < ZNEAR) continue;
      const l = this.P(-1, z), r = this.P(1, z), bar = k % 4 === 0;
      g.strokeStyle = bar ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)';
      g.lineWidth = (bar ? 5 : 2) * l.s;
      g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(r.x, r.y); g.stroke();
    }
    // lane dividers
    g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 2;
    for (let l = 1; l < LANES; l++) {
      const u = (l / LANES) * 2 - 1, p0 = this.P(u, ZNEAR), p1 = this.P(u, ZFAR);
      g.beginPath(); g.moveTo(p0.x, p0.y); g.lineTo(p1.x, p1.y); g.stroke();
    }
    // neon side rails pulsing with the beat
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const [u, col] of [[-1, '255,59,180'], [1, '60,200,255']]) {
      const p0 = this.P(u * 1.01, ZNEAR), p1 = this.P(u * 1.01, ZFAR);
      for (const [w, al] of [[14, 0.12 + pulse * 0.15], [4, 0.8]]) {
        g.strokeStyle = `rgba(${col},${al})`; g.lineWidth = w;
        g.beginPath(); g.moveTo(p0.x, p0.y); g.lineTo(p1.x, p1.y); g.stroke();
      }
    }
    g.restore();
    // fog toward the horizon
    const fogTop = d.y - 4, fogBot = this.horizonY + this.span * 0.32;
    const fog = g.createLinearGradient(0, fogTop, 0, fogBot);
    fog.addColorStop(0, 'rgba(10,4,24,1)'); fog.addColorStop(1, 'rgba(10,4,24,0)');
    g.fillStyle = fog;
    this.poly([this.P(-1.05, 2.2), this.P(1.05, 2.2), { x: c.x + 6, y: fogTop }, { x: d.x - 6, y: fogTop }]);
    g.fill();
  }

  drawReceptors(now) {
    const { g } = this, r = this.baseR, pnow = performance.now();
    // hit line
    const a = this.P(-1, 0), b = this.P(1, 0);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(a.x, a.y - 3, b.x - a.x, 6);
    for (let l = 0; l < LANES; l++) {
      const p = this.P(this.laneU(l), 0), f = this.flash[l];
      const miss = f && f.type === 'miss' && pnow - f.born < 250;
      const glow = f && f.type !== 'miss' && now - f.now < 0.18;
      const col = miss ? '#ff2a4a' : glow ? TYPE_COLOR[f.type] : LANE_COLOR[l];
      g.save();
      g.translate(p.x, p.y); g.scale(1, 0.45);
      const disc = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.05);
      disc.addColorStop(0, 'rgba(0,0,0,0.7)'); disc.addColorStop(0.8, col + (glow || miss ? 'cc' : '55')); disc.addColorStop(1, col);
      g.fillStyle = disc; g.beginPath(); g.arc(0, 0, r * 1.05, 0, Math.PI * 2); g.fill();
      g.lineWidth = glow ? 10 : 6; g.strokeStyle = glow ? '#fff' : col;
      g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
      g.restore();
    }
  }

  drawGem(type, x, y, r, alpha = 1) {
    const { g } = this, spr = this.sprites[type];
    g.globalAlpha = alpha;
    // contact shadow on the board
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.beginPath(); g.ellipse(x, y + r * 0.55, r * 0.9, r * 0.3, 0, 0, Math.PI * 2); g.fill();
    if (spr) g.drawImage(spr, x - r, y - r * 0.9, r * 2, r * 1.8);
    else { // fallback until the sprite loads
      const grd = g.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
      grd.addColorStop(0, '#fff'); grd.addColorStop(0.25, TYPE_COLOR[type]); grd.addColorStop(1, '#000');
      g.fillStyle = grd; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.lineWidth = Math.max(2, r * 0.12); g.strokeStyle = type === 'bomb' ? '#ff4d1f' : '#fff'; g.stroke();
      g.font = `700 ${r * 0.9}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#ffffff';
      g.fillText(FALLBACK_MARK[type] || '', x, y + r * 0.04);
    }
    g.globalAlpha = 1;
  }

  drawNotes(now) {
    const vis = [];
    for (const n of this.run.notes) {
      const z = (n.t - now) * this.zps;
      if (z > ZFAR) break;
      if (z < ZNEAR) continue;
      const show = n.type === 'bomb' ? (n.state === 'pending' || (n.state === 'targeted' && !n.destroyed)) : (n.state === 'pending' || n.state === 'miss');
      if (show) vis.push([n, z]);
    }
    for (let i = vis.length - 1; i >= 0; i--) { // far first so near notes overlap them
      const [n, z] = vis[i];
      const p = this.P(this.laneU(n.lane), z), r = this.baseR * p.s;
      const fadeIn = clamp((ZFAR - z) / 1.5, 0, 1);
      if (n.type === 'bomb') { // sparking fuse
        const sp = this.sprites.bomb ? 0 : 1;
        this.drawGem('bomb', p.x, p.y - r * 0.25, r * 1.1, fadeIn);
        if (Math.random() < 0.5) this.particles.push({ x: p.x + r * (0.35 + sp * 0.3), y: p.y - r * 1.15, vx: (Math.random() - 0.5) * 120, vy: -Math.random() * 120, life: 0.25, max: 0.25, color: '#ffd84a', size: 2 + 2 * p.s });
      } else this.drawGem(n.type, p.x, p.y - r * 0.25, r, n.state === 'miss' ? 0.3 : fadeIn);
    }
    for (const s of this.shots) {
      const p = this.P(this.laneU(s.note.lane), s.z), r = this.baseR * p.s;
      const tail = this.P(this.laneU(s.note.lane), Math.max(0, s.z - 0.8));
      const g = this.g;
      g.save(); g.globalCompositeOperation = 'lighter';
      const grd = g.createLinearGradient(tail.x, tail.y, p.x, p.y);
      grd.addColorStop(0, 'rgba(125,255,58,0)'); grd.addColorStop(1, 'rgba(125,255,58,0.8)');
      g.strokeStyle = grd; g.lineWidth = r * 1.2; g.lineCap = 'round';
      g.beginPath(); g.moveTo(tail.x, tail.y - r * 0.25); g.lineTo(p.x, p.y - r * 0.25); g.stroke();
      g.restore();
      this.drawGem('peace', p.x, p.y - r * 0.25, r);
    }
  }

  drawFx() {
    const { g } = this, pnow = performance.now();
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const r of this.rings) {
      const a = (pnow - r.born) / 500, s = r.scale || 1;
      g.strokeStyle = r.color; g.globalAlpha = 1 - a; g.lineWidth = (r.big ? 10 : 6) * (1 - a) + 1;
      g.beginPath(); g.ellipse(r.x, r.y, this.baseR * s * (1 + a * (r.big ? 3 : 1.6)), this.baseR * s * 0.45 * (1 + a * (r.big ? 3 : 1.6)), 0, 0, Math.PI * 2); g.stroke();
    }
    for (const p of this.particles) {
      g.globalAlpha = clamp(p.life / p.max, 0, 1); g.fillStyle = p.color;
      g.beginPath(); g.arc(p.x, p.y, p.size, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }

  drawHandMarkers(hands) {
    const { g } = this, r = this.baseR;
    hands.forEach((h, i) => {
      const u = clamp(this.mapX(h.center.x) * 2 - 1, -1, 1), p = this.P(u, 0), y = p.y + r * 0.95;
      const col = HAND_COLOR[i % 2];
      g.save(); g.globalCompositeOperation = 'lighter';
      const glow = g.createRadialGradient(p.x, y, 0, p.x, y, r * 0.9);
      glow.addColorStop(0, col + 'aa'); glow.addColorStop(1, col + '00');
      g.fillStyle = glow; g.beginPath(); g.arc(p.x, y, r * 0.9, 0, Math.PI * 2); g.fill();
      g.restore();
      if (h.pose) this.drawGem(h.pose, p.x, y, r * 0.42);
      else { g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.arc(p.x, y, r * 0.3, 0, Math.PI * 2); g.stroke(); }
    });
  }

  // ---------- camera picture-in-picture ----------
  drawCamera(hands, stats) {
    const { g, W, video } = this;
    const w = Math.min(W * 0.2, 300), ar = video.videoWidth ? video.videoHeight / video.videoWidth : 9 / 16, h = w * ar;
    const x = W - w - 20, y = 20;
    g.save();
    this.round(x - 4, y - 4, w + 8, h + 8, 12); g.fillStyle = 'rgba(10,6,24,0.85)'; g.fill();
    g.strokeStyle = '#ff3bb4'; g.lineWidth = 2; g.stroke();
    this.round(x, y, w, h, 9); g.clip();
    if (video.readyState >= 2) {
      g.save();
      if (this.mirror) { g.translate(x + w, y); g.scale(-1, 1); g.globalAlpha = 0.85; g.drawImage(video, 0, 0, w, h); }
      else { g.globalAlpha = 0.85; g.drawImage(video, x, y, w, h); }
      g.restore();
    } else {
      g.fillStyle = '#120c22'; g.fillRect(x, y, w, h);
      g.fillStyle = '#8877aa'; g.font = `14px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('SIN CÁMARA · TECLADO', x + w / 2, y + h / 2);
    }
    hands.forEach((hd, i) => { // lane column + skeleton, aligned with mirror setting
      const lane = clamp(Math.floor(this.mapX(hd.center.x) * LANES), 0, LANES - 1);
      g.fillStyle = HAND_COLOR[i % 2] + '30'; g.fillRect(x + lane * w / LANES, y, w / LANES, h);
      g.strokeStyle = HAND_COLOR[i % 2]; g.lineWidth = 2; g.beginPath();
      for (const [a, b] of BONES) { g.moveTo(x + this.mapX(hd.lm[a].x) * w, y + hd.lm[a].y * h); g.lineTo(x + this.mapX(hd.lm[b].x) * w, y + hd.lm[b].y * h); }
      g.stroke();
    });
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1;
    for (let l = 1; l < LANES; l++) { g.beginPath(); g.moveTo(x + l * w / LANES, y); g.lineTo(x + l * w / LANES, y + h); g.stroke(); }
    g.restore();
    if (stats?.delegate) { // hand-tracking speed: under ~20 fps strikes get missed
      g.font = `13px ${FONT}`; g.textAlign = 'right'; g.textBaseline = 'top';
      g.fillStyle = stats.fps < 20 ? '#ff6b6b' : '#9dff9d';
      const camTag = stats.source === 'phone' ? 'USB' : 'CÁM';
      const camera = stats.cameraFps == null ? '' : ` · ${camTag} ${Math.round(stats.cameraFps)} FPS`;
      const exposure = stats.exposureMs == null ? '' : ` · EXP ${stats.exposureMs.toFixed(1)} MS`;
      g.fillText(`MANOS ${stats.fps} FPS · ${stats.ms} MS · ${stats.delegate}${camera}${exposure}`, x + w, y + h + 8);
      g.textBaseline = 'alphabetic';
    }
  }

  round(x, y, w, h, r) { const g = this.g; g.beginPath(); g.roundRect(x, y, w, h, r); }

  // ---------- HUD ----------
  drawHud(now, mult, pulse) {
    const { g, W, H } = this, run = this.run, pnow = performance.now();
    g.textBaseline = 'alphabetic';
    // score panel
    this.round(20, 20, 270, 92, 14); g.fillStyle = 'rgba(10,6,24,0.75)'; g.fill(); g.strokeStyle = '#2ec5ff88'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#9ad8ff'; g.font = `16px ${FONT}`; g.textAlign = 'left'; g.fillText('PUNTOS', 38, 46);
    g.fillStyle = '#fff'; g.font = `48px ${FONT}`; g.fillText(String(Math.round(run.score)).padStart(7, '0'), 36, 98);
    // song title + progress
    g.textAlign = 'center'; g.font = `22px ${FONT}`; g.fillStyle = '#fff';
    g.fillText(`${String(run.song.title || run.song.id).toUpperCase()} · ${DIFF_NAME[run.diff] || run.diff.toUpperCase()}`, W / 2, 38);
    const pw = Math.min(W * 0.3, 380), prog = clamp(now / run.end, 0, 1);
    this.round(W / 2 - pw / 2, 50, pw, 8, 4); g.fillStyle = 'rgba(255,255,255,0.15)'; g.fill();
    this.round(W / 2 - pw / 2, 50, pw * prog, 8, 4); g.fillStyle = '#ff3bb4'; g.fill();
    if (run.noAudio) { g.font = `14px ${FONT}`; g.fillStyle = '#ffcc66'; g.fillText(`SIN AUDIO: pon ${run.song.audio} en songs/${run.song.id}/ (suena un metrónomo)`, W / 2, 80); }
    // multiplier badge + combo (left)
    const cx = Math.max(90, W * 0.1), cy = H * 0.55, R = Math.min(70, H * 0.09);
    const mcol = MULT_COLOR[mult - 1];
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fillStyle = 'rgba(10,6,24,0.85)'; g.fill();
    g.lineWidth = 10; g.strokeStyle = 'rgba(255,255,255,0.12)'; g.stroke();
    const fill = mult === 4 ? 1 : (run.combo % 10) / 10;
    g.beginPath(); g.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + fill * Math.PI * 2); g.strokeStyle = mcol; g.stroke();
    g.fillStyle = mcol; g.font = `${Math.round(R * 0.9)}px ${FONT}`; g.textBaseline = 'middle';
    g.fillText(`x${mult}`, cx, cy + 2);
    g.textBaseline = 'alphabetic';
    if (run.combo > 2) {
      const pop = run.combo !== this.lastCombo ? 1.25 : 1;
      this.lastCombo = run.combo;
      g.fillStyle = '#fff'; g.font = `${Math.round(R * 0.6 * pop)}px ${FONT}`; g.fillText(String(run.combo), cx, cy + R + R * 0.65);
      g.font = `${Math.round(R * 0.26)}px ${FONT}`; g.fillStyle = '#c9b8ff'; g.fillText('COMBO', cx, cy + R + R * 0.95);
    }
    // life meter (right), segmented red -> yellow -> green
    const mx = W - Math.max(60, W * 0.06), my0 = H * 0.3, mh = H * 0.42, segs = 20, sh = mh / segs;
    this.round(mx - 20, my0 - 30, 40, mh + 40, 12); g.fillStyle = 'rgba(10,6,24,0.8)'; g.fill();
    g.fillStyle = '#ffb3d9'; g.font = `14px ${FONT}`; g.fillText('VIDA', mx, my0 - 12);
    const lit = Math.ceil(clamp(run.health, 0, 100) / 100 * segs);
    for (let i = 0; i < segs; i++) {
      const hue = (i / (segs - 1)) * 120;
      g.fillStyle = i < lit ? `hsl(${hue},100%,${run.health < 30 ? 45 + pulse * 20 : 55}%)` : 'rgba(255,255,255,0.08)';
      g.fillRect(mx - 12, my0 + mh - (i + 1) * sh + 2, 24, sh - 3);
    }
    // judgement sign
    if (this.judge) {
      const age = (pnow - this.judge.born) / 1000;
      if (age < 0.7) {
        const spr = this.sprites[this.judge.key], w = Math.min(W * 0.22, 300) * (1 + 0.35 * Math.exp(-age * 14)), h = w * 160 / 512;
        const y = this.horizonY + this.span * 0.3 - age * 30; // high on the highway so it doesn't hide incoming notes
        g.globalAlpha = clamp((0.7 - age) / 0.25, 0, 1);
        if (spr) g.drawImage(spr, W / 2 - w / 2, y - h / 2, w, h);
        else {
          const label = { perfect: 'PERFECT', great: 'GREAT', good: 'GOOD', miss: 'MISS', boom: '¡BOOM!' }[this.judge.key];
          const col = { perfect: '#ffe14d', great: '#7dff7a', good: '#6ad1ff', miss: '#ff4d6d', boom: '#ff8a1a' }[this.judge.key];
          g.font = `${Math.round(h * 0.7)}px ${FONT}`; g.textBaseline = 'middle'; g.lineWidth = 6; g.strokeStyle = '#000';
          g.strokeText(label, W / 2, y); g.fillStyle = col; g.fillText(label, W / 2, y); g.textBaseline = 'alphabetic';
        }
        g.globalAlpha = 1;
      }
    }
    // combo milestone banner
    if (this.milestone) {
      const age = (pnow - this.milestone.born) / 1000;
      if (age < 1.2) {
        g.globalAlpha = clamp((1.2 - age) / 0.4, 0, 1);
        g.font = `${Math.round(H * 0.08)}px ${FONT}`; g.textBaseline = 'middle';
        const x = W / 2 + (age < 0.2 ? (0.2 - age) * W * 2 : 0);
        g.lineWidth = 8; g.strokeStyle = '#3a0060'; g.strokeText(this.milestone.text, x, H * 0.33);
        const grd = g.createLinearGradient(0, H * 0.29, 0, H * 0.37); grd.addColorStop(0, '#fff6a0'); grd.addColorStop(1, '#ff7a1a');
        g.fillStyle = grd; g.fillText(this.milestone.text, x, H * 0.33);
        g.textBaseline = 'alphabetic'; g.globalAlpha = 1;
      }
    }
    // countdown
    if (now < 0.6 && now > -3) {
      const n = Math.ceil(-now), txt = n > 0 ? String(n) : '¡YA!';
      const fr = now < 0 ? -now - Math.floor(-now) : now / 0.6;
      g.globalAlpha = n > 0 ? 1 : clamp(1 - fr, 0, 1);
      g.font = `${Math.round(H * (0.16 + (n > 0 ? fr * 0.08 : 0.04)))}px ${FONT}`; g.textBaseline = 'middle';
      g.lineWidth = 10; g.strokeStyle = '#2a0048'; g.strokeText(txt, W / 2, H * 0.42);
      g.fillStyle = n > 0 ? '#fff' : '#ffe14d'; g.fillText(txt, W / 2, H * 0.42);
      g.textBaseline = 'alphabetic'; g.globalAlpha = 1;
      if (now < 0) { g.font = `16px ${FONT}`; g.fillStyle = '#c9b8ff'; g.fillText('ESC PARA SALIR', W / 2, H * 0.55); }
    }
    // danger vignette (low life or bomb hit)
    const danger = Math.max(this.redFlash, run.health < 30 ? 0.35 + pulse * 0.25 : 0);
    if (danger > 0) {
      const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.9);
      v.addColorStop(0, 'rgba(255,0,40,0)'); v.addColorStop(1, `rgba(255,0,40,${danger * 0.55})`);
      g.fillStyle = v; g.fillRect(0, 0, W, H);
    }
  }
}
