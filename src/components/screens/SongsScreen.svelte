<script lang="ts">
  import { onMount } from "svelte";
  import { animate, utils } from "animejs";
  import ScreenHeader from "../ui/ScreenHeader.svelte";
  import RadialVisualizer from "../ui/RadialVisualizer.svelte";
  import {
    app,
    bestRecordKey,
    type SongEntry,
  } from "../../stores/app.svelte.ts";
  import { audioEngine } from "../../engine/audio.ts";
  import {
    extractCoverPalette,
    type CoverPalette,
  } from "../../utils/coverColor.ts";
  import SongTrackBox from "../ui/SongTrackBox.svelte";
  import BentoGridBackground from "../layout/BentoGridBackground.svelte";

  const ROW_H = 96;
  const MAX_OFFSET = 550;
  const OFFSET_STEP = 178;
  const ENTER_SHIFT = 60;
  const WHEEL_STEP = 50;
  const COVER_POINT = { x: 0.2, y: 0.5 };

  let songs = $derived(app.songs ?? []);
  let selectedIdx = $derived(app.selectedSongIdx ?? 0);
  let activeSong = $derived(songs[selectedIdx] ?? null);

  const FAST_SCROLL_THRESHOLD_MS = 160;
  const COVER_DEBOUNCE_MS = 140;

  // svelte-ignore state_referenced_locally
  let coverSong = $state<SongEntry | null>(activeSong);
  let lastSelectTime = 0;
  let slowSteps = 0;

  $effect(() => {
    const nextSong = activeSong;
    bgCoverFailed = false;

    const now = performance.now();
    const delta = lastSelectTime === 0 ? Infinity : now - lastSelectTime;
    lastSelectTime = now;

    if (delta > FAST_SCROLL_THRESHOLD_MS) {
      slowSteps += 1;
      if (slowSteps >= 2) {
        coverSong = nextSong;
        return;
      }
    } else {
      slowSteps = 0;
    }

    const timer = window.setTimeout(() => {
      slowSteps = 2;
      coverSong = nextSong;
    }, COVER_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  });

  let palette = $state<CoverPalette>({
    averageHex: "#7730f2",
    accentHex: "#7ce89a",
    glowRgba: "rgba(124, 232, 154, 0.3)",
    prominentHex: "#fff",
  });

  let heroImgEl = $state<HTMLImageElement | null>(null);
  let listEl = $state<HTMLDivElement | null>(null);
  let coverEl = $state<HTMLDivElement | null>(null);
  let ringEl = $state<HTMLDivElement | null>(null);
  let listH = $state(0);
  let bgCoverFailed = $state(false);

  const prevDelta = new Map<string, number>();
  let prevSel = -1;
  let prevCount = 0;
  let wheelAcc = 0;

  function getCoverUrl(song: SongEntry | null | undefined): string {
    if (!song?.cover) return "";
    return `songs/${song.id}/${song.cover}`;
  }

  async function handleCoverLoad() {
    bgCoverFailed = false;
    palette = await extractCoverPalette(heroImgEl);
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

  const circularDelta = (i: number, sel: number, n: number): number => {
    const half = Math.floor(n / 2);
    return ((((i - sel + half) % n) + n) % n) - half;
  };

  const xOffset = (d: number): number =>
    Math.min(MAX_OFFSET, OFFSET_STEP * Math.sqrt(Math.abs(d)));

  interface RowPlan {
    d: number;
    x: number;
    y: number;
    scale: number;
    opacity: number;
  }

  onMount(() => {
    app.coverRectProvider = () => {
      const r = coverEl?.getBoundingClientRect();
      return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
    };

    let raf = 0;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const { pulse } = audioEngine.updateBeat(now);
      const beat = pulse.toFixed(4);
      const strong = (pulse * pulse).toFixed(4);
      for (const el of [listEl, coverEl, ringEl]) {
        el?.style.setProperty("--beat", beat);
        el?.style.setProperty("--beat-strong", strong);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => {
      app.coverRectProvider = null;
      cancelAnimationFrame(raf);
    };
  });

  function layoutRows() {
    const root = listEl;
    const n = songs.length;
    if (!root || !n || listH <= 0) return;

    const slots = Array.from(root.querySelectorAll<HTMLElement>(".track-slot"));
    if (slots.length !== n) return;

    if (n !== prevCount) {
      prevDelta.clear();
      prevCount = n;
      prevSel = -1;
    }

    const shift = prevSel < 0 ? 0 : circularDelta(selectedIdx, prevSel, n);
    const visible = Math.max(0, Math.floor((listH / ROW_H - 1) / 2));
    const plan = new Map<HTMLElement, RowPlan>();
    const entering = new Set<HTMLElement>();

    for (const el of slots) {
      const id = el.dataset.id ?? "";
      const d = circularDelta(Number(el.dataset.idx), selectedIdx, n);
      const abs = Math.abs(d);
      const shown = abs <= visible;
      const row: RowPlan = {
        d,
        x: xOffset(d),
        y: (listH - ROW_H) / 2 + d * ROW_H,
        scale: d === 0 ? 1 : 0.94,
        opacity: shown ? 1 : 0,
      };
      plan.set(el, row);
      el.style.pointerEvents = shown ? "auto" : "none";

      const prev = prevDelta.get(id);
      if (prev === undefined) {
        utils.set(el, {
          x: row.x + ENTER_SHIFT,
          y: row.y,
          scale: row.scale,
          opacity: 0,
        });
        entering.add(el);
      } else if (prev - shift !== d) {
        utils.set(el, { x: row.x, y: row.y, scale: row.scale, opacity: 0 });
      }
      prevDelta.set(id, d);
    }
    prevSel = selectedIdx;

    const reduce =
      typeof matchMedia !== "undefined" &&
      matchMedia("(prefers-reduced-motion: reduce)").matches;

    animate(slots, {
      //@ts-ignore
      x: (el) => plan.get(el as HTMLElement)!.x,
      //@ts-ignore
      y: (el) => plan.get(el as HTMLElement)!.y,
      //@ts-ignore
      scale: (el) => plan.get(el as HTMLElement)!.scale,
      //@ts-ignore
      opacity: (el) => plan.get(el as HTMLElement)!.opacity,
      //@ts-ignore
      delay: (el) =>
        entering.has(el as HTMLElement)
          ? Math.abs(plan.get(el as HTMLElement)!.d) * 45
          : 0,
      duration: reduce ? 1 : 420,
      ease: "outExpo",
    });
  }

  $effect(() => {
    songs.length;
    selectedIdx;
    listH;
    layoutRows();
  });

  $effect(() => {
    selectedIdx;
    activeSong?.id;
    bgCoverFailed = false;
  });

  function selectSong(idx: number) {
    if (!songs.length) return;
    const clamped = ((idx % songs.length) + songs.length) % songs.length;
    app.selectSong?.(clamped);
  }

  function launchSelected() {
    if (!activeSong) return;
    void app.launchSong?.();
  }

  function handleRowSelect(idx: number) {
    if (app.launchPhase !== "idle") return;
    if (idx === selectedIdx) launchSelected();
    else selectSong(idx);
  }

  function handleWheel(e: WheelEvent) {
    if (app.launchPhase !== "idle") return;
    wheelAcc += e.deltaY;
    if (Math.abs(wheelAcc) < WHEEL_STEP) return;
    selectSong(selectedIdx + Math.sign(wheelAcc));
    wheelAcc = 0;
  }
</script>

<section
  id="screen-songs"
  class="screen songs-screen"
  class:launching={app.launchPhase !== "idle"}
  aria-label="Pistas"
  style="--row-h: {ROW_H}px; --viz-accent: {palette.accentHex}; --viz-avg: {palette.averageHex}; --viz-glow: {palette.glowRgba};"
>
  <div class="cover-backdrop" aria-hidden="true">
    {#if coverSong?.cover && !bgCoverFailed}
      <img
        bind:this={heroImgEl}
        src={getCoverUrl(coverSong)}
        alt=""
        class="cover-backdrop-img"
        onload={handleCoverLoad}
        onerror={handleCoverError}
      />
    {/if}
    <div class="cover-backdrop-scrim"></div>
  </div>

  <div class="bento-layer" aria-hidden="true">
    <BentoGridBackground
      accent={palette.averageHex}
      point={COVER_POINT}
      radius={380}
    />
  </div>

  <div
    bind:this={ringEl}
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

  {#if coverSong?.cover && !bgCoverFailed}
    <div
      bind:this={coverEl}
      class="cover-art"
      aria-hidden="true"
      style="--cover-x: {COVER_POINT.x}; --cover-y: {COVER_POINT.y};"
    >
      {#key coverSong.id}
        <img src={getCoverUrl(coverSong)} alt="" />
      {/key}
    </div>
  {/if}

  <div class="header-layer">
    <ScreenHeader
      title="Jugar"
      onback={() => app.showScreen?.("main", "back")}
    />
  </div>

  <div class="edge-blur edge-blur-top" aria-hidden="true"></div>
  <div class="edge-blur edge-blur-bottom" aria-hidden="true"></div>

  <div class="songs-layout" onwheel={handleWheel}>
    <div
      bind:this={listEl}
      bind:clientHeight={listH}
      class="track-stack"
      role="listbox"
      aria-label="Lista de pistas"
    >
      {#each songs as song, idx (song.id)}
        {@const isSelected = idx === selectedIdx}
        {@const diff = song.difficulty}
        <div
          class="track-slot"
          role="presentation"
          data-idx={idx}
          data-id={song.id}
        >
          <SongTrackBox
            title={song.title || song.id}
            artist={song.artist}
            songBPM={song.bpm}
            difficulty={diff}
            bestRecord={app.bestRecords[bestRecordKey(song.id, diff)] ?? null}
            selected={isSelected}
            onselect={() => handleRowSelect(idx)}
          />
        </div>
      {/each}
    </div>

    {#if !songs.length}
      <p class="empty">{app.songError || "Cargando pistas…"}</p>
    {/if}
  </div>
</section>

<style>
  .songs-screen {
    position: relative;
    isolation: isolate;
    width: 100%;
    max-width: none;
    height: 100%;
    margin: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    padding: 0;
  }

  .cover-backdrop {
    position: fixed;
    inset: 0;
    z-index: -2;
    overflow: hidden;
    pointer-events: none;
  }

  .bento-layer {
    position: fixed;
    inset: 0;
    z-index: -1;
    pointer-events: none;
  }

  .header-layer {
    position: relative;
    z-index: 4;
  }

  .edge-blur {
    position: fixed;
    left: 0;
    right: 0;
    z-index: 3;
    pointer-events: none;
    backdrop-filter: blur(14px) saturate(1.2);
    -webkit-backdrop-filter: blur(14px) saturate(1.2);
  }

  .edge-blur-top {
    top: 0;
    height: 140px;
    background: linear-gradient(
      180deg,
      rgba(0, 0, 0, 0.72) 0%,
      rgba(0, 0, 0, 0.34) 55%,
      rgba(0, 0, 0, 0) 100%
    );
    mask-image: linear-gradient(
      180deg,
      rgba(0, 0, 0, 1) 0%,
      rgba(0, 0, 0, 0.65) 55%,
      rgba(0, 0, 0, 0) 100%
    );
    -webkit-mask-image: linear-gradient(
      180deg,
      rgba(0, 0, 0, 1) 0%,
      rgba(0, 0, 0, 0.65) 55%,
      rgba(0, 0, 0, 0) 100%
    );
  }

  .edge-blur-bottom {
    bottom: 0;
    height: 140px;
    background: linear-gradient(
      0deg,
      rgba(0, 0, 0, 0.72) 0%,
      rgba(0, 0, 0, 0.34) 55%,
      rgba(0, 0, 0, 0) 100%
    );
    mask-image: linear-gradient(
      0deg,
      rgba(0, 0, 0, 1) 0%,
      rgba(0, 0, 0, 0.65) 55%,
      rgba(0, 0, 0, 0) 100%
    );
    -webkit-mask-image: linear-gradient(
      0deg,
      rgba(0, 0, 0, 1) 0%,
      rgba(0, 0, 0, 0.65) 55%,
      rgba(0, 0, 0, 0) 100%
    );
  }

  .songs-layout {
    position: relative;
    z-index: 2;
    flex: 1;
    width: 100%;
    min-height: 0;
  }

  .cover-backdrop-scrim {
    position: absolute;
    inset: 0;
    background: radial-gradient(
      circle at 50% 50%,
      rgba(0, 0, 0, 0.08) 0%,
      rgba(0, 0, 0, 0.52) 100%
    );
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

  .track-stack {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(640px, 66vw);
  }

  .track-slot {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: var(--row-h);
    opacity: 0;
    transform-origin: left center;
    will-change: transform, opacity;
  }

  .empty {
    position: absolute;
    top: 50%;
    right: 48px;
    margin: 0;
    transform: translateY(-50%);
    color: var(--muted);
  }

  .cover-art {
    position: fixed;
    left: calc(var(--cover-x) * 100%);
    top: calc(var(--cover-y) * 100%);
    z-index: 1;
    width: min(360px, 28vw);
    aspect-ratio: 1;
    transform: translate(-50%, -50%)
      translateY(calc(var(--beat-strong, 0) * -10px + var(--beat, 0) * -2px))
      scale(calc(1 + var(--beat, 0) * 0.01 + var(--beat-strong, 0) * 0.035));
    will-change: transform;
    box-shadow:
      0 24px 55px rgba(0, 0, 0, 0.65),
      0 0 0 1px var(--line),
      0 0 calc(70px + var(--beat-strong, 0) * 60px) var(--viz-glow);
  }

  .cover-art img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .cover-ring {
    position: fixed;
    left: calc(var(--cover-x) * 100%);
    top: calc(var(--cover-y) * 100%);
    z-index: 0;
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  .track-stack,
  .header-layer,
  .cover-ring,
  .edge-blur {
    transition:
      opacity 420ms ease,
      transform 520ms var(--ease-spring);
  }

  .launching .track-stack {
    opacity: 0;
    transform: translateX(80px);
  }

  .launching .header-layer,
  .launching .cover-ring,
  .launching .edge-blur {
    opacity: 0;
    pointer-events: none;
  }

  .launching .cover-art {
    visibility: hidden;
  }
</style>
