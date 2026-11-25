<script>
  import { onMount } from "svelte";
  import { studioAudio } from "../../engine/audio.js";
  import { createRadialAnalyzer } from "../../engine/visualizer.js";

  let {
    focusAngle = 45,
    beat = 0,
    beatStrong = 0,
    barReachScale = 1.7,
    selectedBoost = 1.35,
    color = "#c8a8ff",
  } = $props();

  let canvas = $state(null);

  onMount(() => {
    const viz = createRadialAnalyzer(studioAudio);
    if (!viz || !canvas) return;

    let {
      radialInner,
      radialBar,
      radialBlock,
      radialGap,
      radialColor,
      radialAlpha,
      radialFocusGain,
      radialIdleGain,
      radialFocusSpread,
    } = viz.cfg;
    radialColor = color;

    const step = radialBlock + radialGap;
    const baseMaxBlocks = Math.max(1, Math.floor(radialBar / step));
    const peakGain = Math.max(1, radialFocusGain, radialIdleGain);
    const maxReachScale =
      barReachScale * selectedBoost * Math.min(2.2, peakGain);
    const maxBlocks = Math.max(
      baseMaxBlocks,
      Math.ceil(baseMaxBlocks * maxReachScale),
    );
    const maxBarSpan = maxBlocks * step;
    const size = Math.ceil(radialInner + maxBarSpan + radialBlock + 32);

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;

    const ctx = canvas.getContext("2d");
    const arc = Math.PI / 2;
    let angle = focusAngle;
    let raf = 0;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      angle += (focusAngle - angle) * 0.18;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      ctx.translate(0, size);

      const bars = viz.getBars();
      const n = bars.length;
      if (!n) return;

      const dTheta = arc / n;
      ctx.fillStyle = radialColor;

      for (let j = 0; j < n; j++) {
        const bar = bars[j];
        const deg = ((j + 0.5) / n) * 90;
        const delta = deg - angle;
        const g = Math.exp(
          -(delta * delta) / (2 * radialFocusSpread * radialFocusSpread),
        );

        const focusMultiplier = 1 + (selectedBoost - 1) * g;
        const mul =
          (radialIdleGain + (radialFocusGain - radialIdleGain) * g) *
          barReachScale *
          focusMultiplier;

        const rawV = (bar.value?.[0] ?? 0) * mul;
        const rawPeak = (bar.peak?.[0] ?? 0) * mul;
        const blocks = Math.min(
          maxBlocks,
          Math.max(0, Math.round(rawV * baseMaxBlocks)),
        );
        const peakBlock = Math.min(
          maxBlocks,
          Math.max(0, Math.round(rawPeak * baseMaxBlocks)),
        );
        const alpha = Math.min(1, radialAlpha + (0.98 - radialAlpha) * g);

        ctx.save();
        ctx.rotate(-(j + 0.5) * dTheta);
        ctx.globalAlpha = alpha;
        for (let k = 0; k < blocks; k++) {
          const r = radialInner + radialGap + k * step;
          const w = (r + radialBlock / 2) * dTheta - radialGap;
          ctx.fillRect(r, -w / 2, radialBlock, w);
        }
        if (peakBlock > blocks) {
          const r = radialInner + radialGap + (peakBlock - 1) * step;
          const w = (r + radialBlock / 2) * dTheta - radialGap;
          ctx.globalAlpha = Math.min(1, alpha * 0.75);
          ctx.fillRect(r, -w / 2, radialBlock, w);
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
  style="--beat: {beat}; --beat-strong: {beatStrong};"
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
</style>
