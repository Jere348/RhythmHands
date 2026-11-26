import type { HandSide } from './fingers.ts';
import type { MelodyFrameEvent, MelodyItem } from './melody.ts';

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