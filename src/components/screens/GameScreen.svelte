<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import {
        getRunHud,
        getRunLyrics,
        getSongTime,
        initGameEngine,
        onCountdown,
        type LrcData,
    } from "../../engine/game.ts";
    import { audioEngine } from "../../engine/audio.ts";
    import type { StageApi } from "../../engine/stage-api.ts";
    import CameraPreview from "../ui/CameraPreview.svelte";
    import LyricsDisplay from "../ui/LyricsDisplay.svelte";
    import MainStage from "../ui/MainStage.svelte";
    import ScoreCounter from "../ui/ScoreCounter.svelte";
    import { app } from "../../stores/app.svelte.ts";

    let {
        mirror = true,
        coverUrl = "",
    }: {
        songId?: string;
        speed?: number;
        latency?: number;
        sens?: number;
        mirror?: boolean;
        coverUrl?: string;
        onfinish?: unknown;
    } = $props();

    let stage = $state<StageApi>();
    let video = $state<HTMLVideoElement | null>(null);
    let hud = $state({ score: 0, combo: 0, multiplier: 1 });
    let lyrics = $state<LrcData | null>(null);
    let songTime = $state(0);
    let countdown = $state<number | null>(null);
    let session = $state<HTMLElement>();
    let initialized = false;
    let stream = $derived.by(() => {
        void app.cameraStatus;
        return app.cameraStatus.state === "ready" ? app.getStream() : null;
    });

    const unsubCountdown = onCountdown((val) => {
        countdown = val;
    });
    onDestroy(unsubCountdown);

    $effect(() => {
        if (!stage || !video || initialized) return;
        initialized = true;

        let alive = true;
        let raf = 0;

        initGameEngine(stage, video);

        const poll = (now: number) => {
            if (!alive) return;

            const { pulse } = audioEngine.updateBeat(now);
            session?.style.setProperty("--beat", pulse.toFixed(4));
            session?.style.setProperty(
                "--beat-strong",
                (pulse * pulse).toFixed(4),
            );

            const next = getRunHud();
            const nextLyrics = getRunLyrics();
            const nextTime = getSongTime();

            untrack(() => {
                if (
                    next.score !== hud.score ||
                    next.combo !== hud.combo ||
                    next.multiplier !== hud.multiplier
                ) {
                    hud = next;
                }
                if (nextLyrics !== lyrics) {
                    lyrics = nextLyrics;
                }
                songTime = nextTime;
            });
            raf = requestAnimationFrame(poll);
        };

        raf = requestAnimationFrame(poll);

        return () => {
            alive = false;
            cancelAnimationFrame(raf);
            session?.style.setProperty("--beat", "0");
            session?.style.setProperty("--beat-strong", "0");
        };
    });
</script>

<section class="session" bind:this={session}>
    <div
        class="backdrop"
        style:background-image={coverUrl ? `url("${coverUrl}")` : "none"}
    ></div>

    <header class="top">
        <div class="top-slot beat-bob">
            <ScoreCounter
                score={hud.score}
                combo={hud.combo}
                multiplier={hud.multiplier}
            />
        </div>
        <div class="top-slot camera-container beat-bob">
            <CameraPreview bind:video {mirror} {stream} />
        </div>
        <div class="top-slot"></div>
    </header>

    <div class="stage-frame">
        <div class="stage-lyrics">
            <LyricsDisplay lrc={lyrics} currentTime={songTime} />
        </div>
        <div class="stage-layer">
            <MainStage bind:this={stage} />
        </div>

        {#if countdown !== null}
            <div class="countdown-overlay" aria-live="assertive">
                {#key countdown}
                    <span class="countdown-num">{countdown}</span>
                {/key}
            </div>
        {/if}
    </div>
</section>

<style>
    .session {
        position: relative;
        width: 100%;
        height: 100%;
        display: grid;
        grid-template-rows: auto minmax(0, 1fr);
        gap: 10px;
        overflow: hidden;
        isolation: isolate;
    }

    .backdrop {
        position: absolute;
        inset: -80px;
        z-index: -1;
        background-color: var(--bg);
        background-size: cover;
        background-position: center;
        filter: blur(var(--bg-album-blur)) saturate(var(--bg-album-saturate))
            brightness(var(--bg-album-brightness));
        transform: scale(
            calc(1 + var(--beat, 0) * 0.02 + var(--beat-strong, 0) * 0.04)
        );
        will-change: transform;
    }

    .top {
        display: grid;
        grid-template-columns: 1fr 1fr 1fr;
        align-items: center;
        padding: 5px;
        padding-inline: 50px;
        background: linear-gradient(
            180deg,
            rgba(0, 0, 0, 1) 0%,
            rgba(255, 255, 255, 0) 100%
        );
    }

    .top-slot {
        min-width: 0;
    }

    .beat-bob > :global(*) {
        translate: 0 calc(var(--beat-strong, 0) * -10px + var(--beat, 0) * -3px);
        will-change: translate;
    }

    @media (prefers-reduced-motion: reduce) {
        .backdrop {
            transform: none;
        }

        .beat-bob > :global(*) {
            translate: none;
        }

        .countdown-num {
            animation: none !important;
        }
    }

    .camera-container {
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .stage-frame {
        position: relative;
        min-height: 0;
        backdrop-filter: blur(var(--glass-blur));
        overflow: hidden;
        z-index: 1;
        width: 100%;
        height: 100%;
    }

    .stage-lyrics {
        position: absolute;
        top: 14px;
        left: 0;
        right: 0;
        z-index: 0;
        display: flex;
        justify-content: center;
        padding-inline: 24px;
        pointer-events: none;
    }

    .stage-layer {
        position: relative;
        z-index: 1;
        width: 100%;
        height: 100%;
    }

    .countdown-overlay {
        position: absolute;
        inset: 0;
        z-index: 5;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(0, 0, 0, 0.35);
        backdrop-filter: blur(4px);
        pointer-events: none;
    }

    .countdown-num {
        font-size: clamp(4.5rem, 12vw, 9rem);
        font-weight: 900;
        line-height: 1;
        color: #fff;
        text-shadow: 0 8px 36px rgba(0, 0, 0, 0.75);
        animation: countdown-pop 850ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }

    @keyframes countdown-pop {
        0% {
            opacity: 0;
            transform: scale(1.45);
        }
        25% {
            opacity: 1;
            transform: scale(1);
        }
        85% {
            opacity: 1;
            transform: scale(0.96);
        }
        100% {
            opacity: 0.25;
            transform: scale(0.9);
        }
    }
</style>
