<script>
  import { onMount } from "svelte";
  import { studioAudio } from "../../engine/audio.js";

  let {
    accent = "#4c1e9c",
    point = { x: 0.78, y: 0.22 },
    radius = 540,
    cellSize = 20,
    gap = 6,
    cornerRadius = 0,
    baseAlpha = 0.045,
    peakAlpha = 0.85,
    sensitivity = 1.2,
  } = $props();

  let canvas = $state(null);

  function resolveColor(value) {
    const m = /^var\((--[\w-]+)\)$/.exec(String(value).trim());
    if (!m) return value;
    return (
      getComputedStyle(document.documentElement)
        .getPropertyValue(m[1])
        .trim() || "#24e0ff"
    );
  }

  function hash(i, j, seed) {
    let h = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  onMount(() => {
    const ctx = canvas.getContext("2d");
    let w = 0;
    let h = 0;
    let dpr = 1;
    let raf = 0;
    let last = performance.now();

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };
    resize();
    window.addEventListener("resize", resize);

    const rect = (x, y, s) => {
      if (ctx.roundRect) {
        ctx.beginPath();
        ctx.roundRect(x, y, s, s, cornerRadius);
        ctx.fill();
      } else {
        ctx.fillRect(x, y, s, s);
      }
    };

    const draw = (now) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;

      const {
        pulse,
        level,
        count: seed,
      } = studioAudio.updateBeat(now, sensitivity, dt);

      const color = resolveColor(accent);
      const px = point.x * w;
      const py = point.y * h;
      const step = cellSize + gap;
      const cols = Math.ceil(w / step) + 1;
      const rows = Math.ceil(h / step) + 1;
      const ox = (w - cols * step + gap) / 2;
      const oy = (h - rows * step + gap) / 2;
      const idle = 0.5 + 0.5 * Math.sin(now / 1400);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = color;

      for (let j = 0; j < rows; j++) {
        const y = oy + j * step;
        for (let i = 0; i < cols; i++) {
          const x = ox + i * step;
          const dx = x + cellSize / 2 - px;
          const dy = y + cellSize / 2 - py;
          const d = Math.sqrt(dx * dx + dy * dy);

          let s = 0;
          if (d < radius * 1.2) {
            const t = Math.min(
              1,
              Math.max(0, (radius * 1.2 - d) / (radius * 0.6)),
            );
            s = t * t * (3 - 2 * t);
          }

          const rnd = hash(i, j, seed);
          let a = baseAlpha + level * 0.05 * (0.5 + hash(i, j, 0));
          if (s > 0) {
            const drive = 0.22 + pulse * 0.78 + idle * 0.06;
            a += s * drive * (0.45 + rnd * 0.55) * peakAlpha;
          }
          if (a < 0.01) continue;
          ctx.globalAlpha = Math.min(1, a);
          rect(x, y, cellSize);
        }
      }
      ctx.globalAlpha = 1;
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
    background: var(--bg);
    pointer-events: none;
    overflow: hidden;
  }

  canvas {
    display: block;
  }
</style>
