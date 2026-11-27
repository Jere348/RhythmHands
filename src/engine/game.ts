import type { FingersState, HandSide } from './fingers.ts';
import type { CameraConfig, CameraStats, Hands } from './hands.ts';
import {
  buildMelodyChart,
  convertClassicToMelody,
  evaluateMelodyFrame,
  MELODY_POINTS,
  type ClassicChartInput,
  type JudgementRating,
  type MelodyChartInput,
  type MelodyItem,
  type MelodySongMeta,
  type MelodyCursorFinger,
  type MelodyRunState,
  type MelodySongInfo
} from './melody.ts';
import type { StageApi } from './stage-api.ts';
import { isPhoneCameraSupported, probePhoneCamera } from './phone-stream.ts';
import { createHeadlessAnalyzer } from './visualizer.ts';
import { audioEngine } from './audio.ts';
import { GAMEPLAY_STYLE, gameplayViz, palette, VIZ_AUDIO_GAIN } from '../theme/vis.ts';

//?========================================================================================================================================
//? TYPES
//?========================================================================================================================================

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

export interface SongEntry extends MelodySongInfo {
  charts?: Record<string, string>;
  melodyCharts?: Record<string, string>;
}

export interface StartGameOptions {
  songId: string;
  diff: string;
  speed?: number;
  latency?: number;
  sens?: number;
}

export interface GameResult {
  songId: string;
  diff: string;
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
  melodyItems: MelodyItem[];
  startAt: number;
  spb: number;
  nextTick: number;
  latency: number;
  maxCombo: number;
  counts: Record<JudgementRating, number>;
  kbKeys: Set<string>;
  kbFingers: Record<HandSide, { active: boolean; pitch: number }>;
  lastNow: number;
  resolve: (result: GameResult) => void;
}

//?========================================================================================================================================
//? UTILS
//?========================================================================================================================================

const getJSON = async <T>(url: string): Promise<T> => {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
};

//?========================================================================================================================================
//? CONSTANTS
//?========================================================================================================================================

const LEAD = 3;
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

let run: ActiveRun | null = null;
let actx: AudioContext | null = null;
let starting = false;

export function initGameEngine(stageApi: StageApi, videoEl: HTMLVideoElement): void {
  stage = stageApi;
  video = videoEl;
  if (!loopStarted) {
    loopStarted = true;
    requestAnimationFrame(frame);
  }
}

const setStatus = (state: CameraStatusState, message: string, stats: CameraStats | null = hands?.getStats() ?? null): void => {
  camStatus = { state, message, stats };
  statusCbs.forEach((cb) => cb(camStatus));
};

//?========================================================================================================================================
//? CAMERA AND TRACKING
//?========================================================================================================================================

export function onCameraStatus(cb: (status: CameraStatus) => void): () => void {
  statusCbs.add(cb);
  cb(camStatus);
  return () => statusCbs.delete(cb);
}

function formatReadyMessage(stats: CameraStats | null): string {
  if (!stats) return 'Cámara lista · 2 dedos';
  const fps = Math.round(stats.cameraFps || stats.requestedFps || 0);
  const fpsTag = fps > 0 ? ` · ${fps} FPS` : '';
  const tag = stats.source === 'phone' ? (stats.deviceLabel || 'Celular USB') : 'Webcam lista';
  return `${tag}${fpsTag} · 2 dedos`;
}

async function ensureHandsInstance(): Promise<Hands | null> {
  if (!video) return null;
  if (hands) return hands;
  if (!handsModPromise) handsModPromise = import('./hands.ts');
  const { Hands: HandsCtor } = await handsModPromise;
  if (!hands) {
    hands = new HandsCtor(video, {
      onStreamStatus: (st) => {
        const statusObj = st as { state?: string; message?: string } | null;
        if (statusObj?.state === 'disconnected') {
          setStatus('error', `${statusObj.message ?? 'Cámara desconectada'} Revisa el cable o cambia de cámara en Ajustes.`);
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

  const isPhone = cameraConfig.source === 'phone';
  setStatus('loading', isPhone ? 'Conectando cámara del celular por USB…' : 'Iniciando cámara y modelo de manos…', null);

  try {
    const instance = await ensureHandsInstance();
    if (seq !== configSeq || !instance) return { cancelled: true };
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

    console.error(`${e.name || 'CameraError'}: ${e.message}`);
    const hint = isPhone ? e.message : `No camera: (${e.message})`;
    setStatus('error', hint, null);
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

export { isPhoneCameraSupported, probePhoneCamera };

export function getCameraStream(): MediaStream | null {
  return hands?.getStream() ?? null;
}

export function getCameraStats(): CameraStats | null {
  return hands?.getStats() ?? null;
}

//?========================================================================================================================================
//? LEVEL LIST
//?========================================================================================================================================

export async function listSongs(): Promise<SongEntry[]> {
  const ids = await getJSON<string[]>('songs/index.json');
  const out: SongEntry[] = [];

  for (const id of ids) {
    try {
      const meta = await getJSON<Omit<SongEntry, 'id'>>(`songs/${id}/song.json`);
      out.push({ id, ...meta });
    } catch (e) {
      console.warn('song.json inválido:', id, e);
    }
  }
  return out;
}

//?========================================================================================================================================
//? GAME LIFETIME
//?========================================================================================================================================

export async function startGame(opts: StartGameOptions): Promise<GameResult> {
  if (run || starting) throw new Error('Ya hay una partida en curso');
  starting = true;

  try {
    return await launch(opts);
  } finally {
    starting = false;
  }
}

async function launch({ songId, diff, speed = 1, latency = 60, sens = 1.2 }: StartGameOptions): Promise<GameResult> {
  sensitivity = sens;
  if (hands) {
    hands.speed = sens;
    hands.setFingerRange(sens / 1.2);
  }

  const songMeta = await getJSON<Omit<SongEntry, 'id'>>(`songs/${songId}/song.json`);
  const song: SongEntry = { id: songId, ...songMeta };
  const melodySong: MelodySongMeta = { bpm: song.bpm, offset: song.offset };

  actx = audioEngine.ensureContext();
  if (!actx) throw new Error('Audio no disponible');
  await actx.resume();

  const melodyFile = song.melodyCharts?.[diff];
  const built = melodyFile
    ? buildMelodyChart(melodySong, await getJSON<MelodyChartInput>(`songs/${songId}/${melodyFile}`))
    : convertClassicToMelody(
      melodySong,
      song.charts?.[diff] ? await getJSON<ClassicChartInput>(`songs/${songId}/${song.charts[diff]}`) : undefined,
    );

  const melodyItems = built.items;
  const chartEnd = (melodyItems.at(-1)?.endT ?? 0) + 2;

  let buffer: AudioBuffer | null = null;
  if (song.audio) {
    try {
      buffer = await audioEngine.loadBuffer(`songs/${songId}/${song.audio}`);
    } catch (e) {
      console.warn('Sin audio, se usa metrónomo:', e);
    }
  }

  const startAt = actx.currentTime + LEAD;
  let audioViz: ActiveRun['audioViz'] = null;

  if (buffer) {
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
  }

  return new Promise<GameResult>((resolve) => {
    const activeRun: ActiveRun = {
      mode: 'melody',
      song,
      diff,
      melodyItems,
      audioViz,
      startAt,
      spb: 60 / song.bpm,
      nextTick: 0,
      noAudio: !buffer,
      speed,
      latency: latency / 1000,
      end: Math.max(buffer ? buffer.duration : 0, chartEnd),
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
export const multiplier = (combo: number): number => Math.min(4, 1 + Math.floor(combo / 10));

function stopGame(quit: boolean): void {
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
    diff: current.diff,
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

//?========================================================================================================================================
//? GAME SESSION
//?========================================================================================================================================

addEventListener('keydown', (e: KeyboardEvent) => {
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
  return {
    left: cam?.left?.active ? cam.left : kb.left,
    right: cam?.right?.active ? cam.right : kb.right,
  };
}

function updateMetronome(now: number): void {
  if (!run || !run.noAudio || !actx) return;
  const off = run.song.offset || 0;

  while (run.nextTick * run.spb + off < now + 0.1) {
    const t = run.startAt + off + run.nextTick * run.spb;

    if (t > actx.currentTime) {
      audioEngine.sfx.play(run.nextTick % 4 ? 'click' : 'clickAccent', t);
    }

    run.nextTick++;
  }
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

    stage?.onEvent(ev)
  }
}

function frame(t: number): void {
  requestAnimationFrame(frame);
  hands?.tick(t);

  if (!run) return;

  const dt = Math.min(0.05, (t - run.lastNow) / 1000);
  run.lastNow = t;

  const now = songTime();
  updateMetronome(now);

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