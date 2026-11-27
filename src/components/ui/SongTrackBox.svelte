<script lang="ts">
    import {
        diffLabel,
        diffLevel,
        type BestRecord,
    } from "../../stores/app.svelte.ts";

    interface Props {
        title: string;
        artist?: string;
        songBPM?: number;
        difficulty?: string;
        selected?: boolean;
        bestRecord?: BestRecord | null;
        onselect?: () => void;
    }

    let {
        title = "",
        artist = "",
        songBPM = 0,
        difficulty = "normal",
        selected = false,
        bestRecord = null,
        onselect = () => {},
    }: Props = $props();
</script>

<button
    type="button"
    class="track-row"
    class:is-selected={selected}
    role="option"
    aria-selected={selected}
    tabindex="-1"
    onclick={onselect}
>
    <span class="track-panel">
        <span class="track-title">{title}</span>
        <span class="track-artist">{artist || "—"}</span>
        <span class="track-meta-row">
            <span class="diff-badge" data-level={diffLevel(difficulty)}>
                {diffLabel(difficulty)}
            </span>
            <span class="track-bpm">{songBPM || 120} BPM</span>
            <span class="track-record" class:is-empty={!bestRecord}>
                {#if bestRecord}
                    <span class="rank-badge" data-rank={bestRecord.rank}>
                        {bestRecord.rank}
                    </span>
                    <span class="record-score">
                        {bestRecord.score.toLocaleString("es-ES")}
                    </span>
                    <span class="record-acc">
                        {bestRecord.accuracy.toFixed(1)}%
                    </span>
                {:else}
                    <span class="rank-badge" data-rank="none">—</span>
                    <span class="record-score">—</span>
                    <span class="record-acc">0.0%</span>
                {/if}
            </span>
        </span>
    </span>
</button>

<style>
    .track-row {
        display: flex;
        align-items: stretch;
        width: 100%;
        height: 100%;
        padding: 0;
        border: none;
        background: transparent;
        text-align: left;
        font: inherit;
        color: #111111;
        cursor: pointer;
        transform-origin: left center;
        transform: translateY(calc(var(--beat, 0) * -1px))
            scale(calc(1 + var(--beat, 0) * 0.005));
        will-change: transform;
    }

    .track-row.is-selected {
        transform: translateX(
                calc(var(--beat-strong, 0) * -10px + var(--beat, 0) * -2px)
            )
            scale(calc(1 + var(--beat-strong, 0) * 0.025));
        filter: brightness(calc(1 + var(--beat-strong, 0) * 0.12));
    }

    .track-row:focus-visible {
        outline: 2px solid var(--gold);
        outline-offset: 2px;
    }

    .track-panel {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 3px;
        padding: 12px 20px;
        background: #d8d8d8;
        border-bottom: 1px solid rgba(0, 0, 0, 0.35);
        transition: background 200ms ease;
    }

    .is-selected .track-panel {
        background: #e8e8e8;
    }

    .track-title {
        display: block;
        font-family: var(--font-display);
        font-size: 1.55rem;
        font-weight: 500;
        line-height: 1.15;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .track-artist {
        display: block;
        font-size: 0.9rem;
        line-height: 1.25;
        color: #2b2b2b;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .track-meta-row {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-top: 4px;
    }

    .diff-badge {
        padding: 1px 8px;
        border-radius: 2px;
        font-size: 0.82rem;
        font-weight: 600;
        line-height: 1.3;
        color: #111111;
        background: var(--gold);
    }

    .diff-badge[data-level="1"] {
        background: var(--emerald);
    }

    .diff-badge[data-level="3"] {
        background: var(--crimson);
        color: #ffffff;
    }

    .track-bpm {
        font-size: 0.85rem;
        color: #222222;
    }

    .track-record {
        margin-left: auto;
        display: flex;
        align-items: center;
        gap: 8px;
        font-variant-numeric: tabular-nums;
    }

    .track-record.is-empty {
        opacity: 0.55;
    }

    .rank-badge[data-rank="none"] {
        background: rgba(0, 0, 0, 0.14);
        color: #222222;
    }

    .rank-badge {
        min-width: 22px;
        padding: 0 6px;
        border-radius: 2px;
        text-align: center;
        font-family: var(--font-display);
        font-size: 0.9rem;
        font-weight: 800;
        line-height: 1.3;
        color: #111111;
        background: var(--rank-c);
    }

    .rank-badge[data-rank="S"] {
        background: var(--rank-s);
    }

    .rank-badge[data-rank="A"] {
        background: var(--rank-a);
    }

    .rank-badge[data-rank="B"] {
        background: var(--rank-b);
    }

    .rank-badge[data-rank="D"] {
        background: var(--rank-d);
    }

    .record-score {
        font-size: 0.85rem;
        font-weight: 700;
        color: #111111;
    }

    .record-acc {
        font-size: 0.8rem;
        color: #222222;
    }
</style>
