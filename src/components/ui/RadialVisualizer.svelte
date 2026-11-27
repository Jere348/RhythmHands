<script lang="ts">
  import { onMount } from "svelte";
  import { audioEngine } from "../../engine/audio.ts";
  import { createHeadlessAnalyzer } from "../../engine/visualizer.ts";
  import { radialViz, palette, VIZ_AUDIO_GAIN } from "../../theme/vis.ts";

  let {
    focusAngle = 45,

    // Drawing geometry (px)
    inner = 190,
    bar = 340,
    block = 14,
    gap = 4,

    // Reach / emphasis
    alpha = 0.5,
    focusGain = 1.7,
    idleGain = 0.55,
    focusSpread = 16,
    barReachScale = 1.7,
    selectedBoost = 1.35,

    // Glow toggle
    glow = false,
    glowColor = undefined as string | undefined,
    glowBlur = 12,

    color = palette.radial,
    beat = undefined as number | undefined,
    beatStrong = undefined as number | undefined,
    arcDeg = 90,
    centered = false,

    // Analyzer feed
    gain = radialViz.inputGain,
    boost = radialViz.linearBoost,
    audioGain = VIZ_AUDIO_GAIN,
  } = $props();

  let canvas: HTMLCanvasElement | null = $state(null);

  onMount(() => {
    const binding = audioEngine.getVisualizerSource();
    if (!binding || !canvas) return;

    audioEngine.setVisualizerGain(audioGain);
    const viz = createHeadlessAnalyzer(binding, {
      ...radialViz,
      inputGain: gain,
      linearBoost: boost,
    });

    const step = block + gap;
    const baseMaxBlocks = Math.max(1, Math.floor(bar / step));
    const peakGain = Math.max(1, focusGain, idleGain);
    const maxReachScale =
      barReachScale * selectedBoost * Math.min(2.2, peakGain);
    const maxBlocks = Math.max(
      baseMaxBlocks,
      Math.ceil(baseMaxBlocks * maxReachScale),
    );
    const pad = glow ? Math.max(32, glowBlur * 2 + 16) : 32;
    const extent = inner + maxBlocks * step + block + pad;
    const size = Math.ceil(centered ? extent * 2 : extent);

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const arc = (arcDeg * Math.PI) / 180;
    let angle = focusAngle;
    let raf = 0;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      angle += (focusAngle - angle) * 0.18;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      ctx.translate(centered ? size / 2 : 0, centered ? size / 2 : size);

      const bars = viz.getBars();
      const n = bars.length;
      if (!n) return;

      const dTheta = arc / n;
      ctx.fillStyle = color;

      if (glow) {
        ctx.shadowColor = glowColor ?? color;
        ctx.shadowBlur = glowBlur;
      } else {
        ctx.shadowBlur = 0;
        ctx.shadowColor = "transparent";
      }

      for (let j = 0; j < n; j++) {
        const b = bars[j];
        const deg = ((j + 0.5) / n) * arcDeg;
        const delta = deg - angle;
        const g = Math.exp(-(delta * delta) / (2 * focusSpread * focusSpread));

        const mul =
          (idleGain + (focusGain - idleGain) * g) *
          barReachScale *
          (1 + (selectedBoost - 1) * g);

        const blocks = Math.min(
          maxBlocks,
          Math.max(0, Math.round((b.value?.[0] ?? 0) * mul * baseMaxBlocks)),
        );
        const peakBlock = Math.min(
          maxBlocks,
          Math.max(0, Math.round((b.peak?.[0] ?? 0) * mul * baseMaxBlocks)),
        );
        const a = Math.min(1, alpha + (0.98 - alpha) * g);

        ctx.save();
        ctx.rotate(-(j + 0.5) * dTheta);
        ctx.globalAlpha = a;
        for (let k = 0; k < blocks; k++) {
          const r = inner + gap + k * step;
          const w = (r + block / 2) * dTheta - gap;
          ctx.fillRect(r, -w / 2, block, w);
        }
        if (peakBlock > blocks) {
          const r = inner + gap + (peakBlock - 1) * step;
          const w = (r + block / 2) * dTheta - gap;
          ctx.globalAlpha = Math.min(1, a * 0.75);
          ctx.fillRect(r, -w / 2, block, w);
        }
        ctx.restore();
      }
    };
    draw();

    return () => {
      cancelAnimationFrame(raf);
      viz.destroy();
    };
  });
</script>

<canvas
  bind:this={canvas}
  class="radial-viz"
  class:centered
  style={beat === undefined
    ? undefined
    : `--beat: ${beat}; --beat-strong: ${beatStrong ?? 0};`}
  aria-hidden="true"
></canvas>

<style>
  .radial-viz {
    position: fixed;
    left: 0;
    bottom: 0;
    z-index: 2;
    pointer-events: none;
    transform-origin: 0% 100%;
    transform: translateY(
        calc(var(--beat-strong, 0) * -4px + var(--beat, 0) * -1.5px)
      )
      scale(calc(1 + var(--beat, 0) * 0.02 + var(--beat-strong, 0) * 0.035));
    will-change: transform;
  }

  .radial-viz.centered {
    position: static;
    display: block;
    transform-origin: 50% 50%;
    transform: translateY(
        calc(var(--beat-strong, 0) * -10px + var(--beat, 0) * -2px)
      )
      scale(calc(1 + var(--beat, 0) * 0.01 + var(--beat-strong, 0) * 0.035));
  }
</style>
