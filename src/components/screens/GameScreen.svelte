<script lang="ts">
    import { untrack } from "svelte";
    import { getRunHud, initGameEngine } from "../../engine/game.ts";
    import type { StageApi } from "../../engine/stage-api.ts";
    import CameraPreview from "../ui/CameraPreview.svelte";
    import MainStage from "../ui/MainStage.svelte";
    import ScoreCounter from "../ui/ScoreCounter.svelte";

    let {
        mirror = true,
        coverUrl = "",
    }: {
        songId?: string;
        diff?: string;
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
    let initialized = false;

    $effect(() => {
        if (!stage || !video || initialized) return;
        initialized = true;

        let alive = true;
        let raf = 0;

        initGameEngine(stage, video);

        const poll = () => {
            if (!alive) return;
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
        };
    });
</script>

<section class="session">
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
