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
  type CameraStatus,
  type GameResult,
  type WebcamOption,
  type SongEntry, type Difficulty,
} from '../engine/game.ts';
import type { CameraConfig, TargetFpsOption } from '../engine/hands.ts';
import type { PhoneCameraProbeResult } from '../engine/phone-stream.ts';
import { audioEngine, type SfxName } from '../engine/audio.ts';
import { jukebox } from '../engine/jukebox.ts';
export type { SongEntry, Difficulty };

const STORAGE_SETTINGS = 'rh-settings';
const STORAGE_BEST = 'rh-best';

export interface LaunchRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LaunchPhase = "idle" | "intro" | "reveal" | "playing";

export const LAUNCH_TIMING = { move: 750, hold: 1000, reveal: 700 } as const;

export type ScreenName = 'title' | 'main' | 'songs' | 'howto' | 'settings' | 'results';
export type CalibrationField = 'speed' | 'latency' | 'sens';
export type PhoneStatusKind = 'loading' | 'ready' | 'warn' | 'error';

export interface DiffMeta {
  label: string;
  level: number;
  order: number;
}

export interface AppSettings {
  speed: number;
  latency: number;
  sens: number;
  camera: CameraConfig;
}

export interface BestRecord {
  score: number;
  rank: GameResult['rank'];
  accuracy: number;
}

export interface PhoneStatus {
  kind: PhoneStatusKind;
  text: string;
}

export interface LastGameSummary {
  result: GameResult;
  song: SongEntry;
  isNewRecord: boolean;
}

export interface PhoneProbeDevice {
  name?: string;
}

export interface PhoneProbeCamera {
  id: string | number;
  facing?: 'front' | 'back' | string;
}

export interface ExtendedPhoneProbe extends PhoneCameraProbeResult {
  device?: PhoneProbeDevice;
  cameras: PhoneProbeCamera[];
}

export const DEFAULT_CAMERA: Readonly<CameraConfig> = {
  source: 'webcam',
  deviceId: '',
  phoneCameraId: 'auto',
  phoneFacing: 'front',
  phoneTorch: true,
  targetFps: 'max',
  rotation: 0,
  mirror: true,
};

export const DEFAULT_SETTINGS: Readonly<AppSettings> = {
  speed: 1,
  latency: 60,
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
  const source: CameraConfig['source'] = src.source === 'phone' ? 'phone' : 'webcam';
  const allowedFps = new Set(['max', '240', '120', '60', '30']);
  const rawFps = String(src.targetFps ?? DEFAULT_CAMERA.targetFps);
  const targetFps: TargetFpsOption = allowedFps.has(rawFps)
    ? (rawFps === 'max' ? 'max' : Number(rawFps))
    : 'max';
  const rotNum = Number(src.rotation);
  const rotation = [0, 90, 180, 270].includes(rotNum) ? rotNum : 0;
  const phoneFacing = src.phoneFacing === 'back' ? 'back' : 'front';

  return {
    source,
    deviceId: typeof src.deviceId === 'string' ? src.deviceId : '',
    phoneCameraId: typeof src.phoneCameraId === 'string' && src.phoneCameraId ? src.phoneCameraId : 'auto',
    phoneFacing,
    phoneTorch: src.phoneTorch !== false,
    targetFps,
    rotation,
    mirror: src.mirror !== false,
  };
}

function loadSettings(): AppSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_SETTINGS) || '{}') as Partial<AppSettings>;
    return {
      speed: clampNum(raw.speed, 0.5, 3, DEFAULT_SETTINGS.speed),
      latency: clampNum(raw.latency, 0, 250, DEFAULT_SETTINGS.latency),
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
  phoneProbe = $state<ExtendedPhoneProbe | null>(null);
  phoneStatus = $state<PhoneStatus>({ kind: 'loading', text: 'Buscando USB…' });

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
      if (status.state === 'ready' && this.settings.camera.source === 'webcam') {
        void this.refreshWebcams().catch(() => { });
      }
    });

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
      if (this.settings.camera.source === 'phone') {
        void this.refreshPhoneProbe({ autoConnect: this.cameraStatus.state !== 'ready' }).catch(() => { });
      }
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
    else if (field === 'sens') this.settings.sens = clampNum(rawValue, 0.6, 3, DEFAULT_SETTINGS.sens);
    this.saveSettings();
  }

  async refreshWebcams(): Promise<void> {
    this.webcams = await listWebcams();
    if (this.settings.camera.deviceId && !this.webcams.some((d) => d.deviceId === this.settings.camera.deviceId)) {
      this.settings.camera.deviceId = '';
    }
  }

  async refreshPhoneProbe({ autoConnect = false }: { autoConnect?: boolean } = {}): Promise<ExtendedPhoneProbe | null> {
    if (!isPhoneCameraSupported()) {
      this.phoneStatus = { kind: 'error', text: 'Solo Electron' };
      return null;
    }
    this.phoneStatus = { kind: 'loading', text: 'Buscando USB…' };
    try {
      const rawProbe = await probePhoneCamera();
      const res: ExtendedPhoneProbe = {
        ...rawProbe,
        cameras: Array.isArray(rawProbe.cameras) ? (rawProbe.cameras as PhoneProbeCamera[]) : [],
      };
      this.phoneProbe = res;
      if (res.status === 'ready') {
        const cameras = res.cameras;
        if (cameras.length) {
          const prevId = this.settings.camera.phoneCameraId;
          const chosen = cameras.find((c) => String(c.id) === String(prevId))
            ?? cameras.find((c) => c.facing === this.settings.camera.phoneFacing)
            ?? cameras[0];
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
        this.phoneStatus = { kind: 'warn', text: res.message || 'Autorización pendiente en el celular' };
      } else {
        this.phoneStatus = { kind: 'error', text: res.message || 'Sin celular USB' };
      }
      return res;
    } catch (err) {
      this.phoneStatus = { kind: 'error', text: err instanceof Error ? err.message : String(err) };
      return null;
    }
  }

  async applyCameraConfig() {
    this.saveSettings();
    const res = await configureCamera({ ...this.settings.camera });
    if (res?.ok && this.settings.camera.source === 'webcam') {
      void this.refreshWebcams().catch(() => { });
    }
    return res;
  }

  async switchCameraSource(nextSource: CameraConfig['source'] | string): Promise<void> {
    const src: CameraConfig['source'] = nextSource === 'phone' ? 'phone' : 'webcam';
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

  setMirror(mirror: boolean): void {
    audioEngine.playSfx('switch');
    this.settings.camera.mirror = Boolean(mirror);
    setCameraMirror(this.settings.camera.mirror);
    this.saveSettings();
  }

  setPhoneTorch(enabled: boolean): void {
    audioEngine.playSfx('switch');
    this.settings.camera.phoneTorch = Boolean(enabled);
    this.saveSettings();
    if (this.settings.camera.source === 'phone' && this.settings.camera.phoneFacing === 'back') {
      void this.applyCameraConfig();
    }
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