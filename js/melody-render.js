// Twin-Wing Neon Melody Renderer for 2-Finger Independent Melody Mode.
// Left finger (Cyan) rides notes flowing Left -> Center rail.
// Right finger (Neon Pink) rides notes flowing Right -> Center rail.
// Vertical position = musical pitch (top = high/agudo, bottom = low/grave).
import { MELODY_TOL, sampleRibbonPitch } from './melody.js';

const FONT = "Impact, 'Arial Black', 'Liberation Sans', sans-serif";
const DIFF_NAME = { easy: 'FÁCIL', normal: 'MEDIO', hard: 'DIFÍCIL' };
const MULT_COLOR = ['#ffffff', '#ffb52e', '#5dff8a', '#c77dff'];
const HAND_STYLE = {
  left:  { primary: '#00f0ff', soft: 'rgba(0, 240, 255,', glow: '#78fbff', label: 'DEDO IZQ' },
  right: { primary: '#ff2e97', soft: 'rgba(255, 46, 151,', glow: '#ff92cb', label: 'DEDO DER' },
};
const RATING_STYLE = {
  perfect: { text: 'PERFECT', color: '#ffe14d' },
  great:   { text: 'GREAT',   color: '#2bff88' },
  good:    { text: 'GOOD',    color: '#38b6ff' },
  miss:    { text: 'MISS',    color: '#ff4d6d' },
};
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const STAFF_PITCHES = [0.14, 0.32, 0.50, 0.68, 0.86];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class MelodyRenderer {
  constructor(canvas, video) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.video = video;
    this.mirror = true;
    this.dust = Array.from({ length: 60 }, () => ({
      x: Math.random(), y: Math.random(), v: 0.01 + Math.random() * 0.028, r: 0.8 + Math.random() * 1.8,
    }));
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  setMirror(mirror) { this.mirror = Boolean(mirror); }
  mapX(x) { return this.mirror ? 1 - x : x; }

  resize() {
    this.W = this.c.width = innerWidth;
    this.H = this.c.height = innerHeight;
    const { W, H } = this;
    this.staffTop = Math.max(156, H * 0.25);
    this.staffBot = H * 0.92;
    this.staffH = this.staffBot - this.staffTop;

    // Symmetric twin wings converging inward to two close center hit rails!
    this.leftOuterX = W * 0.03;
    this.leftHitX = W * 0.425;
    this.rightHitX = W * 0.575;
    this.rightOuterX = W * 0.97;
    this.wingW = this.leftHitX - this.leftOuterX;
    this.bg = this.makeBackdrop();
  }

  pitchToY(pitch) {
    return this.staffBot - clamp(pitch, 0, 1) * this.staffH;
  }

  timeToX(hand, dt) {
    const frac = dt / this.windowSec;
    return hand === 'left'
      ? this.leftHitX - frac * this.wingW
      : this.rightHitX + frac * this.wingW;
  }

  start(run) {
    this.run = run;
    this.windowSec = 2.6 / (run.speed || 1);
    this.particles = [];
    this.rings = [];
    this.trails = { left: [], right: [] };
    this.railFlash = { left: null, right: null };
    this.judge = null;
    this.milestone = null;
    this.shake = 0;
    this.redFlash = 0;
    this.lastCombo = 0;
  }

  stop() {
    this.run = null;
  }

  onEvent(ev) {
    const pnow = performance.now();
    const x = ev.hand === 'left' ? this.leftHitX : this.rightHitX;
    const y = this.pitchToY(ev.pitch);
    const style = HAND_STYLE[ev.hand];

    if (ev.kind === 'hit' || ev.kind === 'tick') {
      const col = ev.rating === 'perfect' ? '#ffe14d' : style.primary;
      this.railFlash[ev.hand] = { color: col, y, born: pnow, big: !ev.isRibbon };
      this.burst(x, y, col, ev.isRibbon ? 7 : 22, ev.isRibbon ? 260 : 420);
      if (!ev.isRibbon) {
        this.burst(x, y, '#ffffff', 8, 280);
        this.rings.push({ x, y, color: col, born: pnow, r0: 14, r1: 58 });
      }
      this.judge = { key: ev.rating, hand: ev.hand, born: pnow };
      const combo = this.run.combo;
      if (combo >= 25 && combo % 25 === 0 && combo !== this.lastMilestoneCombo) {
        this.lastMilestoneCombo = combo;
        this.milestone = { text: `¡${combo} COMBO!`, born: pnow };
      }
    } else if (ev.kind === 'miss') {
      this.railFlash[ev.hand] = { color: '#ff3355', y, born: pnow, big: false };
      this.judge = { key: 'miss', hand: ev.hand, born: pnow };
      this.redFlash = Math.max(this.redFlash, ev.isRibbon ? 0.25 : 0.45);
      if (!ev.isRibbon) this.shake = 0.14;
    }
  }

  burst(x, y, color, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.25 + Math.random() * 0.75);
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: 0.28 + Math.random() * 0.42, max: 0.7, color, size: 2 + Math.random() * 3.5,
      });
    }
  }

  makeBackdrop() {
    const { W, H } = this;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#070414');
    sky.addColorStop(0.5, '#130928');
    sky.addColorStop(1, '#080414');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    return cv;
  }

  round(x, y, w, h, r) {
    this.g.beginPath();
    this.g.roundRect(x, y, w, h, r);
  }

  draw(now, dt, fingers, mult, stats) {
    const run = this.run;
    if (!run) return;
    const { g, W, H } = this;
    const spb = 60 / run.song.bpm;
    const off = run.song.offset || 0;
    const beatPos = (now - off) / spb;
    const phase = beatPos - Math.floor(beatPos);
    const pulse = now > off ? Math.exp(-phase * 5) * (Math.floor(beatPos) % 4 === 0 ? 1 : 0.55) : 0;

    this.updateFx(dt, fingers);

    g.save();
    if (this.shake > 0) {
      g.translate((Math.random() - 0.5) * 26 * this.shake, (Math.random() - 0.5) * 26 * this.shake);
    }

    this.drawStage(pulse);
    this.drawWingsAndStaff(now, spb, off, pulse, fingers);
    this.drawMelodyItems(now, pulse);
    this.drawFingerCursors(fingers, pulse);
    this.drawFx();
    g.restore();

    this.drawCenterBridge(now, mult, pulse);
    this.drawCameraPip(fingers, stats);
    this.drawHud(now, pulse);
  }

  updateFx(dt, fingers) {
    const pnow = performance.now();
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 420 * dt;
      p.vx *= 0.96;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    if (this.particles.length > 500) this.particles.splice(0, this.particles.length - 500);
    this.rings = this.rings.filter((r) => pnow - r.born < 420);
    this.shake = Math.max(0, this.shake - dt);
    this.redFlash = Math.max(0, this.redFlash - dt * 2.2);

    // Update fingertip comet trails + emit sparks while actively riding a ribbon
    for (const hand of ['left', 'right']) {
      const f = fingers?.[hand];
      const trail = this.trails[hand];
      if (f?.active) {
        const y = this.pitchToY(f.pitch);
        trail.push({ y, t: pnow });
        while (trail.length > 26 || (trail.length && pnow - trail[0].t > 240)) trail.shift();
      } else if (trail.length) {
        trail.shift();
      }
    }
  }

  drawStage(pulse) {
    const { g, W, H, video } = this;
    const t = performance.now() / 1000;
    g.drawImage(this.bg, 0, 0);

    // Subtle translucent live camera silhouette behind the stage so movements feel grounded in space
    if (video && video.readyState >= 2) {
      g.save();
      g.globalAlpha = 0.13;
      const ar = video.videoWidth / (video.videoHeight || 1);
      const drawW = W, drawH = W / ar;
      const dy = (H - drawH) / 2;
      if (this.mirror) {
        g.translate(W, 0);
        g.scale(-1, 1);
        g.drawImage(video, 0, dy, drawW, drawH);
      } else {
        g.drawImage(video, 0, dy, drawW, drawH);
      }
      g.restore();
    }

    g.save();
    g.globalCompositeOperation = 'lighter';

    // Center harmonic aura
    const aura = g.createRadialGradient(W / 2, (this.staffTop + this.staffBot) / 2, 10, W / 2, (this.staffTop + this.staffBot) / 2, H * 0.52);
    aura.addColorStop(0, `rgba(140, 60, 255, ${0.18 + pulse * 0.14})`);
    aura.addColorStop(0.6, 'rgba(0, 240, 255, 0.04)');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = aura;
    g.fillRect(0, 0, W, H);

    // Sweeping spotlights
    for (let i = 0; i < 4; i++) {
      const x0 = W * (0.14 + i * 0.24);
      const ang = Math.sin(t * 0.65 + i * 1.6) * 0.42;
      const len = H * 1.1;
      const col = i < 2 ? '0, 240, 255' : '255, 46, 151';
      const grd = g.createLinearGradient(x0, 0, x0 + Math.sin(ang) * len, len);
      grd.addColorStop(0, `rgba(${col}, ${0.12 + pulse * 0.08})`);
      grd.addColorStop(1, `rgba(${col}, 0)`);
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(x0, 0);
      g.lineTo(x0 + Math.sin(ang - 0.12) * len, Math.cos(ang - 0.12) * len);
      g.lineTo(x0 + Math.sin(ang + 0.12) * len, Math.cos(ang + 0.12) * len);
      g.fill();
    }

    // Drifting neon sparks
    g.fillStyle = 'rgba(220, 235, 255, 0.4)';
    for (const d of this.dust) {
      d.y -= d.v / 60;
      if (d.y < 0) { d.y = 1; d.x = Math.random(); }
      g.beginPath();
      g.arc(d.x * W, d.y * H, d.r, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  drawWingsAndStaff(now, spb, off, pulse, fingers) {
    const { g, staffTop, staffBot, staffH, leftOuterX, leftHitX, rightHitX, rightOuterX, wingW } = this;
    const padY = 16;

    // Wing glass backing panels
    for (const hand of ['left', 'right']) {
      const x0 = hand === 'left' ? leftOuterX : rightHitX;
      const st = HAND_STYLE[hand];
      const bgGrad = g.createLinearGradient(
        hand === 'left' ? leftOuterX : rightOuterX, 0,
        hand === 'left' ? leftHitX : rightHitX, 0,
      );
      bgGrad.addColorStop(0, 'rgba(8, 6, 20, 0.42)');
      bgGrad.addColorStop(0.85, 'rgba(14, 11, 34, 0.78)');
      bgGrad.addColorStop(1, st.soft + '0.18)');
      this.round(x0, staffTop - padY, wingW, staffH + padY * 2, 16);
      g.fillStyle = bgGrad;
      g.fill();
      g.strokeStyle = st.soft + '0.26)';
      g.lineWidth = 1.5;
      g.stroke();

      // 5 horizontal musical pitch staff lines
      for (let i = 0; i < STAFF_PITCHES.length; i++) {
        const y = this.pitchToY(STAFF_PITCHES[i]);
        const isMid = i === 2;
        g.strokeStyle = isMid ? st.soft + '0.30)' : 'rgba(255,255,255,0.10)';
        g.lineWidth = isMid ? 1.8 : 1;
        g.beginPath();
        g.moveTo(x0 + 8, y);
        g.lineTo(x0 + wingW - 8, y);
        g.stroke();
      }

      // Subtle pitch height labels on outer edges
      g.font = `700 11px ${FONT}`;
      g.fillStyle = st.soft + '0.62)';
      g.textAlign = hand === 'left' ? 'left' : 'right';
      g.textBaseline = 'middle';
      const lx = hand === 'left' ? leftOuterX + 12 : rightOuterX - 12;
      g.fillText('AGUDO ↑', lx, this.pitchToY(0.88));
      g.fillText('MEDIO', lx, this.pitchToY(0.50));
      g.fillText('GRAVE ↓', lx, this.pitchToY(0.12));

      // Scrolling vertical beat/measure lines
      g.save();
      this.round(x0, staffTop - padY, wingW, staffH + padY * 2, 16);
      g.clip();
      const firstBeat = Math.floor((now - off) / spb);
      for (let k = firstBeat; ; k++) {
        const dt = off + k * spb - now;
        if (dt > this.windowSec + 0.1) break;
        if (dt < -0.05) continue;
        const bx = this.timeToX(hand, dt);
        const isBar = k % 4 === 0;
        g.strokeStyle = isBar ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.07)';
        g.lineWidth = isBar ? 2 : 1;
        g.beginPath();
        g.moveTo(bx, staffTop - padY);
        g.lineTo(bx, staffBot + padY);
        g.stroke();
      }
      g.restore();

      // Active glowing hit rail line
      const hx = hand === 'left' ? leftHitX : rightHitX;
      const isTracked = Boolean(fingers?.[hand]?.active);
      g.save();
      g.globalCompositeOperation = 'lighter';
      const railGlowW = isTracked ? 12 + pulse * 6 : 6;
      g.strokeStyle = st.soft + (isTracked ? `${0.24 + pulse * 0.22})` : '0.12)');
      g.lineWidth = railGlowW;
      g.beginPath();
      g.moveTo(hx, staffTop - padY);
      g.lineTo(hx, staffBot + padY);
      g.stroke();

      g.strokeStyle = isTracked ? st.primary : st.soft + '0.45)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(hx, staffTop - padY);
      g.lineTo(hx, staffBot + padY);
      g.stroke();

      // Hit impact flash burst along the rail
      const fl = this.railFlash[hand];
      if (fl) {
        const age = (performance.now() - fl.born) / 1000;
        if (age < 0.26) {
          const al = 1 - age / 0.26;
          const rg = g.createRadialGradient(hx, fl.y, 2, hx, fl.y, fl.big ? 68 : 42);
          rg.addColorStop(0, fl.color);
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          g.globalAlpha = al * 0.85;
          g.fillStyle = rg;
          g.beginPath();
          g.arc(hx, fl.y, fl.big ? 68 : 42, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.restore();

      // Wing header pill (DEDO IZQ / DEDO DER)
      g.font = `14px ${FONT}`;
      g.textAlign = hand === 'left' ? 'right' : 'left';
      g.textBaseline = 'bottom';
      g.fillStyle = st.primary;
      g.fillText(st.label, hand === 'left' ? leftHitX - 18 : rightHitX + 18, staffTop - padY - 6);
    }
    g.textBaseline = 'alphabetic';
  }

  drawMelodyItems(now, pulse) {
    const { g } = this;
    const items = this.run.melodyItems || [];
    const maxFuture = this.windowSec + 0.15;

    // 1. Draw harmonic bridge tethers for simultaneous dual-hand notes
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const item of items) {
      if (item.hand !== 'left' || !item.paired) continue;
      const dt = item.t - now;
      if (dt > maxFuture || dt < -0.1) continue;
      if (item.state === 'hit' && item.paired.state === 'hit') continue;
      const x1 = this.timeToX('left', dt);
      const y1 = this.pitchToY(item.pitch);
      const x2 = this.timeToX('right', dt);
      const y2 = this.pitchToY(item.paired.pitch);
      const alpha = clamp(1 - dt / maxFuture, 0.08, 0.45);
      const grad = g.createLinearGradient(x1, y1, x2, y2);
      grad.addColorStop(0, `rgba(0, 240, 255, ${alpha})`);
      grad.addColorStop(0.5, `rgba(255, 225, 77, ${alpha * 1.15})`);
      grad.addColorStop(1, `rgba(255, 46, 151, ${alpha})`);
      g.strokeStyle = grad;
      g.lineWidth = 2;
      g.setLineDash([6, 6]);
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }
    g.setLineDash([]);
    g.restore();

    // 2. Draw ribbons and orbs clipped cleanly to each wing's outer border
    for (const hand of ['left', 'right']) {
      g.save();
      const clipX = hand === 'left' ? this.leftOuterX : this.rightHitX - 28;
      const clipW = this.wingW + 28;
      g.beginPath();
      g.rect(clipX, this.staffTop - 28, clipW, this.staffH + 56);
      g.clip();

      for (const item of items) {
        if (item.hand !== hand || item.kind !== 'ribbon') continue;
        if (item.t - now > maxFuture || item.endT - now < -0.18) continue;
        this.drawRibbon(item, now, pulse);
      }
      for (const item of items) {
        if (item.hand !== hand || item.kind !== 'orb') continue;
        if (item.state === 'hit') continue;
        const dt = item.t - now;
        if (dt > maxFuture || dt < -0.22) continue;
        this.drawOrb(item, dt, pulse);
      }
      g.restore();
    }
  }

  drawRibbon(item, now, pulse) {
    const { g } = this;
    const st = HAND_STYLE[item.hand];
    const tStart = Math.max(item.t, now);
    const tEnd = Math.min(item.endT, now + this.windowSec + 0.08);
    if (tEnd <= tStart + 0.005) return;

    const steps = Math.max(8, Math.ceil((tEnd - tStart) / 0.025));
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = tStart + ((tEnd - tStart) * i) / steps;
      pts.push({
        x: this.timeToX(item.hand, t - now),
        y: this.pitchToY(sampleRibbonPitch(item.points, t)),
      });
    }

    const tracePath = () => {
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    };

    const isHot = item.tracking;
    const isActiveMissed = item.state === 'active' && !item.tracking;

    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';

    // Outer neon bloom
    g.save();
    g.globalCompositeOperation = 'lighter';
    tracePath();
    g.strokeStyle = isHot
      ? `rgba(255, 225, 77, ${0.42 + pulse * 0.16})`
      : isActiveMissed
        ? 'rgba(255, 51, 85, 0.25)'
        : st.soft + '0.26)';
    g.lineWidth = isHot ? 36 : 26;
    g.stroke();

    // Main ribbon body
    tracePath();
    g.strokeStyle = isHot ? '#ffe14d' : isActiveMissed ? '#ff5577' : st.primary;
    g.globalAlpha = isActiveMissed ? 0.55 : 0.92;
    g.lineWidth = isHot ? 18 : 14;
    g.stroke();

    // Bright white melodic core
    tracePath();
    g.strokeStyle = '#ffffff';
    g.globalAlpha = isHot ? 1 : 0.82;
    g.lineWidth = isHot ? 6 : 4;
    g.stroke();
    g.restore();

    // Spark fountain at active contact point while finger rides the ribbon!
    if (isHot && Math.random() < 0.65) {
      const hx = item.hand === 'left' ? this.leftHitX : this.rightHitX;
      const hy = this.pitchToY(sampleRibbonPitch(item.points, clamp(now, item.t, item.endT)));
      this.burst(hx, hy, Math.random() < 0.5 ? '#ffe14d' : st.primary, 2, 220);
    }

    // Start & end glowing gems
    const startPt = pts[0];
    const endPt = pts[pts.length - 1];
    for (const [pt, isHead] of [[startPt, item.t >= now - 0.02], [endPt, false]]) {
      const r = isHead ? 13 : 9;
      g.fillStyle = isHot ? '#ffe14d' : st.primary;
      g.beginPath();
      g.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(pt.x, pt.y, r * 0.48, 0, Math.PI * 2);
      g.fill();
    }

    // Checkpoint pearls along ribbon
    for (const tk of item.ticks) {
      if (tk.t < tStart + 0.04 || tk.t > tEnd - 0.04) continue;
      const px = this.timeToX(item.hand, tk.t - now);
      const py = this.pitchToY(tk.pitch);
      g.fillStyle = 'rgba(255, 255, 255, 0.72)';
      g.beginPath();
      g.arc(px, py, 3, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  drawOrb(item, dt, pulse) {
    const { g } = this;
    const st = HAND_STYLE[item.hand];
    const x = this.timeToX(item.hand, dt);
    const y = this.pitchToY(item.pitch);
    const missed = item.state === 'miss';
    const fadeIn = clamp((this.windowSec - dt) / 0.35, 0, 1);
    const r = 17 + (dt < 0.25 && dt > -0.1 ? (1 - Math.abs(dt) / 0.25) * 4 : 0) + pulse * 1.5;

    g.save();
    g.globalAlpha = missed ? 0.28 : fadeIn;

    // Subtle approach laser guide when note is within 0.6s of the hit rail
    if (!missed && dt > 0 && dt < 0.6) {
      const hx = item.hand === 'left' ? this.leftHitX : this.rightHitX;
      g.strokeStyle = st.soft + `${(1 - dt / 0.6) * 0.38})`;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(hx, y);
      g.stroke();
    }

    // Outer neon halo
    g.save();
    g.globalCompositeOperation = 'lighter';
    const halo = g.createRadialGradient(x, y, r * 0.2, x, y, r * 2.1);
    halo.addColorStop(0, missed ? 'rgba(255,50,80,0.4)' : st.soft + '0.65)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = halo;
    g.beginPath();
    g.arc(x, y, r * 2.1, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // Rotated diamond / musical gem
    g.save();
    g.translate(x, y);
    g.rotate(Math.PI / 4);
    g.fillStyle = missed ? '#662233' : st.primary;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2.8;
    const s = r * 1.15;
    g.beginPath();
    g.roundRect(-s / 2, -s / 2, s, s, 5);
    g.fill();
    g.stroke();

    // Inner bright core
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(0, 0, r * 0.32, 0, Math.PI * 2);
    g.fill();
    g.restore();

    g.restore();
  }

  drawFingerCursors(fingers, pulse) {
    const { g } = this;
    const pnow = performance.now();
    const tolPx = MELODY_TOL.perfect * this.staffH;

    for (const hand of ['left', 'right']) {
      const f = fingers?.[hand];
      const st = HAND_STYLE[hand];
      const hx = hand === 'left' ? this.leftHitX : this.rightHitX;
      const dir = hand === 'left' ? 1 : -1;
      const y = this.pitchToY(f?.pitch ?? 0.5);
      const active = Boolean(f?.active);

      // Comet trail behind the fingertip cursor
      const trail = this.trails[hand];
      if (trail.length > 1) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        for (let i = 1; i < trail.length; i++) {
          const a = i / trail.length;
          const ageFrac = clamp(1 - (pnow - trail[i].t) / 240, 0, 1);
          const xPrev = hx - dir * ((1 - (i - 1) / trail.length) * 38);
          const xCur = hx - dir * ((1 - a) * 38);
          g.strokeStyle = st.soft + `${a * ageFrac * 0.65})`;
          g.lineWidth = Math.max(2, a * 12);
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(xPrev, trail[i - 1].y);
          g.lineTo(xCur, trail[i].y);
          g.stroke();
        }
        g.restore();
      }

      // Vertical catch zone capsule showing exact PERFECT sweet spot!
      g.save();
      g.fillStyle = st.soft + (active ? '0.16)' : '0.06)');
      g.strokeStyle = st.soft + (active ? '0.55)' : '0.22)');
      g.lineWidth = 1.5;
      this.round(hx - 12, y - tolPx, 24, tolPx * 2, 12);
      g.fill();
      g.stroke();

      if (active) {
        // Luminous laser cursor halo
        g.save();
        g.globalCompositeOperation = 'lighter';
        const glow = g.createRadialGradient(hx, y, 3, hx, y, 34 + pulse * 6);
        glow.addColorStop(0, '#ffffff');
        glow.addColorStop(0.35, st.primary);
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = glow;
        g.beginPath();
        g.arc(hx, y, 34 + pulse * 6, 0, Math.PI * 2);
        g.fill();
        g.restore();

        // Sleek pointer chevron (👉 / 👈 style!) pointing inward into center
        g.fillStyle = '#ffffff';
        g.strokeStyle = st.primary;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(hx + dir * 20, y);
        g.lineTo(hx - dir * 10, y - 13);
        g.lineTo(hx - dir * 4, y);
        g.lineTo(hx - dir * 10, y + 13);
        g.closePath();
        g.fill();
        g.stroke();
      } else {
        // Inactive ghost indicator when finger isn't visible yet
        g.setLineDash([4, 4]);
        g.strokeStyle = st.soft + '0.6)';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(hx, y, 14, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
        g.font = `11px ${FONT}`;
        g.fillStyle = st.soft + '0.8)';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(hand === 'left' ? 'IZQ' : 'DER', hx, y);
      }
      g.restore();
    }
    g.textBaseline = 'alphabetic';
  }

  drawFx() {
    const { g } = this;
    const pnow = performance.now();
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const r of this.rings) {
      const a = (pnow - r.born) / 420;
      const rad = r.r0 + (r.r1 - r.r0) * a;
      g.strokeStyle = r.color;
      g.globalAlpha = 1 - a;
      g.lineWidth = 5 * (1 - a) + 1;
      g.beginPath();
      g.arc(r.x, r.y, rad, 0, Math.PI * 2);
      g.stroke();
    }
    for (const p of this.particles) {
      g.globalAlpha = clamp(p.life / p.max, 0, 1);
      g.fillStyle = p.color;
      g.beginPath();
      g.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  drawCenterBridge(now, mult, pulse) {
    const { g, W, H, staffTop, staffBot } = this;
    const run = this.run;
    const cx = W / 2;
    const cy = staffTop + (staffBot - staffTop) * 0.44;
    const pnow = performance.now();

    // Multiplier ring right between the two fingertip rails!
    const R = Math.min(46, W * 0.036);
    const mcol = MULT_COLOR[mult - 1];
    g.save();
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.fillStyle = 'rgba(10, 6, 24, 0.86)';
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    g.stroke();
    const fill = mult === 4 ? 1 : (run.combo % 10) / 10;
    g.beginPath();
    g.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + fill * Math.PI * 2);
    g.strokeStyle = mcol;
    g.stroke();

    g.fillStyle = mcol;
    g.font = `${Math.round(R * 0.9)}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(`x${mult}`, cx, cy + 1);

    if (run.combo > 1) {
      const pop = run.combo !== this.lastCombo ? 1.2 : 1;
      this.lastCombo = run.combo;
      g.fillStyle = '#ffffff';
      g.font = `${Math.round(R * 0.72 * pop)}px ${FONT}`;
      g.fillText(String(run.combo), cx, cy + R + 28);
      g.font = `13px ${FONT}`;
      g.fillStyle = '#c9b8ff';
      g.fillText('COMBO', cx, cy + R + 48);
    }

    // Judgement popup in center bridge
    if (this.judge) {
      const age = (pnow - this.judge.born) / 1000;
      if (age < 0.55) {
        const rs = RATING_STYLE[this.judge.key] || RATING_STYLE.good;
        const scale = 1 + 0.25 * Math.exp(-age * 16);
        const jy = staffTop + 34 - age * 18;
        g.globalAlpha = clamp((0.55 - age) / 0.2, 0, 1);
        g.font = `${Math.round(28 * scale)}px ${FONT}`;
        g.lineWidth = 5;
        g.strokeStyle = '#070414';
        g.strokeText(rs.text, cx, jy);
        g.fillStyle = rs.color;
        g.fillText(rs.text, cx, jy);
        g.globalAlpha = 1;
      }
    }

    // Combo milestone banner
    if (this.milestone) {
      const age = (pnow - this.milestone.born) / 1000;
      if (age < 1.15) {
        g.globalAlpha = clamp((1.15 - age) / 0.35, 0, 1);
        g.font = `${Math.round(H * 0.072)}px ${FONT}`;
        g.lineWidth = 7;
        g.strokeStyle = '#3a0060';
        g.strokeText(this.milestone.text, cx, staffTop + 86);
        const grd = g.createLinearGradient(0, staffTop + 60, 0, staffTop + 110);
        grd.addColorStop(0, '#fff6a0');
        grd.addColorStop(1, '#ff7a1a');
        g.fillStyle = grd;
        g.fillText(this.milestone.text, cx, staffTop + 86);
        g.globalAlpha = 1;
      }
    }

    // Countdown 3-2-1-¡YA!
    if (now < 0.6 && now > -3) {
      const n = Math.ceil(-now);
      const txt = n > 0 ? String(n) : '¡YA!';
      const fr = now < 0 ? -now - Math.floor(-now) : now / 0.6;
      g.globalAlpha = n > 0 ? 1 : clamp(1 - fr, 0, 1);
      g.font = `${Math.round(H * (0.14 + (n > 0 ? fr * 0.06 : 0.03)))}px ${FONT}`;
      g.lineWidth = 10;
      g.strokeStyle = '#2a0048';
      g.strokeText(txt, cx, H * 0.56);
      g.fillStyle = n > 0 ? '#ffffff' : '#ffe14d';
      g.fillText(txt, cx, H * 0.56);
      g.globalAlpha = 1;
      if (now < 0) {
        g.font = `15px ${FONT}`;
        g.fillStyle = '#c9b8ff';
        g.fillText('SUBE Y BAJA TUS 2 DEDOS ÍNDICES · ESC SALIR', cx, H * 0.70);
      }
    }

    // Low life / miss vignette
    const danger = Math.max(this.redFlash, run.health < 30 ? 0.32 + pulse * 0.22 : 0);
    if (danger > 0) {
      const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.9);
      v.addColorStop(0, 'rgba(255,0,40,0)');
      v.addColorStop(1, `rgba(255,0,40,${danger * 0.5})`);
      g.fillStyle = v;
      g.fillRect(0, 0, W, H);
    }

    g.restore();
    g.textBaseline = 'alphabetic';
  }

  drawCameraPip(fingers, stats) {
    const { g, W, video } = this;
    const w = Math.min(W * 0.165, 210);
    const ar = video.videoWidth ? video.videoHeight / video.videoWidth : 9 / 16;
    const h = Math.min(112, w * ar);
    const x = (W - w) / 2;
    const y = 12;

    g.save();
    this.round(x - 3, y - 3, w + 6, h + 6, 11);
    g.fillStyle = 'rgba(10, 6, 24, 0.88)';
    g.fill();
    g.strokeStyle = 'rgba(0, 240, 255, 0.7)';
    g.lineWidth = 2;
    g.stroke();

    this.round(x, y, w, h, 8);
    g.clip();

    if (video.readyState >= 2) {
      g.save();
      if (this.mirror) {
        g.translate(x + w, y);
        g.scale(-1, 1);
        g.globalAlpha = 0.88;
        g.drawImage(video, 0, 0, w, h);
      } else {
        g.globalAlpha = 0.88;
        g.drawImage(video, x, y, w, h);
      }
      g.restore();
    } else {
      g.fillStyle = '#120c22';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#9b8ec2';
      g.font = `12px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('TECLADO: W/S · ↑/↓', x + w / 2, y + h / 2);
    }

    // Draw subtle hand skeletons + BRIGHT index fingertip laser rings on BOTH fingers!
    for (const hand of ['left', 'right']) {
      const f = fingers?.[hand];
      const st = HAND_STYLE[hand];
      if (!f?.active) continue;
      if (f.lm) {
        g.strokeStyle = st.soft + '0.5)';
        g.lineWidth = 1.4;
        g.beginPath();
        for (const [a, b] of BONES) {
          g.moveTo(x + this.mapX(f.lm[a].x) * w, y + f.lm[a].y * h);
          g.lineTo(x + this.mapX(f.lm[b].x) * w, y + f.lm[b].y * h);
        }
        g.stroke();
      }
      if (f.tip) {
        const tx = x + f.tip.x * w;
        const ty = y + f.tip.y * h;
        g.strokeStyle = st.primary;
        g.lineWidth = 2.5;
        g.beginPath();
        g.arc(tx, ty, 7, 0, Math.PI * 2);
        g.stroke();
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(tx, ty, 3, 0, Math.PI * 2);
        g.fill();
      }
    }

    // Center divider hint inside PiP
    g.strokeStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x + w / 2, y);
    g.lineTo(x + w / 2, y + h);
    g.stroke();
    g.restore();

    if (stats?.delegate) {
      g.font = `11px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'top';
      g.fillStyle = stats.fps < 20 ? '#ff6b6b' : '#9dff9d';
      const camTag = stats.source === 'phone' ? 'USB' : 'CÁM';
      const camStr = stats.cameraFps == null ? '' : ` · ${camTag} ${Math.round(stats.cameraFps)} FPS`;
      g.fillText(`MANOS ${stats.fps} FPS · ${stats.delegate}${camStr}`, W / 2, y + h + 5);
      g.textBaseline = 'alphabetic';
    }
  }

  drawHud(now, pulse) {
    const { g, W } = this;
    const run = this.run;
    g.textBaseline = 'alphabetic';

    // Top-left: Score & song title
    this.round(20, 14, 290, 88, 14);
    g.fillStyle = 'rgba(10, 6, 24, 0.8)';
    g.fill();
    g.strokeStyle = '#00f0ff77';
    g.lineWidth = 2;
    g.stroke();

    g.fillStyle = '#9ad8ff';
    g.font = `13px ${FONT}`;
    g.textAlign = 'left';
    g.fillText(`${String(run.song.title || run.song.id).toUpperCase()} · ${DIFF_NAME[run.diff] || run.diff.toUpperCase()}`, 34, 36);

    g.fillStyle = '#ffffff';
    g.font = `44px ${FONT}`;
    g.fillText(String(Math.round(run.score)).padStart(7, '0'), 34, 86);

    // Top-right: Life meter + song progress bar
    const boxW = 280, boxX = W - boxW - 20;
    this.round(boxX, 14, boxW, 88, 14);
    g.fillStyle = 'rgba(10, 6, 24, 0.8)';
    g.fill();
    g.strokeStyle = '#ff2e9777';
    g.lineWidth = 2;
    g.stroke();

    g.fillStyle = '#ffb3d9';
    g.font = `13px ${FONT}`;
    g.textAlign = 'left';
    g.fillText('VIDA', boxX + 16, 36);
    g.textAlign = 'right';
    g.fillStyle = '#b4b2d0';
    g.fillText('MELODÍA 2 DEDOS · ESC', boxX + boxW - 16, 36);

    const segs = 20;
    const barX = boxX + 16, barY = 44, barW = boxW - 32, barH = 20;
    const segW = barW / segs;
    const lit = Math.ceil(clamp(run.health, 0, 100) / 100 * segs);
    for (let i = 0; i < segs; i++) {
      const hue = (i / (segs - 1)) * 120;
      g.fillStyle = i < lit ? `hsl(${hue}, 100%, ${run.health < 30 ? 45 + pulse * 20 : 55}%)` : 'rgba(255,255,255,0.08)';
      g.fillRect(barX + i * segW + 1, barY, segW - 2.5, barH);
    }

    // Song progress bar below life
    const prog = clamp(now / run.end, 0, 1);
    this.round(barX, 76, barW, 8, 4);
    g.fillStyle = 'rgba(255, 255, 255, 0.14)';
    g.fill();
    this.round(barX, 76, Math.max(8, barW * prog), 8, 4);
    const pGrad = g.createLinearGradient(barX, 0, barX + barW, 0);
    pGrad.addColorStop(0, '#00f0ff');
    pGrad.addColorStop(1, '#ff2e97');
    g.fillStyle = pGrad;
    g.fill();

    if (run.noAudio) {
      g.textAlign = 'center';
      g.font = `13px ${FONT}`;
      g.fillStyle = '#ffcc66';
      g.fillText(`SIN AUDIO: pon ${run.song.audio} en songs/${run.song.id}/ (suena metrónomo)`, W / 2, 134);
    }
  }
}
