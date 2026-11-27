<script lang="ts">
  import { onMount } from "svelte";
  import Button from "../ui/Button.svelte";
  import RadialVisualizer from "../ui/RadialVisualizer.svelte";
  import BentoGridBackground from "../layout/BentoGridBackground.svelte";
  import { app, diffLabel, type SongEntry } from "../../stores/app.svelte.ts";
  import { audioEngine } from "../../engine/audio.ts";
  import DifficultyBadge from "../ui/DifficultyBadge.svelte";
  import {
    extractCoverPalette,
    type CoverPalette,
  } from "../../utils/coverColor.ts";

  const COVER_POINT = { x: 0.2, y: 0.5 };

  let data = $derived(app.lastResult);
  let res = $derived(data?.result);
  let song = $derived(data?.song);
  let isNewRecord = $derived(Boolean(data?.isNewRecord));

  let screenEl = $state<HTMLElement | null>(null);
  let coverImgEl = $state<HTMLImageElement | null>(null);
  let bgCoverFailed = $state(false);

  let palette = $state<CoverPalette>({
    averageHex: "#7730f2",
    accentHex: "#7ce89a",
    glowRgba: "rgba(124, 232, 154, 0.3)",
    prominentHex: "#fff",
  });

  function getCoverUrl(song: SongEntry | null | undefined): string {
    if (!song?.cover) return "";
    return `songs/${song.id}/${song.cover}`;
  }

  let coverUrl = $derived(getCoverUrl(song));

  $effect(() => {
    coverUrl;
    bgCoverFailed = false;
  });

  async function handleCoverLoad() {
    bgCoverFailed = false;
    palette = await extractCoverPalette(coverImgEl);
  }

  function handleCoverError() {
    bgCoverFailed = true;
    palette = {
      averageHex: "#555555",
      accentHex: "#b8b8b8",
      glowRgba: "rgba(0, 0, 0, 0.25)",
      prominentHex: "#fff",
    };
  }

  onMount(() => {
    let raf = 0;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const { pulse } = audioEngine.updateBeat(now);
      const beat = pulse.toFixed(4);
      const strong = (pulse * pulse).toFixed(4);
      screenEl?.style.setProperty("--beat", beat);
      screenEl?.style.setProperty("--beat-strong", strong);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  let displayScore = $state(0);

  $effect(() => {
    const target = Math.max(0, Math.round(res?.score || 0));
    displayScore = 0;
    let rafId = 0;
    const t0 = performance.now();

    function tick(now: number) {
      const p = Math.min(1, (now - t0) / 850);
      displayScore = Math.round(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) rafId = requestAnimationFrame(tick);
    }
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  });

  let songMeta = $derived(
    res ? `${song?.title || res.songId} - ${diffLabel(res.diff)}` : "",
  );

  let judgements = $derived([
    { key: "perfect", label: "PERFECT", count: res?.counts?.perfect ?? 0 },
    { key: "great", label: "GREAT", count: res?.counts?.great ?? 0 },
    { key: "good", label: "GOOD", count: res?.counts?.good ?? 0 },
    { key: "miss", label: "MISS", count: res?.counts?.miss ?? 0 },
  ]);

  let marqueeLabel = $derived(
    res?.failed ? "FALLIDO" : isNewRecord ? "NUEVO RÉCORD" : "COMPLETADO",
  );

  let marqueeVariant = $derived<"failed" | "record" | "completed">(
    res?.failed ? "failed" : isNewRecord ? "record" : "completed",
  );
</script>

<section
  bind:this={screenEl}
  id="screen-results"
  class="screen results-screen"
  aria-label="Resultados"
  style="--viz-accent: {palette.accentHex}; --viz-avg: {palette.averageHex}; --viz-glow: {palette.glowRgba};"
>
  <div class="cover-backdrop" aria-hidden="true">
    {#if coverUrl && !bgCoverFailed}
      <img
        bind:this={coverImgEl}
        src={coverUrl}
        alt=""
        class="cover-backdrop-img"
        onload={handleCoverLoad}
        onerror={handleCoverError}
      />
    {/if}
  </div>

  <div class="bento-layer" aria-hidden="true">
    <BentoGridBackground
      accent={palette.averageHex}
      point={COVER_POINT}
      radius={380}
    />
  </div>

  <div class="score-gradient-blur" aria-hidden="true"></div>

  <div
    class="cover-ring"
    aria-hidden="true"
    style="--cover-x: {COVER_POINT.x}; --cover-y: {COVER_POINT.y};"
  >
    <RadialVisualizer
      centered
      arcDeg={360}
      inner={100}
      bar={130}
      barReachScale={3}
      focusGain={1}
      idleGain={1}
      selectedBoost={1}
      alpha={0.6}
      color={palette.prominentHex}
      glow={true}
    />
  </div>

  <div class="results-layout">
    <!-- Left Pane: Cover Art & Song Metadata -->
    <div class="cover-pane">
      <div class="cover-box">
        {#if coverUrl && !bgCoverFailed}
          {#key song?.id ?? coverUrl}
            <img
              src={coverUrl}
              alt={song?.title || "Portada de pista"}
              class="cover-image"
            />
          {/key}
        {:else}
          <div class="cover-fallback" aria-hidden="true">♪</div>
        {/if}
      </div>
      {#if songMeta}
        <div class="res-song-meta">
          <span>{song?.title || res?.songId}</span>
          <DifficultyBadge difficulty={res?.diff} />
        </div>
      {/if}
    </div>

    <!-- Right Pane: Score, Rank, Judgements & Actions -->
    <div class="score-pane">
      <div class="score-top">
        <div class="rank-block beat-rank">
          <span class="rank-caption">RANGO</span>
          <div class="res-rank-letter" data-rank={res?.rank}>
            {res?.rank ?? "-"}
          </div>
        </div>

        <div class="primary-metrics">
          <div class="metric-box beat-item">
            <span class="metric-label">PUNTOS</span>
            <span class="metric-value score-num">
              {displayScore.toLocaleString("es-ES")}
            </span>
          </div>
          <div class="metric-box beat-item">
            <span class="metric-label">COMBO</span>
            <span class="metric-value">{res?.maxCombo ?? 0}x</span>
          </div>
          <div class="metric-box beat-item">
            <span class="metric-label">PRECISIÓN</span>
            <span class="metric-value">{(res?.accuracy ?? 0).toFixed(1)}%</span>
          </div>
        </div>
      </div>

      <div class="judgement-grid">
        {#each judgements as j (j.key)}
          <div class="judge-pill judge-{j.key} beat-judge">
            <span class="judge-name">{j.label}</span>
            <span class="judge-count">{j.count}</span>
          </div>
        {/each}
      </div>

      <div class="results-buttons">
        <Button
          id="btn-back-songs"
          variant="secondary"
          onclick={() => app.showScreen("songs", "back")}
        >
          Continuar
        </Button>
      </div>
    </div>

    <!-- Far Right: Full-Height Vertical Marquee Strip -->
    <aside
      class="vertical-marquee marquee-{marqueeVariant}"
      aria-label={marqueeLabel}
    >
      <div class="marquee-track">
        <div class="marquee-group" aria-hidden="true">
          {#each Array(10) as _}
            <span class="marquee-item">{marqueeLabel}</span>
            <span class="marquee-sep">•</span>
          {/each}
        </div>
        <div class="marquee-group" aria-hidden="true">
          {#each Array(10) as _}
            <span class="marquee-item">{marqueeLabel}</span>
            <span class="marquee-sep">•</span>
          {/each}
        </div>
      </div>
    </aside>
  </div>
</section>

<style>
  .results-screen {
    position: relative;
    isolation: isolate;
    width: 100vw;
    height: 100dvh;
    overflow: hidden;
  }

  .cover-backdrop {
    position: fixed;
    inset: 0;
    z-index: -3;
    overflow: hidden;
    pointer-events: none;
  }

  .cover-backdrop-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    transform: scale(1.14);
    filter: blur(28px) saturate(1.25);
    transition:
      filter 320ms ease,
      transform 400ms ease;
  }

  .bento-layer {
    position: fixed;
    inset: 0;
    z-index: -2;
    pointer-events: none;
  }

  .score-gradient-blur {
    position: fixed;
    top: 0;
    right: 48px;
    bottom: 0;
    width: min(56vw, 760px);
    z-index: -1;
    pointer-events: none;
    backdrop-filter: blur(16px) saturate(1.15);
    -webkit-backdrop-filter: blur(16px) saturate(1.15);
    mask-image: linear-gradient(
      270deg,
      rgba(0, 0, 0, 1) 0%,
      rgba(0, 0, 0, 0.72) 38%,
      rgba(0, 0, 0, 0.28) 72%,
      rgba(0, 0, 0, 0) 100%
    );
    -webkit-mask-image: linear-gradient(
      270deg,
      rgba(0, 0, 0, 1) 0%,
      rgba(0, 0, 0, 0.72) 38%,
      rgba(0, 0, 0, 0.28) 72%,
      rgba(0, 0, 0, 0) 100%
    );
  }

  .cover-ring {
    position: fixed;
    left: calc(var(--cover-x) * 100%);
    top: calc(var(--cover-y) * 100%);
    z-index: 0;
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  .results-layout {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    background: transparent;
    display: grid;
    grid-template-columns: 1fr 1fr 48px;
  }

  /* Left Pane: Cover */
  .cover-pane {
    position: relative;
    z-index: 1;
    background: transparent;
    padding: clamp(24px, 4vw, 56px);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 18px;
  }

  .cover-box {
    width: min(52vw, 48vh, 420px);
    aspect-ratio: 1 / 1;
    overflow: hidden;
    background: transparent;
    transform: translateY(
        calc(var(--beat-strong, 0) * -10px + var(--beat, 0) * -2px)
      )
      scale(calc(1 + var(--beat, 0) * 0.01 + var(--beat-strong, 0) * 0.035));
    will-change: transform, box-shadow;
    box-shadow:
      0 24px 55px rgba(0, 0, 0, 0.65),
      0 0 0 1px var(--line),
      0 0 calc(70px + var(--beat-strong, 0) * 60px) var(--viz-glow);
  }

  .cover-image {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .cover-fallback {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 4rem;
    color: var(--muted);
  }

  .res-song-meta {
    font-family: var(--font-mono);
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--text);
    text-align: center;
    max-width: 38ch;
    transform: translateY(calc(var(--beat-strong, 0) * -4px));
    will-change: transform;
  }

  /* Right Pane: Score & Details */
  .score-pane {
    padding: 20px;
    background: linear-gradient(
      270deg,
      rgba(0, 0, 0, 0.82) 0%,
      rgba(0, 0, 0, 0.56) 36%,
      rgba(0, 0, 0, 0.22) 70%,
      rgba(0, 0, 0, 0) 100%
    );
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 28px;
  }

  .score-top {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .rank-block {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 12px 16px;
  }

  .beat-rank {
    transform: translateY(calc(var(--beat-strong, 0) * -8px))
      scale(calc(1 + var(--beat-strong, 0) * 0.05));
    will-change: transform;
  }

  .rank-caption {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--text);
  }

  .res-rank-letter {
    font-family: var(--font-display);
    font-size: var(--rank-letter-size, 4rem);
    font-weight: 800;
    line-height: 1;
    margin-top: 4px;
    color: var(--rank-s);
    animation: rankDrop 0.55s var(--ease-spring) both;
  }
  .res-rank-letter[data-rank="S"] {
    color: var(--rank-s);
  }
  .res-rank-letter[data-rank="A"] {
    color: var(--rank-a);
  }
  .res-rank-letter[data-rank="B"] {
    color: var(--rank-b);
  }
  .res-rank-letter[data-rank="C"] {
    color: var(--rank-c);
  }
  .res-rank-letter[data-rank="D"] {
    color: var(--rank-d);
  }
  .res-rank-letter[data-rank="F"] {
    color: var(--rank-f);
  }

  @keyframes rankDrop {
    from {
      opacity: 0;
      transform: scale(1.6);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  .primary-metrics {
    display: grid;
    grid-template-columns: 1.3fr 1fr 1fr;
    gap: 12px;
  }

  .metric-box {
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .beat-item {
    transform: translateY(calc(var(--beat-strong, 0) * -5px))
      scale(calc(1 + var(--beat-strong, 0) * 0.02));
    will-change: transform;
  }

  .metric-label {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--text);
  }

  .metric-value {
    font-family: var(--font-mono);
    font-size: var(--metric-value-size, 1.25rem);
    font-weight: 700;
  }

  .metric-value.score-num {
    color: var(--gold);
  }

  .judgement-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 10px 16px;
  }

  .judge-pill {
    padding: 8px 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .beat-judge {
    transform: translateY(calc(var(--beat-strong, 0) * -4px))
      scale(calc(1 + var(--beat-strong, 0) * 0.015));
    will-change: transform;
  }

  .judge-perfect {
    color: var(--gold);
  }
  .judge-great {
    color: var(--emerald);
  }
  .judge-good {
    color: var(--cyan);
  }
  .judge-miss {
    color: var(--crimson);
  }

  .judge-name {
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 700;
  }

  .judge-count {
    font-family: var(--font-mono);
    font-size: 1.3rem;
    font-weight: 700;
  }

  .results-buttons {
    display: flex;
    justify-content: center;
    gap: 12px;
    padding-top: 4px;
  }

  .results-buttons :global(.retry-flex) {
    flex: 1;
  }

  /* Far-Right Full-Height Vertical Marquee */
  .vertical-marquee {
    position: relative;
    z-index: 2;
    height: 100%;
    overflow: hidden;
    user-select: none;
    display: flex;
    justify-content: center;
  }

  .marquee-failed {
    background: var(--crimson);
    color: #ffffff;
  }

  .marquee-record {
    background: var(--gold);
    color: #07090d;
  }

  .marquee-completed {
    background: var(--emerald, #10b981);
    color: #07090d;
  }

  .marquee-track {
    display: flex;
    flex-direction: column;
    animation: verticalScroll 11s linear infinite;
    will-change: transform;
  }

  .marquee-group {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    padding: 7px 0;
  }

  .marquee-item,
  .marquee-sep {
    writing-mode: vertical-rl;
    font-family: var(--font-mono);
    font-size: 0.78rem;
    font-weight: 800;
    line-height: 1;
  }

  @keyframes verticalScroll {
    from {
      transform: translateY(0);
    }
    to {
      transform: translateY(-50%);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .marquee-track {
      animation: none;
    }

    .cover-box,
    .res-song-meta,
    .beat-rank,
    .beat-item,
    .beat-judge {
      transform: none;
    }
  }

  @media (max-width: 940px) {
    .results-screen {
      height: auto;
      min-height: 100dvh;
      overflow: visible;
    }

    .results-layout {
      grid-template-columns: 1fr;
      grid-template-rows: auto auto 36px;
      min-height: 100dvh;
    }

    .score-gradient-blur {
      display: none;
    }

    .cover-pane,
    .score-pane {
      padding: 24px 20px;
    }

    .cover-box {
      width: min(65vw, 240px);
    }

    .vertical-marquee {
      height: 36px;
      width: 100%;
      align-items: center;
    }

    .marquee-track {
      flex-direction: row;
      animation: horizontalScroll 11s linear infinite;
    }

    .marquee-group {
      flex-direction: row;
      padding: 0 8px;
    }

    .marquee-item,
    .marquee-sep {
      writing-mode: horizontal-tb;
      font-size: 0.72rem;
    }

    @keyframes horizontalScroll {
      from {
        transform: translateX(0);
      }
      to {
        transform: translateX(-50%);
      }
    }
  }
</style>
