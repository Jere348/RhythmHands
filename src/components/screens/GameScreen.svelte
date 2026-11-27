<script lang="ts">
    import { untrack } from "svelte";
    import { getRunHud, initGameEngine } from "../../engine/game.ts";
    import { audioEngine } from "../../engine/audio.ts";
    import type { StageApi } from "../../engine/stage-api.ts";
    import CameraPreview from "../ui/CameraPreview.svelte";
    import MainStage from "../ui/MainStage.svelte";
    import ScoreCounter from "../ui/ScoreCounter.svelte";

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
    let session = $state<HTMLElement>();
    let initialized = false;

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
            untrack(() => {
                if (
                    next.score !== hud.score ||
                    next.combo !== hud.combo ||
                    next.multiplier !== hud.multiplier
                ) {
                    hud = next;
                }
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
        <ScoreCounter
            score={hud.score}
            combo={hud.combo}
            multiplier={hud.multiplier}
        />
        <div class="camera-container">
            <CameraPreview bind:video {mirror} />
        </div>
        <div></div>
    </header>

    <div class="stage-frame">
        <MainStage bind:this={stage} />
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

    .top > :global(*) {
        translate: 0 calc(var(--beat-strong, 0) * -10px + var(--beat, 0) * -3px);
        will-change: translate;
    }

    @media (prefers-reduced-motion: reduce) {
        .backdrop {
            transform: none;
        }

        .top > :global(*) {
            translate: none;
        }
    }

    .camera-container {
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .stage-frame {
        min-height: 0;
        backdrop-filter: blur(var(--glass-blur));
        overflow: hidden;
    }
</style>
