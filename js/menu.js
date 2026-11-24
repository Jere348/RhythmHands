// Menu & UI Controller for RhythmHands — minimal fluid layout, scroll wheel + live song preview, BGM.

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
import { studioAudio } from './audio.js';
import { vizManager } from './visualizer.js';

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
  easy:   { label: 'Fácil',   level: 1, order: 1 },
  normal: { label: 'Medio',   level: 2, order: 2 },
  hard:   { label: 'Difícil', level: 3, order: 3 },
};
const MODE_LABEL = { melody: '2 Dedos', classic: 'Clásico' };

// ---------- State ----------
let currentScreen = 'title';
let isGameRunning = false;
let songs = [];
let selectedSongIdx = 0;
let selectedDiff = 'normal';
let selectedMode = 'melody';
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
const bgAlbumBlur = document.getElementById('bg-album-blur');
const bgVizEl = document.getElementById('bg-viz');
const previewEqEl = document.getElementById('preview-eq');
const prepareOverlay = document.getElementById('prepare-overlay');
const audioToggleBtn = document.getElementById('btn-audio-toggle');
const audioIcoSvg = document.getElementById('audio-ico-svg');

// ---------- Audio Unlock & Toggle ----------
function syncAudioUI() {
  const muted = studioAudio.isMuted();
  audioToggleBtn.classList.toggle('is-muted', muted);
  audioIcoSvg.innerHTML = `<use href="${muted ? '#ico-mute' : '#ico-volume'}"/>`;
}

function unlockAudioOnce() {
  studioAudio.unlock();
  vizManager.ensureBg(bgVizEl, studioAudio);
  if (currentScreen === 'songs' && songs[selectedSongIdx]) {
    studioAudio.playSongPreview(songs[selectedSongIdx]);
    vizManager.setScreen('songs', { previewEl: previewEqEl, studioAudio });
  }
  syncAudioUI();
}
window.addEventListener('pointerdown', unlockAudioOnce, { once: true });
window.addEventListener('keydown', unlockAudioOnce, { once: true });

audioToggleBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  studioAudio.toggleMute();
  if (!studioAudio.isMuted()) {
    if (currentScreen === 'songs' && songs[selectedSongIdx]) studioAudio.playSongPreview(songs[selectedSongIdx]);
    else studioAudio.startMenuBgm();
    studioAudio.playSfx('switch');
  }
  syncAudioUI();
});

// ---------- Persistence ----------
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
  try { localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings)); } catch {}
}

function loadBestRecords() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_BEST) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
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
  try { localStorage.setItem(STORAGE_BEST, JSON.stringify(bestRecords)); } catch {}
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// ---------- Camera Status (shown cleanly inside Settings only) ----------
let latestCameraStatus = { state: 'loading', message: 'Iniciando…', stats: null };

onCameraStatus((status) => {
  latestCameraStatus = status;
  if (currentScreen === 'settings') syncCameraPreview();
  if (status.state === 'ready' && settings.camera.source === 'webcam') {
    refreshWebcamList().catch(() => {});
  }
});

// ---------- Screen Navigation ----------
function showScreen(name, sound = 'confirm') {
  if (!screens[name]) return;
  studioAudio.unlock();
  if (sound) studioAudio.playSfx(sound);

  const prevScreen = currentScreen;
  currentScreen = name;
  document.body.dataset.screen = name;
  for (const [key, el] of Object.entries(screens)) {
    const active = key === name;
    el.hidden = !active;
    el.classList.toggle('is-active', active);
  }
  topBrand.hidden = name === 'title' || name === 'main';
  bgAlbumBlur.classList.toggle('is-visible', name === 'songs');
  vizManager.ensureBg(bgVizEl, studioAudio);
  vizManager.setScreen(name, { previewEl: previewEqEl, studioAudio });

  if (prevScreen === 'settings' && name !== 'settings') stopSettingsPreview();
  if (prevScreen === 'songs' && name !== 'songs') studioAudio.stopSongPreview({ restoreBgm: true });

  if (name === 'main') {
    updateMainMenuFocus(mainMenuFocusIdx);
  } else if (name === 'songs') {
    renderSongsView({ scrollToActive: true, triggerPreview: true });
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
  syncAudioUI();
}

// ---------- Main Menu ----------
const mainMenuButtons = Array.from(document.querySelectorAll('#screen-main .menu-item'));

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
      studioAudio.playSfx('tick');
    }
  });
});

// ---------- Song Selection Scroll Wheel + Dynamic Backdrop + Live Preview ----------
function getDiffEntries(song) {
  const charts = song?.charts || {};
  return Object.keys(charts).sort((a, b) => (DIFF_META[a]?.order ?? 99) - (DIFF_META[b]?.order ?? 99));
}

function diffLabel(diffKey) { return DIFF_META[diffKey]?.label || diffKey; }
function diffLevel(diffKey) { return DIFF_META[diffKey]?.level || 2; }

async function initSongs() {
  const errBox = document.getElementById('song-error-box');
  try {
    songs = await listSongs();
    if (!songs.length) throw new Error('Sin pistas');
    errBox.hidden = true;
    selectedSongIdx = 0;
    const diffs = getDiffEntries(songs[0]);
    selectedDiff = diffs.includes('normal') ? 'normal' : (diffs[0] || 'easy');
    renderSongsView({ scrollToActive: false, triggerPreview: false });
  } catch (err) {
    errBox.hidden = false;
    errBox.textContent = err.message;
    document.getElementById('btn-launch-song').disabled = true;
  }
}

let previewDebounceTimer = null;
function scheduleSongPreview(song) {
  clearTimeout(previewDebounceTimer);
  if (currentScreen !== 'songs' || !song) return;
  previewDebounceTimer = setTimeout(() => {
    if (currentScreen === 'songs' && !isGameRunning) {
      studioAudio.playSongPreview(song);
      syncAudioUI();
    }
  }, 110);
}

function selectSongIndex(nextIdx, { playTick = true } = {}) {
  if (!songs.length) return;
  const wrapped = ((nextIdx % songs.length) + songs.length) % songs.length;
  const changed = wrapped !== selectedSongIdx;
  selectedSongIdx = wrapped;
  if (playTick) studioAudio.playSfx('tick');
  renderSongsView({ scrollToActive: true, triggerPreview: changed || !studioAudio.previewActive });
}

function renderSongsView({ scrollToActive = false, triggerPreview = false } = {}) {
  const listEl = document.getElementById('song-list');
  const counterEl = document.getElementById('song-counter');
  const launchBtn = document.getElementById('btn-launch-song');

  if (!songs.length) {
    listEl.innerHTML = '';
    counterEl.textContent = '00 / 00';
    launchBtn.disabled = true;
    return;
  }

  launchBtn.disabled = false;
  selectedSongIdx = ((selectedSongIdx % songs.length) + songs.length) % songs.length;
  const song = songs[selectedSongIdx];
  counterEl.textContent = `${String(selectedSongIdx + 1).padStart(2, '0')} / ${String(songs.length).padStart(2, '0')}`;

  listEl.innerHTML = '';
  let activeCardEl = null;

  songs.forEach((s, idx) => {
    const isSel = idx === selectedSongIdx;
    const card = document.createElement('div');
    card.className = `song-card${isSel ? ' is-selected' : ''}`;
    card.setAttribute('role', 'option');
    card.setAttribute('aria-selected', isSel ? 'true' : 'false');
    card.dataset.songIdx = String(idx);
    card.tabIndex = 0;

    const thumb = document.createElement('div');
    thumb.className = 'song-card-thumb';
    const thumbTxt = document.createElement('span');
    thumbTxt.textContent = (s.title || s.id).slice(0, 6).toUpperCase();
    thumb.appendChild(thumbTxt);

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
    artistEl.textContent = s.artist || '';
    info.append(titleEl, artistEl);

    const right = document.createElement('div');
    right.className = 'song-card-right';
    const bpmEl = document.createElement('span');
    bpmEl.className = 'song-card-bpm';
    bpmEl.textContent = `${s.bpm || 120}`;
    right.appendChild(bpmEl);

    if (isSel) {
      const bars = document.createElement('span');
      bars.className = 'song-card-playing';
      bars.innerHTML = '<i></i><i></i><i></i>';
      right.appendChild(bars);
      activeCardEl = card;
    }

    card.append(thumb, info, right);
    card.addEventListener('click', () => {
      if (selectedSongIdx !== idx) selectSongIndex(idx, { playTick: true });
      else if (!studioAudio.previewActive) scheduleSongPreview(s);
    });
    listEl.appendChild(card);
  });

  if (scrollToActive && activeCardEl) {
    activeCardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // Update Hero & Dynamic Blurred Album Backdrop
  document.getElementById('detail-title').textContent = song.title || song.id;
  document.getElementById('detail-artist').textContent = song.artist || '';
  document.getElementById('detail-bpm').textContent = song.bpm || 120;

  const coverImg = document.getElementById('detail-cover-img');
  const coverFallback = document.getElementById('detail-cover-fallback');
  document.getElementById('detail-cover-title').textContent = (song.title || song.id).toUpperCase();

  if (song.cover) {
    const coverUrl = `songs/${song.id}/${song.cover}`;
    bgAlbumBlur.style.backgroundImage = `url("${coverUrl}")`;
    coverImg.hidden = false;
    coverFallback.hidden = true;
    coverImg.onload = () => { coverImg.hidden = false; coverFallback.hidden = true; };
    coverImg.onerror = () => { coverImg.hidden = true; coverFallback.hidden = false; bgAlbumBlur.style.backgroundImage = ''; };
    coverImg.src = coverUrl;
  } else {
    bgAlbumBlur.style.backgroundImage = '';
    coverImg.hidden = true;
    coverFallback.hidden = false;
  }

  // Difficulty pills
  const diffs = getDiffEntries(song);
  if (!diffs.includes(selectedDiff)) {
    selectedDiff = diffs.includes('normal') ? 'normal' : (diffs[0] || 'easy');
  }

  const diffPicker = document.getElementById('diff-picker');
  diffPicker.innerHTML = '';
  diffs.forEach((dKey) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `diff-btn${dKey === selectedDiff ? ' is-active' : ''}`;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', dKey === selectedDiff ? 'true' : 'false');

    const nameSpan = document.createElement('span');
    nameSpan.textContent = diffLabel(dKey);

    const pips = document.createElement('span');
    pips.className = 'diff-pips';
    const lv = diffLevel(dKey);
    for (let k = 1; k <= 3; k++) {
      const pip = document.createElement('i');
      if (k <= lv) pip.className = 'is-lit';
      pips.appendChild(pip);
    }

    btn.append(nameSpan, pips);
    btn.addEventListener('click', () => {
      if (selectedDiff !== dKey) {
        selectedDiff = dKey;
        studioAudio.playSfx('switch');
        renderSongsView({ scrollToActive: false, triggerPreview: false });
      }
    });
    diffPicker.appendChild(btn);
  });

  // Sync mode pills
  document.querySelectorAll('#mode-picker .pill-btn').forEach((btn) => {
    const active = btn.dataset.mode === selectedMode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  });

  // Record strip (only shown when a score exists)
  const rec = bestRecords[bestRecordKey(song.id, selectedDiff, selectedMode)];
  const recordStrip = document.getElementById('record-strip');
  const rankBadge = document.getElementById('best-rank-badge');
  const scoreVal = document.getElementById('best-score-val');
  const accVal = document.getElementById('best-acc-val');

  if (rec) {
    if (recordStrip) recordStrip.hidden = false;
    rankBadge.textContent = rec.rank || '—';
    scoreVal.textContent = Number(rec.score || 0).toLocaleString('es-ES');
    accVal.textContent = `${Number(rec.accuracy || 0).toFixed(1)}%`;
  } else {
    if (recordStrip) recordStrip.hidden = true;
    rankBadge.textContent = '';
    scoreVal.textContent = '';
    accVal.textContent = '';
  }

  if (triggerPreview) scheduleSongPreview(song);
}

// Mouse wheel scrolling anywhere on the Song Select screen!
let wheelLockUntil = 0;
screens.songs?.addEventListener('wheel', (e) => {
  if (currentScreen !== 'songs' || !songs.length) return;
  e.preventDefault();
  const now = performance.now();
  if (now < wheelLockUntil) return;
  wheelLockUntil = now + 130;
  selectSongIndex(selectedSongIdx + (e.deltaY > 0 ? 1 : -1), { playTick: true });
}, { passive: false });

const songListScrollEl = document.getElementById('song-list');
let scrollSnapTimer = null;
songListScrollEl?.addEventListener('scroll', () => {
  if (currentScreen !== 'songs' || songs.length <= 1) return;
  clearTimeout(scrollSnapTimer);
  scrollSnapTimer = setTimeout(() => {
    const boxRect = songListScrollEl.getBoundingClientRect();
    const centerY = boxRect.top + boxRect.height / 2;
    let closestIdx = selectedSongIdx;
    let bestDist = Infinity;
    songListScrollEl.querySelectorAll('.song-card').forEach((card) => {
      const r = card.getBoundingClientRect();
      const d = Math.abs((r.top + r.height / 2) - centerY);
      if (d < bestDist) { bestDist = d; closestIdx = Number(card.dataset.songIdx); }
    });
    if (closestIdx !== selectedSongIdx) selectSongIndex(closestIdx, { playTick: true });
  }, 120);
});

// ---------- Launch Game & Results ----------
async function launchSelectedSong() {
  if (isGameRunning || !songs.length) return;
  const song = songs[selectedSongIdx];
  if (!song) return;

  studioAudio.playSfx('confirm');
  studioAudio.suspendForGameplay();
  vizManager.setGameRunning(true);

  isGameRunning = true;
  document.activeElement?.blur();

  prepareOverlay.hidden = false;
  document.getElementById('prepare-subtitle').textContent = song.title || song.id;

  const briefOverlayTimer = setTimeout(() => {
    if (isGameRunning) {
      prepareOverlay.hidden = true;
      for (const el of Object.values(screens)) el.hidden = true;
      topBrand.hidden = true;
      audioToggleBtn.hidden = true;
    }
  }, 360);

  let result = null;
  try {
    result = await startGame({
      songId: song.id,
      diff: selectedDiff,
      mode: selectedMode,
      speed: settings.speed,
      latency: settings.latency,
      sens: settings.sens,
    });
  } catch (err) {
    console.error('Error al iniciar partida:', err);
  } finally {
    clearTimeout(briefOverlayTimer);
    prepareOverlay.hidden = true;
    audioToggleBtn.hidden = false;
    isGameRunning = false;
    vizManager.setGameRunning(false);
  }

  if (!result || result.quit) {
    showScreen('songs', 'back');
    studioAudio.resumeAfterGameplay('songs', song);
    return;
  }

  presentResults(result, song);
  studioAudio.resumeAfterGameplay('results', null);
}

let scoreAnimFrame = 0;

function presentResults(result, song) {
  cancelAnimationFrame(scoreAnimFrame);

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
  rankEl.style.animation = 'none';
  void rankEl.offsetWidth;
  rankEl.style.animation = '';

  document.getElementById('res-song-meta').textContent =
    `${song?.title || result.songId} · ${MODE_LABEL[mode] || mode} · ${diffLabel(result.diff)}`;

  document.getElementById('res-combo').textContent = `${result.maxCombo}x`;
  document.getElementById('res-accuracy').textContent = `${result.accuracy.toFixed(1)}%`;

  document.getElementById('res-cnt-perfect').textContent = result.counts.perfect ?? 0;
  document.getElementById('res-cnt-great').textContent = result.counts.great ?? 0;
  document.getElementById('res-cnt-good').textContent = result.counts.good ?? 0;
  document.getElementById('res-cnt-miss').textContent = result.counts.miss ?? 0;

  const scoreEl = document.getElementById('res-score');
  const targetScore = Math.max(0, Math.round(result.score || 0));
  const startTime = performance.now();

  function tickScore(now) {
    const p = Math.min(1, (now - startTime) / 850);
    scoreEl.textContent = Math.round(targetScore * (1 - Math.pow(1 - p, 3))).toLocaleString('es-ES');
    if (p < 1) scoreAnimFrame = requestAnimationFrame(tickScore);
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

const camSourceButtons = Array.from(document.querySelectorAll('#cam-source-group .pill-btn'));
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
      const fpsInfo = cam.maxFps ? `${cam.maxFps} FPS` : '';
      opt.textContent = `${formatPhoneFacing(cam.facing)} #${cam.id}${fpsInfo ? ` · ${fpsInfo}` : ''}`;
      phoneCameraSelect.appendChild(opt);
    }
    const chosen = cameras.find((c) => `id:${c.id}` === prevValue)
      || cameras.find((c) => c.facing === settings.camera.phoneFacing)
      || cameras[0];
    if (chosen) {
      phoneCameraSelect.value = `id:${chosen.id}`;
      settings.camera.phoneCameraId = String(chosen.id);
      settings.camera.phoneFacing = chosen.facing === 'back' ? 'back' : 'front';
    }
  } else {
    phoneCameraSelect.innerHTML = '<option value="facing:front">Frontal</option><option value="facing:back">Trasera</option>';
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
  const labels = {
    max: maxFps >= 60 ? `Máximo (${Math.min(maxFps, 120)}+)` : 'Máximo (60+)',
    '240': '240 FPS',
    '120': '120 FPS',
    '60': '60 FPS',
    '30': '30 FPS',
  };
  for (const opt of camFpsSelect.options) {
    if (labels[opt.value]) opt.textContent = labels[opt.value];
  }
}

async function refreshWebcamList() {
  const devices = await listWebcams();
  webcamSelect.innerHTML = '<option value="">Automática</option>';
  for (const dev of devices) {
    const opt = document.createElement('option');
    opt.value = dev.deviceId;
    opt.textContent = dev.label;
    webcamSelect.appendChild(opt);
  }
  webcamSelect.value = (settings.camera.deviceId && devices.some((d) => d.deviceId === settings.camera.deviceId))
    ? settings.camera.deviceId
    : '';
}

async function refreshPhoneProbe({ autoConnect = false } = {}) {
  if (!isPhoneCameraSupported()) {
    setPhoneStatusUI('error', 'Solo Electron');
    return null;
  }
  setPhoneStatusUI('loading', 'Buscando USB…');
  try {
    const res = await probePhoneCamera();
    lastPhoneProbe = res;
    if (res.status === 'ready') {
      populatePhoneCameraSelect(res.cameras);
      updateFpsOptionHints();
      setPhoneStatusUI('ready', res.device?.name || 'Celular listo');
      saveSettings();
      if (autoConnect && settings.camera.source === 'phone') await applyCameraConfig();
    } else if (res.status === 'unauthorized') {
      setPhoneStatusUI('warn', res.message);
    } else {
      setPhoneStatusUI('error', res.message || 'Sin celular USB');
    }
    return res;
  } catch (err) {
    setPhoneStatusUI('error', err.message);
    return null;
  }
}

async function applyCameraConfig() {
  saveSettings();
  syncSettingsControls();
  const res = await configureCamera(settings.camera);
  if (currentScreen === 'settings') {
    syncCameraPreview();
    if (res?.ok && settings.camera.source === 'webcam') refreshWebcamList().catch(() => {});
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
    previewPlaceholder.textContent = latestCameraStatus.state === 'loading'
      ? 'Conectando…'
      : (latestCameraStatus.message || 'Sin señal');
  }

  camLiveBadge.classList.remove('is-high-fps', 'is-error');
  if (latestCameraStatus.state === 'error') {
    camLiveBadge.classList.add('is-error');
    camLiveBadge.textContent = 'OFF';
    previewDeviceEl.textContent = '—';
    previewMetricsEl.textContent = '';
    return;
  }
  if (latestCameraStatus.state === 'loading' || !stats) {
    camLiveBadge.textContent = 'SYNC';
    previewDeviceEl.textContent = '';
    previewMetricsEl.textContent = '';
    return;
  }

  const camFps = Math.round(stats.cameraFps || stats.requestedFps || 0);
  const handFps = Math.round(stats.fps || 0);
  const resText = stats.width && stats.height ? `${stats.width}x${stats.height}` : '';
  if (camFps >= 58) camLiveBadge.classList.add('is-high-fps');
  camLiveBadge.textContent = camFps > 0 ? `${camFps} FPS` : 'OK';
  previewDeviceEl.textContent = stats.deviceLabel || '';
  previewMetricsEl.textContent = [resText, handFps ? `${handFps} FPS` : '', stats.delegate].filter(Boolean).join(' · ');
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
  speedOut.textContent = `${Number(settings.speed).toFixed(1)}x`;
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
  phoneTorchLabel.textContent = phoneTorchInput.checked ? 'Linterna trasera' : 'Linterna apagada';
  camMirrorInput.checked = cam.mirror !== false;
  camMirrorLabel.textContent = camMirrorInput.checked ? 'Sí' : 'No';
  previewVideo.classList.toggle('is-mirrored', camMirrorInput.checked);
  updateFpsOptionHints();
}

camSourceButtons.forEach((btn) => {
  btn.addEventListener('click', async () => {
    const nextSource = btn.dataset.camSource === 'phone' ? 'phone' : 'webcam';
    if (settings.camera.source === nextSource && latestCameraStatus.state === 'ready') return;
    studioAudio.playSfx('switch');
    settings.camera.source = nextSource;
    saveSettings();
    syncSettingsControls();
    if (nextSource === 'phone') {
      const probe = await refreshPhoneProbe({ autoConnect: true });
      if (!probe || probe.status !== 'ready') await applyCameraConfig();
    } else {
      await refreshWebcamList();
      await applyCameraConfig();
    }
  });
});

webcamSelect.addEventListener('change', () => {
  studioAudio.playSfx('switch');
  settings.camera.deviceId = webcamSelect.value;
  if (settings.camera.source === 'webcam') applyCameraConfig();
  else saveSettings();
});

document.getElementById('btn-refresh-webcams').addEventListener('click', () => {
  studioAudio.playSfx('tick');
  refreshWebcamList().catch(() => {});
});

document.getElementById('btn-probe-phone').addEventListener('click', async () => {
  studioAudio.playSfx('tick');
  const probe = await refreshPhoneProbe({ autoConnect: true });
  if (!probe || probe.status !== 'ready') syncCameraPreview();
});

phoneCameraSelect.addEventListener('change', () => {
  studioAudio.playSfx('switch');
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
  studioAudio.playSfx('switch');
  settings.camera.rotation = Number(phoneRotationSelect.value) || 0;
  if (settings.camera.source === 'phone') applyCameraConfig();
  else saveSettings();
});

phoneTorchInput.addEventListener('change', () => {
  studioAudio.playSfx('switch');
  settings.camera.phoneTorch = phoneTorchInput.checked;
  saveSettings();
  syncSettingsControls();
  if (settings.camera.source === 'phone' && settings.camera.phoneFacing === 'back') applyCameraConfig();
});

camFpsSelect.addEventListener('change', () => {
  studioAudio.playSfx('switch');
  const val = camFpsSelect.value;
  settings.camera.targetFps = val === 'max' ? 'max' : Number(val) || 'max';
  applyCameraConfig();
});

camMirrorInput.addEventListener('change', () => {
  studioAudio.playSfx('switch');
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
  studioAudio.playSfx('switch');
});

// ---------- Click & Keyboard Listeners ----------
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
    else if (action === 'quit-app') { studioAudio.playSfx('back'); window.close(); }
  });
});

document.querySelectorAll('#mode-picker .pill-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const nextMode = btn.dataset.mode === 'classic' ? 'classic' : 'melody';
    if (selectedMode !== nextMode) {
      selectedMode = nextMode;
      studioAudio.playSfx('switch');
      renderSongsView({ scrollToActive: false, triggerPreview: false });
    }
  });
});

document.getElementById('song-prev-btn').addEventListener('click', () => selectSongIndex(selectedSongIdx - 1));
document.getElementById('song-next-btn').addEventListener('click', () => selectSongIndex(selectedSongIdx + 1));
document.getElementById('btn-launch-song').addEventListener('click', () => launchSelectedSong());
document.getElementById('btn-retry-song').addEventListener('click', () => launchSelectedSong());
document.getElementById('btn-back-songs').addEventListener('click', () => showScreen('songs', 'back'));

window.addEventListener('keydown', (e) => {
  if (isGameRunning) {
    if (e.key === 'Enter' || e.key === ' ') e.preventDefault();
    return;
  }
  if (currentScreen === 'title') {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showScreen('main', 'confirm'); }
    return;
  }
  if (currentScreen === 'main') {
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); studioAudio.playSfx('tick'); updateMainMenuFocus(mainMenuFocusIdx + 1); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); studioAudio.playSfx('tick'); updateMainMenuFocus(mainMenuFocusIdx - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); mainMenuButtons[mainMenuFocusIdx]?.click(); }
    else if (e.key === 'Escape') { e.preventDefault(); showScreen('title', 'back'); }
    return;
  }
  if (currentScreen === 'songs') {
    const song = songs[selectedSongIdx];
    const diffs = song ? getDiffEntries(song) : [];
    if (e.key === 'ArrowUp') { e.preventDefault(); if (songs.length > 1) selectSongIndex(selectedSongIdx - 1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); if (songs.length > 1) selectSongIndex(selectedSongIdx + 1); }
    else if (e.key === 'ArrowLeft' && diffs.length) {
      e.preventDefault();
      selectedDiff = diffs[(diffs.indexOf(selectedDiff) - 1 + diffs.length) % diffs.length];
      studioAudio.playSfx('switch');
      renderSongsView({ scrollToActive: false, triggerPreview: false });
    } else if (e.key === 'ArrowRight' && diffs.length) {
      e.preventDefault();
      selectedDiff = diffs[(diffs.indexOf(selectedDiff) + 1) % diffs.length];
      studioAudio.playSfx('switch');
      renderSongsView({ scrollToActive: false, triggerPreview: false });
    } else if (e.key === 'Enter') { e.preventDefault(); launchSelectedSong(); }
    else if (e.key === 'Escape') { e.preventDefault(); showScreen('main', 'back'); }
    return;
  }
  if (currentScreen === 'howto' || currentScreen === 'settings') {
    if (e.key === 'Escape') { e.preventDefault(); showScreen('main', 'back'); }
    return;
  }
  if (currentScreen === 'results') {
    if (e.key === 'Escape') { e.preventDefault(); showScreen('songs', 'back'); }
    else if (e.key === 'Enter' && document.activeElement !== document.getElementById('btn-back-songs')) { e.preventDefault(); launchSelectedSong(); }
  }
});

// ---------- Boot & Logarithmic Audio Visualizers ----------
document.body.dataset.screen = 'title';
window.reloadVisualizerTheme = () => vizManager.reloadTheme();
window.__rhVizDiag = () => vizManager.getDiagnostics();

syncSettingsControls();
syncAudioUI();
initSongs();
configureCamera(settings.camera);
studioAudio.unlock();
vizManager.ensureBg(bgVizEl, studioAudio);
vizManager.setScreen('title', { previewEl: previewEqEl, studioAudio });
