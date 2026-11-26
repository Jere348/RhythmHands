<script lang="ts">
    import { untrack } from "svelte";
    import {
        createCanvasAnalyzer,
        type AnalysisOptions,
        type AudioSource,
        type CanvasAnalyzerHandle,
        type CanvasStyle,
    } from "../../engine/visualizer.ts";

    type SourceProp = AudioSource | null | (() => AudioSource | null);
    type Length = number | string; // numbers are px

    interface Props {
        /**
         * Audio to analyze. Pass the source, or a getter that returns it (or null
         * while audio isn't ready yet; the component keeps retrying).
         */
        source: SourceProp;

        /** What is measured. `inputGain` is only read when the analyzer is created. */
        analysis?: Partial<AnalysisOptions>;
        /** How bars are drawn. Applied live. */
        appearance?: Partial<CanvasStyle>;

        /** false pauses the analyzer. */
        active?: boolean;

        // Size (the canvas always fills the box)
        width?: Length;
        height?: Length;
        minWidth?: Length;
        minHeight?: Length;
        maxWidth?: Length;
        maxHeight?: Length;

        // Effects
        opacity?: number;
        /** Fade the edges to transparent. */
        fade?: "none" | "x" | "y" | "both";
        /** Width of each faded edge, in % of the box. */
        fadeSize?: number;
        /** Gaussian blur in px. */
        blur?: number;
        /** Glow color (any CSS color); omit for none. */
        glow?: string;
        /** Glow radius in px. */
        glowSize?: number;
        /** CSS transition for the box (opacity, size, filter...). */
        transition?: string;

        /** Smallest box (px) the analyzer waits for before starting. */
        minSize?: number;
        /** How often to retry while source or layout isn't ready (ms). */
        retryMs?: number;

        /** Receives the analyzer handle once created (also available via bind:handle). */
        onready?: (handle: CanvasAnalyzerHandle) => void;
        handle?: CanvasAnalyzerHandle | null;

        id?: string;
        class?: string;
        /** Extra inline CSS, applied last (use it for position, z-index, ...). */
        style?: string;
    }

    let {
        source,
        analysis = {},
        appearance = {},
        active = true,
        width = "100%",
        height = "100%",
        minWidth,
        minHeight,
        maxWidth,
        maxHeight,
        opacity = 1,
        fade = "none",
        fadeSize = 5,
        blur = 0,
        glow,
        glowSize = 12,
        transition = "opacity 240ms ease",
        minSize = 4,
        retryMs = 250,
        onready,
        handle = $bindable(null),
        id,
        class: className = "",
        style = "",
    }: Props = $props();

    let containerEl: HTMLDivElement | null = $state(null);
    let viz: CanvasAnalyzerHandle | null = null; // a handle, not UI state

    // ---- lifecycle: create once the box has size and the audio source exists ----
    $effect(() => {
        const el = containerEl;
        const src = source; // re-create if a different source is passed
        if (!el) return;

        let timer = 0;
        let cancelled = false;

        const attempt = () => {
            if (cancelled) return;
            const binding = typeof src === "function" ? src() : src;
            const rect = el.getBoundingClientRect();

            if (binding && rect.width >= minSize && rect.height >= minSize) {
                viz = createCanvasAnalyzer(el, binding, {
                    ...analysis,
                    ...appearance,
                });
                if (!active) viz.stop();
                handle = viz;
                onready?.(viz);
                return;
            }
            timer = window.setTimeout(attempt, retryMs);
        };
        untrack(attempt);

        return () => {
            cancelled = true;
            clearTimeout(timer);
            viz?.destroy();
            viz = null;
            handle = null;
        };
    });

    // ---- live updates ----
    $effect(() => {
        const a = { ...analysis };
        viz?.setOptions(a);
    });

    $effect(() => {
        const s = { ...appearance };
        viz?.setStyle(s);
    });

    $effect(() => {
        if (!viz) return;
        if (active) viz.start();
        else viz.stop();
    });

    // ---- box styling ----
    const len = (v: Length) => (typeof v === "number" ? `${v}px` : v);

    const mask = $derived.by(() => {
        if (fade === "none") return "none";
        const stops = `transparent 0%, #000 ${fadeSize}%, #000 ${100 - fadeSize}%, transparent 100%`;
        const x = `linear-gradient(90deg, ${stops})`;
        const y = `linear-gradient(180deg, ${stops})`;
        return fade === "x" ? x : fade === "y" ? y : `${x}, ${y}`;
    });

    const filter = $derived(
        [
            blur > 0 && `blur(${blur}px)`,
            glow && `drop-shadow(0 0 ${glowSize}px ${glow})`,
        ]
            .filter(Boolean)
            .join(" ") || "none",
    );

    const inlineStyle = $derived(
        [
            `width:${len(width)}`,
            `height:${len(height)}`,
            minWidth != null && `min-width:${len(minWidth)}`,
            minHeight != null && `min-height:${len(minHeight)}`,
            maxWidth != null && `max-width:${len(maxWidth)}`,
            maxHeight != null && `max-height:${len(maxHeight)}`,
            `opacity:${opacity}`,
            `filter:${filter}`,
            `transition:${transition}`,
            `-webkit-mask-image:${mask}`,
            `mask-image:${mask}`,
            "-webkit-mask-composite:source-in",
            "mask-composite:intersect",
            style,
        ]
            .filter(Boolean)
            .join(";"),
    );
</script>

<div
    bind:this={containerEl}
    {id}
    class="visualizer {className}"
    style={inlineStyle}
    aria-hidden="true"
></div>

<style>
    .visualizer {
        display: block;
        pointer-events: none;
    }

    .visualizer :global(canvas) {
        width: 100% !important;
        height: 100% !important;
        display: block;
    }
</style>
