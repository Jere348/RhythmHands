<script lang="ts">
    import { onMount } from "svelte";
    import { Application, Container, Graphics, Text } from "pixi.js";
    import { GlowFilter } from "pixi-filters";
    import type { HandSide } from "../../engine/fingers.ts";
    import {
        sampleRibbonPitch,
        type JudgementRating,
        type MelodyFrameEvent,
    } from "../../engine/melody.ts";
    import type { StageFinger, StageRun } from "../../engine/stage-api.ts";

    const LOOKAHEAD = 2.2;
    const HIT_OFFSET = 250;
    const GLOW_PROXIMITY_SEC = 0.45;
    const HIT_GLOW_HALF_H = 26;
    const PAD = 36;
    const ORB_R = 18;
    const FX_LIFE = 0.7;

    // Minimum elapsed seconds between samples used to estimate finger velocity.
    const FINGER_MIN_SAMPLE_DT = 1 / 240;
    // Maximum pitch-units/sec velocity to keep outliers from flinging the indicator.
    const FINGER_MAX_VEL = 4.0;
    // Default sample interval (seconds) used before two distinct samples are observed.
    const FINGER_DEFAULT_SAMPLE_DT = 1 / 30;
    // Multiplier on observed sample interval capping forward extrapolation.
    const FINGER_PREDICT_INTERVAL_MULT = 1.5;
    // Hard cap (seconds) on forward extrapolation so stalled feeds never drift far.
    const FINGER_MAX_PREDICT_SEC = 0.12;
    // Exponential smoothing time constant (seconds) for the drawn finger indicator.
    const FINGER_SMOOTH_TAU = 0.04;

    const SIDE_COLOR: Record<HandSide, number> = {
        left: 0x24e0ff,
        right: 0xff2e55,
    };
    const RATING_COLOR: Record<JudgementRating, number> = {
        perfect: 0xf5c84c,
        great: 0x2ee6a8,
        good: 0x24e0ff,
        miss: 0xff2e55,
    };

    interface Fx {
        x: number;
        y: number;
        age: number;
        color: number;
        label: Text;
    }

    interface LineGlowSpot {
        side: HandSide;
        y: number;
        strength: number;
    }

    interface FingerDisplayState {
        displayedPitch: number;
        lastSample: number;
        lastSampleTime: number;
        sampleInterval: number;
        velocity: number;
    }

    let host: HTMLDivElement;
    let app: Application | null = null;
    let leftGlowLayer: Graphics;
    let rightGlowLayer: Graphics;
    let leftGlowFilter: GlowFilter;
    let rightGlowFilter: GlowFilter;
    let notesLayer: Graphics;
    let overlayLayer: Graphics;
    let fxLayer: Container;
    let run: StageRun | null = null;
    let fx: Fx[] = [];
    let glowSpots: LineGlowSpot[] = [];
    let fingerDisplay: Record<HandSide, FingerDisplayState | null> = {
        left: null,
        right: null,
    };

    const yOf = (pitch: number, h: number): number =>
        PAD + (1 - pitch) * (h - PAD * 2);

    function resetFingerDisplay(): void {
        fingerDisplay.left = null;
        fingerDisplay.right = null;
    }

    function clearFx(): void {
        for (const f of fx) f.label.destroy();
        fx = [];
    }

    function hitXFor(side: HandSide, w: number): number {
        const center = w * 0.5;
        return side === "left" ? center - HIT_OFFSET : center + HIT_OFFSET;
    }

    function ppsFor(side: HandSide, w: number, windowSec: number): number {
        const hx = hitXFor(side, w);
        const span = side === "left" ? hx : w - hx;
        return Math.max(1, span) / windowSec;
    }

    function xFromDt(
        side: HandSide,
        dt: number,
        w: number,
        windowSec: number,
    ): number {
        const hx = hitXFor(side, w);
        const pps = ppsFor(side, w, windowSec);
        return side === "left" ? hx - dt * pps : hx + dt * pps;
    }

    function proximityFor(startT: number, endT: number, now: number): number {
        let distSec = 0;
        if (now < startT) {
            distSec = startT - now;
        } else if (now > endT) {
            distSec = now - endT;
        }
        if (distSec >= GLOW_PROXIMITY_SEC) return 0;
        const t = 1 - distSec / GLOW_PROXIMITY_SEC;
        return t * t;
    }

    function pushGlowSpot(side: HandSide, y: number, strength: number): void {
        if (strength <= 0.01) return;
        glowSpots.push({ side, y, strength });
    }

    function drawJudgementLineGlows(w: number, spots: LineGlowSpot[]): void {
        leftGlowLayer.clear();
        rightGlowLayer.clear();

        let maxLeft = 0;
        let maxRight = 0;

        for (const spot of spots) {
            if (spot.side === "left") {
                maxLeft = Math.max(maxLeft, spot.strength);
            } else {
                maxRight = Math.max(maxRight, spot.strength);
            }
        }

        leftGlowFilter.outerStrength = maxLeft * 3.8;
        leftGlowFilter.alpha = Math.min(1, maxLeft);
        leftGlowLayer.visible = maxLeft > 0.01;

        rightGlowFilter.outerStrength = maxRight * 3.8;
        rightGlowFilter.alpha = Math.min(1, maxRight);
        rightGlowLayer.visible = maxRight > 0.01;

        for (const spot of spots) {
            const isLeft = spot.side === "left";
            const g = isLeft ? leftGlowLayer : rightGlowLayer;
            const hx = hitXFor(spot.side, w);
            const color = SIDE_COLOR[spot.side];
            const s = Math.min(1, spot.strength);

            g.moveTo(hx, spot.y - HIT_GLOW_HALF_H * s)
                .lineTo(hx, spot.y + HIT_GLOW_HALF_H * s)
                .stroke({
                    width: 5,
                    color,
                    alpha: Math.min(1, s * 1.15),
                    cap: "round",
                });
        }
    }

    export function start(nextRun: StageRun): void {
        run = nextRun;
        resetFingerDisplay();
        clearFx();
    }

    export function stop(): void {
        run = null;
        glowSpots = [];
        resetFingerDisplay();
        clearFx();
        leftGlowLayer?.clear();
        rightGlowLayer?.clear();
        if (leftGlowLayer) leftGlowLayer.visible = false;
        if (rightGlowLayer) rightGlowLayer.visible = false;
        if (leftGlowFilter) leftGlowFilter.outerStrength = 0;
        if (rightGlowFilter) rightGlowFilter.outerStrength = 0;
        notesLayer?.clear();
        overlayLayer?.clear();
        app?.render();
    }

    export function onEvent(ev: MelodyFrameEvent): void {
        if (!app) return;
        const w = app.screen.width;
        const h = app.screen.height;
        const side: HandSide =
            (ev as { hand?: HandSide }).hand === "right" ? "right" : "left";
        const hx = hitXFor(side, w);
        const y = yOf(ev.pitch, h);
        const color = RATING_COLOR[ev.rating];

        const label = new Text({
            text: ev.rating.toUpperCase(),
            style: {
                fill: color,
                fontSize: 18,
                fontWeight: "700",
                fontFamily: "Bahnschrift, system-ui, sans-serif",
            },
        });
        label.anchor.set(0.5);

        const xOffset = side === "left" ? -52 : 52;
        label.position.set(hx + xOffset, y);
        fxLayer.addChild(label);
        fx.push({ x: hx, y, age: 0, color, label });
    }

    export function draw(
        now: number,
        dt: number,
        fingers: Partial<Record<HandSide, StageFinger>>,
    ): void {
        if (!app || !run) return;
        const w = app.screen.width;
        const h = app.screen.height;
        const windowSec = LOOKAHEAD / run.speed;

        notesLayer.clear();
        overlayLayer.clear();
        glowSpots.length = 0;

        for (const item of run.melodyItems) {
            const dtStart = item.t - now;
            if (dtStart > windowSec) break;
            if (item.endT - now < -0.5) continue;

            const side = item.hand;
            const color = SIDE_COLOR[side];

            if (item.kind === "orb") {
                if (item.state === "hit") continue;
                const missed = item.state === "miss";
                const y = yOf(item.pitch, h);

                if (!missed) {
                    pushGlowSpot(side, y, proximityFor(item.t, item.t, now));
                }

                const alpha = missed
                    ? Math.max(0, 1 + dtStart / 0.5) * 0.5
                    : 0.95;
                const x = xFromDt(side, dtStart, w, windowSec);

                notesLayer.circle(x, y, ORB_R).fill({
                    color: missed ? 0x626b80 : color,
                    alpha,
                });
                notesLayer.circle(x, y, ORB_R).stroke({
                    width: 2.5,
                    color: side === "left" ? 0x10202b : 0xffffff,
                    alpha: alpha * 0.75,
                });
                continue;
            }

            const ribbonProx = proximityFor(item.t, item.endT, now);
            if (ribbonProx > 0.01) {
                const sampleT = Math.min(Math.max(now, item.t), item.endT);
                const hitY = yOf(sampleRibbonPitch(item.points, sampleT), h);
                pushGlowSpot(side, hitY, ribbonProx);
            }

            const from = Math.max(item.t, now - 0.3);
            const to = Math.min(item.endT, now + windowSec);
            if (to > from) {
                const steps = Math.max(4, Math.ceil((to - from) / 0.025));
                for (let i = 0; i <= steps; i++) {
                    const t = from + ((to - from) * i) / steps;
                    const x = xFromDt(side, t - now, w, windowSec);
                    const y = yOf(sampleRibbonPitch(item.points, t), h);
                    if (i === 0) notesLayer.moveTo(x, y);
                    else notesLayer.lineTo(x, y);
                }
                notesLayer.stroke({
                    width: item.tracking ? 10 : 6,
                    color,
                    alpha: item.tracking ? 0.9 : 0.55,
                    cap: "round",
                    join: "round",
                });
            }

            for (const tk of item.ticks) {
                const dtTick = tk.t - now;
                if (dtTick > windowSec) break;
                if (dtTick < -0.5) continue;

                const y = yOf(tk.pitch, h);
                if (tk.state !== "hit" && tk.state !== "miss") {
                    pushGlowSpot(side, y, proximityFor(tk.t, tk.t, now));
                }

                const x = xFromDt(side, dtTick, w, windowSec);
                if (tk.state === "hit" && tk.rating) {
                    notesLayer
                        .circle(x, y, 7)
                        .fill({ color: RATING_COLOR[tk.rating] });
                } else if (tk.state === "miss") {
                    notesLayer
                        .circle(x, y, 5)
                        .fill({ color: 0xff2e55, alpha: 0.5 });
                } else {
                    notesLayer
                        .circle(x, y, 5)
                        .fill({ color: 0xffffff, alpha: 0.85 });
                }
            }
        }

        drawJudgementLineGlows(w, glowSpots);

        const sampleNow = performance.now() * 0.001;
        const smoothAlpha = dt > 0 ? 1 - Math.exp(-dt / FINGER_SMOOTH_TAU) : 0;

        for (const side of ["left", "right"] as const) {
            const f = fingers[side];
            if (!f?.active) {
                fingerDisplay[side] = null;
                continue;
            }

            let state = fingerDisplay[side];
            if (!state) {
                const snapped = Math.max(0, Math.min(1, f.pitch));
                state = {
                    displayedPitch: snapped,
                    lastSample: f.pitch,
                    lastSampleTime: sampleNow,
                    sampleInterval: FINGER_DEFAULT_SAMPLE_DT,
                    velocity: 0,
                };
                fingerDisplay[side] = state;
            } else {
                if (f.pitch !== state.lastSample) {
                    const sampleDt = Math.max(
                        sampleNow - state.lastSampleTime,
                        FINGER_MIN_SAMPLE_DT,
                    );
                    const rawVel = (f.pitch - state.lastSample) / sampleDt;
                    state.velocity = Math.max(
                        -FINGER_MAX_VEL,
                        Math.min(FINGER_MAX_VEL, rawVel),
                    );
                    state.sampleInterval = sampleDt;
                    state.lastSample = f.pitch;
                    state.lastSampleTime = sampleNow;
                }

                const timeSinceSample = Math.max(
                    0,
                    sampleNow - state.lastSampleTime,
                );
                const horizon = Math.min(
                    timeSinceSample,
                    state.sampleInterval * FINGER_PREDICT_INTERVAL_MULT,
                    FINGER_MAX_PREDICT_SEC,
                );
                const target = Math.max(
                    0,
                    Math.min(1, state.lastSample + state.velocity * horizon),
                );
                state.displayedPitch +=
                    (target - state.displayedPitch) * smoothAlpha;
            }

            const hx = hitXFor(side, w);
            const y = yOf(state.displayedPitch, h);
            overlayLayer.circle(hx, y, 16).fill({
                color: SIDE_COLOR[side],
                alpha: 0.25,
            });
            overlayLayer.circle(hx, y, 16).stroke({
                width: 3.5,
                color: SIDE_COLOR[side],
            });
        }

        for (let i = fx.length - 1; i >= 0; i--) {
            const f = fx[i]!;
            f.age += dt;
            if (f.age >= FX_LIFE) {
                f.label.destroy();
                fx.splice(i, 1);
                continue;
            }
            if (f.age < 0.45) {
                overlayLayer.circle(f.x, f.y, ORB_R + f.age * 90).stroke({
                    width: 3,
                    color: f.color,
                    alpha: 1 - f.age / 0.45,
                });
            }
            f.label.alpha = 1 - f.age / FX_LIFE;
            f.label.y -= 40 * dt;
        }

        app.render();
    }

    onMount(() => {
        let disposed = false;
        const instance = new Application();

        instance
            .init({
                resizeTo: host,
                backgroundAlpha: 0,
                antialias: true,
                autoStart: false,
                autoDensity: true,
                resolution: window.devicePixelRatio || 1,
            })
            .then(() => {
                if (disposed) {
                    instance.destroy(true, { children: true });
                    return;
                }
                host.appendChild(instance.canvas);
                leftGlowLayer = new Graphics();
                rightGlowLayer = new Graphics();
                notesLayer = new Graphics();
                overlayLayer = new Graphics();
                fxLayer = new Container();

                leftGlowFilter = new GlowFilter({
                    distance: 28,
                    outerStrength: 0,
                    innerStrength: 0,
                    color: SIDE_COLOR.left,
                    quality: 0.2,
                });
                rightGlowFilter = new GlowFilter({
                    distance: 28,
                    outerStrength: 0,
                    innerStrength: 0,
                    color: SIDE_COLOR.right,
                    quality: 0.2,
                });

                leftGlowLayer.filters = [leftGlowFilter];
                rightGlowLayer.filters = [rightGlowFilter];
                leftGlowLayer.visible = false;
                rightGlowLayer.visible = false;

                instance.stage.addChild(
                    leftGlowLayer,
                    rightGlowLayer,
                    notesLayer,
                    overlayLayer,
                    fxLayer,
                );
                app = instance;
            });

        return () => {
            disposed = true;
            if (app) {
                app.destroy(true, { children: true });
                app = null;
            }
        };
    });
</script>

<div class="stage" bind:this={host}></div>

<style>
    .stage {
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
    }

    .stage :global(canvas) {
        display: block;
        width: 100%;
        height: 100%;
    }
</style>
