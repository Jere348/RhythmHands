import {
  listSongs,
  startGame,
  onCameraStatus,
  configureCamera,
  setCameraMirror,
  listWebcams,
  getCameraStream,
  getCameraStats,
  type CameraStatus,
  type GameResult,
  type WebcamOption,
  type SongEntry, type Difficulty,
} from '../engine/game.ts';
import type { CameraConfig, TargetFpsOption } from '../engine/hands.ts';
import { audioEngine, type SfxName } from '../engine/audio.ts';
import { jukebox } from '../engine/jukebox.ts';
import { WifiCameraReceiver, wifiCameraOrigin } from '../engine/wifi-camera.ts';
export type { SongEntry, Difficulty };

const STORAGE_SETTINGS = 'rh-settings';
const STORAGE_BEST = 'rh-best';
const STORAGE_WIFI_URL = 'rh-camera-wifi-url';
const DEFAULT_WIFI_URL = 'https://rhythmhands-camera.rhythmhands.workers.dev';
const PREVIOUS_WIFI_URL = 'https://rhythmhands-camera.steelylynx17.chatgpt.site';

export interface LaunchRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LaunchPhase = "idle" | "intro" | "reveal" | "playing";

export const LAUNCH_TIMING = { move: 750, hold: 1000, reveal: 700 } as const;

export type ScreenName = 'title' | 'main' | 'songs' | 'howto' | 'settings' | 'results';
export type CalibrationField = 'speed' | 'latency' | 'audio' | 'sens';
type WifiCameraStatus =
  | { state: 'idle' | 'starting' | 'connecting' | 'connected' }
  | { state: 'waiting'; url: string }
  | { state: 'error'; message: string };

export interface DiffMeta {
  label: string;
  level: number;
  order: number;
}

export interface AppSettings {
  speed: number;
  latency: number;
  /** audio output delay compensation, ms */
  audioOffset: number;
  sens: number;
  camera: CameraConfig;
}

export interface BestRecord {
  score: number;
  rank: GameResult['rank'];
  accuracy: number;
}

export interface LastGameSummary {
  result: GameResult;
  song: SongEntry;
  isNewRecord: boolean;
}

export const DEFAULT_CAMERA: Readonly<CameraConfig> = {
  deviceId: '',
  targetFps: 'max',
  mirror: true,
};

export const DEFAULT_SETTINGS: Readonly<AppSettings> = {
  speed: 1,
  latency: 60,
  audioOffset: 0,
  sens: 1.2,
  camera: { ...DEFAULT_CAMERA },
};

export const DIFF_META: Readonly<Record<Difficulty, DiffMeta>> = {
  EASY: { label: 'Fácil', level: 1, order: 1 },
  MEDIUM: { label: 'Medio', level: 2, order: 2 },
  HARD: { label: 'Difícil', level: 3, order: 3 },
};

export function diffLabel(diff: string): string {
  return DIFF_META[diff as Difficulty]?.label || diff;
}

export function diffLevel(diff: string): number {
  return DIFF_META[diff as Difficulty]?.level || 2;
}

export const MODE_LABEL = { melody: '2 Dedos' } as const;

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeCameraSettings(raw: Partial<CameraConfig> | null | undefined): CameraConfig {
  const src = raw ?? {};
  const allowedFps = new Set(['max', '240', '120', '60', '30']);
  const rawFps = String(src.targetFps ?? DEFAULT_CAMERA.targetFps);
  const targetFps: TargetFpsOption = allowedFps.has(rawFps)
    ? (rawFps === 'max' ? 'max' : Number(rawFps))
    : 'max';

  return {
    deviceId: typeof src.deviceId === 'string' ? src.deviceId : '',
    targetFps,
    mirror: src.mirror !== false,
  };
}

function loadSettings(): AppSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_SETTINGS) || '{}') as Partial<AppSettings>;
    return {
      speed: clampNum(raw.speed, 0.5, 3, DEFAULT_SETTINGS.speed),
      latency: clampNum(raw.latency, 0, 250, DEFAULT_SETTINGS.latency),
      audioOffset: clampNum(raw.audioOffset, -200, 500, DEFAULT_SETTINGS.audioOffset),
      sens: clampNum(raw.sens, 0.6, 3, DEFAULT_SETTINGS.sens),
      camera: sanitizeCameraSettings(raw.camera),
    };
  } catch {
    return { ...DEFAULT_SETTINGS, camera: { ...DEFAULT_CAMERA } };
  }
}

function loadBestRecords(): Record<string, BestRecord> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_BEST) || '{}') as Record<string, Partial<BestRecord> | null>;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, BestRecord> = {};
    for (const [key, rec] of Object.entries(raw)) {
      if (rec && typeof rec.score === 'number' && Number.isFinite(rec.score) && rec.score >= 0) {
        out[key] = {
          score: rec.score,
          rank: rec.rank ?? 'D',
          accuracy: typeof rec.accuracy === 'number' ? rec.accuracy : 0,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function loadWifiCameraUrl(): string {
  const defaultUrl = String(import.meta.env.VITE_PHONE_CAMERA_URL || DEFAULT_WIFI_URL);
  try {
    const saved = localStorage.getItem(STORAGE_WIFI_URL);
    if (saved && saved !== PREVIOUS_WIFI_URL && !new URL(saved).hostname.endsWith('.trycloudflare.com')) {
      return saved;
    }
  } catch {
    // An invalid or unavailable preference falls back to the bundled service.
  }
  return defaultUrl;
}

export function bestRecordKey(songId: string, diff: string): string {
  return `${songId}:melody:${diff}`;
}

class AppStore {
  screen = $state<ScreenName>('title');
  isGameRunning = $state(false);

  songs = $state<SongEntry[]>([]);
  songError = $state('');
  selectedSongIdx = $state(0);
  mainMenuFocusIdx = $state(0);

  settings = $state<AppSettings>(loadSettings());
  bestRecords = $state<Record<string, BestRecord>>(loadBestRecords());
  audioMuted = $state(audioEngine.isMuted());

  cameraStatus = $state<CameraStatus>({ state: 'loading', message: 'Iniciando…', stats: null });
  webcams = $state<WebcamOption[]>([]);
  wifiCameraUrl = $state(loadWifiCameraUrl());
  wifiCamera = $state<WifiCameraStatus>({ state: 'idle' });
  #wifiReceiver: WifiCameraReceiver | null = null;
  #usingWifiStream = false;

  lastResult = $state<LastGameSummary | null>(null);

  #previewTimer: ReturnType<typeof setTimeout> | null = null;
  #booted = false;

  currentSong = $derived<SongEntry | null>(this.songs[this.selectedSongIdx] ?? null);
  currentCoverUrl = $derived(
    this.currentSong?.cover ? `songs/${this.currentSong.id}/${this.currentSong.cover}` : '',
  );
  currentBestRecord = $derived<BestRecord | null>(
    this.currentSong
      ? this.bestRecords[bestRecordKey(this.currentSong.id, this.currentSong.difficulty)] ?? null
      : null,
  );

  launchPhase = $state<LaunchPhase>("idle");
  launchFromRect = $state<LaunchRect | null>(null);
  coverRectProvider: (() => LaunchRect | null) | null = null;

  boot(): void {
    if (this.#booted) return;
    this.#booted = true;
    document.body.dataset.screen = this.screen;

    onCameraStatus((status) => {
      this.cameraStatus = status;
      if (status.state === 'ready') {
        void this.refreshWebcams().catch(() => { });
      }
    });

    navigator.mediaDevices?.addEventListener('devicechange', this.#onDeviceChange);
    window.addEventListener('pagehide', () => this.#wifiReceiver?.close());

    void this.initSongs();
    void configureCamera({ ...this.settings.camera });
    audioEngine.unlock();
    jukebox.startMenu();
    this.audioMuted = audioEngine.isMuted();
  }

  saveSettings(): void {
    try {
      localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(this.settings));
    } catch { }
  }

  async reconnectCamera() {
    this.#closeWifiCamera();
    await this.refreshWebcams().catch(() => { });
    return configureCamera({ ...this.settings.camera }, { restartWorker: true });
  }

  #deviceChangeTimer: ReturnType<typeof setTimeout> | null = null;

  #onDeviceChange = (): void => {
    if (this.#deviceChangeTimer) clearTimeout(this.#deviceChangeTimer);
    this.#deviceChangeTimer = setTimeout(async () => {
      await this.refreshWebcams().catch(() => { });
      if (this.#wifiReceiver || this.cameraStatus.state === 'loading') return;

      const wanted = this.settings.camera.deviceId;
      const present = !wanted || this.webcams.some((d) => d.deviceId === wanted);
      const activeId = this.getStream()?.getVideoTracks()[0]?.getSettings().deviceId;

      const needsRetry = this.cameraStatus.state === 'error' && present;
      const preferredBack = Boolean(wanted) && present && activeId !== wanted;
      if (needsRetry || preferredBack) void this.applyCameraConfig();
    }, 400);
  };

  saveBestRecord(songId: string, diff: string, record: BestRecord): void {
    const key = bestRecordKey(songId, diff);
    this.bestRecords = { ...this.bestRecords, [key]: record };
    try {
      localStorage.setItem(STORAGE_BEST, JSON.stringify(this.bestRecords));
    } catch { }
  }

  unlockAudio(): void {
    audioEngine.unlock();
    if (this.screen === 'songs' && this.currentSong && !this.isGameRunning) {
      void jukebox.playSnippet(this.currentSong);
    } else {
      jukebox.startMenu();
    }
    this.audioMuted = audioEngine.isMuted();
  }

  toggleAudio(): void {
    this.audioMuted = audioEngine.toggleMute();
  }

  showScreen(name: ScreenName, sound: SfxName | '' | null = 'confirm'): void {
    audioEngine.unlock();
    if (sound) audioEngine.playSfx(sound);

    const prev = this.screen;
    this.screen = name;
    document.body.dataset.screen = name;

    if (prev === 'songs' && name !== 'songs') {
      if (this.#previewTimer) clearTimeout(this.#previewTimer);
      jukebox.stopSnippet({ restoreMenu: true });
    }

    if (name === 'songs' && this.currentSong) {
      this.scheduleSongPreview(this.currentSong);
    } else if (name === 'settings') {
      void this.refreshWebcams().catch(() => { });
    }
    this.audioMuted = audioEngine.isMuted();
  }

  async initSongs(): Promise<void> {
    try {
      const list = await listSongs();
      if (!list.length) throw new Error('Sin pistas');
      this.songs = list;
      this.songError = '';
      this.selectedSongIdx = 0;
    } catch (err) {
      this.songs = [];
      this.songError = err instanceof Error ? err.message : String(err);
    }
  }

  scheduleSongPreview(song: SongEntry): void {
    if (this.#previewTimer) clearTimeout(this.#previewTimer);
    if (this.screen !== 'songs' || !song) return;
    this.#previewTimer = setTimeout(() => {
      if (this.screen === 'songs' && !this.isGameRunning) {
        void jukebox.playSnippet(song);
        this.audioMuted = audioEngine.isMuted();
      }
    }, 110);
  }

  selectSong(nextIdx: number, { playTick = true }: { playTick?: boolean } = {}): void {
    if (!this.songs.length) return;
    const wrapped = ((nextIdx % this.songs.length) + this.songs.length) % this.songs.length;
    const changed = wrapped !== this.selectedSongIdx;
    this.selectedSongIdx = wrapped;

    if (playTick) audioEngine.playSfx('tick');
    if (changed || !jukebox.snippetActive) {
      this.scheduleSongPreview(this.songs[wrapped]!);
    }
  }

  async launchSong(): Promise<void> {
    if (this.isGameRunning || !this.currentSong) return;
    const song = this.currentSong;

    audioEngine.playSfx("confirm");
    jukebox.suspend();

    this.launchFromRect = this.coverRectProvider?.() ?? null;
    this.launchPhase = "intro";
    this.isGameRunning = true;
    (document.activeElement as HTMLElement | null)?.blur?.();

    let result: GameResult | null = null;
    try {
      result = await startGame({
        songId: song.id,
        speed: this.settings.speed,
        latency: this.settings.latency,
        audioOffset: this.settings.audioOffset,
        sens: this.settings.sens,
      });
    } catch (err) {
      console.error("Error al iniciar partida:", err);
    } finally {
      this.launchPhase = "idle";
      this.launchFromRect = null;
      this.isGameRunning = false;
    }

    if (!result || result.quit) {
      this.showScreen('songs', 'back');
      jukebox.resume('songs', song);
      return;
    }

    const prevBest = this.bestRecords[bestRecordKey(result.songId, result.diff)];
    const isNewRecord = !result.quit && !result.failed && result.score > 0
      && (!prevBest || result.score > prevBest.score);

    if (isNewRecord) {
      this.saveBestRecord(result.songId, result.diff, {
        score: result.score,
        rank: result.rank,
        accuracy: Math.round(result.accuracy * 10) / 10,
      });
    }

    this.lastResult = { result, song, isNewRecord };
    this.showScreen('results', isNewRecord ? 'fanfare' : 'confirm');
    jukebox.resume('results', null);
  }

  setCalibration(field: CalibrationField, rawValue: unknown): void {
    if (field === 'speed') this.settings.speed = clampNum(rawValue, 0.5, 3, DEFAULT_SETTINGS.speed);
    else if (field === 'latency') this.settings.latency = clampNum(rawValue, 0, 250, DEFAULT_SETTINGS.latency);
    else if (field === 'audio') this.settings.audioOffset = clampNum(rawValue, -200, 500, DEFAULT_SETTINGS.audioOffset);
    else if (field === 'sens') this.settings.sens = clampNum(rawValue, 0.6, 3, DEFAULT_SETTINGS.sens);
    this.saveSettings();
  }

  async refreshWebcams(): Promise<void> {
    this.webcams = await listWebcams();
  }

  async applyCameraConfig() {
    this.#closeWifiCamera();
    this.saveSettings();
    const res = await configureCamera({ ...this.settings.camera });
    if (res?.ok) {
      void this.refreshWebcams().catch(() => { });
    }
    return res;
  }

  startWifiCamera(): void {
    const wasUsingWifi = this.#usingWifiStream;
    this.#closeWifiCamera();
    if (wasUsingWifi) void configureCamera({ ...this.settings.camera });
    try {
      const origin = wifiCameraOrigin(this.wifiCameraUrl);
      this.wifiCameraUrl = origin.origin;
      try { localStorage.setItem(STORAGE_WIFI_URL, origin.origin); } catch {}
      this.saveSettings();
      const preferred = Number(this.settings.camera.targetFps);
      const targetFps = preferred === 30 || preferred === 60 ? preferred : 120;
      this.wifiCamera = { state: 'starting' };
      const receiver = new WifiCameraReceiver(origin, targetFps, (event) => {
        if (this.#wifiReceiver !== receiver) return;
        if (event.type === 'qr') this.wifiCamera = { state: 'waiting', url: event.url };
        else if (event.type === 'connecting') this.wifiCamera = { state: 'connecting' };
        else if (event.type === 'error') this.#wifiCameraFailed(event.message);
        else {
          this.#usingWifiStream = true;
          void configureCamera({ ...this.settings.camera }, {
            source: { stream: event.stream, targetFps, getStats: () => receiver.getStats() },
          }).then((result) => {
            if (this.#wifiReceiver !== receiver) return;
            if (result.ok) this.wifiCamera = { state: 'connected' };
            else this.#wifiCameraFailed(result.error ?? 'La cámara dejó de enviar video.');
          });
        }
      });
      this.#wifiReceiver = receiver;
    } catch (error) {
      this.#wifiCameraFailed((error as Error).message);
    }
  }

  disconnectWifiCamera(): void {
    const needsWebcam = this.#usingWifiStream;
    this.#closeWifiCamera();
    if (needsWebcam) void configureCamera({ ...this.settings.camera });
  }

  #closeWifiCamera(): void {
    this.#wifiReceiver?.close();
    this.#wifiReceiver = null;
    this.#usingWifiStream = false;
    this.wifiCamera = { state: 'idle' };
  }

  #wifiCameraFailed(message: string): void {
    this.disconnectWifiCamera();
    this.wifiCamera = { state: 'error', message };
  }

  setMirror(mirror: boolean): void {
    audioEngine.playSfx('switch');
    this.settings.camera.mirror = Boolean(mirror);
    setCameraMirror(this.settings.camera.mirror);
    this.saveSettings();
  }

  resetSettings(): void {
    this.settings = { ...DEFAULT_SETTINGS, camera: { ...DEFAULT_CAMERA } };
    this.saveSettings();
    void this.applyCameraConfig();
    audioEngine.playSfx('switch');
  }

  getStream(): MediaStream | null {
    return getCameraStream();
  }

  getStats() {
    return getCameraStats();
  }
}

export const app = new AppStore();
