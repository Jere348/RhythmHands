<script lang="ts">
  import { onMount } from "svelte";
  import { audioEngine } from "../../engine/audio.ts";

  interface Props {
    accent?: string;
    point?: { x: number; y: number };
    radius?: number;
    cellSize?: number;
    gap?: number;
    cornerRadius?: number;
    baseAlpha?: number;
    peakAlpha?: number;
    visible?: boolean;
  }

  let {
    accent = "#FF0000",
    point = { x: 0.78, y: 0.22 },
    radius = 540,
    cellSize = 20,
    gap = 6,
    cornerRadius = 0,
    baseAlpha = 0.045,
    peakAlpha = 0.85,
    visible = true,
  }: Props = $props();

  let canvas = $state<HTMLCanvasElement | null>(null);

  function hash(i: number, j: number, seed: number) {
    let h = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  onMount(() => {
    const ctx = canvas!.getContext("2d");
    let w = 0;
    let h = 0;
    let dpr = 1;
    let raf = 0;

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas!.width = Math.floor(w * dpr);
      canvas!.height = Math.floor(h * dpr);
      canvas!.style.width = `${w}px`;
      canvas!.style.height = `${h}px`;
    };
    resize();
    window.addEventListener("resize", resize);

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (!visible) {
        ctx!.clearRect(0, 0, w, h);
        return;
      }

      const { pulse, count: seed } = audioEngine.updateBeat(now);

      const px = point.x * w;
      const py = point.y * h;
      const step = cellSize + gap;
      const cols = Math.ceil(w / step) + 1;
      const rows = Math.ceil(h / step) + 1;
      const ox = (w - cols * step + gap) / 2;
      const oy = (h - rows * step + gap) / 2;
      const idle = 0.5 + 0.5 * Math.sin(now / 1400);
      const reach = radius * 1.2;
      const fade = radius * 0.6;

      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx!.clearRect(0, 0, w, h);
      ctx!.fillStyle = accent;

      for (let j = 0; j < rows; j++) {
        const y = oy + j * step;
        for (let i = 0; i < cols; i++) {
          const x = ox + i * step;
          const d = Math.hypot(x + cellSize / 2 - px, y + cellSize / 2 - py);

          const t = Math.min(1, Math.max(0, (reach - d) / fade));
          const s = t * t * (3 - 2 * t);

          let a = baseAlpha + pulse * 0.05 * (0.5 + hash(i, j, 0));
          if (s > 0) {
            const drive = 0.22 + pulse * 0.78 + idle * 0.06;
            a += s * drive * (0.45 + hash(i, j, seed) * 0.55) * peakAlpha;
          }

          ctx!.globalAlpha = Math.min(1, a);
          if (cornerRadius > 0) {
            ctx!.beginPath();
            ctx!.roundRect(x, y, cellSize, cellSize, cornerRadius);
            ctx!.fill();
          } else {
            ctx!.fillRect(x, y, cellSize, cellSize);
          }
        }
      }
      ctx!.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  });
</script>

<div class="bento-bg" aria-hidden="true">
  <canvas bind:this={canvas}></canvas>
</div>

<style>
  .bento-bg {
    position: fixed;
    inset: 0;
    z-index: 0;
    background: transparent;
    pointer-events: none;
    overflow: hidden;
  }

  canvas {
    display: block;
  }
</style>
