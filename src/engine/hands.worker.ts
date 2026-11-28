import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { HandSide, Landmark, RawHandInput } from './fingers.ts';
import type { Delegate, FrameMsg, FromWorker, InitMsg, ToWorker } from './hands-protocol.ts';

const ctx = self as unknown as {
    postMessage(msg: FromWorker): void;
    onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};

const ROI_SIZE = 256;

interface RoiVariant {
    x0: number;
    x1: number;
    filter: string;
}

let modelUrl = '';
let primary: HandLandmarker | null = null;
let roiLm: HandLandmarker | null = null;
let roiCanvas: OffscreenCanvas | null = null;
let roiCtx: OffscreenCanvasRenderingContext2D | null = null;

let lastTs = 0;
let roiFrameCounter = 0;
let roiAttemptCounter = 0;
let roiLastHit: Record<HandSide, number> = { left: -1e9, right: -1e9 };
let roiVariant: Record<HandSide, number> = { left: 0, right: 0 };

const primaryOpts = (delegate: Delegate) => ({
    baseOptions: { modelAssetPath: modelUrl, delegate },
    canvas: new OffscreenCanvas(1, 1), // each landmarker needs its own GL canvas inside a worker
    runningMode: 'VIDEO' as const,
    numHands: 2,
    minHandDetectionConfidence: 0.18,
    minHandPresenceConfidence: 0.20,
    minTrackingConfidence: 0.20,
});

const roiOpts = (delegate: Delegate) => ({
    baseOptions: { modelAssetPath: modelUrl, delegate },
    canvas: new OffscreenCanvas(1, 1),
    runningMode: 'IMAGE' as const,
    numHands: 1,
    minHandDetectionConfidence: 0.14,
    minHandPresenceConfidence: 0.18,
    minTrackingConfidence: 0.18,
});


async function init(msg: InitMsg): Promise<void> {
    modelUrl = msg.modelUrl;
    const vision = await FilesetResolver.forVisionTasks(msg.wasmUrl);

    let delegate: Delegate;
    if (msg.delegate === 'CPU') {
        primary = await HandLandmarker.createFromOptions(vision, primaryOpts('CPU'));
        delegate = 'CPU';
    } else {
        try {
            primary = await HandLandmarker.createFromOptions(vision, primaryOpts('GPU'));
            delegate = 'GPU';
        } catch (err) {
            if (msg.delegate === 'GPU') throw err;
            console.warn('[hands.worker] GPU unavailable, using CPU:', err);
            primary = await HandLandmarker.createFromOptions(vision, primaryOpts('CPU'));
            delegate = 'CPU';
        }
    }

    if (msg.roi) {
        try {
            roiCanvas = new OffscreenCanvas(ROI_SIZE, ROI_SIZE);
            roiCtx = roiCanvas.getContext('2d');
            roiLm = await HandLandmarker.createFromOptions(vision, roiOpts(delegate));
        } catch (err) {
            console.warn('[hands.worker] ROI landmarker unavailable:', err);
            roiLm = null;
        }
    }

    ctx.postMessage({ type: 'ready', delegate, roi: Boolean(roiLm) });
}

function detectMissingSideROI(
    source: FrameMsg['image'],
    srcW: number,
    srcH: number,
    rawSide: HandSide,
    variantIdx: number,
): RawHandInput | null {
    if (!roiLm || !roiCtx || !roiCanvas) return null;

    const variants: readonly RoiVariant[] = rawSide === 'left'
        ? [
            { x0: 0.0, x1: 0.52, filter: 'none' },
            { x0: 0.0, x1: 0.46, filter: 'contrast(1.3) brightness(0.94)' },
            { x0: 0.0, x1: 0.54, filter: 'contrast(1.3) brightness(0.94)' },
        ]
        : [
            { x0: 0.48, x1: 1.0, filter: 'none' },
            { x0: 0.54, x1: 1.0, filter: 'contrast(1.3) brightness(0.94)' },
            { x0: 0.46, x1: 1.0, filter: 'contrast(1.3) brightness(0.94)' },
        ];

    const v = variants[variantIdx % variants.length]!;
    const sx = Math.round(srcW * v.x0);
    const sw = Math.max(16, Math.round(srcW * (v.x1 - v.x0)));
    const scale = Math.min(ROI_SIZE / sw, ROI_SIZE / srcH);
    const dw = sw * scale;
    const dh = srcH * scale;
    const dx = (ROI_SIZE - dw) / 2;
    const dy = (ROI_SIZE - dh) / 2;

    const c = roiCtx;
    c.save();
    c.filter = 'none';
    c.fillStyle = '#000000';
    c.fillRect(0, 0, ROI_SIZE, ROI_SIZE);
    if (v.filter !== 'none') c.filter = v.filter;
    c.drawImage(source, sx, 0, sw, srcH, dx, dy, dw, dh);
    c.restore();

    const r = roiLm.detect(roiCanvas);
    if (!r.landmarks?.length) return null;

    // NOTE: the old main-thread version computed y as (dy + ... * srcH) / srcH, which
    // adds a stray dy/srcH offset. It was dormant while dy === 0 (16:9 input), but is
    // wrong for any aspect ratio that is width-limited. Fixed here.
    const mapPoint = (p: Landmark): Landmark => ({
        x: (sx + ((p.x * ROI_SIZE - dx) / dw) * sw) / srcW,
        y: (p.y * ROI_SIZE - dy) / dh,
        z: p.z,
    });

    return {
        lm: r.landmarks[0]!.map(mapPoint),
        world: r.worldLandmarks?.[0],
        rescued: true,
    };
}

function rescueMissingHands(
    source: FrameMsg['image'],
    srcW: number,
    srcH: number,
    rawHands: RawHandInput[],
    now: number,
): RawHandInput[] {
    if (!roiLm || rawHands.length >= 2) return rawHands;

    const missing: HandSide[] = [];
    if (!rawHands.some((h) => h.lm![8]!.x < 0.5)) missing.push('left');
    if (!rawHands.some((h) => h.lm![8]!.x >= 0.5)) missing.push('right');
    if (!missing.length) return rawHands;

    roiFrameCounter++;
    const side: HandSide = missing.length === 1
        ? missing[0]!
        : (roiAttemptCounter % 2 === 0 ? 'left' : 'right');
    const stride = now - roiLastHit[side] < 600 ? 2 : 4;
    if (roiFrameCounter % stride !== 0) return rawHands;

    if (missing.length === 2) roiAttemptCounter++;
    const found = detectMissingSideROI(source, srcW, srcH, side, roiVariant[side]);
    if (found?.lm) {
        const tipX = found.lm[8]!.x;
        const tipY = found.lm[8]!.y;
        const duplicate = rawHands.some((h) => Math.hypot(h.lm![8]!.x - tipX, h.lm![8]!.y - tipY) < 0.095);
        if (!duplicate) {
            roiLastHit[side] = now;
            return [...rawHands, found];
        }
    }

    roiVariant[side] = (roiVariant[side] + 1) % 3;
    return rawHands;
}

function processFrame(msg: FrameMsg): void {
    const { image, ts, seq } = msg;
    try {
        if (!primary) throw new Error('Model not ready');
        const w = 'displayWidth' in image ? image.displayWidth : image.width;
        const h = 'displayHeight' in image ? image.displayHeight : image.height;

        const t0 = performance.now();
        lastTs = Math.max(Math.round(ts), lastTs + 1); // detectForVideo needs strictly increasing timestamps
        const res = primary.detectForVideo(image, lastTs);
        const t1 = performance.now();

        let hands: RawHandInput[] = res.landmarks.map((lm, i) => ({
            lm,
            world: res.worldLandmarks?.[i],
        }));
        hands = rescueMissingHands(image, w, h, hands, ts);
        const t2 = performance.now();

        ctx.postMessage({ type: 'result', seq, ts, hands, detectMs: t1 - t0, rescueMs: t2 - t1 });
    } catch (err) {
        ctx.postMessage({ type: 'error', message: (err as Error)?.message ?? String(err), seq });
    } finally {
        image.close();
    }
}

ctx.onmessage = (e) => {
    const msg = e.data;
    switch (msg.type) {
        case 'init':
            init(msg).catch((err) => {
                ctx.postMessage({ type: 'error', message: (err as Error)?.message ?? String(err) });
            });
            break;
        case 'frame':
            processFrame(msg);
            break;
        case 'reset':
            roiFrameCounter = 0;
            roiAttemptCounter = 0;
            roiLastHit = { left: -1e9, right: -1e9 };
            roiVariant = { left: 0, right: 0 };
            break;
    }
};
