<script lang="ts">
    interface Props {
        title: string;
        artist?: string;
        songBPM?: number;
        difficulty?: string;
        difficultyLabel?: string;
        songCoverUrl?: string;
        selected?: boolean;
        onselect?: () => void;
        onlaunch?: () => void;
    }

    let {
        title = "",
        artist = "",
        songBPM = 120,
        difficulty = "normal",
        difficultyLabel = "Medio",
        songCoverUrl = "",
        selected = false,
        onselect = () => {},
        onlaunch = () => {},
    }: Props = $props();

    let coverFailed = $state(false);

    $effect(() => {
        songCoverUrl;
        coverFailed = false;
    });

    function handleClick() {
        if (selected) {
            onlaunch();
        } else {
            onselect();
        }
    }
</script>

<button
    type="button"
    class="track-row"
    class:is-selected={selected}
    role="option"
    aria-selected={selected}
    onclick={handleClick}
>
    <div class="track-swatch">
        {#if songCoverUrl && !coverFailed}
            <img
                src={songCoverUrl}
                alt=""
                class="track-swatch-img"
                loading="lazy"
                onerror={() => {
                    coverFailed = true;
                }}
            />
        {:else}
            <div class="track-swatch-fallback" aria-hidden="true">
                {(title || "♪").slice(0, 2).toUpperCase()}
            </div>
        {/if}
    </div>

    <div class="track-panel">
        <div class="track-title" {title}>{title}</div>
        <div class="track-artist">{artist || "Artista desconocido"}</div>
        <div class="track-meta-row">
            <span class="diff-badge" data-diff={difficulty}>
                {difficultyLabel}
            </span>
            <span class="track-bpm">{Math.round(songBPM)} BPM</span>
        </div>
    </div>
</button>

<style>
    .track-row {
        display: flex;
        align-items: stretch;
        width: 100%;
        padding: 0;
        border: none;
        background: transparent;
        text-align: left;
        cursor: pointer;
        color: #111111;
        transform-origin: center center;
        will-change: transform, opacity, filter;
    }

    .track-row.is-selected {
        z-index: 2;
        filter: drop-shadow(0 16px 36px rgba(0, 0, 0, 0.65))
            drop-shadow(0 0 24px var(--viz-glow, rgba(124, 232, 154, 0.45)));
    }

    .track-swatch {
        position: relative;
        width: 124px;
        min-height: 118px;
        flex-shrink: 0;
        overflow: hidden;
        background: #232736;
    }

    .track-swatch-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
        opacity: 0.96;
        transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .track-row.is-selected .track-swatch-img {
        transform: scale(1.06);
    }

    .track-swatch-fallback {
        width: 100%;
        height: 100%;
        display: grid;
        place-items: center;
        font-family: var(--font-display, sans-serif);
        font-size: 1.7rem;
        font-weight: 700;
        color: #ffffff;
        background: linear-gradient(135deg, #3b4266, #1b1e2e);
    }

    .track-panel {
        flex: 1;
        min-width: 0;
        background: rgba(214, 214, 214, 0.88);
        backdrop-filter: blur(10px);
        border-bottom: 1px solid rgba(0, 0, 0, 0.35);
        padding: 15px 26px;
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 4px;
        transition:
            background 200ms ease,
            border-color 200ms ease;
    }

    .track-row:hover .track-panel {
        background: rgba(232, 232, 232, 0.96);
    }

    .track-row.is-selected .track-panel {
        background: rgba(248, 248, 248, 0.99);
        border-left: 6px solid var(--viz-accent, #ff4444);
    }

    .track-title {
        font-family: var(--font-display, sans-serif);
        font-size: 1.95rem;
        font-weight: 700;
        line-height: 1.12;
        color: #111111;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .track-artist {
        font-size: 1.02rem;
        color: #2c2c2c;
        line-height: 1.25;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .track-meta-row {
        margin-top: 6px;
        display: flex;
        align-items: center;
        gap: 12px;
    }

    .diff-badge {
        display: inline-block;
        padding: 2px 10px;
        background: #666666;
        color: #ffffff;
        font-size: 0.88rem;
        font-weight: 700;
        line-height: 1.35;
        border-radius: 3px;
        text-transform: uppercase;
    }

    .diff-badge[data-diff="easy"] {
        background: #2ea043;
    }

    .diff-badge[data-diff="normal"] {
        background: #1f6feb;
    }

    .diff-badge[data-diff="hard"] {
        background: #da3633;
    }

    .track-bpm {
        font-family: var(--font-mono, monospace);
        font-size: 0.95rem;
        font-weight: 700;
        color: #222222;
    }
</style>
