import type { FingersState, HandSide } from './fingers.ts';
import type { CameraConfig, CameraStats, Hands } from './hands.ts';
import {
  buildMelodyChart,
  evaluateMelodyFrame,
  MELODY_POINTS,
  type JudgementRating,
  type MelodyItem,
  type PerfectZone,
} from './melody.ts';
import type { MelodyCursorFinger, MelodyRunState, StageApi } from './stage-api.ts';
import { audioEngine } from './audio.ts';
import { getLrcText, loadLevel, type Difficulty, type LrcData, type SongEntry } from './level.ts';
import { createHeadlessAnalyzer } from './visualizer.ts';
import { GAMEPLAY_STYLE, gameplayViz, palette, VIZ_AUDIO_GAIN } from '../theme/vis.ts';

export type { Difficulty, LrcData, SongEntry };

export type CameraStatusState = 'loading' | 'ready' | 'error';

export interface CameraStatus {
  state: CameraStatusState;
  message: string;
  stats: CameraStats | null;
}

export interface WebcamOption {
  deviceId: string;
  label: string;
}

export interface StartGameOptions {
  songId: string;
  speed?: number;
  latency?: number;
  sens?: number;
}

export interface GameResult {
  songId: string;
  diff: Difficulty;
  mode: 'melody';
  score: number;
  maxCombo: number;
  counts: Record<JudgementRating, number>;
  accuracy: number;
  rank: 'S' | 'A' | 'B' | 'C' | 'D' | 'F';
  failed: boolean;
  quit: boolean;
}

interface ActiveRun extends MelodyRunState {
  difficulty: Difficulty;
  melodyItems: MelodyItem[];
  perfectZones: PerfectZone[];
  lyrics: LrcData | null;
  startAt: number;
  latency: number;
  maxCombo: number;
  counts: Record<JudgementRating, number>;
  kbKeys: Set<string>;
  kbFingers: Record<HandSide, { active: boolean; pitch: number }>;
  lastNow: number;
  resolve: (result: GameResult) => void;
}

const getJSON = async <T>(url: string): Promise<T> => {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
};

const COUNTDOWN_SECONDS = 3;
const MELODY_PRESET_KEYS: Record<string, readonly [HandSide, number]> = {
  Digit1: ['left', 0.14], Digit2: ['left', 0.32], Digit3: ['left', 0.50], Digit4: ['left', 0.68], Digit5: ['left', 0.86],
  Digit6: ['right', 0.14], Digit7: ['right', 0.32], Digit8: ['right', 0.50], Digit9: ['right', 0.68], Digit0: ['right', 0.86],
};

let stage: StageApi | null = null;
let video: HTMLVideoElement | null = null;
let loopStarted = false;

let hands: Hands | null = null;
let handsModPromise: Promise<typeof import('./hands.ts')> | null = null;
let sensitivity = 1.2;
let cameraMirror = true;
let configSeq = 0;
let camStatus: CameraStatus = { state: 'loading', message: 'Cargando cámara y modelo de manos…', stats: null };
const statusCbs = new Set<(status: CameraStatus) => void>();

let countdownValue: number | null = null;
let triggerCountdownFn: (() => void) | null = null;
let cancelCountdownFn: (() => void) | null = null;
const countdownCbs = new Set<(value: number | null) => void>();

let run: ActiveRun | null = null;
let actx: AudioContext | null = null;
let starting = false;

const POSE_TAU = 0.045;
const smoothPitch: Record<HandSide, { pitch: number; wasActive: boolean }> = {
  left: { pitch: 0.5, wasActive: false },
  right: { pitch: 0.5, wasActive: false },
};

function smoothed<T extends { active: boolean; pitch: number }>(side: HandSide, f: T, dt: number): T {
  const s = smoothPitch[side];
  if (!s.wasActive) s.pitch = f.pitch;          // snap on first detection
  else s.pitch += (f.pitch - s.pitch) * (1 - Math.exp(-dt / POSE_TAU));
  s.wasActive = true;
  return { ...f, pitch: s.pitch };
}

function ensureCameraVideo(): HTMLVideoElement {
  if (video) return video;
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  el.autoplay = true;
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: '1px',
    height: '1px',
    opacity: '0',
    pointerEvents: 'none',
    zIndex: '-1',
  });
  document.body.appendChild(el);
  video = el;
  return el;
}

// videoEl is accepted for backwards compatibility but no longer used.
export function initGameEngine(stageApi: StageApi, _videoEl?: HTMLVideoElement): void {
  stage = stageApi;
  if (!loopStarted) {
    loopStarted = true;
    requestAnimationFrame(frame);
  }
}

const setCountdown = (value: number | null): void => {
  countdownValue = value;
  countdownCbs.forEach((cb) => cb(countdownValue));
};

export function getCountdown(): number | null {
  return countdownValue;
}

export function onCountdown(cb: (value: number | null) => void): () => void {
  countdownCbs.add(cb);
  cb(countdownValue);
  return () => countdownCbs.delete(cb);
}

export function beginGameCountdown(): void {
  triggerCountdownFn?.();
}

function runCountdown(seconds: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let remaining = seconds;
    let finished = false;
    let started = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      triggerCountdownFn = null;
      cancelCountdownFn = null;
      setCountdown(null);
    };

    cancelCountdownFn = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      cleanup();
      resolve(false);
    };

    const step = () => {
      if (finished) return;
      remaining -= 1;
      if (remaining > 0) {
        setCountdown(remaining);
        timer = setTimeout(step, 1000);
      } else {
        finished = true;
        cleanup();
        resolve(true);
      }
    };

    triggerCountdownFn = () => {
      if (finished || started) return;
      started = true;
      triggerCountdownFn = null;
      setCountdown(remaining);
      timer = setTimeout(step, 1000);
    };
  });
}

const setStatus = (state: CameraStatusState, message: string, stats: CameraStats | null = hands?.getStats() ?? null): void => {
  camStatus = { state, message, stats };
  statusCbs.forEach((cb) => cb(camStatus));
};

export function onCameraStatus(cb: (status: CameraStatus) => void): () => void {
  statusCbs.add(cb);
  cb(camStatus);
  return () => statusCbs.delete(cb);
}

function formatReadyMessage(stats: CameraStats | null): string {
  if (!stats) return 'Cámara lista · 2 dedos';
  const fps = Math.round(stats.cameraFps || stats.requestedFps || 0);
  const fpsTag = fps > 0 ? ` · ${fps} FPS` : '';
  return `${stats.deviceLabel || 'Webcam lista'}${fpsTag} · 2 dedos`;
}

async function ensureHandsInstance(): Promise<Hands | null> {
  if (hands) return hands;
  const videoEl = ensureCameraVideo();
  if (!handsModPromise) handsModPromise = import('./hands.ts');
  const { Hands: HandsCtor } = await handsModPromise;
  if (!hands) {
    hands = new HandsCtor(videoEl, {
      onStreamStatus: (st) => {
        const statusObj = st as { state?: string; message?: string } | null;
        if (statusObj?.state === 'disconnected') {
          setStatus('error', `${statusObj.message ?? 'Cámara desconectada.'} Cambia de cámara en Ajustes.`);
        }
      },
    });
    hands.speed = sensitivity;
    hands.setFingerRange(sensitivity / 1.2);
    hands.setMirror(cameraMirror);
  }
  return hands;
}

export async function configureCamera(cameraConfig: Partial<CameraConfig> = {}) {
  const seq = ++configSeq;
  cameraMirror = cameraConfig.mirror !== false;
  hands?.setMirror(cameraMirror);

  setStatus('loading', 'Iniciando cámara y modelo de manos…', null);
  console.info('[camera] configureCamera', cameraConfig);

  try {
    const instance = await ensureHandsInstance();
    if (!instance) throw new Error('No se pudo crear la instancia de Hands');
    if (seq !== configSeq) return { cancelled: true };
    const res = await instance.configureCamera(cameraConfig);
    if (seq !== configSeq || res?.cancelled) return { cancelled: true };

    const stats = instance.getStats();
    setStatus('ready', formatReadyMessage(stats), stats);
    setTimeout(() => {
      if (seq === configSeq && hands?.ready) {
        const fresh = hands.getStats();
        setStatus('ready', formatReadyMessage(fresh), fresh);
      }
    }, 1500);
    return { ok: true, stats, stream: instance.getStream() };
  } catch (err) {
    if (seq !== configSeq) return { cancelled: true };
    const e = err as Error;

    console.error('[camera] configureCamera failed:', err);
    setStatus('error', `No camera: (${e.name ? `${e.name}: ` : ''}${e.message})`, null);
    return { ok: false, error: e.message };
  }
}

export function setCameraMirror(mirror: boolean): void {
  cameraMirror = Boolean(mirror);
  hands?.setMirror(cameraMirror);
}

export async function listWebcams(): Promise<WebcamOption[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();

  return devices
    .filter((d) => d.kind === 'videoinput')
    .map((d, idx) => ({ deviceId: d.deviceId, label: d.label || `Cámara ${idx + 1}` }));
}

export function getCameraStream(): MediaStream | null {
  return hands?.getStream() ?? null;
}

export function getCameraStats(): CameraStats | null {
  return hands?.getStats() ?? null;
}

export async function listSongs(): Promise<SongEntry[]> {
  const ids = await getJSON<unknown>('songs/index.json');
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
    throw new Error('songs/index.json must be an array of folder names');
  }

  const results = await Promise.allSettled((ids as string[]).map((id) => loadLevel(id)));
  const out: SongEntry[] = [];

  results.forEach((result) => {
    if (result.status === 'fulfilled') out.push(result.value.song);
    else console.warn('Nivel incompatible:', result.reason instanceof Error ? result.reason.message : result.reason);
  });
  return out;
}

export async function startGame(opts: StartGameOptions): Promise<GameResult> {
  if (run || starting) throw new Error('Ya hay una partida en curso');
  starting = true;

  try {
    return await launch(opts);
  } finally {
    starting = false;
  }
}

async function launch({ songId, speed = 1, latency = 60, sens = 1.2 }: StartGameOptions): Promise<GameResult> {
  sensitivity = sens;
  if (hands) {
    hands.speed = sens;
    hands.setFingerRange(sens / 1.2);
  }

  const [{ song, chart }, lyrics] = await Promise.all([
    loadLevel(songId),
    getLrcText(songId).catch(() => null),
  ]);
  const built = buildMelodyChart({ bpm: song.bpm, offset: song.offset }, chart);
  const melodyItems = built.items;
  const chartEnd = (melodyItems.at(-1)?.endT ?? 0) + 2;

  actx = audioEngine.ensureContext();
  if (!actx) throw new Error('Audio no disponible');
  await actx.resume();

  const buffer = await audioEngine.loadBuffer(`songs/${songId}/${song.audio}`);

  const completedCountdown = await runCountdown(COUNTDOWN_SECONDS);
  if (!completedCountdown) {
    return {
      songId: song.id,
      diff: song.difficulty,
      mode: 'melody',
      score: 0,
      maxCombo: 0,
      counts: { perfect: 0, great: 0, good: 0, miss: 0 },
      accuracy: 0,
      rank: 'F',
      failed: false,
      quit: true,
    };
  }

  const startAt = actx.currentTime;

  let audioViz: ActiveRun['audioViz'] = null;
  const binding = audioEngine.getVisualizerSource();
  if (binding) {
    audioEngine.setVisualizerGain(VIZ_AUDIO_GAIN);
    const analyzer = createHeadlessAnalyzer(binding, { ...gameplayViz, inputGain: 1 });
    audioViz = {
      getBars: analyzer.getBars,
      destroy: analyzer.destroy,
      style: {
        colorLow: palette.low,
        colorMid: palette.mid,
        colorHigh: palette.high,
        alpha: GAMEPLAY_STYLE.alpha,
        heightFrac: GAMEPLAY_STYLE.heightFrac,
      },
    };
  }

  audioEngine.music.play({ buffer, startAt });

  return new Promise<GameResult>((resolve) => {
    const activeRun: ActiveRun = {
      mode: 'melody',
      song,
      diff: song.difficulty,
      difficulty: song.difficulty,
      melodyItems,
      perfectZones: built.perfectZones,
      lyrics,
      audioViz,
      startAt,
      noAudio: false,
      speed,
      latency: latency / 1000,
      end: Math.max(buffer.duration, chartEnd),
      score: 0,
      combo: 0,
      maxCombo: 0,
      health: 100,
      counts: { perfect: 0, great: 0, good: 0, miss: 0 },
      kbKeys: new Set(),
      kbFingers: {
        left: { active: false, pitch: 0.5 },
        right: { active: false, pitch: 0.5 },
      },
      lastNow: performance.now(),
      resolve,
    };
    run = activeRun;
    stage?.start(activeRun);
  });
}

const songTime = (): number => (actx && run ? actx.currentTime - run.startAt : 0);
export const getSongTime = (): number => songTime();
export const getRunLyrics = (): LrcData | null => run?.lyrics ?? null;
export const multiplier = (combo: number): number => Math.min(4, 1 + Math.floor(combo / 10));

function stopGame(quit: boolean): void {
  if (cancelCountdownFn && quit) {
    cancelCountdownFn();
    return;
  }

  if (!run) return;

  const current = run;
  try { (current.audioViz as { destroy?: () => void } | null)?.destroy?.(); } catch { }
  audioEngine.music.stop();

  const c = current.counts;
  const judged = c.perfect + c.great + c.good + c.miss || 1;
  const accuracy = (c.perfect * 100 + c.great * 70 + c.good * 40) / judged;
  const failed = current.health <= 0;
  const rank: GameResult['rank'] = failed
    ? 'F'
    : accuracy >= 95 ? 'S' : accuracy >= 85 ? 'A' : accuracy >= 70 ? 'B' : accuracy >= 50 ? 'C' : 'D';

  const result: GameResult = {
    songId: current.song.id,
    diff: current.difficulty,
    mode: 'melody',
    score: Math.round(current.score),
    maxCombo: current.maxCombo,
    counts: { ...c },
    accuracy,
    rank,
    failed,
    quit,
  };

  run = null;
  stage?.stop();
  current.resolve(result);
}

addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.code === 'Escape' && cancelCountdownFn) {
    e.stopImmediatePropagation();
    cancelCountdownFn();
    return;
  }

  if (!run) return;

  if (e.code === 'Escape') {
    e.stopImmediatePropagation();
    stopGame(true);
    return;
  }

  run.kbKeys.add(e.code);
  if (e.code === 'KeyW' || e.code === 'KeyS') run.kbFingers.left.active = true;
  if (e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'KeyI' || e.code === 'KeyK') {
    e.preventDefault();
    run.kbFingers.right.active = true;
  }

  const preset = MELODY_PRESET_KEYS[e.code];
  if (preset) {
    run.kbFingers[preset[0]].active = true;
    run.kbFingers[preset[0]].pitch = preset[1];
  }
});

addEventListener('keyup', (e: KeyboardEvent) => {
  run?.kbKeys.delete(e.code);
});

function getMelodyFingers(dt: number): Partial<Record<HandSide, MelodyCursorFinger>> {
  if (!run) return {};
  const rate = 1.65 * dt;
  const kb = run.kbFingers;
  const keys = run.kbKeys;

  if (keys.has('KeyW')) kb.left.pitch = Math.min(1, kb.left.pitch + rate);
  if (keys.has('KeyS')) kb.left.pitch = Math.max(0, kb.left.pitch - rate);
  if (keys.has('ArrowUp') || keys.has('KeyI')) kb.right.pitch = Math.min(1, kb.right.pitch + rate);
  if (keys.has('ArrowDown') || keys.has('KeyK')) kb.right.pitch = Math.max(0, kb.right.pitch - rate);

  const cam = hands?.fingers;
  if (!cam?.left?.active) smoothPitch.left.wasActive = false;
  if (!cam?.right?.active) smoothPitch.right.wasActive = false;

  return {
    left: cam?.left?.active ? smoothed('left', cam.left, dt) : kb.left,
    right: cam?.right?.active ? smoothed('right', cam.right, dt) : kb.right,
  };
}

function updateMelody(
  now: number,
  fingers: Partial<Record<HandSide, Pick<FingersState[HandSide], 'active' | 'pitch'>>>,
): void {
  if (!run) return;

  const events = evaluateMelodyFrame(run.melodyItems, now - run.latency, fingers);

  for (const ev of events) {
    if (ev.kind === 'hit' || ev.kind === 'tick') {
      run.combo++;
      run.maxCombo = Math.max(run.maxCombo, run.combo);
      run.counts[ev.rating]++;

      const pts = ev.isRibbon ? MELODY_POINTS.tick[ev.rating as keyof typeof MELODY_POINTS.tick] : MELODY_POINTS.orb[ev.rating as keyof typeof MELODY_POINTS.orb];

      run.score += pts * multiplier(run.combo);
      run.health = Math.min(100, run.health + (ev.isRibbon ? 1.0 : 2.5));

    } else {
      run.combo = 0;
      run.counts.miss++;
      run.health -= ev.isRibbon ? 2.5 : 6;
    }

    stage?.onEvent(ev);
  }
}

function frame(t: number): void {
  requestAnimationFrame(frame);
  hands?.tick(t);

  if (!run) return;

  const dt = Math.min(0.05, (t - run.lastNow) / 1000);
  run.lastNow = t;

  const now = songTime();

  const fingers = getMelodyFingers(dt);
  updateMelody(now, fingers);

  if (run.health <= 0 || now > run.end) {
    stopGame(false);
    return;
  }

  stage?.draw(now, dt, fingers);
}

export function getRunHud(): { score: number; combo: number; multiplier: number } {
  return run
    ? { score: run.score, combo: run.combo, multiplier: multiplier(run.combo) }
    : { score: 0, combo: 0, multiplier: 1 };
}