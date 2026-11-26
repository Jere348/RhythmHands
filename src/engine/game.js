// Game engine: song loading, audio clock, input, judgement.
// Supports TWO modes:
//   - 'melody' (default): Two independent index fingertips tracing vertical pitch orbs & neon ribbons
//   - 'classic': 4-lane hand strike gestures (fist / open / peace + bombs)
import { buildNotes, judge, WINDOWS, POINTS } from './chart.js';
import { buildMelodyChart, convertClassicToMelody, evaluateMelodyFrame, MELODY_POINTS } from './melody.js';
import { Renderer } from './render.js';
import { MelodyRenderer } from './melody-render.js';
import { isPhoneCameraSupported, probePhoneCamera } from './phone-stream.js';
import { createHeadlessAnalyzer } from './visualizer.ts';
import { gameplayViz, GAMEPLAY_STYLE, palette } from '../theme/vis.ts';

const getJSON = async (url) => (await fetch(url, { cache: 'no-cache' })).json(); // songs are user-editable mods

let canvas = null, video = null;
const LANES = 4, LEAD = 3; // seconds of countdown before the song starts
const CLASSIC_KEYS = { // keyboard fallback for classic mode
  Digit1: ['fist', 0], Digit2: ['fist', 1], Digit3: ['fist', 2], Digit4: ['fist', 3],
  KeyQ: ['open', 0], KeyW: ['open', 1], KeyE: ['open', 2], KeyR: ['open', 3],
  KeyA: ['peace', 0], KeyS: ['peace', 1], KeyD: ['peace', 2], KeyF: ['peace', 3],
};
const MELODY_PRESET_KEYS = {
  // Quick-snap pitch keys for keyboard testing without camera
  Digit1: ['left', 0.14], Digit2: ['left', 0.32], Digit3: ['left', 0.50], Digit4: ['left', 0.68], Digit5: ['left', 0.86],
  Digit6: ['right', 0.14], Digit7: ['right', 0.32], Digit8: ['right', 0.50], Digit9: ['right', 0.68], Digit0: ['right', 0.86],
};
let classicRenderer = null;
let melodyRenderer = null;
let loopStarted = false;

export function initGameEngine(canvasEl, videoEl) {
  canvas = canvasEl;
  video = videoEl;
  classicRenderer = new Renderer(canvas, video);
  melodyRenderer = new MelodyRenderer(canvas, video);
  classicRenderer.setMirror(cameraMirror);
  melodyRenderer.setMirror(cameraMirror);
  if (!loopStarted) {
    loopStarted = true;
    requestAnimationFrame(frame);
  }
}

// ---------- camera / hands ----------
let hands = null;
let handsModPromise = null;
let sensitivity = 1.2;
let cameraMirror = true;
let configSeq = 0;
let camStatus = { state: 'loading', message: 'Cargando cámara y modelo de manos…', stats: null };
const statusCbs = new Set();

const setStatus = (state, message, stats = hands?.getStats() || null) => {
  camStatus = { state, message, stats };
  statusCbs.forEach((cb) => cb(camStatus));
};

export function onCameraStatus(cb) {
  statusCbs.add(cb);
  cb(camStatus);
  return () => statusCbs.delete(cb);
}

const laneOfX = (x) => {
  const mapped = cameraMirror ? (1 - x) : x;
  return Math.min(LANES - 1, Math.max(0, Math.floor(mapped * LANES)));
};

function formatReadyMessage(stats) {
  if (!stats) return 'Cámara lista · 2 dedos';
  const fps = Math.round(stats.cameraFps || stats.requestedFps || 0);
  const fpsTag = fps > 0 ? ` · ${fps} FPS` : '';
  const tag = stats.source === 'phone'
    ? (stats.deviceLabel || 'Celular USB')
    : 'Webcam lista';
  return `${tag}${fpsTag} · 2 dedos`;
}

async function ensureHandsInstance() {
  if (hands) return hands;
  if (!handsModPromise) handsModPromise = import('./hands.js');
  const { Hands } = await handsModPromise;
  if (!hands) {
    hands = new Hands(video, (e) => onGesture(e.type, laneOfX(e.x), e.t), {
      onStreamStatus: (st) => {
        if (st?.state === 'disconnected') {
          setStatus('error', `${st.message} Revisa el cable o cambia de cámara en Ajustes.`);
        }
      },
    });
    hands.speed = sensitivity;
    hands.setFingerRange(sensitivity / 1.2);
    hands.setMirror(cameraMirror);
  }
  return hands;
}

export async function configureCamera(cameraConfig = {}) {
  const seq = ++configSeq;
  cameraMirror = cameraConfig.mirror !== false;
  classicRenderer?.setMirror(cameraMirror);
  melodyRenderer?.setMirror(cameraMirror);
  hands?.setMirror(cameraMirror);

  const isPhone = cameraConfig.source === 'phone';
  setStatus('loading', isPhone ? 'Conectando cámara del celular por USB…' : 'Iniciando cámara y modelo de manos…', null);

  try {
    const instance = await ensureHandsInstance();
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
    console.error(`${err.name || 'CameraError'}: ${err.message}`);
    const hint = isPhone
      ? err.message
      : `Sin cámara (${err.message}). Teclado: W/S izq · ↑/↓ der`;
    setStatus('error', hint, null);
    return { ok: false, error: err.message };
  }
}

export function setCameraMirror(mirror) {
  cameraMirror = Boolean(mirror);
  classicRenderer?.setMirror(cameraMirror);
  melodyRenderer?.setMirror(cameraMirror);
  hands?.setMirror(cameraMirror);
}

export async function listWebcams() {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'videoinput')
    .map((d, idx) => ({
      deviceId: d.deviceId,
      label: d.label || `Cámara ${idx + 1}`,
    }));
}

export { isPhoneCameraSupported, probePhoneCamera };

export function getCameraStream() {
  return hands?.getStream() || null;
}

export function getCameraStats() {
  return hands?.getStats() || null;
}

// ---------- songs ----------
export async function listSongs() {
  const ids = await getJSON('songs/index.json');
  const out = [];
  for (const id of ids) {
    try { out.push({ id, ...(await getJSON(`songs/${id}/song.json`)) }); }
    catch (e) { console.warn('song.json inválido:', id, e); }
  }
  return out;
}

// ---------- game state ----------
let run = null, actx = null;

let starting = false;
export async function startGame(opts) {
  if (run || starting) throw new Error('Ya hay una partida en curso');
  starting = true; // lock across the awaits below so two calls can't both start audio
  try { return await launch(opts); } finally { starting = false; }
}

async function launch({ songId, diff, mode = 'melody', speed = 1, latency = 60, sens = 1.2 }) {
  const activeMode = mode === 'classic' ? 'classic' : 'melody';
  sensitivity = sens;
  if (hands) {
    hands.speed = sens;
    hands.setFingerRange(sens / 1.2);
    hands.setTrackingMode(activeMode);
  }
  const song = { id: songId, ...(await getJSON(`songs/${songId}/song.json`)) };
  actx ||= new AudioContext();
  await actx.resume();

  let notes = null;
  let melodyItems = null;
  let total = 0;
  let chartEnd = 0;

  if (activeMode === 'melody') {
    const melodyFile = song.melodyCharts?.[diff];
    let built;
    if (melodyFile) {
      const mChart = await getJSON(`songs/${songId}/${melodyFile}`);
      built = buildMelodyChart(song, mChart);
    } else {
      const classicChart = await getJSON(`songs/${songId}/${song.charts[diff]}`);
      built = convertClassicToMelody(song, classicChart);
    }
    melodyItems = built.items;
    total = built.totalJudgements;
    chartEnd = (melodyItems.at(-1)?.endT ?? 0) + 2;
  } else {
    const chart = await getJSON(`songs/${songId}/${song.charts[diff]}`);
    notes = buildNotes(song, chart);
    total = notes.filter((n) => n.type !== 'bomb').length;
    chartEnd = (notes.at(-1)?.t ?? 0) + 2;
  }

  let buffer = null;
  try {
    const r = await fetch(`songs/${songId}/${song.audio}`);
    if (!r.ok) throw new Error(r.status);
    buffer = await actx.decodeAudioData(await r.arrayBuffer());
  } catch (e) { console.warn('Sin audio, se usa metrónomo:', e); }

  const startAt = actx.currentTime + LEAD;
  let src = null;
  let audioViz = null;
  if (buffer) {
    src = actx.createBufferSource();
    src.buffer = buffer;
    src.connect(actx.destination);
    audioViz = {
      ...createHeadlessAnalyzer({ audioCtx: actx, source: src }, gameplayViz),
      style: {
        colorLow: palette.low,
        colorMid: palette.mid,
        colorHigh: palette.high,
        alpha: GAMEPLAY_STYLE.alpha,
        heightFrac: GAMEPLAY_STYLE.heightFrac,
      },
    };
    src.start(startAt);
  }

  const activeRenderer = activeMode === 'melody' ? melodyRenderer : classicRenderer;
  return new Promise((resolve) => {
    run = {
      mode: activeMode,
      renderer: activeRenderer,
      song, diff, notes, melodyItems, src, audioViz, startAt, spb: 60 / song.bpm, nextTick: 0, noAudio: !buffer,
      speed, latency: latency / 1000,
      end: Math.max(buffer ? buffer.duration : 0, chartEnd), total,
      score: 0, combo: 0, maxCombo: 0, health: 100, counts: { perfect: 0, great: 0, good: 0, miss: 0 },
      kbKeys: new Set(),
      kbFingers: {
        left: { active: false, pitch: 0.5 },
        right: { active: false, pitch: 0.5 },
      },
      lastNow: performance.now(), resolve,
    };
    activeRenderer.start(run);
    canvas.hidden = false;
  });
}

const songTime = () => actx.currentTime - run.startAt;
export const multiplier = (combo) => Math.min(4, 1 + Math.floor(combo / 10)); // x1..x4 like classic rhythm games

function stopGame(quit) {
  try { run.audioViz?.destroy(); } catch { }
  try { run.src?.stop(); } catch { }
  const c = run.counts, judged = c.perfect + c.great + c.good + c.miss || 1;
  const accuracy = (c.perfect * 100 + c.great * 70 + c.good * 40) / judged;
  const failed = run.health <= 0;
  const rank = failed ? 'F' : accuracy >= 95 ? 'S' : accuracy >= 85 ? 'A' : accuracy >= 70 ? 'B' : accuracy >= 50 ? 'C' : 'D';
  const result = {
    songId: run.song.id, diff: run.diff, mode: run.mode,
    score: Math.round(run.score), maxCombo: run.maxCombo, counts: { ...c }, accuracy, rank, failed, quit,
  };
  const { resolve, renderer: activeRenderer } = run;
  run = null;
  activeRenderer.stop();
  canvas.hidden = true;
  resolve(result);
}

// ---------- input ----------
// Classic mode strike callback
function onGesture(type, lane, at = performance.now()) {
  if (!run || run.mode !== 'classic') return;
  const t = songTime() - (performance.now() - at) / 1000;
  classicRenderer.onGesture(lane, type, songTime());
  const res = judge(run.notes, lane, type, t - run.latency);
  if (!res) return;
  const n = res.note;
  n.state = 'hit';
  run.combo++;
  run.maxCombo = Math.max(run.maxCombo, run.combo);
  run.counts[res.rating]++;
  run.score += POINTS[res.rating] * multiplier(run.combo);
  run.health = Math.min(100, run.health + 2);
  classicRenderer.onHit(n, res.rating);
  if (n.bomb) n.bomb.state = 'targeted'; // renderer flies the note back into it
}

addEventListener('keydown', (e) => {
  if (!run) return;
  if (e.code === 'Escape') { // stop here: menu.js would otherwise see the same Escape after the game resolves and go back twice
    e.stopImmediatePropagation();
    return stopGame(true);
  }
  if (run.mode === 'classic') {
    const k = CLASSIC_KEYS[e.code];
    if (k && !e.repeat) onGesture(k[0], k[1]);
  } else {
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
  }
});

addEventListener('keyup', (e) => {
  if (run?.kbKeys) run.kbKeys.delete(e.code);
});

function getMelodyFingers(dt) {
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

function damageClassic(n, amount, kind) {
  run.combo = 0;
  run.counts.miss++;
  run.health -= amount;
  classicRenderer.onMiss(n, kind);
}

// ---------- loop ----------
function updateMetronome(now) {
  if (!run.noAudio) return;
  const off = run.song.offset || 0;
  while (run.nextTick * run.spb + off < now + 0.1) {
    const t = run.startAt + off + run.nextTick * run.spb;
    if (t > actx.currentTime) {
      const o = actx.createOscillator(), gn = actx.createGain();
      o.frequency.value = run.nextTick % 4 ? 880 : 1320;
      gn.gain.setValueAtTime(0.15, t); gn.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      o.connect(gn).connect(actx.destination); o.start(t); o.stop(t + 0.06);
    }
    run.nextTick++;
  }
}

function updateClassic(now) {
  for (const n of run.notes) {
    if (n.t - now > 0.5) break;
    if (n.type === 'bomb') {
      if (n.state === 'pending' && now >= n.t && n.parent.state === 'miss') { n.state = 'exploded'; damageClassic(n, 15, 'boom'); }
    } else if (n.state === 'pending' && now - n.t > WINDOWS.good + run.latency) {
      n.state = 'miss';
      damageClassic(n, 5, 'miss');
    }
  }
}

function updateMelody(now, fingers) {
  const evalTime = now - run.latency;
  const events = evaluateMelodyFrame(run.melodyItems, evalTime, fingers);
  for (const ev of events) {
    if (ev.kind === 'hit' || ev.kind === 'tick') {
      run.combo++;
      run.maxCombo = Math.max(run.maxCombo, run.combo);
      run.counts[ev.rating]++;
      const pts = ev.isRibbon ? MELODY_POINTS.tick[ev.rating] : MELODY_POINTS.orb[ev.rating];
      run.score += pts * multiplier(run.combo);
      run.health = Math.min(100, run.health + (ev.isRibbon ? 1.0 : 2.5));
    } else if (ev.kind === 'miss') {
      run.combo = 0;
      run.counts.miss++;
      run.health -= ev.isRibbon ? 2.5 : 6;
    }
    melodyRenderer.onEvent(ev);
  }
}

function frame(t) {
  requestAnimationFrame(frame);
  hands?.tick(t);
  if (!run) return;
  const dt = Math.min(0.05, (t - run.lastNow) / 1000);
  run.lastNow = t;
  const now = songTime();
  updateMetronome(now);

  if (run.mode === 'melody') {
    const fingers = getMelodyFingers(dt);
    updateMelody(now, fingers);
    if (run.health <= 0 || now > run.end) return stopGame(false);
    melodyRenderer?.draw(now, dt, fingers, multiplier(run.combo), hands?.getStats());
  } else {
    updateClassic(now);
    if (run.health <= 0 || now > run.end) return stopGame(false);
    classicRenderer?.draw(now, dt, hands?.hands || [], multiplier(run.combo), hands?.getStats());
  }
}
