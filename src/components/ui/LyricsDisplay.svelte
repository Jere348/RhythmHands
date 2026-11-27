<script lang="ts">
    import type { LrcData, LrcLine } from "../../engine/level.ts";

    let {
        lrc = null,
        currentTime = 0,
    }: {
        lrc?: LrcData | null;
        currentTime?: number;
    } = $props();

    const offsetSec = $derived((lrc?.meta.offsetMs ?? 0) / 1000);
    const adjustedTime = $derived(currentTime + offsetSec);

    const activeIndex = $derived.by(() => {
        const lines = lrc?.lines ?? [];
        if (lines.length === 0) return -1;

        let idx = -1;
        for (let i = 0; i < lines.length; i++) {
            if (lines[i]!.time <= adjustedTime) {
                idx = i;
            } else {
                break;
            }
        }
        return idx;
    });

    const currentLine = $derived.by((): LrcLine | null => {
        const lines = lrc?.lines ?? [];
        if (activeIndex < 0) return null;
        const line = lines[activeIndex] ?? null;
        if (!line) return null;

        const nextLine = lines[activeIndex + 1];
        if (line.endTime !== undefined && adjustedTime > line.endTime + 0.25) {
            return null;
        }
        if (
            nextLine &&
            adjustedTime >= nextLine.time - 0.08 &&
            (!line.endTime || adjustedTime > line.endTime)
        ) {
            return null;
        }
        return line;
    });

    const upcomingLine = $derived.by((): LrcLine | null => {
        const lines = lrc?.lines ?? [];
        if (activeIndex < 0) {
            const first = lines[0];
            if (
                first &&
                first.time - adjustedTime > 0 &&
                first.time - adjustedTime <= 3.5
            ) {
                return first;
            }
            return null;
        }
        const next = lines[activeIndex + 1] ?? null;
        if (!next) return null;
        if (!currentLine || next.time - adjustedTime <= 2.4) {
            return next;
        }
        return null;
    });

    function wordProgress(start: number, end: number, t: number): number {
        if (t <= start) return 0;
        if (t >= end || end <= start) return 1;
        return Math.max(0, Math.min(1, (t - start) / (end - start)));
    }
</script>

{#if lrc && lrc.lines.length > 0 && (currentLine || upcomingLine)}
    <div class="jd-lyrics" aria-live="polite">
        {#if currentLine}
            {#key activeIndex}
                <div class="jd-cue current-cue">
                    {#if currentLine.words && currentLine.words.length > 0}
                        <p class="jd-line primary">
                            {#each currentLine.words as word, idx (idx)}
                                {@const fill = wordProgress(
                                    word.start,
                                    word.end,
                                    adjustedTime,
                                )}
                                <span
                                    class="jd-word"
                                    class:sung={fill >= 1}
                                    class:singing={fill > 0 && fill < 1}
                                    style:--fill={`${(fill * 100).toFixed(1)}%`}
                                    >{word.text}</span
                                >{#if idx < currentLine.words.length - 1}{" "}{/if}
                            {/each}
                        </p>
                    {:else}
                        <p class="jd-line primary sung">
                            {currentLine.text || "♪"}
                        </p>
                    {/if}
                </div>
            {/key}
        {/if}

        {#if upcomingLine && upcomingLine !== currentLine}
            {#key `${activeIndex}-next`}
                <div class="jd-cue next-cue">
                    <p class="jd-line secondary">{upcomingLine.text}</p>
                </div>
            {/key}
        {/if}
    </div>
{/if}

<style>
    .jd-lyrics {
        width: 100%;
        max-width: min(680px, 82vw);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2px;
        text-align: center;
        opacity: 0.78;
        pointer-events: none;
        user-select: none;
    }

    .jd-cue {
        max-width: 100%;
        animation: jd-line-in 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }

    .jd-line {
        margin: 0;
        line-height: 1.15;
        letter-spacing: 0.01em;
        font-weight: 700;
        text-transform: none;
    }

    .primary {
        font-size: clamp(0.95rem, 1.35vw, 1.25rem);
        color: rgba(255, 255, 255, 0.88);
        text-shadow:
            0 1px 8px rgba(0, 0, 0, 0.8),
            0 0 14px rgba(0, 0, 0, 0.45);
    }

    .secondary {
        font-size: clamp(0.76rem, 1vw, 0.95rem);
        font-weight: 600;
        color: rgba(255, 255, 255, 0.42);
        text-shadow: 0 1px 6px rgba(0, 0, 0, 0.75);
    }

    .jd-word {
        position: relative;
        display: inline-block;
        color: rgba(255, 255, 255, 0.42);
        transition: color 90ms linear;
    }

    .jd-word.sung {
        color: rgba(255, 255, 255, 0.92);
    }

    .jd-word.singing {
        background: linear-gradient(
            90deg,
            rgba(255, 255, 255, 0.96) var(--fill, 0%),
            rgba(255, 255, 255, 0.42) var(--fill, 0%)
        );
        -webkit-background-clip: text;
        background-clip: text;
        color: transparent;
    }

    @keyframes jd-line-in {
        0% {
            opacity: 0;
            transform: translateY(6px);
        }
        100% {
            opacity: 1;
            transform: translateY(0);
        }
    }

    @media (prefers-reduced-motion: reduce) {
        .jd-cue,
        .jd-word {
            animation: none !important;
            transition: none !important;
        }
    }
</style>
