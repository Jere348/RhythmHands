<script lang="ts">
  import { onMount } from "svelte";
  import { animate, type JSAnimation } from "animejs";
  import { audioEngine } from "./engine/audio.ts";
  import SongIntro from "./components/screens/SongIntro.svelte";
  import { app, LAUNCH_TIMING, type ScreenName } from "./stores/app.svelte.ts";

  import BentoGridBackground from "./components/layout/BentoGridBackground.svelte";
  import PrepareOverlay from "./components/layout/PrepareOverlay.svelte";
  import GameScreen from "./components/screens/GameScreen.svelte";

  import TitleScreen from "./components/screens/TitleScreen.svelte";
  import MainMenuScreen from "./components/screens/MainMenuScreen.svelte";
  import SongsScreen from "./components/screens/SongsScreen.svelte";
  import HowToScreen from "./components/screens/HowToScreen.svelte";
  import SettingsScreen from "./components/screens/SettingsScreen.svelte";
  import ResultsScreen from "./components/screens/ResultsScreen.svelte";

  type MainMenuAction =
    | Exclude<ScreenName, "title" | "main" | "results">
    | "quit";

  const MAIN_MENU_ACTIONS: readonly MainMenuAction[] = [
    "songs",
    "howto",
    "settings",
    "quit",
  ];

  const TITLE_POINT = { x: 0.5, y: 0.5 };
  const DEFAULT_POINT = { x: 0.9, y: 0.2 };

  let camVideo: HTMLVideoElement | null = $state(null);
  let point = $state({ x: TITLE_POINT.x, y: TITLE_POINT.y });
  const rawPoint = { x: TITLE_POINT.x, y: TITLE_POINT.y };
  let pointAnim: JSAnimation | null = null;
  let unlocked = false;

  onMount(() => {
    app.boot();
    return () => {
      pointAnim?.cancel();
      pointAnim = null;
    };
  });

  $effect(() => {
    const isTitle = app.screen === "title";
    const target = isTitle ? TITLE_POINT : DEFAULT_POINT;

    pointAnim?.cancel();
    pointAnim = animate(rawPoint, {
      x: target.x,
      y: target.y,
      duration: 500,
      ease: "outExpo",
      onRender: () => {
        point.x = rawPoint.x;
        point.y = rawPoint.y;
      },
    });
  });

  function handleFirstGesture(): void {
    if (unlocked) return;
    unlocked = true;
    app.unlockAudio();
  }

  function quitApp(): void {
    audioEngine.playSfx("back");
    window.close();
  }

  function runMainMenuAction(action: MainMenuAction): void {
    if (action === "quit") {
      quitApp();
      return;
    }
    app.showScreen(action, "confirm");
  }

  function handleKeydown(e: KeyboardEvent): void {
    handleFirstGesture();

    if (app.isGameRunning) {
      if (e.key === "Enter" || e.key === " ") e.preventDefault();
      return;
    }

    if (app.screen === "title") {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        app.showScreen("main", "confirm");
      }
      return;
    }

    if (app.screen === "main") {
      if (e.key === "ArrowDown" || e.key === "ArrowRight") {
        e.preventDefault();
        audioEngine.playSfx("tick");
        app.mainMenuFocusIdx =
          (app.mainMenuFocusIdx + 1) % MAIN_MENU_ACTIONS.length;
      } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
        e.preventDefault();
        audioEngine.playSfx("tick");
        app.mainMenuFocusIdx =
          (app.mainMenuFocusIdx + MAIN_MENU_ACTIONS.length - 1) %
          MAIN_MENU_ACTIONS.length;
      } else if (e.key === "Enter") {
        e.preventDefault();
        const chosen = MAIN_MENU_ACTIONS[app.mainMenuFocusIdx];
        if (chosen) runMainMenuAction(chosen);
      } else if (e.key === "Escape") {
        e.preventDefault();
        app.showScreen("title", "back");
      }
      return;
    }

    if (app.screen === "songs") {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (app.songs.length > 1) app.selectSong(app.selectedSongIdx - 1);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (app.songs.length > 1) app.selectSong(app.selectedSongIdx + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        app.cycleDiff(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        app.cycleDiff(1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        void app.launchSong();
      } else if (e.key === "Escape") {
        e.preventDefault();
        app.showScreen("main", "back");
      }
      return;
    }

    if (app.screen === "howto" || app.screen === "settings") {
      if (e.key === "Escape") {
        e.preventDefault();
        app.showScreen("main", "back");
      }
      return;
    }

    if (app.screen === "results") {
      if (e.key === "Escape") {
        e.preventDefault();
        app.showScreen("songs", "back");
      } else if (
        e.key === "Enter" &&
        document.activeElement?.id !== "btn-back-songs"
      ) {
        e.preventDefault();
        void app.launchSong();
      }
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} onpointerdown={handleFirstGesture} />

<video bind:this={camVideo} id="cam" class="hidden-cam" playsinline muted
></video>

<BentoGridBackground
  visible={!app.isGameRunning && app.screen !== "songs"}
  accent="#7730f2"
  {point}
  baseAlpha={0.001}
  peakAlpha={0.95}
  radius={1000}
/>

{#if app.isGameRunning && app.currentSong}
  <div
    id="game-root"
    class:shown={app.launchPhase === "reveal" || app.launchPhase === "playing"}
    style:--reveal-ms="{LAUNCH_TIMING.reveal}ms"
  >
    <GameScreen
      songId={app.currentSong.id}
      diff={app.selectedDiff}
      speed={app.settings.speed}
      latency={app.settings.latency}
      sens={app.settings.sens}
      mirror={app.settings.camera.mirror}
      coverUrl={app.currentCoverUrl}
      onfinish={() => {
        app.launchPhase = "idle";
        app.isGameRunning = false;
      }}
    />
  </div>
{/if}

{#if !app.isGameRunning || app.launchPhase !== "playing"}
  <div id="ui-root">
    {#if app.screen === "title"}
      <TitleScreen onstart={() => app.showScreen("main", "confirm")} />
    {:else if app.screen === "main"}
      <MainMenuScreen
        focusIdx={app.mainMenuFocusIdx}
        onfocus={(idx: number) => {
          app.mainMenuFocusIdx = idx;
        }}
        onnavigate={(
          target: Exclude<ScreenName, "title" | "main" | "results">,
        ) => app.showScreen(target, "confirm")}
        onquit={quitApp}
      />
    {:else if app.screen === "songs"}
      <SongsScreen />
    {:else if app.screen === "howto"}
      <HowToScreen />
    {:else if app.screen === "settings"}
      <SettingsScreen />
    {:else if app.screen === "results"}
      <ResultsScreen />
    {/if}
  </div>
{/if}

{#if app.currentSong && (app.launchPhase === "intro" || app.launchPhase === "reveal")}
  <SongIntro
    title={app.currentSong.title || app.currentSong.id}
    artist={app.currentSong.artist}
    coverUrl={app.currentCoverUrl}
    fromRect={app.launchFromRect}
    onreveal={() => (app.launchPhase = "reveal")}
    ondone={() => (app.launchPhase = "playing")}
  />
{/if}

<PrepareOverlay visible={app.showPrepare} title={app.prepareTitle} />

<style>
  .hidden-cam {
    display: none;
  }

  #ui-root {
    position: fixed;
    inset: 0;
    z-index: 10;
    display: flex;
    flex-direction: column;
  }

  #game-root {
    position: fixed;
    inset: 0;
    z-index: 200;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--reveal-ms, 700ms) ease;
  }

  #game-root.shown {
    opacity: 1;
    pointer-events: auto;
  }
</style>
