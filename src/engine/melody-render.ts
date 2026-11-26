import type { FingersState, HandSide } from './fingers.ts';
import {
  MELODY_TOL,
  sampleRibbonPitch,
  type MelodyFrameEvent,
  type MelodyItem,
  type MelodyOrbItem,
  type MelodyRibbonItem,
  type MelodySongMeta,
} from './melody.ts';
import type { CameraStats } from './hands.ts';

export interface MelodySongInfo extends MelodySongMeta {
  id: string;
  title?: string;
  artist?: string;
  audio?: string | null;
}

export interface MelodyAudioVizHandle {
  getBars: () => Array<{ value?: readonly (number | undefined)[] }>;
  destroy: () => void;
  style?: {
    colorLow?: string;
    colorMid?: string;
    colorHigh?: string;
    alpha?: number;
    heightFrac?: number;
  };
}

export interface MelodyRunState {
  mode: 'melody';
  song: MelodySongInfo;
  diff: string;
  speed: number;
  score: number;
  combo: number;
  health: number;
  end: number;
  noAudio: boolean;
  melodyItems?: MelodyItem[];
  audioViz?: MelodyAudioVizHandle | null;
}

export interface MelodyCursorFinger {
  active: boolean;
  pitch: number;
  tip?: { x: number; y: number };
  lm?: ReadonlyArray<{ x: number; y: number; z?: number }>;
}

interface DustParticle {
  x: number;
  y: number;
  v: number;
  r: number;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
}

interface RingEffect {
  x: number;
  y: number;
  color: string;
  born: number;
  r0: number;
  r1: number;
}

interface TrailPoint {
  y: number;
  t: number;
}

interface RailFlash {
  color: string;
  y: number;
  born: number;
  big: boolean;
}

interface JudgeBadge {
  key: 'perfect' | 'great' | 'good' | 'miss';
  hand: HandSide;
  born: number;
}

interface MilestoneBadge {
  text: string;
  born: number;
}

const FONT = "'Bahnschrift', 'DIN Condensed', 'Liberation Sans Narrow', 'Arial Narrow', sans-serif";
const MONO = "'JetBrains Mono', 'DejaVu Sans Mono', monospace";
const DIFF_NAME: Record<string, string> = { easy: 'FÁCIL', normal: 'MEDIO', hard: 'DIFÍCIL' };
const MULT_COLOR = ['#e3e8f2', '#24e0ff', '#2ee6a8', '#f5c84c'] as const;

const HAND_STYLE: Record<HandSide, { primary: string; soft: string; label: string }> = {
  left: { primary: '#24e0ff', soft: 'rgba(36, 224, 255,', label: 'CANAL IZQ' },
  right: { primary: '#ff2e55', soft: 'rgba(255, 46, 85,', label: 'CANAL DER' },
};

const RATING_STYLE: Record<JudgeBadge['key'], { text: string; color: string }> = {
  perfect: { text: 'PERFECT', color: '#f5c84c' },
  great: { text: 'GREAT', color: '#2ee6a8' },
  good: { text: 'GOOD', color: '#24e0ff' },
  miss: { text: 'MISS', color: '#ff2e55' },
};

const SPRITE_SPECS: ReadonlyArray<readonly [string, string, number, number]> = [
  ['orb-left', 'orb-left', 128, 128],
  ['orb-right', 'orb-right', 128, 128],
  ['cursor-left', 'cursor-left', 96, 96],
  ['cursor-right', 'cursor-right', 96, 96],
  ['perfect', 'judge-perfect', 512, 140],
  ['great', 'judge-great', 512, 140],
  ['good', 'judge-good', 512, 140],
  ['miss', 'judge-miss', 512, 140],
];

const BONES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const STAFF_PITCHES = [0.14, 0.32, 0.50, 0.68, 0.86] as const;
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

export class MelodyRenderer {
  private readonly c: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly video: HTMLVideoElement;

  private mirror = true;
  private sprites: Record<string, HTMLCanvasElement> = {};
  private stageArt: HTMLImageElement | null = null;
  private bg: HTMLCanvasElement | null = null;
  private dust: DustParticle[];

  private W = 0;
  private H = 0;
  private staffTop = 0;
  private staffBot = 0;
  private staffH = 0;
  private leftOuterX = 0;
  private leftHitX = 0;
  private rightHitX = 0;
  private rightOuterX = 0;
  private wingW = 0;

  private run: MelodyRunState | null = null;
  private windowSec = 2.6;
  private particles: BurstParticle[] = [];
  private rings: RingEffect[] = [];
  private trails: Record<HandSide, TrailPoint[]> = { left: [], right: [] };
  private railFlash: Record<HandSide, RailFlash | null> = { left: null, right: null };
  private judge: JudgeBadge | null = null;
  private milestone: MilestoneBadge | null = null;
  private lastMilestoneCombo = 0;
  private shake = 0;
  private redFlash = 0;
  private lastCombo = 0;

  constructor(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
    this.c = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not acquire 2D context for melody canvas');
    this.g = ctx;
    this.video = video;

    for (const [key, file, w, h] of SPRITE_SPECS) {
      const img = new Image();
      img.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        cv.getContext('2d')?.drawImage(img, 0, 0, w, h);
        this.sprites[key] = cv;
      };
      img.src = `assets/sprites/${file}.svg`;
    }

    const bgImg = new Image();
    bgImg.onload = () => {
      this.stageArt = bgImg;
      this.bg = this.makeBackdrop();
    };
    bgImg.src = 'assets/art/stage-bg.jpg';

    this.dust = Array.from({ length: 48 }, () => ({
      x: Math.random(),
      y: Math.random(),
      v: 0.008 + Math.random() * 0.022,
      r: 0.7 + Math.random() * 1.4,
    }));

    addEventListener('resize', () => this.resize());
    this.resize();
  }

  setMirror(mirror: boolean): void {
    this.mirror = Boolean(mirror);
  }

  private mapX(x: number): number {
    return this.mirror ? 1 - x : x;
  }

  resize(): void {
    this.W = this.c.width = innerWidth;
    this.H = this.c.height = innerHeight;
    this.staffTop = Math.max(158, this.H * 0.25);
    this.staffBot = this.H * 0.92;
    this.staffH = this.staffBot - this.staffTop;

    this.leftOuterX = this.W * 0.03;
    this.leftHitX = this.W * 0.425;
    this.rightHitX = this.W * 0.575;
    this.rightOuterX = this.W * 0.97;
    this.wingW = this.leftHitX - this.leftOuterX;
    this.bg = this.makeBackdrop();
  }

  private pitchToY(pitch: number): number {
    return this.staffBot - clamp(pitch, 0, 1) * this.staffH;
  }

  private timeToX(hand: HandSide, dt: number): number {
    const frac = dt / this.windowSec;
    return hand === 'left'
      ? this.leftHitX - frac * this.wingW
      : this.rightHitX + frac * this.wingW;
  }

  start(run: MelodyRunState): void {
    this.run = run;
    this.windowSec = 2.6 / (run.speed || 1);
    this.particles = [];
    this.rings = [];
    this.trails = { left: [], right: [] };
    this.railFlash = { left: null, right: null };
    this.judge = null;
    this.milestone = null;
    this.lastMilestoneCombo = 0;
    this.shake = 0;
    this.redFlash = 0;
    this.lastCombo = 0;
  }

  stop(): void {
    this.run = null;
  }

  onEvent(ev: MelodyFrameEvent): void {
    if (!this.run) return;
    const pnow = performance.now();
    const x = ev.hand === 'left' ? this.leftHitX : this.rightHitX;
    const y = this.pitchToY(ev.pitch);
    const style = HAND_STYLE[ev.hand];

    if (ev.kind === 'hit' || ev.kind === 'tick') {
      const col = ev.rating === 'perfect' ? '#f5c84c' : style.primary;
      this.railFlash[ev.hand] = { color: col, y, born: pnow, big: !ev.isRibbon };
      this.burst(x, y, col, ev.isRibbon ? 6 : 20, ev.isRibbon ? 250 : 410);
      if (!ev.isRibbon) {
        this.burst(x, y, '#ffffff', 7, 260);
        this.rings.push({ x, y, color: col, born: pnow, r0: 14, r1: 54 });
      }
      this.judge = { key: ev.rating, hand: ev.hand, born: pnow };
      const combo = this.run.combo;
      if (combo >= 25 && combo % 25 === 0 && combo !== this.lastMilestoneCombo) {
        this.lastMilestoneCombo = combo;
        this.milestone = { text: `${combo} COMBO`, born: pnow };
      }
    } else {
      this.railFlash[ev.hand] = { color: '#ff2e55', y, born: pnow, big: false };
      this.judge = { key: 'miss', hand: ev.hand, born: pnow };
      this.redFlash = Math.max(this.redFlash, ev.isRibbon ? 0.22 : 0.42);
      if (!ev.isRibbon) this.shake = 0.12;
    }
  }

  private burst(x: number, y: number, color: string, count: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const v = speed * (0.25 + Math.random() * 0.75);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        life: 0.25 + Math.random() * 0.38,
        max: 0.65,
        color,
        size: 1.8 + Math.random() * 3.0,
      });
    }
  }

  private makeBackdrop(): HTMLCanvasElement {
    const { W, H } = this;
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, W);
    cv.height = Math.max(1, H);
    const g = cv.getContext('2d')!;
    g.fillStyle = '#07090d';
    g.fillRect(0, 0, W, H);

    if (this.stageArt) {
      const iw = this.stageArt.naturalWidth || 16;
      const ih = this.stageArt.naturalHeight || 9;
      const scale = Math.max(W / iw, H / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      g.save();
      g.globalAlpha = 0.76;
      g.drawImage(this.stageArt, (W - dw) / 2, (H - dh) / 2, dw, dh);
      g.restore();
    }

    const vig = g.createRadialGradient(W / 2, H * 0.52, H * 0.16, W / 2, H * 0.52, Math.max(W, H) * 0.72);
    vig.addColorStop(0, 'rgba(7, 9, 13, 0.56)');
    vig.addColorStop(0.65, 'rgba(7, 9, 13, 0.70)');
    vig.addColorStop(1, 'rgba(5, 6, 10, 0.92)');
    g.fillStyle = vig;
    g.fillRect(0, 0, W, H);
    return cv;
  }

  private chamfer(x: number, y: number, w: number, h: number, cut = 10): void {
    const g = this.g;
    g.beginPath();
    g.moveTo(x + cut, y);
    g.lineTo(x + w - cut, y);
    g.lineTo(x + w, y + cut);
    g.lineTo(x + w, y + h - cut);
    g.lineTo(x + w - cut, y + h);
    g.lineTo(x + cut, y + h);
    g.lineTo(x, y + h - cut);
    g.lineTo(x, y + cut);
    g.closePath();
  }

  draw(
    now: number,
    dt: number,
    fingers: Partial<Record<HandSide, MelodyCursorFinger>>,
    mult: number,
    stats: CameraStats | null | undefined,
  ): void {
    if (!this.run) return;
    const { g } = this;
    const spb = 60 / this.run.song.bpm;
    const off = this.run.song.offset || 0;
    const beatPos = (now - off) / spb;
    const phase = beatPos - Math.floor(beatPos);
    const pulse = now > off ? Math.exp(-phase * 5) * (Math.floor(beatPos) % 4 === 0 ? 1 : 0.5) : 0;

    this.updateFx(dt, fingers);

    g.save();
    if (this.shake > 0) {
      g.translate((Math.random() - 0.5) * 20 * this.shake, (Math.random() - 0.5) * 20 * this.shake);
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

  private updateFx(
    dt: number,
    fingers: Partial<Record<HandSide, Pick<FingersState[HandSide], 'active' | 'pitch'>>>,
  ): void {
    const pnow = performance.now();
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 380 * dt;
      p.vx *= 0.96;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    if (this.particles.length > 420) this.particles.splice(0, this.particles.length - 420);
    this.rings = this.rings.filter((r) => pnow - r.born < 380);
    this.shake = Math.max(0, this.shake - dt);
    this.redFlash = Math.max(0, this.redFlash - dt * 2.2);

    for (const hand of ['left', 'right'] as const) {
      const f = fingers?.[hand];
      const trail = this.trails[hand];
      if (f?.active) {
        trail.push({ y: this.pitchToY(f.pitch), t: pnow });
        while (trail.length > 24 || (trail.length && pnow - trail[0]!.t > 220)) trail.shift();
      } else if (trail.length) {
        trail.shift();
      }
    }
  }

  private drawStage(pulse: number): void {
    const { g, W, H, video } = this;
    if (this.bg) g.drawImage(this.bg, 0, 0);

    if (video.readyState >= 2) {
      g.save();
      g.globalAlpha = 0.085;
      const ar = video.videoWidth / (video.videoHeight || 1);
      const drawW = W;
      const drawH = W / ar;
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

    const leftRim = g.createLinearGradient(0, 0, W * 0.28, 0);
    leftRim.addColorStop(0, `rgba(36, 224, 255, ${0.06 + pulse * 0.07})`);
    leftRim.addColorStop(1, 'rgba(36, 224, 255, 0)');
    g.fillStyle = leftRim;
    g.fillRect(0, 0, W * 0.28, H);

    const rightRim = g.createLinearGradient(W, 0, W * 0.72, 0);
    rightRim.addColorStop(0, `rgba(255, 46, 85, ${0.06 + pulse * 0.07})`);
    rightRim.addColorStop(1, 'rgba(255, 46, 85, 0)');
    g.fillStyle = rightRim;
    g.fillRect(W * 0.72, 0, W * 0.28, H);

    g.fillStyle = 'rgba(220, 232, 248, 0.28)';
    for (const d of this.dust) {
      d.y -= d.v / 60;
      if (d.y < 0) {
        d.y = 1;
        d.x = Math.random();
      }
      g.fillRect(d.x * W, d.y * H, d.r, d.r);
    }

    const audioBars = this.run?.audioViz?.getBars?.() ?? [];
    const vizStyle = this.run?.audioViz?.style;
    if (audioBars.length) {
      const count = audioBars.length;
      const eqW = W * 0.94;
      const startX = (W - eqW) / 2;
      const stepX = eqW / count;
      const barW = Math.max(2, stepX * 0.66);
      const maxH = H * (vizStyle?.heightFrac ?? 0.17);
      const grad = g.createLinearGradient(startX, 0, startX + eqW, 0);
      grad.addColorStop(0, vizStyle?.colorLow || '#24e0ff');
      grad.addColorStop(0.56, vizStyle?.colorMid || '#f5c84c');
      grad.addColorStop(1, vizStyle?.colorHigh || '#ff2e55');
      g.globalAlpha = vizStyle?.alpha ?? 0.42;
      g.fillStyle = grad;
      for (let i = 0; i < count; i++) {
        const val = clamp(audioBars[i]?.value?.[0] ?? 0, 0, 1);
        const bh = Math.max(2, val * maxH);
        const bx = startX + i * stepX + (stepX - barW) / 2;
        g.fillRect(bx, H - bh, barW, bh);
      }
    }

    g.restore();
  }

  private drawWingsAndStaff(
    now: number,
    spb: number,
    off: number,
    pulse: number,
    fingers: Partial<Record<HandSide, Pick<FingersState[HandSide], 'active'>>>,
  ): void {
    const { g, staffTop, staffBot, staffH, leftOuterX, leftHitX, rightHitX, rightOuterX, wingW } = this;
    const padY = 14;

    for (const hand of ['left', 'right'] as const) {
      const x0 = hand === 'left' ? leftOuterX : rightHitX;
      const st = HAND_STYLE[hand];
      const bgGrad = g.createLinearGradient(
        hand === 'left' ? leftOuterX : rightOuterX,
        0,
        hand === 'left' ? leftHitX : rightHitX,
        0,
      );
      bgGrad.addColorStop(0, 'rgba(10, 12, 18, 0.56)');
      bgGrad.addColorStop(0.86, 'rgba(13, 16, 24, 0.84)');
      bgGrad.addColorStop(1, `${st.soft}0.14)`);

      this.chamfer(x0, staffTop - padY, wingW, staffH + padY * 2, 10);
      g.fillStyle = bgGrad;
      g.fill();
      g.strokeStyle = 'rgba(255, 255, 255, 0.11)';
      g.lineWidth = 1;
      g.stroke();

      for (let i = 0; i < STAFF_PITCHES.length; i++) {
        const y = this.pitchToY(STAFF_PITCHES[i]!);
        const isMid = i === 2;
        g.strokeStyle = isMid ? `${st.soft}0.28)` : 'rgba(255,255,255,0.08)';
        g.lineWidth = isMid ? 1.5 : 1;
        g.beginPath();
        g.moveTo(x0 + 10, y);
        g.lineTo(x0 + wingW - 10, y);
        g.stroke();
      }

      g.font = `600 10px ${MONO}`;
      g.fillStyle = `${st.soft}0.68)`;
      g.textAlign = hand === 'left' ? 'left' : 'right';
      g.textBaseline = 'middle';
      const lx = hand === 'left' ? leftOuterX + 12 : rightOuterX - 12;
      g.fillText('HI', lx, this.pitchToY(0.86));
      g.fillText('MID', lx, this.pitchToY(0.50));
      g.fillText('LO', lx, this.pitchToY(0.14));

      g.save();
      this.chamfer(x0, staffTop - padY, wingW, staffH + padY * 2, 10);
      g.clip();
      const firstBeat = Math.floor((now - off) / spb);
      for (let k = firstBeat; ; k++) {
        const dt = off + k * spb - now;
        if (dt > this.windowSec + 0.1) break;
        if (dt < -0.05) continue;
        const bx = this.timeToX(hand, dt);
        const isBar = k % 4 === 0;
        g.strokeStyle = isBar ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.05)';
        g.lineWidth = isBar ? 1.5 : 1;
        g.beginPath();
        g.moveTo(bx, staffTop - padY);
        g.lineTo(bx, staffBot + padY);
        g.stroke();
      }
      g.restore();

      const hx = hand === 'left' ? leftHitX : rightHitX;
      const isTracked = Boolean(fingers?.[hand]?.active);
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = `${st.soft}${isTracked ? `${0.20 + pulse * 0.18})` : '0.09)'}`;
      g.lineWidth = isTracked ? 10 + pulse * 5 : 5;
      g.beginPath();
      g.moveTo(hx, staffTop - padY);
      g.lineTo(hx, staffBot + padY);
      g.stroke();

      g.strokeStyle = isTracked ? st.primary : `${st.soft}0.40)`;
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(hx, staffTop - padY);
      g.lineTo(hx, staffBot + padY);
      g.stroke();

      const fl = this.railFlash[hand];
      if (fl) {
        const age = (performance.now() - fl.born) / 1000;
        if (age < 0.24) {
          const rad = fl.big ? 62 : 38;
          const rg = g.createRadialGradient(hx, fl.y, 2, hx, fl.y, rad);
          rg.addColorStop(0, fl.color);
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          g.globalAlpha = (1 - age / 0.24) * 0.85;
          g.fillStyle = rg;
          g.beginPath();
          g.arc(hx, fl.y, rad, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.restore();

      g.font = `700 11px ${MONO}`;
      g.textAlign = hand === 'left' ? 'right' : 'left';
      g.textBaseline = 'bottom';
      g.fillStyle = st.primary;
      g.fillText(st.label, hand === 'left' ? leftHitX - 18 : rightHitX + 18, staffTop - padY - 6);
    }
    g.textBaseline = 'alphabetic';
  }

  private drawMelodyItems(now: number, pulse: number): void {
    const { g } = this;
    const items = this.run?.melodyItems ?? [];
    const maxFuture = this.windowSec + 0.15;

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
      const alpha = clamp(1 - dt / maxFuture, 0.08, 0.42);
      const grad = g.createLinearGradient(x1, y1, x2, y2);
      grad.addColorStop(0, `rgba(36, 224, 255, ${alpha})`);
      grad.addColorStop(0.5, `rgba(245, 200, 76, ${alpha * 1.1})`);
      grad.addColorStop(1, `rgba(255, 46, 85, ${alpha})`);

      g.strokeStyle = grad;
      g.lineWidth = 1.6;
      g.setLineDash([5, 5]);
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }
    g.setLineDash([]);
    g.restore();

    for (const hand of ['left', 'right'] as const) {
      g.save();
      const clipX = hand === 'left' ? this.leftOuterX : this.rightHitX - 28;
      g.beginPath();
      g.rect(clipX, this.staffTop - 28, this.wingW + 28, this.staffH + 56);
      g.clip();

      for (const item of items) {
        if (item.hand !== hand) continue;
        if (item.kind === 'ribbon') {
          if (item.t - now <= maxFuture && item.endT - now >= -0.18) {
            this.drawRibbon(item, now, pulse);
          }
        } else if (item.state !== 'hit') {
          const dt = item.t - now;
          if (dt <= maxFuture && dt >= -0.22) this.drawOrb(item, dt, pulse);
        }
      }
      g.restore();
    }
  }

  private drawRibbon(item: MelodyRibbonItem, now: number, pulse: number): void {
    const { g } = this;
    const st = HAND_STYLE[item.hand];
    const tStart = Math.max(item.t, now);
    const tEnd = Math.min(item.endT, now + this.windowSec + 0.08);
    if (tEnd <= tStart + 0.005) return;

    const steps = Math.max(8, Math.ceil((tEnd - tStart) / 0.025));
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const t = tStart + ((tEnd - tStart) * i) / steps;
      pts.push({
        x: this.timeToX(item.hand, t - now),
        y: this.pitchToY(sampleRibbonPitch(item.points, t)),
      });
    }

    const tracePath = (): void => {
      g.beginPath();
      g.moveTo(pts[0]!.x, pts[0]!.y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
    };

    const isHot = item.tracking;
    const isActiveMissed = item.state === 'active' && !item.tracking;

    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.globalCompositeOperation = 'lighter';

    tracePath();
    g.strokeStyle = isHot
      ? `rgba(245, 200, 76, ${0.38 + pulse * 0.14})`
      : isActiveMissed
        ? 'rgba(255, 46, 85, 0.22)'
        : `${st.soft}0.24)`;
    g.lineWidth = isHot ? 32 : 24;
    g.stroke();

    tracePath();
    g.strokeStyle = isHot ? '#f5c84c' : isActiveMissed ? '#ff4d6d' : st.primary;
    g.globalAlpha = isActiveMissed ? 0.52 : 0.94;
    g.lineWidth = isHot ? 16 : 12;
    g.stroke();

    tracePath();
    g.strokeStyle = '#ffffff';
    g.globalAlpha = isHot ? 1 : 0.85;
    g.lineWidth = isHot ? 5 : 3.5;
    g.stroke();
    g.restore();

    if (isHot && Math.random() < 0.6) {
      const hx = item.hand === 'left' ? this.leftHitX : this.rightHitX;
      const hy = this.pitchToY(sampleRibbonPitch(item.points, clamp(now, item.t, item.endT)));
      this.burst(hx, hy, Math.random() < 0.5 ? '#f5c84c' : st.primary, 2, 210);
    }

    const startPt = pts[0]!;
    const endPt = pts[pts.length - 1]!;
    for (const [pt, isHead] of [[startPt, item.t >= now - 0.02], [endPt, false]] as const) {
      const r = isHead ? 11 : 8;
      g.save();
      g.translate(pt.x, pt.y);
      g.rotate(Math.PI / 4);
      g.fillStyle = isHot ? '#f5c84c' : st.primary;
      g.fillRect(-r / 1.4, -r / 1.4, r * 1.4, r * 1.4);
      g.fillStyle = '#ffffff';
      g.fillRect(-r * 0.35, -r * 0.35, r * 0.7, r * 0.7);
      g.restore();
    }

    for (const tk of item.ticks) {
      if (tk.t < tStart + 0.04 || tk.t > tEnd - 0.04) continue;
      const px = this.timeToX(item.hand, tk.t - now);
      const py = this.pitchToY(tk.pitch);
      g.fillStyle = 'rgba(255, 255, 255, 0.78)';
      g.fillRect(px - 2, py - 2, 4, 4);
    }
  }

  private drawOrb(item: MelodyOrbItem, dt: number, pulse: number): void {
    const { g } = this;
    const st = HAND_STYLE[item.hand];
    const x = this.timeToX(item.hand, dt);
    const y = this.pitchToY(item.pitch);
    const missed = item.state === 'miss';
    const fadeIn = clamp((this.windowSec - dt) / 0.32, 0, 1);
    const r = 20 + (dt < 0.25 && dt > -0.1 ? (1 - Math.abs(dt) / 0.25) * 4 : 0) + pulse * 1.4;

    g.save();
    g.globalAlpha = missed ? 0.25 : fadeIn;

    if (!missed && dt > 0 && dt < 0.55) {
      const hx = item.hand === 'left' ? this.leftHitX : this.rightHitX;
      g.strokeStyle = `${st.soft}${(1 - dt / 0.55) * 0.38})`;
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(hx, y);
      g.stroke();
    }

    const spr = this.sprites[`orb-${item.hand}`];
    if (spr && !missed) {
      g.drawImage(spr, x - r * 1.35, y - r * 1.35, r * 2.7, r * 2.7);
    } else {
      g.save();
      g.translate(x, y);
      g.rotate(Math.PI / 4);
      g.fillStyle = missed ? '#4e1a26' : st.primary;
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2.4;
      const s = r * 1.1;
      g.fillRect(-s / 2, -s / 2, s, s);
      g.strokeRect(-s / 2, -s / 2, s, s);
      g.restore();
    }

    g.restore();
  }

  private drawFingerCursors(
    fingers: Partial<Record<HandSide, Pick<FingersState[HandSide], 'active' | 'pitch'>>>,
    pulse: number,
  ): void {
    const { g } = this;
    const pnow = performance.now();
    const tolPx = MELODY_TOL.perfect * this.staffH;

    for (const hand of ['left', 'right'] as const) {
      const f = fingers?.[hand];
      const st = HAND_STYLE[hand];
      const hx = hand === 'left' ? this.leftHitX : this.rightHitX;
      const dir = hand === 'left' ? 1 : -1;
      const y = this.pitchToY(f?.pitch ?? 0.5);
      const active = Boolean(f?.active);

      const trail = this.trails[hand];
      if (trail.length > 1) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        for (let i = 1; i < trail.length; i++) {
          const a = i / trail.length;
          const ageFrac = clamp(1 - (pnow - trail[i]!.t) / 220, 0, 1);
          const xPrev = hx - dir * ((1 - (i - 1) / trail.length) * 34);
          const xCur = hx - dir * ((1 - a) * 34);
          g.strokeStyle = `${st.soft}${a * ageFrac * 0.58})`;
          g.lineWidth = Math.max(2, a * 10);
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(xPrev, trail[i - 1]!.y);
          g.lineTo(xCur, trail[i]!.y);
          g.stroke();
        }
        g.restore();
      }

      g.save();
      g.fillStyle = `${st.soft}${active ? '0.13)' : '0.05)'}`;
      g.strokeStyle = `${st.soft}${active ? '0.50)' : '0.20)'}`;
      g.lineWidth = 1.2;
      g.fillRect(hx - 10, y - tolPx, 20, tolPx * 2);
      g.strokeRect(hx - 10, y - tolPx, 20, tolPx * 2);

      if (active) {
        const spr = this.sprites[`cursor-${hand}`];
        const sz = 48 + pulse * 4;
        if (spr) {
          g.drawImage(spr, hx - sz / 2, y - sz / 2, sz, sz);
        } else {
          g.fillStyle = '#ffffff';
          g.strokeStyle = st.primary;
          g.lineWidth = 2.5;
          g.beginPath();
          g.moveTo(hx + dir * 18, y);
          g.lineTo(hx - dir * 10, y - 12);
          g.lineTo(hx - dir * 4, y);
          g.lineTo(hx - dir * 10, y + 12);
          g.closePath();
          g.fill();
          g.stroke();
        }
      } else {
        g.setLineDash([4, 4]);
        g.strokeStyle = `${st.soft}0.55)`;
        g.lineWidth = 1.8;
        g.strokeRect(hx - 14, y - 14, 28, 28);
        g.setLineDash([]);
        g.font = `700 10px ${MONO}`;
        g.fillStyle = `${st.soft}0.85)`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(hand === 'left' ? 'L' : 'R', hx, y);
      }
      g.restore();
    }
    g.textBaseline = 'alphabetic';
  }

  private drawFx(): void {
    const { g } = this;
    const pnow = performance.now();
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const r of this.rings) {
      const a = (pnow - r.born) / 380;
      const rad = r.r0 + (r.r1 - r.r0) * a;
      g.strokeStyle = r.color;
      g.globalAlpha = 1 - a;
      g.lineWidth = 4 * (1 - a) + 1;
      g.save();
      g.translate(r.x, r.y);
      g.rotate(Math.PI / 4);
      g.strokeRect(-rad * 0.7, -rad * 0.7, rad * 1.4, rad * 1.4);
      g.restore();
    }
    for (const p of this.particles) {
      g.globalAlpha = clamp(p.life / p.max, 0, 1);
      g.fillStyle = p.color;
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    g.restore();
  }

  private drawCenterBridge(now: number, mult: number, pulse: number): void {
    const run = this.run;
    if (!run) return;
    const { g, W, H, staffTop, staffBot } = this;
    const cx = W / 2;
    const cy = staffTop + (staffBot - staffTop) * 0.46;
    const pnow = performance.now();

    const R = Math.min(44, W * 0.035);
    const mcol = MULT_COLOR[mult - 1] ?? MULT_COLOR[0]!;
    g.save();
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.fillStyle = 'rgba(10, 12, 18, 0.90)';
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    g.stroke();

    const fill = mult === 4 ? 1 : (run.combo % 10) / 10;
    g.beginPath();
    g.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + fill * Math.PI * 2);
    g.strokeStyle = mcol;
    g.stroke();

    g.fillStyle = mcol;
    g.font = `800 ${Math.round(R * 0.85)}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(`x${mult}`, cx, cy + 1);

    if (run.combo > 1) {
      const pop = run.combo !== this.lastCombo ? 1.18 : 1;
      this.lastCombo = run.combo;
      g.fillStyle = '#f4f6fa';
      g.font = `800 ${Math.round(R * 0.78 * pop)}px ${MONO}`;
      g.fillText(String(run.combo), cx, cy + R + 30);
      g.font = `700 11px ${MONO}`;
      g.fillStyle = '#8b93a6';
      g.fillText('COMBO', cx, cy + R + 50);
    }

    if (this.judge) {
      const age = (pnow - this.judge.born) / 1000;
      if (age < 0.52) {
        const spr = this.sprites[this.judge.key];
        const scale = 1 + 0.22 * Math.exp(-age * 18);
        const jy = staffTop + 34 - age * 14;
        g.globalAlpha = clamp((0.52 - age) / 0.18, 0, 1);
        if (spr) {
          const jw = Math.min(168, W * 0.13) * scale;
          const jh = jw * (140 / 512);
          g.drawImage(spr, cx - jw / 2, jy - jh / 2, jw, jh);
        } else {
          const rs = RATING_STYLE[this.judge.key];
          g.font = `800 ${Math.round(26 * scale)}px ${FONT}`;
          g.fillStyle = rs.color;
          g.fillText(rs.text, cx, jy);
        }
        g.globalAlpha = 1;
      }
    }

    if (this.milestone) {
      const age = (pnow - this.milestone.born) / 1000;
      if (age < 1.1) {
        g.globalAlpha = clamp((1.1 - age) / 0.35, 0, 1);
        g.font = `800 ${Math.round(H * 0.065)}px ${FONT}`;
        g.lineWidth = 6;
        g.strokeStyle = '#07090d';
        g.strokeText(this.milestone.text, cx, staffTop + 90);
        g.fillStyle = '#f5c84c';
        g.fillText(this.milestone.text, cx, staffTop + 90);
        g.globalAlpha = 1;
      }
    }

    if (now < 0.6 && now > -3) {
      const n = Math.ceil(-now);
      const txt = n > 0 ? String(n) : 'GO';
      const fr = now < 0 ? -now - Math.floor(-now) : now / 0.6;
      g.globalAlpha = n > 0 ? 1 : clamp(1 - fr, 0, 1);
      g.font = `800 ${Math.round(H * (0.14 + (n > 0 ? fr * 0.05 : 0.03)))}px ${FONT}`;
      g.lineWidth = 10;
      g.strokeStyle = '#07090d';
      g.strokeText(txt, cx, H * 0.56);
      g.fillStyle = n > 0 ? '#f4f6fa' : '#f5c84c';
      g.fillText(txt, cx, H * 0.56);
      g.globalAlpha = 1;
      if (now < 0) {
        g.font = `600 12px ${MONO}`;
        g.fillStyle = '#8b93a6';
        g.fillText('SUBE Y BAJA TUS 2 DEDOS ÍNDICES  //  ESC SALIR', cx, H * 0.70);
      }
    }

    const danger = Math.max(this.redFlash, run.health < 30 ? 0.30 + pulse * 0.20 : 0);
    if (danger > 0) {
      const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.9);
      v.addColorStop(0, 'rgba(255,30,60,0)');
      v.addColorStop(1, `rgba(255,30,60,${danger * 0.45})`);
      g.fillStyle = v;
      g.fillRect(0, 0, W, H);
    }

    g.restore();
    g.textBaseline = 'alphabetic';
  }

  private drawCameraPip(
    fingers: Partial<Record<HandSide, MelodyCursorFinger>>,
    stats: CameraStats | null | undefined,
  ): void {
    const { g, W, video } = this;
    const w = Math.min(W * 0.165, 212);
    const ar = video.videoWidth ? video.videoHeight / video.videoWidth : 9 / 16;
    const h = Math.min(112, w * ar);
    const x = (W - w) / 2;
    const y = 12;

    g.save();
    this.chamfer(x - 3, y - 3, w + 6, h + 6, 8);
    g.fillStyle = 'rgba(12, 14, 20, 0.92)';
    g.fill();
    g.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    g.lineWidth = 1.2;
    g.stroke();

    this.chamfer(x, y, w, h, 6);
    g.clip();

    if (video.readyState >= 2) {
      g.save();
      g.globalAlpha = 0.88;
      if (this.mirror) {
        g.translate(x + w, y);
        g.scale(-1, 1);
        g.drawImage(video, 0, 0, w, h);
      } else {
        g.drawImage(video, x, y, w, h);
      }
      g.restore();
    } else {
      g.fillStyle = '#0d1017';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#8b93a6';
      g.font = `600 11px ${MONO}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('TECLADO: W/S · ARRIBA/ABAJO', x + w / 2, y + h / 2);
    }

    for (const hand of ['left', 'right'] as const) {
      const f = fingers?.[hand];
      const st = HAND_STYLE[hand];
      if (!f?.active) continue;
      if (f.lm) {
        g.strokeStyle = `${st.soft}0.45)`;
        g.lineWidth = 1.2;
        g.beginPath();
        for (const [a, b] of BONES) {
          g.moveTo(x + this.mapX(f.lm[a]!.x) * w, y + f.lm[a]!.y * h);
          g.lineTo(x + this.mapX(f.lm[b]!.x) * w, y + f.lm[b]!.y * h);
        }
        g.stroke();
      }
      if (f.tip) {
        const tx = x + f.tip.x * w;
        const ty = y + f.tip.y * h;
        g.strokeStyle = st.primary;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(tx, ty, 6.5, 0, Math.PI * 2);
        g.stroke();
        g.fillStyle = '#ffffff';
        g.fillRect(tx - 2, ty - 2, 4, 4);
      }
    }

    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x + w / 2, y);
    g.lineTo(x + w / 2, y + h);
    g.stroke();
    g.restore();

    if (stats?.delegate) {
      g.font = `600 10px ${MONO}`;
      g.textAlign = 'center';
      g.textBaseline = 'top';
      g.fillStyle = stats.fps < 20 ? '#ff4d6d' : '#2ee6a8';
      const camTag = stats.source === 'phone' ? 'USB' : 'CAM';
      const camStr = stats.cameraFps == null ? '' : ` · ${camTag} ${Math.round(stats.cameraFps)} FPS`;
      g.fillText(`TRACK ${stats.fps} FPS · ${stats.delegate}${camStr}`, W / 2, y + h + 6);
      g.textBaseline = 'alphabetic';
    }
  }

  private drawHud(now: number, pulse: number): void {
    const run = this.run;
    if (!run) return;
    const { g, W } = this;
    g.textBaseline = 'alphabetic';

    this.chamfer(20, 14, 300, 88, 10);
    g.fillStyle = 'rgba(12, 14, 20, 0.86)';
    g.fill();
    g.strokeStyle = 'rgba(36, 224, 255, 0.35)';
    g.lineWidth = 1.2;
    g.stroke();
    g.fillStyle = '#24e0ff';
    g.fillRect(20, 24, 3, 68);

    g.fillStyle = '#8b93a6';
    g.font = `600 11px ${MONO}`;
    g.textAlign = 'left';
    g.fillText(`${String(run.song.title || run.song.id).toUpperCase()}  //  ${DIFF_NAME[run.diff] || run.diff.toUpperCase()}`, 34, 36);

    g.fillStyle = '#f4f6fa';
    g.font = `800 42px ${MONO}`;
    g.fillText(String(Math.round(run.score)).padStart(7, '0'), 34, 84);

    const boxW = 290;
    const boxX = W - boxW - 20;
    this.chamfer(boxX, 14, boxW, 88, 10);
    g.fillStyle = 'rgba(12, 14, 20, 0.86)';
    g.fill();
    g.strokeStyle = 'rgba(255, 46, 85, 0.35)';
    g.lineWidth = 1.2;
    g.stroke();
    g.fillStyle = '#ff2e55';
    g.fillRect(boxX + boxW - 3, 24, 3, 68);

    g.fillStyle = '#e3e8f2';
    g.font = `600 11px ${MONO}`;
    g.textAlign = 'left';
    g.fillText('INTEGRIDAD', boxX + 16, 36);
    g.textAlign = 'right';
    g.fillStyle = '#8b93a6';
    g.fillText('ESC SALIR', boxX + boxW - 16, 36);

    const segs = 20;
    const barX = boxX + 16;
    const barY = 45;
    const barW = boxW - 32;
    const barH = 18;
    const segW = barW / segs;
    const lit = Math.ceil(clamp(run.health, 0, 100) / 100 * segs);
    for (let i = 0; i < segs; i++) {
      const col = i < 5 ? '#ff2e55' : i < 11 ? '#f5c84c' : '#2ee6a8';
      g.fillStyle = i < lit ? col : 'rgba(255,255,255,0.08)';
      if (i < lit && run.health < 30 && pulse > 0.4) g.fillStyle = '#ff6b81';
      g.fillRect(barX + i * segW + 1, barY, segW - 2.5, barH);
    }

    const prog = clamp(now / run.end, 0, 1);
    g.fillStyle = 'rgba(255, 255, 255, 0.10)';
    g.fillRect(barX, 75, barW, 6);
    const pGrad = g.createLinearGradient(barX, 0, barX + barW, 0);
    pGrad.addColorStop(0, '#24e0ff');
    pGrad.addColorStop(1, '#ff2e55');
    g.fillStyle = pGrad;
    g.fillRect(barX, 75, Math.max(4, barW * prog), 6);

    if (run.noAudio) {
      g.textAlign = 'center';
      g.font = `600 11px ${MONO}`;
      g.fillStyle = '#f5c84c';
      g.fillText(`SIN AUDIO: agrega ${run.song.audio ?? 'audio'} en songs/${run.song.id}/ (metrónomo activo)`, W / 2, 134);
    }
  }
}