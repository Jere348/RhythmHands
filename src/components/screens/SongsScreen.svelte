<script lang="ts">
  import { onMount, tick } from "svelte";
  import { animate, stagger } from "animejs";
  import ScreenHeader from "../ui/ScreenHeader.svelte";
  import BasicVisualizer from "../ui/BasicVisualizer.svelte";
  import SongTrackBox from "../songs/SongTrackBox.svelte";
  import {
    app,
    diffLabel,
    getDiffEntries,
    type SongEntry,
  } from "../../stores/app.svelte.ts";
  import { audioEngine } from "../../engine/audio.ts";
  import { previewViz, VIZ_AUDIO_GAIN } from "../../theme/vis.ts";
  import {
    extractCoverPalette,
    type CoverPalette,
  } from "../../utils/coverColor.ts";
  import BentoGridBackground from "../layout/BentoGridBackground.svelte";

  let songs = $derived(app.songs ?? []);
  let selectedIdx = $derived(app.selectedSongIdx ?? 0);
  let activeSong = $derived(songs[selectedIdx] ?? null);

  let palette = $state<CoverPalette>({
    averageHex: "#7730f2",
    accentHex: "#7ce89a",
    glowRgba: "rgba(124, 232, 154, 0.3)",
  });

  let heroImgEl = $state<HTMLImageElement | null>(null);
  let listEl = $state<HTMLDivElement | null>(null);
  let bgCoverFailed = $state(false);
  let mounted = false;

  function getCoverUrl(song: SongEntry | null | undefined): string {
    if (!song?.cover) return "";
    return `songs/${song.id}/${song.cover}`;
  }

  function getSongBadgeDiff(song: SongEntry): string {
    const diffs = getDiffEntries(song);
    if (diffs.includes(app.selectedDiff)) return app.selectedDiff;
    return diffs.at(-1) ?? "normal";
  }

  function getSource() {
    const binding = audioEngine.getVisualizerSource();
    if (binding) audioEngine.setVisualizerGain(VIZ_AUDIO_GAIN);
    return binding;
  }

  let vizAppearance = $derived({
    ...previewViz,
    gradientStops: [
      { pos: 0, color: palette.accentHex },
      { pos: 0.55, color: palette.averageHex },
      { pos: 1, color: palette.accentHex },
    ],
  });

  async function handleCoverLoad() {
    bgCoverFailed = false;
    if (heroImgEl) {
      palette = await extractCoverPalette(heroImgEl);
    }
  }

  function handleCoverError() {
    bgCoverFailed = true;
    palette = {
      averageHex: "#555555",
      accentHex: "#b8b8b8",
      glowRgba: "rgba(0, 0, 0, 0.25)",
    };
  }

  function scrollSelectedIntoView() {
    if (!listEl) return;
    const activeRow =
      listEl.querySelectorAll<HTMLElement>(".track-row")[selectedIdx];
    activeRow?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }

  // Keep selected card's cover visible on the left while pushing non-selected cards right
  function getTargetOffsetX(index: number, activeIndex: number): number {
    if (index === activeIndex) return -20;
    const dist = Math.abs(index - activeIndex);
    return Math.min(220, 110 + dist * 35);
  }

  function runSelectionAnim() {
    if (!listEl) return;
    const cards = listEl.querySelectorAll<HTMLElement>(".track-row");
    if (!cards.length) return;

    animate(cards, {
      translateX: (_el: HTMLElement, i: number) =>
        getTargetOffsetX(i, selectedIdx),
      scale: (_el: HTMLElement, i: number) => {
        const dist = Math.abs(i - selectedIdx);
        if (i === selectedIdx) return 1.03;
        return Math.max(0.9, 0.96 - dist * 0.02);
      },
      opacity: (_el: HTMLElement, i: number) => {
        const dist = Math.abs(i - selectedIdx);
        if (i === selectedIdx) return 1;
        return Math.max(0.45, 0.88 - dist * 0.11);
      },
      duration: 300,
      ease: "outQuart",
    });
  }

  $effect(() => {
    selectedIdx;
    activeSong?.id;
    bgCoverFailed = false;
    if (!mounted) return;
    void tick().then(() => {
      runSelectionAnim();
      scrollSelectedIntoView();
    });
  });

  onMount(() => {
    mounted = true;
    if (!listEl) return;
    const cards = listEl.querySelectorAll<HTMLElement>(".track-row");
    if (!cards.length) return;

    animate(cards, {
      opacity: [0, 1],
      translateX: [
        (_el: HTMLElement, i: number) => getTargetOffsetX(i, selectedIdx) + 70,
        (_el: HTMLElement, i: number) => getTargetOffsetX(i, selectedIdx),
      ],
      delay: stagger(45),
      duration: 360,
      ease: "outCubic",
    });

    scrollSelectedIntoView();
  });

  function selectSong(idx: number) {
    if (!songs.length) return;
    app.selectSong?.(idx);
  }

  function launchSelected() {
    if (!activeSong) return;
    void app.launchSong?.();
  }
</script>

<section
  id="screen-songs"
  class="screen songs-screen"
  aria-label="Pistas"
  style="--viz-accent: {palette.accentHex}; --viz-avg: {palette.averageHex}; --viz-glow: {palette.glowRgba};"
>
  <BentoGridBackground accent={palette.accentHex}></BentoGridBackground>

  <div class="cover-backdrop" aria-hidden="true">
    {#if activeSong?.cover && !bgCoverFailed}
      <img
        bind:this={heroImgEl}
        src={getCoverUrl(activeSong)}
        alt=""
        class="cover-backdrop-img"
        onload={handleCoverLoad}
        onerror={handleCoverError}
      />
    {/if}
    <div class="cover-backdrop-scrim"></div>
  </div>

  <div class="songs-header-wrap">
    <ScreenHeader
      title="PISTAS"
      onback={() => app.showScreen?.("main", "back")}
    />
  </div>

  <div class="songs-layout">
    {#if app.songError}
      <div class="songs-empty" role="status">
        No se pudieron cargar las pistas: {app.songError}
      </div>
    {:else if !songs.length}
      <div class="songs-empty" role="status">Cargando pistas…</div>
    {:else}
      <div
        bind:this={listEl}
        class="track-stack"
        role="listbox"
        aria-label="Lista de pistas"
      >
        {#each songs as song, idx (song.id)}
          {@const diffKey = getSongBadgeDiff(song)}
          <SongTrackBox
            title={song.title || song.id}
            artist={song.artist || ""}
            songBPM={song.bpm || 120}
            difficulty={diffKey}
            difficultyLabel={diffLabel(diffKey)}
            songCoverUrl={getCoverUrl(song)}
            selected={idx === selectedIdx}
            onselect={() => selectSong(idx)}
            onlaunch={launchSelected}
          />
        {/each}
      </div>
    {/if}
  </div>

  <div class="bottom-viz-wrap" aria-hidden="true">
    <BasicVisualizer
      source={getSource}
      analysis={previewViz}
      appearance={vizAppearance}
      active={app.screen === "songs" && !app.isGameRunning}
      width="100%"
      height={120}
    />
  </div>
</section>

<style>
  .songs-screen {
    position: relative;
    isolation: isolate;
    width: 100%;
    max-width: 100vw;
    height: 100%;
    margin: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    padding: 0;
  }

  .songs-header-wrap {
    position: relative;
    z-index: 4;
    width: 100%;
    flex-shrink: 0;
  }

  .cover-backdrop {
    position: fixed;
    inset: 0;
    z-index: -1;
    overflow: hidden;
    pointer-events: none;
    background: var(--bg, #07090d);
  }

  .cover-backdrop-scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      0deg,
      rgba(0, 0, 0, 0.92) 0%,
      rgba(0, 0, 0, 0.25) 22%,
      rgba(0, 0, 0, 0.15) 50%,
      rgba(0, 0, 0, 0.35) 85%,
      rgba(0, 0, 0, 0.85) 100%
    );
  }

  .cover-backdrop-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    transform: scale(1.14);
    filter: blur(28px) saturate(1.25) brightness(0.65);
    transition:
      filter 320ms ease,
      transform 400ms ease;
  }

  .songs-layout {
    position: relative;
    z-index: 2;
    flex: 1;
    width: 100%;
    max-width: 100%;
    display: flex;
    justify-content: flex-end;
    align-items: center;
    padding: 12px 0 128px 48px;
    overflow: hidden;
    min-height: 0;
  }

  .track-stack {
    width: min(680px, 72vw);
    max-height: 100%;
    overflow-y: auto;
    overflow-x: visible;
    padding: 32px 0 32px 32px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    scrollbar-width: none;
  }

  .track-stack::-webkit-scrollbar {
    display: none;
  }

  .songs-empty {
    margin: auto;
    padding: 16px 24px;
    border-radius: 10px;
    background: rgba(13, 17, 25, 0.78);
    color: var(--text, #f4f6fa);
    font-size: 0.95rem;
  }

  .bottom-viz-wrap {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    height: 120px;
    z-index: 3;
    pointer-events: none;
  }
</style>
