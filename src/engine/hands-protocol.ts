import type { RawHandInput } from './fingers.ts';

export type Delegate = 'GPU' | 'CPU';
export type DelegatePref = 'auto' | Delegate;

// main -> worker
export interface InitMsg {
    type: 'init';
    wasmUrl: string;
    modelUrl: string;
    delegate: DelegatePref;
    roi: boolean;
}
export interface FrameMsg {
    type: 'frame';
    image: ImageBitmap | VideoFrame; // transferred, the worker closes it
    ts: number;          // capture time (main-thread performance.now domain)
    seq: number;         // camera session, echoed back so stale results can be dropped
}
export interface ResetMsg {
    type: 'reset';
}
export type ToWorker = InitMsg | FrameMsg | ResetMsg;

// worker -> main
export interface ReadyMsg {
    type: 'ready';
    delegate: Delegate;
    roi: boolean;
}
export interface ResultMsg {
    type: 'result';
    seq: number;
    ts: number;
    hands: RawHandInput[];
    detectMs: number;
    rescueMs: number;
}
export interface ErrorMsg {
    type: 'error';
    message: string;
    seq?: number; // present when a specific frame failed
}
export type FromWorker = ReadyMsg | ResultMsg | ErrorMsg;
