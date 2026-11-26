// Reactive Svelte 5 App Store ($state / $derived) coordinating navigation, songs,
// settings, camera configuration, studio audio, and gameplay launches.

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
} from '../engine/game.js';
import { audioEngine } from '../engine/audio.ts';

const STORAGE_SETTINGS = 'rh-settings';
const STORAGE_BEST = 'rh-best';

export const DEFAULT_CAMERA = {
  source: 'webcam',
  deviceId: '',
  phoneCameraId: 'auto',
  phoneFacing: 'front',
  phoneTorch: true,
  targetFps: 'max',
  rotation: 0,
  mirror: true,
};

export const DEFAULT_SETTINGS = {
  speed: 1,
  latency: 60,
  sens: 1.2,
  camera: { ...DEFAULT_CAMERA },
};

export const DIFF_META = {
  easy: { label: 'Fácil', level: 1, order: 1 },
  normal: { label: 'Medio', level: 2, order: 2 },
  hard: { label: 'Difícil', level: 3, order: 3 },
};

export const MODE_LABEL = { melody: '2 Dedos', classic: 'Clásico' };

export function diffLabel(diffKey) { return DIFF_META[diffKey]?.label || diffKey; }
export function diffLevel(diffKey) { return DIFF_META[diffKey]?.level || 2; }
export function getDiffEntries(song) {
  const charts = song?.charts || {};
  return Object.keys(charts).sort((a, b) => (DIFF_META[a]?.order ?? 99) - (DIFF_META[b]?.order ?? 99));
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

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

function loadBestRecords() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_BEST) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, r]) => r && Number.isFinite(r.score) && r.score >= 0));
  } catch {
    return {};
  }
}

export function bestRecordKey(songId, diff, mode) {
  return mode === 'classic' ? `${songId}:${diff}` : `${songId}:${mode}:${diff}`;
}

class AppStore {
  screen = $state('title');
  isGameRunning = $state(false);
  hideUIForGame = $state(false);
  prepareTitle = $state('');
  showPrepare = $state(false);

  songs = $state([]);
  songError = $state('');
  selectedSongIdx = $state(0);
  selectedDiff = $state('normal');
  selectedMode = $state('melody');
  mainMenuFocusIdx = $state(0);

  settings = $state(loadSettings());
  bestRecords = $state(loadBestRecords());
  audioMuted = $state(audioEngine.isMuted());

  cameraStatus = $state({ state: 'loading', message: 'Iniciando…', stats: null });
  webcams = $state([]);
  phoneProbe = $state(null);
  phoneStatus = $state({ kind: 'loading', text: 'Buscando USB…' });

  lastResult = $state(null);

  #previewTimer = null;
  #booted = false;

  currentSong = $derived(this.songs[this.selectedSongIdx] || null);
  currentCoverUrl = $derived(
    this.currentSong?.cover ? `songs/${this.currentSong.id}/${this.currentSong.cover}` : '',
  );
  currentDiffs = $derived(getDiffEntries(this.currentSong));
  currentBestRecord = $derived(
    this.currentSong
      ? this.bestRecords[bestRecordKey(this.currentSong.id, this.selectedDiff, this.selectedMode)] || null
      : null,
  );

  boot() {
    if (this.#booted) return;
    this.#booted = true;
    document.body.dataset.screen = this.screen;

    onCameraStatus((status) => {
      this.cameraStatus = status;
      if (status.state === 'ready' && this.settings.camera.source === 'webcam') {
        this.refreshWebcams().catch(() => { });
      }
    });

    this.initSongs();
    configureCamera({ ...this.settings.camera });
    audioEngine.unlock();
    this.audioMuted = audioEngine.isMuted();
  }

  saveSettings() {
    try { localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(this.settings)); } catch { }
  }

  saveBestRecord(songId, diff, record, mode = this.selectedMode) {
    const key = bestRecordKey(songId, diff, mode);
    this.bestRecords = { ...this.bestRecords, [key]: record };
    try { localStorage.setItem(STORAGE_BEST, JSON.stringify(this.bestRecords)); } catch { }
  }

  unlockAudio() {
    audioEngine.unlock();
    if (this.screen === 'songs' && this.currentSong && !this.isGameRunning) {
      audioEngine.playSongPreview(this.currentSong);
    }
    this.audioMuted = audioEngine.isMuted();
  }

  toggleAudio() {
    audioEngine.toggleMute();
    this.audioMuted = audioEngine.isMuted();
    if (!this.audioMuted) {
      if (this.screen === 'songs' && this.currentSong) audioEngine.playSongPreview(this.currentSong);
      else audioEngine.startMenuBgm();
      audioEngine.playSfx('switch');
    }
  }

  showScreen(name, sound = 'confirm') {
    audioEngine.unlock();
    if (sound) audioEngine.playSfx(sound);

    const prev = this.screen;
    this.screen = name;
    document.body.dataset.screen = name;

    if (prev === 'songs' && name !== 'songs') {
      clearTimeout(this.#previewTimer);
      audioEngine.stopSongPreview({ restoreBgm: true });
    }

    if (name === 'songs' && this.currentSong) {
      this.scheduleSongPreview(this.currentSong);
    } else if (name === 'settings') {
      this.refreshWebcams().catch(() => { });
      if (this.settings.camera.source === 'phone') {
        this.refreshPhoneProbe({ autoConnect: this.cameraStatus.state !== 'ready' }).catch(() => { });
      }
    }
    this.audioMuted = audioEngine.isMuted();
  }

  async initSongs() {
    try {
      const list = await listSongs();
      if (!list.length) throw new Error('Sin pistas');
      this.songs = list;
      this.songError = '';
      this.selectedSongIdx = 0;
      const diffs = getDiffEntries(list[0]);
      this.selectedDiff = diffs.includes('normal') ? 'normal' : (diffs[0] || 'easy');
    } catch (err) {
      this.songs = [];
      this.songError = err.message;
    }
  }

  scheduleSongPreview(song) {
    clearTimeout(this.#previewTimer);
    if (this.screen !== 'songs' || !song) return;
    this.#previewTimer = setTimeout(() => {
      if (this.screen === 'songs' && !this.isGameRunning) {
        audioEngine.playSongPreview(song);
        this.audioMuted = audioEngine.isMuted();
      }
    }, 110);
  }

  selectSong(nextIdx, { playTick = true } = {}) {
    if (!this.songs.length) return;
    const wrapped = ((nextIdx % this.songs.length) + this.songs.length) % this.songs.length;
    const changed = wrapped !== this.selectedSongIdx;
    this.selectedSongIdx = wrapped;

    const song = this.songs[wrapped];
    const diffs = getDiffEntries(song);
    if (!diffs.includes(this.selectedDiff)) {
      this.selectedDiff = diffs.includes('normal') ? 'normal' : (diffs[0] || 'easy');
    }

    if (playTick) audioEngine.playSfx('tick');
    if (changed || !audioEngine.previewActive) {
      this.scheduleSongPreview(song);
    }
  }

  selectMode(mode) {
    const next = mode === 'classic' ? 'classic' : 'melody';
    if (this.selectedMode !== next) {
      this.selectedMode = next;
      audioEngine.playSfx('switch');
    }
  }

  selectDiff(diff) {
    if (this.selectedDiff !== diff) {
      this.selectedDiff = diff;
      audioEngine.playSfx('switch');
    }
  }

  cycleDiff(delta) {
    const diffs = this.currentDiffs;
    if (!diffs.length) return;
    const next = diffs[(diffs.indexOf(this.selectedDiff) + delta + diffs.length) % diffs.length];
    this.selectDiff(next);
  }

  async launchSong() {
    if (this.isGameRunning || !this.currentSong) return;
    const song = this.currentSong;

    audioEngine.playSfx('confirm');
    audioEngine.suspendForGameplay();

    this.isGameRunning = true;
    this.prepareTitle = song.title || song.id;
    this.showPrepare = true;
    document.activeElement?.blur();

    const briefTimer = setTimeout(() => {
      if (this.isGameRunning) {
        this.showPrepare = false;
        this.hideUIForGame = true;
      }
    }, 360);

    let result = null;
    try {
      result = await startGame({
        songId: song.id,
        diff: this.selectedDiff,
        mode: this.selectedMode,
        speed: this.settings.speed,
        latency: this.settings.latency,
        sens: this.settings.sens,
      });
    } catch (err) {
      console.error('Error al iniciar partida:', err);
    } finally {
      clearTimeout(briefTimer);
      this.showPrepare = false;
      this.hideUIForGame = false;
      this.isGameRunning = false;
    }

    if (!result || result.quit) {
      this.showScreen('songs', 'back');
      audioEngine.resumeAfterGameplay('songs', song);
      return;
    }

    const mode = result.mode || this.selectedMode;
    const prevBest = this.bestRecords[bestRecordKey(result.songId, result.diff, mode)];
    const isNewRecord = !result.quit && !result.failed && result.score > 0
      && (!prevBest || result.score > (prevBest.score ?? -1));

    if (isNewRecord) {
      this.saveBestRecord(result.songId, result.diff, {
        score: result.score,
        rank: result.rank,
        accuracy: Math.round(result.accuracy * 10) / 10,
      }, mode);
    }

    this.lastResult = { result, song, isNewRecord };
    this.showScreen('results', isNewRecord ? 'fanfare' : 'confirm');
    audioEngine.resumeAfterGameplay('results', null);
  }

  // ---------- Settings & Camera ----------
  setCalibration(field, rawValue) {
    if (field === 'speed') this.settings.speed = clampNum(rawValue, 0.5, 3, DEFAULT_SETTINGS.speed);
    else if (field === 'latency') this.settings.latency = clampNum(rawValue, 0, 250, DEFAULT_SETTINGS.latency);
    else if (field === 'sens') this.settings.sens = clampNum(rawValue, 0.6, 3, DEFAULT_SETTINGS.sens);
    this.saveSettings();
  }

  async refreshWebcams() {
    this.webcams = await listWebcams();
    if (this.settings.camera.deviceId && !this.webcams.some((d) => d.deviceId === this.settings.camera.deviceId)) {
      this.settings.camera.deviceId = '';
    }
  }

  async refreshPhoneProbe({ autoConnect = false } = {}) {
    if (!isPhoneCameraSupported()) {
      this.phoneStatus = { kind: 'error', text: 'Solo Electron' };
      return null;
    }
    this.phoneStatus = { kind: 'loading', text: 'Buscando USB…' };
    try {
      const res = await probePhoneCamera();
      this.phoneProbe = res;
      if (res.status === 'ready') {
        const cameras = res.cameras || [];
        if (cameras.length) {
          const prevId = this.settings.camera.phoneCameraId;
          const chosen = cameras.find((c) => String(c.id) === String(prevId))
            || cameras.find((c) => c.facing === this.settings.camera.phoneFacing)
            || cameras[0];
          if (chosen) {
            this.settings.camera.phoneCameraId = String(chosen.id);
            this.settings.camera.phoneFacing = chosen.facing === 'back' ? 'back' : 'front';
          }
        }
        this.phoneStatus = { kind: 'ready', text: res.device?.name || 'Celular listo' };
        this.saveSettings();
        if (autoConnect && this.settings.camera.source === 'phone') {
          await this.applyCameraConfig();
        }
      } else if (res.status === 'unauthorized') {
        this.phoneStatus = { kind: 'warn', text: res.message };
      } else {
        this.phoneStatus = { kind: 'error', text: res.message || 'Sin celular USB' };
      }
      return res;
    } catch (err) {
      this.phoneStatus = { kind: 'error', text: err.message };
      return null;
    }
  }

  async applyCameraConfig() {
    this.saveSettings();
    const res = await configureCamera({ ...this.settings.camera });
    if (res?.ok && this.settings.camera.source === 'webcam') {
      this.refreshWebcams().catch(() => { });
    }
    return res;
  }

  async switchCameraSource(nextSource) {
    const src = nextSource === 'phone' ? 'phone' : 'webcam';
    if (this.settings.camera.source === src && this.cameraStatus.state === 'ready') return;
    audioEngine.playSfx('switch');
    this.settings.camera.source = src;
    this.saveSettings();
    if (src === 'phone') {
      const probe = await this.refreshPhoneProbe({ autoConnect: true });
      if (!probe || probe.status !== 'ready') await this.applyCameraConfig();
    } else {
      await this.refreshWebcams();
      await this.applyCameraConfig();
    }
  }

  setMirror(mirror) {
    audioEngine.playSfx('switch');
    this.settings.camera.mirror = Boolean(mirror);
    setCameraMirror(this.settings.camera.mirror);
    this.saveSettings();
  }

  setPhoneTorch(enabled) {
    audioEngine.playSfx('switch');
    this.settings.camera.phoneTorch = Boolean(enabled);
    this.saveSettings();
    if (this.settings.camera.source === 'phone' && this.settings.camera.phoneFacing === 'back') {
      this.applyCameraConfig();
    }
  }

  resetSettings() {
    this.settings = { ...DEFAULT_SETTINGS, camera: { ...DEFAULT_CAMERA } };
    this.saveSettings();
    this.applyCameraConfig();
    audioEngine.playSfx('switch');
  }

  getStream() { return getCameraStream(); }
  getStats() { return getCameraStats(); }
}

export const app = new AppStore();
