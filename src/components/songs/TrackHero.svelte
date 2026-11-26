<script lang="ts">
  import Icon from "../ui/Icon.svelte";
  import Button from "../ui/Button.svelte";
  import PillGroup from "../ui/PillGroup.svelte";
  import BasicVisualizer from "../ui/BasicVisualizer.svelte";
  import { diffLabel, diffLevel } from "../../stores/app.svelte.js";

  import { audioEngine } from "../../engine/audio.ts";
  import { previewViz, VIZ_AUDIO_GAIN } from "../../theme/vis.ts";

  function getSource() {
    const binding = audioEngine.getVisualizerSource();
    if (binding) audioEngine.setVisualizerGain(VIZ_AUDIO_GAIN);
    return binding;
  }

  let {
    song = null,
    coverUrl = "",
    diffs = [],
    selectedMode = "melody",
    selectedDiff = "normal",
    bestRecord = null,
    active = true,
    onmode = () => {},
    ondiff = () => {},
    onlaunch = () => {},
  } = $props();

  let coverFailed = $state(false);
  $effect(() => {
    coverUrl;
    coverFailed = false;
  });

  const modeOptions = [
    { value: "melody", label: "2 DEDOS", icon: "melody" },
    { value: "classic", label: "CLÁSICO", icon: "lanes" },
  ];

  let diffOptions = $derived(
    diffs.map((dKey) => ({
      value: dKey,
      label: diffLabel(dKey),
      pips: diffLevel(dKey),
    })),
  );
</script>

<div class="track-hero">
  <div class="hero-top">
    <div class="cover-frame">
      {#if coverUrl && !coverFailed}
        <img
          id="detail-cover-img"
          class="detail-cover-img"
          src={coverUrl}
          alt={song?.title || "Portada"}
          onerror={() => {
            coverFailed = true;
          }}
        />
      {:else}
        <div class="detail-cover-fallback">
          <div class="disc-spin"><Icon name="disc" size={44} /></div>
          <span class="fallback-title"
            >{(song?.title || song?.id || "TRACK").toUpperCase()}</span
          >
        </div>
      {/if}
    </div>

    <div class="hero-meta">
      <h3 id="detail-title" class="detail-song-title">
        {song ? song.title || song.id : "Cargando…"}
      </h3>
      <div class="hero-subline">
        <span class="detail-song-artist">{song?.artist || "—"}</span>
        <span class="dot-sep">·</span>
        <span class="bpm-tag">{song?.bpm || 120} BPM</span>
      </div>

      <BasicVisualizer
        source={getSource}
        analysis={previewViz}
        appearance={previewViz}
        {active}
        width="100%"
        maxWidth={360}
        height={70}
        minSize={10}
        style="margin-top: 4px; position: relative; overflow: hidden;"
      />

      {#if bestRecord}
        <div id="record-strip" class="record-strip">
          <span class="record-rank-badge">{bestRecord.rank || "—"}</span>
          <span class="record-score"
            >{Number(bestRecord.score || 0).toLocaleString("es-ES")}</span
          >
          <span class="record-acc"
            >{Number(bestRecord.accuracy || 0).toFixed(1)}%</span
          >
        </div>
      {/if}
    </div>
  </div>

  <div class="hero-controls">
    <PillGroup
      id="mode-picker"
      options={modeOptions}
      value={selectedMode}
      accent="cyan"
      ariaLabel="Modo"
      onselect={onmode}
    />

    {#if diffOptions.length}
      <PillGroup
        id="diff-picker"
        options={diffOptions}
        value={selectedDiff}
        accent="gold"
        ariaLabel="Dificultad"
        onselect={ondiff}
      />
    {/if}

    <Button
      id="btn-launch-song"
      variant="launch"
      icon="play"
      disabled={!song}
      onclick={onlaunch}
    >
      JUGAR
    </Button>
  </div>
</div>

<style>
  .track-hero {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .hero-top {
    display: flex;
    align-items: center;
    gap: 28px;
  }

  .cover-frame {
    position: relative;
    width: var(--cover-size);
    height: var(--cover-size);
    border-radius: var(--radius-lg);
    overflow: hidden;
    flex-shrink: 0;
    background: var(--surface-dark);
    box-shadow:
      0 24px 55px rgba(0, 0, 0, 0.65),
      0 0 0 1px var(--line);
    transition: transform 0.35s var(--ease-spring);
  }

  .cover-frame:hover {
    transform: scale(1.03) rotate(-1deg);
  }

  .detail-cover-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .detail-cover-fallback {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: var(--cyan);
  }

  .disc-spin {
    animation: spinDisc 10s linear infinite;
  }

  @keyframes spinDisc {
    to {
      transform: rotate(360deg);
    }
  }

  .fallback-title {
    font-family: var(--font-mono);
    font-size: 0.78rem;
    color: var(--muted);
  }

  .hero-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .detail-song-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--song-title-size);
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1.02;
  }

  .hero-subline {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 1rem;
    color: var(--muted);
  }

  .dot-sep {
    opacity: 0.4;
  }
  .bpm-tag {
    font-family: var(--font-mono);
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--gold);
  }

  .record-strip {
    margin-top: 2px;
    display: inline-flex;
    align-items: center;
    gap: 12px;
    font-family: var(--font-mono);
  }

  .record-rank-badge {
    min-width: 34px;
    height: 34px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    background: var(--gold-soft);
    border: 1px solid var(--gold-border);
    display: inline-grid;
    place-items: center;
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 800;
    color: var(--gold);
  }

  .record-score {
    font-size: 1rem;
    font-weight: 700;
    color: var(--text);
  }
  .record-acc {
    font-size: 0.84rem;
    color: var(--cyan);
  }

  .hero-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }

  @media (max-width: 940px) {
    .hero-top {
      flex-direction: column;
      align-items: flex-start;
    }
  }
</style>
