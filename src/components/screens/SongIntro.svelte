<script lang="ts">
    import { onMount } from "svelte";
    import { animate, utils } from "animejs";
    import { LAUNCH_TIMING, type LaunchRect } from "../../stores/app.svelte.ts";

    interface Props {
        title: string;
        artist?: string;
        coverUrl?: string;
        fromRect?: LaunchRect | null;
        onreveal?: () => void;
        ondone?: () => void;
    }

    let {
        title = "",
        artist = "",
        coverUrl = "",
        fromRect = null,
        onreveal = () => {},
        ondone = () => {},
    }: Props = $props();

    let rootEl = $state<HTMLDivElement | null>(null);
    let scrimEl = $state<HTMLDivElement | null>(null);
    let coverEl = $state<HTMLDivElement | null>(null);
    let textEl = $state<HTMLDivElement | null>(null);

    let initial = $derived((title.trim()[0] ?? "?").toUpperCase());

    onMount(() => {
        if (!rootEl || !scrimEl || !coverEl || !textEl) return;

        const reduce =
            typeof matchMedia !== "undefined" &&
            matchMedia("(prefers-reduced-motion: reduce)").matches;
        const ms = (value: number): number => (reduce ? 1 : value);
        const running: Array<{ cancel: () => unknown }> = [];

        const to = coverEl.getBoundingClientRect();
        if (fromRect) {
            utils.set(coverEl, {
                x: fromRect.x + fromRect.w / 2 - (to.left + to.width / 2),
                y: fromRect.y + fromRect.h / 2 - (to.top + to.height / 2),
                scale: fromRect.w / to.width,
            });
        } else {
            utils.set(coverEl, { scale: 0.8, opacity: 0 });
        }
        utils.set(textEl, { opacity: 0, y: 18 });
        utils.set(scrimEl, { opacity: 0 });

        running.push(
            animate(scrimEl, {
                opacity: 1,
                duration: ms(LAUNCH_TIMING.move),
                ease: "outQuad",
            }),
            animate(coverEl, {
                x: 0,
                y: 0,
                scale: 1,
                opacity: 1,
                duration: ms(LAUNCH_TIMING.move),
                ease: "outExpo",
            }),
            animate(textEl, {
                opacity: 1,
                y: 0,
                delay: ms(LAUNCH_TIMING.move * 0.4),
                duration: ms(500),
                ease: "outCubic",
            }),
        );

        const timer = setTimeout(
            () => {
                onreveal();
                running.push(
                    animate(rootEl!, {
                        opacity: 0,
                        duration: ms(LAUNCH_TIMING.reveal),
                        ease: "inOutQuad",
                        onComplete: () => ondone(),
                    }),
                );
            },
            ms(LAUNCH_TIMING.move) + LAUNCH_TIMING.hold,
        );

        return () => {
            clearTimeout(timer);
            for (const anim of running) anim.cancel();
        };
    });
</script>

<div bind:this={rootEl} class="intro" aria-hidden="true">
    <div bind:this={scrimEl} class="scrim"></div>

    <div class="stack">
        <div bind:this={coverEl} class="art">
            {#if coverUrl}
                <img src={coverUrl} alt="" />
            {:else}
                <span class="letter">{initial}</span>
            {/if}
        </div>

        <div bind:this={textEl} class="meta">
            <h2 class="title">{title}</h2>
            {#if artist}
                <p class="artist">{artist}</p>
            {/if}
        </div>
    </div>
</div>

<style>
    .intro {
        position: fixed;
        inset: 0;
        z-index: 300;
        display: grid;
        place-items: center;
        pointer-events: none;
    }

    .scrim {
        position: absolute;
        inset: 0;
        background: rgba(7, 9, 13, 0.72);
    }

    .stack {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 28px;
    }

    .art {
        width: min(420px, 44vh);
        aspect-ratio: 1;
        display: grid;
        place-items: center;
        overflow: hidden;
        border-radius: var(--radius-lg);
        background: var(--surface-dark);
        box-shadow:
            0 30px 80px rgba(0, 0, 0, 0.7),
            0 0 0 1px var(--line),
            0 0 90px rgba(255, 255, 255, 0.1);
    }

    .art img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
    }

    .letter {
        font-family: var(--font-display);
        font-size: 6rem;
        font-weight: 800;
        color: var(--muted);
    }

    .meta {
        max-width: min(640px, 80vw);
        text-align: center;
    }

    .title {
        margin: 0;
        font-family: var(--font-display);
        font-size: var(--song-title-size);
        font-weight: 800;
        letter-spacing: 0.04em;
        line-height: 1.05;
        color: var(--text);
    }

    .artist {
        margin: 8px 0 0;
        font-size: 1.15rem;
        color: var(--muted);
    }
</style>
