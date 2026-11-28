import type { HandSide } from './fingers.ts';
import type { MelodyFrameEvent, MelodyItem, MelodySongMeta } from './melody.ts';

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

export interface StageRun {
    melodyItems: MelodyItem[];
    speed: number;
}

export interface StageFinger {
    active: boolean;
    pitch: number;
}

export interface StageApi {
    start(run: StageRun): void;
    stop(): void;
    draw(now: number, dt: number, fingers: Partial<Record<HandSide, StageFinger>>): void;
    onEvent(ev: MelodyFrameEvent): void;
}