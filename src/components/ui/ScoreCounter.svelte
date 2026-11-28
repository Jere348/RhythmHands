<script lang="ts">
    let {
        score = 0,
        combo = 0,
        multiplier = 1,
    }: { score?: number; combo?: number; multiplier?: number } = $props();

    const digits = $derived(
        String(Math.max(0, Math.round(score))).padStart(12, "0"),
    );
</script>

<div class="score">
    <span class="value">{digits}</span>
    <span class="combo" class:idle={combo === 0}
        >{combo} combo · x{multiplier}</span
    >
</div>

<style>
    .score {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-family: var(--font-display);
    }

    .value {
        font-family: var(--font-mono);
        font-size: var(--metric-value-size);
        font-variant-numeric: tabular-nums;
        color: var(--text);
    }

    .combo {
        font-size: 0.95rem;
        color: var(--gold);
        transition: opacity var(--dur-fast);
    }

    .combo.idle {
        opacity: 0.35;
    }
</style>
