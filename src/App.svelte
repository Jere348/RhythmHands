<script>
  import { onMount } from "svelte";
  import { app } from "./stores/app.svelte.js";
  import { initGameEngine } from "./engine/game.js";
  import { audioEngine } from "./engine/audio.ts";
  import { vizManager } from "./engine/visualizer.js";

  import BentoGridBackground from "./components/layout/BentoGridBackground.svelte";
  import PrepareOverlay from "./components/layout/PrepareOverlay.svelte";

  import TitleScreen from "./components/screens/TitleScreen.svelte";
  import MainMenuScreen from "./components/screens/MainMenuScreen.svelte";
  import SongsScreen from "./components/screens/SongsScreen.svelte";
  import HowToScreen from "./components/screens/HowToScreen.svelte";
  import SettingsScreen from "./components/screens/SettingsScreen.svelte";
  import ResultsScreen from "./components/screens/ResultsScreen.svelte";

  let camVideo = $state(null);
  let gameCanvas = $state(null);
  let unlocked = false;

  onMount(() => {
    initGameEngine(gameCanvas, camVideo);
    app.boot();
    window.reloadVisualizerTheme = () => vizManager.reloadTheme();
    window.__rhVizDiag = () => vizManager.getDiagnostics();
  });

  function handleFirstGesture() {
    if (unlocked) return;
    unlocked = true;
    app.unlockAudio();
  }

  function handleKeydown(e) {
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
        app.mainMenuFocusIdx = (app.mainMenuFocusIdx + 1) % 4;
      } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
        e.preventDefault();
        audioEngine.playSfx("tick");
        app.mainMenuFocusIdx = (app.mainMenuFocusIdx + 3) % 4;
      } else if (e.key === "Enter") {
        e.preventDefault();
        const actions = ["songs", "howto", "settings", "quit"];
        const chosen = actions[app.mainMenuFocusIdx];
        if (chosen === "quit") {
          audioEngine.playSfx("back");
          window.close();
        } else if (chosen) {
          app.showScreen(chosen, "confirm");
        }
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
        app.launchSong();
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
        app.launchSong();
      }
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} onpointerdown={handleFirstGesture} />

<video bind:this={camVideo} id="cam" class="hidden-cam" playsinline muted
></video>

<BentoGridBackground
  accent="#7730f2"
  point={{ x: 0.78, y: 0.22 }}
  radius={650}
/>

<div id="ui-root">
  {#if !app.hideUIForGame}
    {#if app.screen === "title"}
      <TitleScreen onstart={() => app.showScreen("main", "confirm")} />
    {:else if app.screen === "main"}
      <MainMenuScreen
        focusIdx={app.mainMenuFocusIdx}
        onfocus={(idx) => {
          app.mainMenuFocusIdx = idx;
        }}
        onnavigate={(target) => app.showScreen(target, "confirm")}
        onquit={() => {
          audioEngine.playSfx("back");
          window.close();
        }}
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
  {/if}

  <PrepareOverlay visible={app.showPrepare} title={app.prepareTitle} />
</div>

<canvas bind:this={gameCanvas} id="game" class="game-canvas" hidden></canvas>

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

  .game-canvas {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    z-index: 200;
  }
</style>
