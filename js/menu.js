// Menu & UI Controller for RhythmHands
// Owns: Title screen, Main Menu, Song Select, How to Play, Settings, Results,
// Concert Background Canvas animation (~162 BPM), and WebAudio UI SFX.

import {
  listSongs,
  startGame,
  onCameraStatus,
  configureCamera,
  setCameraMirror,
  listWebcams,
  probePhoneCamera,
  isPhoneCameraSupported,
  getCameraStream,
  getCameraStats,
} from './game.js';

const STORAGE_SETTINGS = 'rh-settings';
const STORAGE_BEST = 'rh-best';
const DEFAULT_CAMERA = {
  source: 'webcam',
  deviceId: '',
  phoneCameraId: 'auto',
  phoneFacing: 'front',
  phoneTorch: true,
  targetFps: 'max',
  rotation: 0,
  mirror: true,
};
const DEFAULT_SETTINGS = { speed: 1, latency: 60, sens: 1.2, camera: { ...DEFAULT_CAMERA } };

const DIFF_META = {
  easy:   { label: 'Fácil',   flames: '★☆☆', order: 1 },
  normal: { label: 'Medio',   flames: '★★☆', order: 2 },
  hard:   { label: 'Difícil', flames: '★★★', order: 3 },
};
const MODE_LABEL = {
  melody: 'Melodía 2 Dedos',
  classic: 'Clásico 4 Carriles',
};

// ---------- State ----------
let currentScreen = 'title'; // 'title' | 'main' | 'songs' | 'howto' | 'settings' | 'results'
let isGameRunning = false;
let songs = [];
let selectedSongIdx = 0;
let selectedDiff = 'normal';
let selectedMode = 'melody'; // 'melody' (default) | 'classic'
let mainMenuFocusIdx = 0;
let settings = loadSettings();
let bestRecords = loadBestRecords();

// ---------- DOM References ----------
const screens = {
  title:    document.getElementById('screen-title'),
  main:     document.getElementById('screen-main'),
  songs:    document.getElementById('screen-songs'),
  howto:    document.getElementById('screen-howto'),
  settings: document.getElementById('screen-settings'),
  results:  document.getElementById('screen-results'),
};

const topBrand = document.getElementById('top-brand');
const camChip = document.getElementById('cam-chip');
const camChipText = document.getElementById('cam-chip-text');
const prepareOverlay = document.getElementById('prepare-overlay');

// ---------- WebAudio UI Sound Generator (No external audio files) ----------
let uiAudioCtx = null;

function getAudioCtx() {
  if (!uiAudioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) uiAudioCtx = new Ctx();
  }
  if (uiAudioCtx && uiAudioCtx.state === 'suspended') {
    uiAudioCtx.resume().catch(() => {});
  }
  return uiAudioCtx;
}

function playUiSound(kind = 'blip') {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (kind === 'blip') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.055);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    } else if (kind === 'confirm') {
      const freqs = [587.33, 880, 1174.66]; // D5 -> A5 -> D6 power chord arpeggio
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        const t0 = now + idx * 0.035;
        osc.frequency.setValueAtTime(f, t0);
        gain.gain.setValueAtTime(0.075, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.15);
      });
    } else if (kind === 'back') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(260, now + 0.09);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    } else if (kind === 'fanfare') {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const t0 = now + idx * 0.06;
        osc.frequency.setValueAtTime(f, t0);
        gain.gain.setValueAtTime(0.09, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.25);
      });
    }
  } catch {
    // Ignore audio context restrictions before user interaction
  }
}

// ---------- LocalStorage Persistence ----------
function sanitizeCameraSettings(raw = {}) {
  const source = raw.source === 'phone' ? 'phone' : 'webcam';
  const allowedFps = new Set(['max', '240', '120', '60', '30']);
  const rawFps = String(raw.targetFps ?? DEFAULT_CAMERA.targetFps);
  const targetFps = allowedFps.has(rawFps) ? (rawFps === 'max' ? 'max' : Number(rawFps)) : 'max';
  const rotNum = Number(raw.rotation);
  const rotation = [0, 90, 180, 270].includes(rotNum) ? rotNum : 0;
  const phoneFacing = raw.phoneFacing === 'back' ? 'back' : 'front';
  return {
    source,
    deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : '',
    phoneCameraId: typeof raw.phoneCameraId === 'string' && raw.phoneCameraId ? raw.phoneCameraId : 'auto',
    phoneFacing,
    phoneTorch: raw.phoneTorch !== false,
    targetFps,
    rotation,
    mirror: raw.mirror !== false,
  };
}

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_SETTINGS) || '{}');
    return {
      speed: clampNum(raw.speed, 0.5, 3, DEFAULT_SETTINGS.speed),
      latency: clampNum(raw.latency, 0, 250, DEFAULT_SETTINGS.latency),
      sens: clampNum(raw.sens, 0.6, 3, DEFAULT_SETTINGS.sens),
      camera: sanitizeCameraSettings(raw.camera || {}),
    };
  } catch {
    return { ...DEFAULT_SETTINGS, camera: { ...DEFAULT_CAMERA } };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
  } catch {}
}

function loadBestRecords() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_BEST) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    // keep only well-formed entries so a corrupt record can't block new ones
    return Object.fromEntries(Object.entries(raw).filter(([, r]) => r && Number.isFinite(r.score) && r.score >= 0));
  } catch {
    return {};
  }
}

function bestRecordKey(songId, diff, mode = selectedMode) {
  return mode === 'classic' ? `${songId}:${diff}` : `${songId}:${mode}:${diff}`;
}

function saveBestRecord(songId, diff, record, mode = selectedMode) {
  bestRecords[bestRecordKey(songId, diff, mode)] = record;
  try {
    localStorage.setItem(STORAGE_BEST, JSON.stringify(bestRecords));
  } catch {}
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// ---------- Camera Status Subscription ----------
let latestCameraStatus = { state: 'loading', message: 'Cargando cámara y modelo de manos…', stats: null };

onCameraStatus((status) => {
  latestCameraStatus = status;
  camChip.classList.remove('state-loading', 'state-ready', 'state-error');
  camChip.classList.add(`state-${status.state || 'loading'}`);
  camChipText.textContent = status.message || '';
  if (currentScreen === 'settings') {
    syncCameraPreview();
  }
  if (status.state === 'ready' && settings.camera.source === 'webcam') {
    refreshWebcamList().catch(() => {});
  }
});

// ---------- Screen Navigation ----------
function showScreen(name, sound = 'confirm') {
  if (!screens[name]) return;
  if (sound) playUiSound(sound);

  const prevScreen = currentScreen;
  currentScreen = name;
  for (const [key, el] of Object.entries(screens)) {
    const active = key === name;
    el.hidden = !active;
    el.classList.toggle('is-active', active);
  }
  topBrand.hidden = name === 'title';

  if (prevScreen === 'settings' && name !== 'settings') {
    stopSettingsPreview();
  }

  if (name === 'main') {
    updateMainMenuFocus(mainMenuFocusIdx);
  } else if (name === 'songs') {
    renderSongsView();
    document.getElementById('btn-launch-song')?.focus();
  } else if (name === 'settings') {
    syncSettingsControls();
    enterSettingsScreen();
  } else if (name === 'howto') {
    screens.howto.querySelector('.back-btn')?.focus();
  } else if (name === 'results') {
    document.getElementById('btn-retry-song')?.focus();
  } else if (name === 'title') {
    document.getElementById('btn-start-title')?.focus();
  }
}

// ---------- Main Menu ----------
const mainMenuButtons = Array.from(document.querySelectorAll('#screen-main .menu-big-btn'));

function updateMainMenuFocus(idx) {
  if (!mainMenuButtons.length) return;
  mainMenuFocusIdx = (idx + mainMenuButtons.length) % mainMenuButtons.length;
  mainMenuButtons.forEach((btn, i) => {
    const focused = i === mainMenuFocusIdx;
    btn.classList.toggle('is-focused', focused);
    if (focused && currentScreen === 'main') btn.focus();
  });
}

mainMenuButtons.forEach((btn, idx) => {
  btn.addEventListener('mouseenter', () => {
    if (mainMenuFocusIdx !== idx) {
      mainMenuFocusIdx = idx;
      mainMenuButtons.forEach((b, i) => b.classList.toggle('is-focused', i === idx));
      playUiSound('blip');
    }
  });
});

// ---------- Song Selection ----------
function getDiffEntries(song) {
  const charts = song?.charts || {};
  const keys = Object.keys(charts);
  return keys.sort((a, b) => (DIFF_META[a]?.order ?? 99) - (DIFF_META[b]?.order ?? 99));
}

function diffLabel(diffKey) {
  return DIFF_META[diffKey]?.label || diffKey;
}

function diffFlames(diffKey) {
  return DIFF_META[diffKey]?.flames || '★★☆';
}

function gradientForSong(id = '') {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  const h1 = Math.abs(hash) % 360;
  const h2 = (h1 + 65) % 360;
  return `linear-gradient(135deg, hsl(${h1}, 85%, 45%), hsl(${h2}, 90%, 30%))`;
}

async function initSongs() {
  const errBox = document.getElementById('song-error-box');
  try {
    songs = await listSongs();
    if (!songs.length) throw new Error('No se encontraron canciones en songs/index.json');
    errBox.hidden = true;
    selectedSongIdx = 0;
    const diffs = getDiffEntries(songs[0]);
    selectedDiff = diffs.includes('normal') ? 'normal' : (diffs[0] || 'easy');
    renderSongsView();
  } catch (err) {
    errBox.hidden = false;
    errBox.textContent = `No se pudieron cargar las canciones: ${err.message}`;
    document.getElementById('btn-launch-song').disabled = true;
  }
}

function renderSongsView() {
  const listEl = document.getElementById('song-list');
  const counterEl = document.getElementById('song-counter');
  const launchBtn = document.getElementById('btn-launch-song');

  if (!songs.length) {
    listEl.innerHTML = '';
    counterEl.textContent = '0 / 0';
    launchBtn.disabled = true;
    return;
  }

  launchBtn.disabled = false;
  selectedSongIdx = ((selectedSongIdx % songs.length) + songs.length) % songs.length;
  const song = songs[selectedSongIdx];
  counterEl.textContent = `${selectedSongIdx + 1} / ${songs.length}`;

  // Render song cards
  listEl.innerHTML = '';
  songs.forEach((s, idx) => {
    const card = document.createElement('div');
    card.className = `song-card${idx === selectedSongIdx ? ' is-selected' : ''}`;
    card.setAttribute('role', 'option');
    card.setAttribute('aria-selected', idx === selectedSongIdx ? 'true' : 'false');
    card.tabIndex = 0;

    const thumb = document.createElement('div');
    thumb.className = 'song-card-thumb';
    thumb.style.background = gradientForSong(s.id);
    const thumbTitle = document.createElement('span');
    thumbTitle.textContent = (s.title || s.id).slice(0, 14);
    thumb.appendChild(thumbTitle);

    if (s.cover) {
      const img = document.createElement('img');
      img.src = `songs/${s.id}/${s.cover}`;
      img.alt = s.title || s.id;
      img.onerror = () => { img.hidden = true; };
      thumb.appendChild(img);
    }

    const info = document.createElement('div');
    info.className = 'song-card-info';
    const titleEl = document.createElement('h4');
    titleEl.className = 'song-card-title';
    titleEl.textContent = s.title || s.id;
    const artistEl = document.createElement('p');
    artistEl.className = 'song-card-artist';
    artistEl.textContent = s.artist || 'Artista desconocido';
    info.append(titleEl, artistEl);

    const bpmEl = document.createElement('div');
    bpmEl.className = 'song-card-bpm';
    bpmEl.textContent = `${s.bpm || 120} BPM`;

    card.append(thumb, info, bpmEl);
    card.addEventListener('click', () => {
      if (selectedSongIdx !== idx) {
        selectedSongIdx = idx;
        playUiSound('blip');
        renderSongsView();
      }
    });
    listEl.appendChild(card);
  });

  // Update detail spotlight
  document.getElementById('detail-title').textContent = song.title || song.id;
  document.getElementById('detail-artist').textContent = song.artist || 'Artista desconocido';
  document.getElementById('detail-bpm').textContent = song.bpm || 120;

  const coverImg = document.getElementById('detail-cover-img');
  const coverFallback = document.getElementById('detail-cover-fallback');
  const coverFallbackTitle = document.getElementById('detail-cover-title');
  coverFallback.style.background = gradientForSong(song.id);
  coverFallbackTitle.textContent = song.title || song.id;

  if (song.cover) {
    coverImg.hidden = false;
    coverFallback.hidden = true;
    coverImg.onload = () => {
      coverImg.hidden = false;
      coverFallback.hidden = true;
    };
    coverImg.onerror = () => {
      coverImg.hidden = true;
      coverFallback.hidden = false;
    };
    coverImg.src = `songs/${song.id}/${song.cover}`;
  } else {
    coverImg.hidden = true;
    coverFallback.hidden = false;
  }

  // Ensure selectedDiff exists on this song
  const diffs = getDiffEntries(song);
  if (!diffs.includes(selectedDiff)) {
    selectedDiff = diffs.includes('normal') ? 'normal' : (diffs[0] || 'easy');
  }

  // Render difficulty buttons
  const diffPicker = document.getElementById('diff-picker');
  diffPicker.innerHTML = '';
  diffs.forEach((dKey) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `diff-btn${dKey === selectedDiff ? ' is-active' : ''}`;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', dKey === selectedDiff ? 'true' : 'false');

    const nameSpan = document.createElement('span');
    nameSpan.className = 'diff-name';
    nameSpan.textContent = diffLabel(dKey);

    const flameSpan = document.createElement('span');
    flameSpan.className = 'diff-flames';
    flameSpan.textContent = diffFlames(dKey);

    btn.append(nameSpan, flameSpan);
    btn.addEventListener('click', () => {
      if (selectedDiff !== dKey) {
        selectedDiff = dKey;
        playUiSound('blip');
        renderSongsView();
      }
    });
    diffPicker.appendChild(btn);
  });

  // Sync mode buttons
  document.querySelectorAll('#mode-picker .mode-btn').forEach((btn) => {
    const active = btn.dataset.mode === selectedMode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });

  // Update Personal Best box
  const rec = bestRecords[bestRecordKey(song.id, selectedDiff, selectedMode)];
  const rankBadge = document.getElementById('best-rank-badge');
  const scoreVal = document.getElementById('best-score-val');
  const accVal = document.getElementById('best-acc-val');

  if (rec) {
    rankBadge.textContent = rec.rank || '—';
    scoreVal.textContent = `${Number(rec.score || 0).toLocaleString('es-ES')} PTS`;
    accVal.textContent = `Precisión: ${Number(rec.accuracy || 0).toFixed(1)}%`;
  } else {
    rankBadge.textContent = '—';
    scoreVal.textContent = 'SIN RÉCORD';
    accVal.textContent = 'Precisión: —';
  }
}

// ---------- Launch Game & Handle Results ----------
async function launchSelectedSong() {
  if (isGameRunning || !songs.length) return;
  const song = songs[selectedSongIdx];
  if (!song) return;

  playUiSound('confirm');
  isGameRunning = true;
  document.activeElement?.blur(); // Enter/Space must not re-activate a menu button during the launch transition

  // Show short "¡PREPÁRATE!" overlay while startGame initializes
  prepareOverlay.hidden = false;
  document.getElementById('prepare-subtitle').textContent =
    `${song.title} · ${MODE_LABEL[selectedMode]} · ${diffLabel(selectedDiff)}`;

  const briefOverlayTimer = setTimeout(() => {
    if (isGameRunning) {
      prepareOverlay.hidden = true;
      for (const el of Object.values(screens)) el.hidden = true;
      topBrand.hidden = true;
      camChip.hidden = true;
    }
  }, 420);

  let result = null;
  try {
    const gamePromise = startGame({
      songId: song.id,
      diff: selectedDiff,
      mode: selectedMode,
      speed: settings.speed,
      latency: settings.latency,
      sens: settings.sens,
    });
    result = await gamePromise;
  } catch (err) {
    console.error('Error al iniciar partida:', err);
  } finally {
    clearTimeout(briefOverlayTimer);
    prepareOverlay.hidden = true;
    camChip.hidden = false;
    isGameRunning = false;
  }

  if (!result || result.quit) {
    showScreen('songs', 'back');
    return;
  }

  presentResults(result, song);
}

let scoreAnimFrame = 0;

function presentResults(result, song) {
  cancelAnimationFrame(scoreAnimFrame);

  // Check if new personal record (never save a quit, and only save if score beats previous best)
  const mode = result.mode || selectedMode;
  const key = bestRecordKey(result.songId, result.diff, mode);
  const prevBest = bestRecords[key];
  const isNewRecord = !result.quit && !result.failed && result.score > 0 && (!prevBest || result.score > (prevBest.score ?? -1));

  if (isNewRecord) {
    saveBestRecord(result.songId, result.diff, {
      score: result.score,
      rank: result.rank,
      accuracy: Math.round(result.accuracy * 10) / 10,
    }, mode);
  }

  document.getElementById('res-failed-banner').hidden = !result.failed;
  document.getElementById('res-record-banner').hidden = !isNewRecord;

  const rankEl = document.getElementById('res-rank-letter');
  rankEl.textContent = result.rank;
  rankEl.setAttribute('data-rank', result.rank);
  // Retrigger slam animation
  rankEl.style.animation = 'none';
  void rankEl.offsetWidth;
  rankEl.style.animation = '';

  document.getElementById('res-song-meta').textContent =
    `${song?.title || result.songId} · ${MODE_LABEL[mode] || mode} · ${diffLabel(result.diff)}`;

  document.getElementById('res-combo').textContent = `${result.maxCombo}×`;
  document.getElementById('res-accuracy').textContent = `${result.accuracy.toFixed(1)}%`;

  document.getElementById('res-cnt-perfect').textContent = result.counts.perfect ?? 0;
  document.getElementById('res-cnt-great').textContent = result.counts.great ?? 0;
  document.getElementById('res-cnt-good').textContent = result.counts.good ?? 0;
  document.getElementById('res-cnt-miss').textContent = result.counts.miss ?? 0;

  // Score count-up animation
  const scoreEl = document.getElementById('res-score');
  const targetScore = Math.max(0, Math.round(result.score || 0));
  const duration = 950;
  const startTime = performance.now();

  function tickScore(now) {
    const p = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    scoreEl.textContent = Math.round(targetScore * eased).toLocaleString('es-ES');
    if (p < 1) {
      scoreAnimFrame = requestAnimationFrame(tickScore);
    }
  }
  scoreEl.textContent = '0';
  scoreAnimFrame = requestAnimationFrame(tickScore);

  showScreen('results', isNewRecord ? 'fanfare' : 'confirm');
}

// ---------- Settings Screen ----------
const speedInput = document.getElementById('set-speed');
const speedOut = document.getElementById('set-speed-out');
const latencyInput = document.getElementById('set-latency');
const latencyOut = document.getElementById('set-latency-out');
const sensInput = document.getElementById('set-sens');
const sensOut = document.getElementById('set-sens-out');

const camSourceButtons = Array.from(document.querySelectorAll('#cam-source-group .cam-source-btn'));
const camOptsWebcam = document.getElementById('cam-opts-webcam');
const camOptsPhone = document.getElementById('cam-opts-phone');
const webcamSelect = document.getElementById('set-webcam-device');
const phoneCameraSelect = document.getElementById('set-phone-camera');
const phoneRotationSelect = document.getElementById('set-phone-rotation');
const phoneTorchInput = document.getElementById('set-phone-torch');
const phoneTorchLabel = document.getElementById('set-phone-torch-label');
const camFpsSelect = document.getElementById('set-cam-fps');
const camMirrorInput = document.getElementById('set-cam-mirror');
const camMirrorLabel = document.getElementById('set-cam-mirror-label');
const phoneStatusBox = document.getElementById('phone-status-box');
const phoneStatusText = document.getElementById('phone-status-text');
const previewVideo = document.getElementById('settings-cam-preview');
const previewPlaceholder = document.getElementById('settings-cam-placeholder');
const previewDeviceEl = document.getElementById('cam-preview-device');
const previewMetricsEl = document.getElementById('cam-preview-metrics');
const camLiveBadge = document.getElementById('cam-live-badge');

let lastPhoneProbe = null;
let previewTimer = null;

function formatPhoneFacing(facing) {
  if (facing === 'front') return 'Frontal';
  if (facing === 'back') return 'Trasera';
  return facing ? facing.toUpperCase() : 'Cámara';
}

function setPhoneStatusUI(kind, text) {
  phoneStatusBox.classList.remove('state-ready', 'state-loading', 'state-warn', 'state-error');
  phoneStatusBox.classList.add(`state-${kind}`);
  phoneStatusText.textContent = text;
}

function populatePhoneCameraSelect(cameras) {
  const prevValue = settings.camera.phoneCameraId !== 'auto'
    ? `id:${settings.camera.phoneCameraId}`
    : `facing:${settings.camera.phoneFacing}`;

  phoneCameraSelect.innerHTML = '';
  if (cameras && cameras.length) {
    for (const cam of cameras) {
      const opt = document.createElement('option');
      opt.value = `id:${cam.id}`;
      const fpsInfo = cam.maxFps ? `hasta ${cam.maxFps} FPS` : 'estándar';
      const hsBadge = cam.maxHighSpeedFps > 60 ? ' ⚡' : '';
      opt.textContent = `${formatPhoneFacing(cam.facing)} (ID ${cam.id} · ${fpsInfo}${hsBadge})`;
      phoneCameraSelect.appendChild(opt);
    }
    const matchById = cameras.find((c) => `id:${c.id}` === prevValue);
    const matchByFacing = cameras.find((c) => c.facing === settings.camera.phoneFacing);
    const chosen = matchById || matchByFacing || cameras[0];
    if (chosen) {
      phoneCameraSelect.value = `id:${chosen.id}`;
      settings.camera.phoneCameraId = String(chosen.id);
      settings.camera.phoneFacing = chosen.facing === 'back' ? 'back' : 'front';
    }
  } else {
    const fOpt = document.createElement('option');
    fOpt.value = 'facing:front';
    fOpt.textContent = 'Frontal (Selfie)';
    const bOpt = document.createElement('option');
    bOpt.value = 'facing:back';
    bOpt.textContent = 'Trasera (Principal)';
    phoneCameraSelect.append(fOpt, bOpt);
    phoneCameraSelect.value = settings.camera.phoneFacing === 'back' ? 'facing:back' : 'facing:front';
  }
}

function updateFpsOptionHints() {
  const isPhone = settings.camera.source === 'phone';
  const activeCam = isPhone && lastPhoneProbe?.cameras?.length
    ? lastPhoneProbe.cameras.find((c) => String(c.id) === String(settings.camera.phoneCameraId))
      || lastPhoneProbe.cameras.find((c) => c.facing === settings.camera.phoneFacing)
    : null;
  const maxFps = activeCam?.maxFps || 0;
  const supported = new Set(activeCam?.allFps || []);

  const labels = {
    max: maxFps >= 60 ? `Máximo (${Math.min(maxFps, 120)}+ FPS auto)` : 'Máximo (60+ FPS)',
    '240': supported.has(240) ? '240 FPS ★ (Soportado)' : '240 FPS (Ultra alta vel.)',
    '120': supported.has(120) ? '120 FPS ★ (Soportado)' : '120 FPS (Alta velocidad)',
    '60': (supported.has(60) || maxFps >= 60) ? '60 FPS ★ (Soportado)' : '60 FPS',
    '30': '30 FPS',
  };

  for (const opt of camFpsSelect.options) {
    if (labels[opt.value]) opt.textContent = labels[opt.value];
  }
}

async function refreshWebcamList() {
  const devices = await listWebcams();
  webcamSelect.innerHTML = '';
  const autoOpt = document.createElement('option');
  autoOpt.value = '';
  autoOpt.textContent = 'Automática (predeterminada)';
  webcamSelect.appendChild(autoOpt);

  for (const dev of devices) {
    const opt = document.createElement('option');
    opt.value = dev.deviceId;
    opt.textContent = dev.label;
    webcamSelect.appendChild(opt);
  }
  if (settings.camera.deviceId && devices.some((d) => d.deviceId === settings.camera.deviceId)) {
    webcamSelect.value = settings.camera.deviceId;
  } else {
    webcamSelect.value = '';
  }
}

async function refreshPhoneProbe({ autoConnect = false } = {}) {
  if (!isPhoneCameraSupported()) {
    setPhoneStatusUI('error', 'Disponible solo en la aplicación de escritorio (Electron).');
    return null;
  }
  setPhoneStatusUI('loading', 'Detectando celular por cable USB…');
  try {
    const res = await probePhoneCamera();
    lastPhoneProbe = res;
    if (res.status === 'ready') {
      populatePhoneCameraSelect(res.cameras);
      updateFpsOptionHints();
      const maxAll = Math.max(0, ...res.cameras.map((c) => c.maxFps || 0));
      const fpsNote = maxAll > 0 ? ` · hasta ${maxAll} FPS` : '';
      setPhoneStatusUI('ready', `✓ ${res.device?.name || 'Celular USB'} listo${fpsNote}`);
      saveSettings();
      if (autoConnect && settings.camera.source === 'phone') {
        await applyCameraConfig();
      }
    } else if (res.status === 'unauthorized') {
      setPhoneStatusUI('warn', res.message);
    } else {
      setPhoneStatusUI('error', res.message || 'No se detectó el celular por cable USB.');
    }
    return res;
  } catch (err) {
    setPhoneStatusUI('error', `Error buscando celular: ${err.message}`);
    return null;
  }
}

async function applyCameraConfig() {
  saveSettings();
  syncSettingsControls();
  const res = await configureCamera(settings.camera);
  if (currentScreen === 'settings') {
    syncCameraPreview();
    if (res?.ok && settings.camera.source === 'webcam') {
      refreshWebcamList().catch(() => {});
    }
  }
  return res;
}

function syncCameraPreview() {
  if (currentScreen !== 'settings') return;
  const stream = getCameraStream();
  const stats = getCameraStats();

  previewVideo.classList.toggle('is-mirrored', settings.camera.mirror !== false);

  if (stream && latestCameraStatus.state === 'ready') {
    if (previewVideo.srcObject !== stream) {
      previewVideo.srcObject = stream;
      previewVideo.play().catch(() => {});
    }
    previewPlaceholder.hidden = true;
  } else {
    if (previewVideo.srcObject) previewVideo.srcObject = null;
    previewPlaceholder.hidden = false;
    previewPlaceholder.textContent = latestCameraStatus.message || 'Esperando señal de cámara…';
  }

  camLiveBadge.classList.remove('is-high-fps', 'is-error');
  if (latestCameraStatus.state === 'error') {
    camLiveBadge.classList.add('is-error');
    camLiveBadge.textContent = 'SIN SEÑAL';
    previewDeviceEl.textContent = settings.camera.source === 'phone' ? 'Celular USB' : 'Webcam';
    previewMetricsEl.textContent = 'Sin señal';
    return;
  }

  if (latestCameraStatus.state === 'loading' || !stats) {
    camLiveBadge.textContent = 'CONECTANDO…';
    previewDeviceEl.textContent = settings.camera.source === 'phone' ? 'Celular USB' : 'Webcam';
    previewMetricsEl.textContent = 'Iniciando…';
    return;
  }

  const camFps = Math.round(stats.cameraFps || stats.requestedFps || 0);
  const handFps = Math.round(stats.fps || 0);
  const resText = stats.width && stats.height ? `${stats.width}×${stats.height}` : '';
  if (camFps >= 58) camLiveBadge.classList.add('is-high-fps');
  camLiveBadge.textContent = camFps > 0 ? `${camFps} FPS` : 'ACTIVA';
  previewDeviceEl.textContent = stats.deviceLabel || (stats.source === 'phone' ? 'Celular USB' : 'Webcam');
  previewMetricsEl.textContent = [resText, handFps ? `Manos ${handFps} FPS` : '', stats.delegate]
    .filter(Boolean)
    .join(' · ') || 'Activa';
}

function enterSettingsScreen() {
  refreshWebcamList().catch(() => {});
  if (settings.camera.source === 'phone') {
    refreshPhoneProbe({ autoConnect: latestCameraStatus.state !== 'ready' }).catch(() => {});
  }
  syncCameraPreview();
  clearInterval(previewTimer);
  previewTimer = setInterval(syncCameraPreview, 500);
}

function stopSettingsPreview() {
  clearInterval(previewTimer);
  previewTimer = null;
  if (previewVideo.srcObject) previewVideo.srcObject = null;
}

function syncSettingsControls() {
  speedInput.value = settings.speed;
  speedOut.textContent = `${Number(settings.speed).toFixed(1)}×`;

  latencyInput.value = settings.latency;
  latencyOut.textContent = `${Math.round(settings.latency)} ms`;

  sensInput.value = settings.sens;
  sensOut.textContent = Number(settings.sens).toFixed(1);

  const cam = settings.camera;
  const isPhone = cam.source === 'phone';
  camSourceButtons.forEach((btn) => {
    const active = btn.dataset.camSource === cam.source;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });
  camOptsWebcam.hidden = isPhone;
  camOptsPhone.hidden = !isPhone;

  camFpsSelect.value = String(cam.targetFps ?? 'max');
  phoneRotationSelect.value = String(cam.rotation || 0);
  phoneTorchInput.checked = cam.phoneTorch !== false;
  phoneTorchLabel.textContent = phoneTorchInput.checked
    ? 'Encender al usar cámara trasera 🔦'
    : 'Apagada';
  camMirrorInput.checked = cam.mirror !== false;
  camMirrorLabel.textContent = camMirrorInput.checked ? 'Activado' : 'Desactivado';
  previewVideo.classList.toggle('is-mirrored', camMirrorInput.checked);
  updateFpsOptionHints();
}

camSourceButtons.forEach((btn) => {
  btn.addEventListener('click', async () => {
    const nextSource = btn.dataset.camSource === 'phone' ? 'phone' : 'webcam';
    if (settings.camera.source === nextSource && latestCameraStatus.state === 'ready') return;
    playUiSound('blip');
    settings.camera.source = nextSource;
    saveSettings();
    syncSettingsControls();
    if (nextSource === 'phone') {
      const probe = await refreshPhoneProbe({ autoConnect: true });
      if (!probe || probe.status !== 'ready') {
        await applyCameraConfig();
      }
    } else {
      await refreshWebcamList();
      await applyCameraConfig();
    }
  });
});

webcamSelect.addEventListener('change', () => {
  playUiSound('blip');
  settings.camera.deviceId = webcamSelect.value;
  if (settings.camera.source === 'webcam') applyCameraConfig();
  else saveSettings();
});

document.getElementById('btn-refresh-webcams').addEventListener('click', () => {
  playUiSound('blip');
  refreshWebcamList().catch(() => {});
});

document.getElementById('btn-probe-phone').addEventListener('click', async () => {
  playUiSound('blip');
  const probe = await refreshPhoneProbe({ autoConnect: true });
  if (!probe || probe.status !== 'ready') {
    syncCameraPreview();
  }
});

phoneCameraSelect.addEventListener('change', () => {
  playUiSound('blip');
  const val = phoneCameraSelect.value || '';
  if (val.startsWith('id:')) {
    const id = val.slice(3);
    settings.camera.phoneCameraId = id;
    const found = lastPhoneProbe?.cameras?.find((c) => String(c.id) === id);
    if (found) settings.camera.phoneFacing = found.facing === 'back' ? 'back' : 'front';
  } else if (val.startsWith('facing:')) {
    settings.camera.phoneCameraId = 'auto';
    settings.camera.phoneFacing = val.slice(7) === 'back' ? 'back' : 'front';
  }
  updateFpsOptionHints();
  if (settings.camera.source === 'phone') applyCameraConfig();
  else saveSettings();
});

phoneRotationSelect.addEventListener('change', () => {
  playUiSound('blip');
  settings.camera.rotation = Number(phoneRotationSelect.value) || 0;
  if (settings.camera.source === 'phone') applyCameraConfig();
  else saveSettings();
});

phoneTorchInput.addEventListener('change', () => {
  playUiSound('blip');
  settings.camera.phoneTorch = phoneTorchInput.checked;
  saveSettings();
  syncSettingsControls();
  if (settings.camera.source === 'phone' && settings.camera.phoneFacing === 'back') {
    applyCameraConfig();
  }
});

camFpsSelect.addEventListener('change', () => {
  playUiSound('blip');
  const val = camFpsSelect.value;
  settings.camera.targetFps = val === 'max' ? 'max' : Number(val) || 'max';
  applyCameraConfig();
});

camMirrorInput.addEventListener('change', () => {
  playUiSound('blip');
  settings.camera.mirror = camMirrorInput.checked;
  setCameraMirror(settings.camera.mirror);
  saveSettings();
  syncSettingsControls();
});

speedInput.addEventListener('input', () => {
  settings.speed = clampNum(speedInput.value, 0.5, 3, DEFAULT_SETTINGS.speed);
  syncSettingsControls();
  saveSettings();
});

latencyInput.addEventListener('input', () => {
  settings.latency = clampNum(latencyInput.value, 0, 250, DEFAULT_SETTINGS.latency);
  syncSettingsControls();
  saveSettings();
});

sensInput.addEventListener('input', () => {
  settings.sens = clampNum(sensInput.value, 0.6, 3, DEFAULT_SETTINGS.sens);
  syncSettingsControls();
  saveSettings();
});

document.getElementById('btn-reset-settings').addEventListener('click', () => {
  settings = { ...DEFAULT_SETTINGS, camera: { ...DEFAULT_CAMERA } };
  syncSettingsControls();
  saveSettings();
  applyCameraConfig();
  playUiSound('blip');
});

// ---------- Mouse / Button Event Listeners ----------
document.getElementById('screen-title').addEventListener('click', () => {
  if (currentScreen === 'title') showScreen('main', 'confirm');
});

document.getElementById('btn-start-title').addEventListener('click', (e) => {
  e.stopPropagation();
  showScreen('main', 'confirm');
});

document.querySelectorAll('[data-action]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const action = btn.getAttribute('data-action');
    if (action === 'goto-songs') showScreen('songs', 'confirm');
    else if (action === 'goto-howto') showScreen('howto', 'confirm');
    else if (action === 'goto-settings') showScreen('settings', 'confirm');
    else if (action === 'back-to-main') showScreen('main', 'back');
    else if (action === 'quit-app') {
      playUiSound('back');
      window.close();
    }
  });
});

document.querySelectorAll('#mode-picker .mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const nextMode = btn.dataset.mode === 'classic' ? 'classic' : 'melody';
    if (selectedMode !== nextMode) {
      selectedMode = nextMode;
      playUiSound('blip');
      renderSongsView();
    }
  });
});

document.getElementById('song-prev-btn').addEventListener('click', () => {
  if (!songs.length) return;
  selectedSongIdx = (selectedSongIdx - 1 + songs.length) % songs.length;
  playUiSound('blip');
  renderSongsView();
});

document.getElementById('song-next-btn').addEventListener('click', () => {
  if (!songs.length) return;
  selectedSongIdx = (selectedSongIdx + 1) % songs.length;
  playUiSound('blip');
  renderSongsView();
});

document.getElementById('btn-launch-song').addEventListener('click', () => {
  launchSelectedSong();
});

document.getElementById('btn-retry-song').addEventListener('click', () => {
  launchSelectedSong();
});

document.getElementById('btn-back-songs').addEventListener('click', () => {
  showScreen('songs', 'back');
});

// ---------- Global Keyboard Navigation ----------
window.addEventListener('keydown', (e) => {
  if (isGameRunning) { // Game engine handles its own keys while running
    if (e.key === 'Enter' || e.key === ' ') e.preventDefault();
    return;
  }

  if (currentScreen === 'title') {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      showScreen('main', 'confirm');
    }
    return;
  }

  if (currentScreen === 'main') {
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      playUiSound('blip');
      updateMainMenuFocus(mainMenuFocusIdx + 1);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      playUiSound('blip');
      updateMainMenuFocus(mainMenuFocusIdx - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      mainMenuButtons[mainMenuFocusIdx]?.click();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      showScreen('title', 'back');
    }
    return;
  }

  if (currentScreen === 'songs') {
    const song = songs[selectedSongIdx];
    const diffs = song ? getDiffEntries(song) : [];
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (songs.length > 1) {
        selectedSongIdx = (selectedSongIdx - 1 + songs.length) % songs.length;
        playUiSound('blip');
        renderSongsView();
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (songs.length > 1) {
        selectedSongIdx = (selectedSongIdx + 1) % songs.length;
        playUiSound('blip');
        renderSongsView();
      }
    } else if (e.key === 'ArrowLeft' && diffs.length) {
      e.preventDefault();
      const idx = diffs.indexOf(selectedDiff);
      selectedDiff = diffs[(idx - 1 + diffs.length) % diffs.length];
      playUiSound('blip');
      renderSongsView();
    } else if (e.key === 'ArrowRight' && diffs.length) {
      e.preventDefault();
      const idx = diffs.indexOf(selectedDiff);
      selectedDiff = diffs[(idx + 1) % diffs.length];
      playUiSound('blip');
      renderSongsView();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      launchSelectedSong();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      showScreen('main', 'back');
    }
    return;
  }

  if (currentScreen === 'howto' || currentScreen === 'settings') {
    if (e.key === 'Escape') {
      e.preventDefault();
      showScreen('main', 'back');
    }
    return;
  }

  if (currentScreen === 'results') {
    if (e.key === 'Escape') {
      e.preventDefault();
      showScreen('songs', 'back');
    } else if (e.key === 'Enter' && document.activeElement !== document.getElementById('btn-back-songs')) {
      e.preventDefault();
      launchSelectedSong();
    }
  }
});

// ---------- Animated Concert Background Canvas (~162 BPM) ----------
const bgCanvas = document.getElementById('bg');
const bgCtx = bgCanvas.getContext('2d');
const CONCERT_BPM = 162;
const BEAT_SEC = 60 / CONCERT_BPM;

const particles = Array.from({ length: 42 }, (_, i) => ({
  x: (i * 0.024) % 1,
  y: (i * 0.071) % 1,
  r: 1.5 + (i % 4) * 1.1,
  vx: ((i % 2 === 0 ? 1 : -1) * (0.008 + (i % 5) * 0.003)),
  vy: -0.015 - (i % 6) * 0.006,
  hue: [328, 186, 48, 275][i % 4],
}));

const crowdHeads = Array.from({ length: 38 }, (_, i) => ({
  xFrac: (i + 0.5) / 38,
  size: 16 + (i * 13) % 12,
  phase: (i * 0.85) % (Math.PI * 2),
  armUp: i % 3 === 0,
}));

function resizeBg() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  bgCanvas.width = Math.floor(window.innerWidth * dpr);
  bgCanvas.height = Math.floor(window.innerHeight * dpr);
}
window.addEventListener('resize', resizeBg);
resizeBg();

let lastBgTime = performance.now();

function drawConcertBg(nowMs) {
  requestAnimationFrame(drawConcertBg);
  // Pause background animation while a game is running
  if (isGameRunning) {
    lastBgTime = nowMs;
    return;
  }

  const dt = Math.min(0.05, (nowMs - lastBgTime) / 1000);
  lastBgTime = nowMs;
  const t = nowMs / 1000;

  const w = bgCanvas.width;
  const h = bgCanvas.height;
  if (!w || !h) return;

  // Beat pulse at ~162 BPM
  const beatPhase = (t / BEAT_SEC) % 1;
  const beatPulse = Math.pow(1 - beatPhase, 2.4);

  // 1. Deep stage gradient sky
  const skyGrad = bgCtx.createLinearGradient(0, 0, 0, h);
  skyGrad.addColorStop(0, '#070510');
  skyGrad.addColorStop(0.55, '#120a28');
  skyGrad.addColorStop(1, '#1c0b2b');
  bgCtx.fillStyle = skyGrad;
  bgCtx.fillRect(0, 0, w, h);

  // 2. Sweeping spotlight beams from top rig
  const beams = [
    { x: w * 0.18, angle: Math.sin(t * 0.7) * 0.38 + 0.15, color: '255, 30, 138' },
    { x: w * 0.38, angle: Math.cos(t * 0.55) * 0.35 - 0.05, color: '0, 240, 255' },
    { x: w * 0.62, angle: Math.sin(t * 0.62 + 1.4) * 0.35 + 0.05, color: '255, 225, 77' },
    { x: w * 0.82, angle: Math.cos(t * 0.75 + 2.1) * 0.38 - 0.15, color: '168, 78, 255' },
  ];

  bgCtx.save();
  bgCtx.globalCompositeOperation = 'screen';
  for (const b of beams) {
    bgCtx.save();
    bgCtx.translate(b.x, -20);
    bgCtx.rotate(b.angle);
    const beamLen = h * 1.25;
    const spread = w * 0.18;
    const grad = bgCtx.createLinearGradient(0, 0, 0, beamLen);
    const alpha = 0.14 + beatPulse * 0.08;
    grad.addColorStop(0, `rgba(${b.color}, ${alpha})`);
    grad.addColorStop(0.7, `rgba(${b.color}, ${alpha * 0.25})`);
    grad.addColorStop(1, `rgba(${b.color}, 0)`);

    bgCtx.fillStyle = grad;
    bgCtx.beginPath();
    bgCtx.moveTo(-16, 0);
    bgCtx.lineTo(16, 0);
    bgCtx.lineTo(spread, beamLen);
    bgCtx.lineTo(-spread, beamLen);
    bgCtx.closePath();
    bgCtx.fill();
    bgCtx.restore();
  }

  // 3. Equalizer bars pulsing at 162 BPM across stage horizon
  const barCount = 36;
  const eqBaseY = h * 0.88;
  const totalEqW = w * 0.84;
  const startX = (w - totalEqW) / 2;
  const stepX = totalEqW / barCount;
  const barW = stepX * 0.64;

  for (let i = 0; i < barCount; i++) {
    const centerDist = 1 - Math.abs((i / (barCount - 1)) * 2 - 1);
    const wave1 = Math.sin(t * 5.2 + i * 0.45) * 0.5 + 0.5;
    const wave2 = Math.cos(t * 8.4 - i * 0.3) * 0.5 + 0.5;
    const energy = (0.18 + wave1 * 0.42 + wave2 * 0.2 + beatPulse * 0.35) * (0.45 + centerDist * 0.65);
    const barH = Math.max(8, energy * h * 0.26);

    const x = startX + i * stepX;
    const y = eqBaseY - barH;
    const barGrad = bgCtx.createLinearGradient(0, eqBaseY, 0, y);
    barGrad.addColorStop(0, 'rgba(255, 30, 138, 0.55)');
    barGrad.addColorStop(0.6, 'rgba(0, 240, 255, 0.55)');
    barGrad.addColorStop(1, 'rgba(255, 225, 77, 0.85)');

    bgCtx.fillStyle = barGrad;
    bgCtx.fillRect(x, y, barW, barH);
  }

  // 4. Drifting neon sparks / smoke particles
  for (const p of particles) {
    p.x = (p.x + p.vx * dt + 1) % 1;
    p.y = (p.y + p.vy * dt + 1) % 1;
    const px = p.x * w;
    const py = p.y * h;
    const radius = p.r * (1 + beatPulse * 0.35);

    bgCtx.fillStyle = `hsla(${p.hue}, 95%, 65%, 0.55)`;
    bgCtx.beginPath();
    bgCtx.arc(px, py, radius, 0, Math.PI * 2);
    bgCtx.fill();
  }
  bgCtx.restore();

  // 5. Subtle crowd silhouette bouncing at the bottom
  const floorY = h;
  bgCtx.fillStyle = '#05040b';
  bgCtx.fillRect(0, h * 0.91, w, h * 0.1);

  for (const c of crowdHeads) {
    const cx = c.xFrac * w;
    const bounce = Math.abs(Math.sin(t * (Math.PI / BEAT_SEC) + c.phase)) * (6 + beatPulse * 7);
    const headY = h * 0.91 - bounce;
    const r = c.size * (w / 1280 + 0.4) * 0.55;

    // Shoulders
    bgCtx.beginPath();
    bgCtx.arc(cx, headY + r * 1.7, r * 1.7, Math.PI, 0);
    bgCtx.fill();

    // Head
    bgCtx.beginPath();
    bgCtx.arc(cx, headY, r, 0, Math.PI * 2);
    bgCtx.fill();

    // Raised hand / rock gesture silhouette
    if (c.armUp) {
      bgCtx.lineWidth = Math.max(3, r * 0.42);
      bgCtx.strokeStyle = '#05040b';
      bgCtx.beginPath();
      bgCtx.moveTo(cx + r * 0.9, headY + r * 0.8);
      bgCtx.lineTo(cx + r * 1.35, headY - r * 1.4 - bounce * 0.3);
      bgCtx.stroke();
    }
  }
}

// ---------- Boot ----------
syncSettingsControls();
initSongs();
configureCamera(settings.camera);
requestAnimationFrame(drawConcertBg);
