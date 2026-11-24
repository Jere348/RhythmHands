<script>
  import ScreenHeader from '../ui/ScreenHeader.svelte';
  import TrackHero from '../songs/TrackHero.svelte';
  import SongWheel from '../songs/SongWheel.svelte';
  import { app } from '../../stores/app.svelte.js';

  let wheelLockUntil = 0;

  function handleWheel(e) {
    if (!app.songs.length) return;
    e.preventDefault();
    const now = performance.now();
    if (now < wheelLockUntil) return;
    wheelLockUntil = now + 130;
    app.selectSong(app.selectedSongIdx + (e.deltaY > 0 ? 1 : -1));
  }
</script>

<section id="screen-songs" class="screen" aria-label="Pistas" onwheel={handleWheel}>
  <div class="songs-stage">
    <ScreenHeader title="PISTAS" onback={() => app.showScreen('main', 'back')} />

    <div class="songs-fluid-grid">
      <TrackHero
        song={app.currentSong}
        coverUrl={app.currentCoverUrl}
        diffs={app.currentDiffs}
        selectedMode={app.selectedMode}
        selectedDiff={app.selectedDiff}
        bestRecord={app.currentBestRecord}
        active={!app.isGameRunning}
        onmode={(m) => app.selectMode(m)}
        ondiff={(d) => app.selectDiff(d)}
        onlaunch={() => app.launchSong()}
      />

      <SongWheel
        songs={app.songs}
        selectedIdx={app.selectedSongIdx}
        errorMessage={app.songError}
        onselect={(idx) => app.selectSong(idx)}
      />
    </div>
  </div>
</section>

<style>
  .songs-stage {
    width: var(--songs-max-w);
    display: flex;
    flex-direction: column;
    flex: 1;
    justify-content: center;
  }

  .songs-fluid-grid {
    display: grid;
    grid-template-columns: 1.25fr 0.92fr;
    gap: var(--grid-gap-songs);
    align-items: center;
  }

  @media (max-width: 940px) {
    .songs-fluid-grid { grid-template-columns: 1fr; }
  }
</style>
