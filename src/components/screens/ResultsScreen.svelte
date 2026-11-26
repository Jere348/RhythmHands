<script>
  import Button from "../ui/Button.svelte";
  import { app, MODE_LABEL, diffLabel } from "../../stores/app.svelte.ts";

  let data = $derived(app.lastResult);
  let res = $derived(data?.result);
  let song = $derived(data?.song);
  let isNewRecord = $derived(Boolean(data?.isNewRecord));

  let displayScore = $state(0);

  $effect(() => {
    const target = Math.max(0, Math.round(res?.score || 0));
    displayScore = 0;
    let rafId = 0;
    const t0 = performance.now();

    function tick(now) {
      const p = Math.min(1, (now - t0) / 850);
      displayScore = Math.round(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) rafId = requestAnimationFrame(tick);
    }
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  });

  let songMeta = $derived(
    res
      ? `${song?.title || res.songId} · ${MODE_LABEL[res.mode] || res.mode} · ${diffLabel(res.diff)}`
      : "",
  );

  let judgements = $derived([
    { key: "perfect", label: "PERFECT", count: res?.counts?.perfect ?? 0 },
    { key: "great", label: "GREAT", count: res?.counts?.great ?? 0 },
    { key: "good", label: "GOOD", count: res?.counts?.good ?? 0 },
    { key: "miss", label: "MISS", count: res?.counts?.miss ?? 0 },
  ]);
</script>

{#if res}
  <section id="screen-results" class="screen" aria-label="Resultados">
    <div class="results-stage">
      <div class="results-banner-row">
        {#if res.failed}
          <div class="status-banner banner-failed">FALLIDO</div>
        {/if}
        {#if isNewRecord}
          <div class="status-banner banner-record">NUEVO RÉCORD</div>
        {/if}
      </div>

      <div class="results-grid">
        <div class="results-rank-col">
          <div class="res-rank-letter" data-rank={res.rank}>{res.rank}</div>
          <div class="res-song-meta">{songMeta}</div>
        </div>

        <div class="results-stats-col">
          <div class="primary-metrics">
            <div class="metric-box">
              <span class="metric-label">PUNTOS</span>
              <span class="metric-value score-num"
                >{displayScore.toLocaleString("es-ES")}</span
              >
            </div>
            <div class="metric-box">
              <span class="metric-label">COMBO</span>
              <span class="metric-value">{res.maxCombo}x</span>
            </div>
            <div class="metric-box">
              <span class="metric-label">PRECISIÓN</span>
              <span class="metric-value">{res.accuracy.toFixed(1)}%</span>
            </div>
          </div>

          <div class="judgement-grid">
            {#each judgements as j (j.key)}
              <div class="judge-pill judge-{j.key}">
                <span class="judge-name">{j.label}</span>
                <span class="judge-count">{j.count}</span>
              </div>
            {/each}
          </div>

          <div class="results-buttons">
            <Button
              id="btn-retry-song"
              variant="launch"
              icon="retry"
              class="retry-flex"
              onclick={() => app.launchSong()}
            >
              REINTENTAR
            </Button>
            <Button
              id="btn-back-songs"
              variant="secondary"
              onclick={() => app.showScreen("songs", "back")}
            >
              PISTAS
            </Button>
          </div>
        </div>
      </div>
    </div>
  </section>
{/if}

<style>
  .screen {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
  }

  .results-stage {
    width: var(--results-max-w);
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .results-banner-row {
    display: flex;
    justify-content: center;
    gap: 12px;
    min-height: 32px;
  }

  .status-banner {
    padding: 5px 20px;
    border-radius: var(--radius-pill);
    font-family: var(--font-mono);
    font-size: 0.8rem;
    font-weight: 700;
  }
  .banner-failed {
    background: var(--crimson-soft);
    border: 1px solid var(--crimson);
    color: var(--danger-text);
  }
  .banner-record {
    background: var(--gold-soft);
    border: 1px solid var(--gold);
    color: var(--gold);
  }

  .results-grid {
    padding: 28px 34px;
    border-radius: var(--radius-2xl);
    background: var(--surface);
    border: 1px solid var(--line);
    backdrop-filter: blur(var(--glass-blur-strong));
    display: grid;
    grid-template-columns: 220px 1fr;
    gap: 32px;
    align-items: center;
  }

  .results-rank-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding-right: 24px;
    border-right: 1px solid var(--line);
  }

  .res-rank-letter {
    font-family: var(--font-display);
    font-size: var(--rank-letter-size);
    font-weight: 800;
    line-height: 0.96;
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

  .res-song-meta {
    margin-top: 8px;
    font-family: var(--font-mono);
    font-size: 0.78rem;
    color: var(--muted);
  }
  .results-stats-col {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .primary-metrics {
    display: grid;
    grid-template-columns: 1.3fr 1fr 1fr;
    gap: 12px;
  }

  .metric-box {
    padding: 12px 14px;
    border-radius: var(--radius-md);
    background: rgba(7, 9, 13, 0.55);
    border: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .metric-label {
    font-family: var(--font-mono);
    font-size: 0.68rem;
    color: var(--dim);
  }
  .metric-value {
    font-family: var(--font-mono);
    font-size: var(--metric-value-size);
    font-weight: 700;
  }
  .metric-value.score-num {
    color: var(--gold);
  }

  .judgement-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
  }
  .judge-pill {
    padding: 10px;
    border-radius: var(--radius-md);
    background: rgba(7, 9, 13, 0.45);
    border: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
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
    font-size: 0.68rem;
    font-weight: 700;
  }
  .judge-count {
    font-family: var(--font-mono);
    font-size: 1.4rem;
    font-weight: 700;
    color: var(--text);
  }

  .results-buttons {
    display: flex;
    gap: 12px;
  }
  .results-buttons :global(.retry-flex) {
    flex: 1;
  }

  @media (max-width: 940px) {
    .results-grid {
      grid-template-columns: 1fr;
    }
    .results-rank-col {
      border-right: none;
      border-bottom: 1px solid var(--line);
      padding-right: 0;
      padding-bottom: 16px;
    }
  }
</style>
