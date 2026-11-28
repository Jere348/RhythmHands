<script lang="ts">
    import { diffLabel, diffLevel } from "../../stores/app.svelte.ts";

    interface Props {
        difficulty?: string | null;
        class?: string;
    }

    let { difficulty = "normal", class: className = "" }: Props = $props();

    let level = $derived(diffLevel(difficulty ?? "normal"));
    let label = $derived(diffLabel(difficulty ?? "normal"));
</script>

<span
    class="diff-badge {className}"
    data-level={level}
    aria-label={`Dificultad: ${label}`}
>
    {label}
</span>

<style>
    .diff-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 1px 8px;
        border-radius: 0px;
        font-size: 0.82rem;
        font-weight: 600;
        line-height: 1.3;
        color: #111111;
        background: var(--gold);
        white-space: nowrap;
    }

    .diff-badge[data-level="1"] {
        background: var(--emerald);
    }

    .diff-badge[data-level="3"] {
        background: var(--crimson);
        color: #ffffff;
    }
</style>
