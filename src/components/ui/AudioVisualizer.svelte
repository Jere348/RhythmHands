<script>
  import { onMount } from "svelte";
  import { studioAudio } from "../../engine/audio.js";
  import { vizManager } from "../../engine/visualizer.js";

  let {
    variant = "horizon",
    screen = "title",
    active = true,
    id = undefined,
    class: className = "",
  } = $props();

  let containerEl = $state(null);

  onMount(() => {
    if (variant === "horizon") {
      vizManager.ensureBg(containerEl, studioAudio);
      vizManager.setScreen(screen, { studioAudio });
    } else if (variant === "preview") {
      requestAnimationFrame(() => {
        if (!containerEl) return;
        const pv = vizManager.ensurePreview(containerEl, studioAudio);
        if (pv && active && !pv.isOn) pv.start();
      });
    }

    return () => {
      if (
        variant === "preview" &&
        vizManager.previewViz &&
        !vizManager.previewViz.isDestroyed
      ) {
        vizManager.previewViz.destroy();
        vizManager.previewViz = null;
        vizManager.previewRo?.disconnect();
        vizManager.previewRo = null;
      }
    };
  });

  $effect(() => {
    const scr = screen;
    const isActive = active;
    if (!containerEl) return;

    if (variant === "horizon") {
      vizManager.ensureBg(containerEl, studioAudio);
      vizManager.setScreen(scr, { studioAudio });
      vizManager.setGameRunning(!isActive);
    } else if (variant === "preview") {
      if (isActive) {
        requestAnimationFrame(() => {
          if (!containerEl) return;
          const pv = vizManager.ensurePreview(containerEl, studioAudio);
          if (pv && !pv.isOn) pv.start();
        });
      } else if (
        vizManager.previewViz &&
        !vizManager.previewViz.isDestroyed &&
        vizManager.previewViz.isOn
      ) {
        vizManager.previewViz.stop();
      }
    }
  });
</script>

<div
  bind:this={containerEl}
  {id}
  class="audio-viz variant-{variant} {className}"
  data-screen={screen}
  aria-hidden="true"
></div>

<style>
  .audio-viz :global(canvas) {
    width: 100% !important;
    height: 100% !important;
    display: block;
  }

  .variant-horizon {
    position: fixed;
    left: 50%;
    bottom: var(--viz-bottom);
    transform: translateX(-50%);
    width: var(--viz-width);
    height: var(--viz-height-title);
    opacity: var(--viz-opacity-title);
    z-index: 2;
    pointer-events: none;
    transition: opacity var(--dur-screen) ease;
    -webkit-mask-image: linear-gradient(
      90deg,
      transparent 0%,
      #000 5%,
      #000 95%,
      transparent 100%
    );
    mask-image: linear-gradient(
      90deg,
      transparent 0%,
      #000 5%,
      #000 95%,
      transparent 100%
    );
  }

  .variant-horizon[data-screen="title"] {
    height: var(--viz-height-title);
    opacity: var(--viz-opacity-title);
  }
  .variant-horizon[data-screen="main"] {
    height: var(--viz-height-main);
    opacity: 0;
  }
  .variant-horizon[data-screen="songs"] {
    height: var(--viz-height-songs);
    opacity: var(--viz-opacity-songs);
  }
  .variant-horizon[data-screen="howto"],
  .variant-horizon[data-screen="settings"],
  .variant-horizon[data-screen="results"] {
    height: var(--viz-height-sub);
    opacity: var(--viz-opacity-sub);
  }

  .variant-preview {
    width: 100%;
    max-width: var(--viz-preview-max-w);
    height: var(--viz-preview-height);
    margin-top: 4px;
    position: relative;
    overflow: hidden;
  }
</style>
