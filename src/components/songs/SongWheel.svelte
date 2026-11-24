<script>
  import Button from '../ui/Button.svelte';

  let {
    songs = [],
    selectedIdx = 0,
    errorMessage = '',
    onselect = () => {},
  } = $props();

  let listEl = $state(null);
  let scrollSnapTimer = null;

  let counterText = $derived(
    songs.length
      ? `${String(selectedIdx + 1).padStart(2, '0')} / ${String(songs.length).padStart(2, '0')}`
      : '00 / 00',
  );

  $effect(() => {
    const idx = selectedIdx;
    if (!listEl || !songs.length) return;
    const card = listEl.querySelector(`[data-song-idx="${idx}"]`);
    card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  function handleListScroll() {
    if (!listEl || songs.length <= 1) return;
    clearTimeout(scrollSnapTimer);
    scrollSnapTimer = setTimeout(() => {
      if (!listEl) return;
      const boxRect = listEl.getBoundingClientRect();
      const centerY = boxRect.top + boxRect.height / 2;
      let closestIdx = selectedIdx;
      let bestDist = Infinity;
      listEl.querySelectorAll('.song-card').forEach((card) => {
        const r = card.getBoundingClientRect();
        const d = Math.abs(r.top + r.height / 2 - centerY);
        if (d < bestDist) {
          bestDist = d;
          closestIdx = Number(card.dataset.songIdx);
        }
      });
      if (closestIdx !== selectedIdx) onselect(closestIdx);
    }, 120);
  }
</script>

<div class="wheel-column">
  <div class="wheel-nav-head">
    <span id="song-counter" class="song-counter">{counterText}</span>
    <div class="wheel-arrows">
      <Button
        id="song-prev-btn"
        variant="icon"
        icon="chevron-up"
        iconSize={15}
        ariaLabel="Anterior"
        onclick={() => onselect(selectedIdx - 1)}
      />
      <Button
        id="song-next-btn"
        variant="icon"
        icon="chevron-down"
        iconSize={15}
        ariaLabel="Siguiente"
        onclick={() => onselect(selectedIdx + 1)}
      />
    </div>
  </div>

  <div class="wheel-viewport">
    <div
      bind:this={listEl}
      id="song-list"
      class="song-wheel-list"
      role="listbox"
      aria-label="Pistas"
      onscroll={handleListScroll}
    >
      {#each songs as song, idx (song.id)}
        {@const isSel = idx === selectedIdx}
        <button
          type="button"
          class="song-card"
          class:is-selected={isSel}
          role="option"
          aria-selected={isSel ? 'true' : 'false'}
          data-song-idx={idx}
          onclick={() => onselect(idx)}
        >
          <div class="song-card-thumb">
            <span>{(song.title || song.id).slice(0, 6).toUpperCase()}</span>
            {#if song.cover}
              <img
                src={`songs/${song.id}/${song.cover}`}
                alt={song.title || song.id}
                onerror={(e) => { e.currentTarget.hidden = true; }}
              />
            {/if}
          </div>

          <div class="song-card-info">
            <h4 class="song-card-title">{song.title || song.id}</h4>
            <p class="song-card-artist">{song.artist || ''}</p>
          </div>

          <div class="song-card-right">
            <span class="song-card-bpm">{song.bpm || 120}</span>
            {#if isSel}
              <span class="song-card-playing" aria-hidden="true"><i></i><i></i><i></i></span>
            {/if}
          </div>
        </button>
      {/each}
    </div>
  </div>

  {#if errorMessage}
    <div id="song-error-box" class="error-banner">{errorMessage}</div>
  {/if}
</div>

<style>
  .wheel-column {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .wheel-nav-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 8px;
  }

  .song-counter {
    font-family: var(--font-mono);
    font-size: 0.78rem;
    font-weight: 700;
    color: var(--muted);
    letter-spacing: 0.1em;
  }

  .wheel-arrows {
    display: inline-flex;
    gap: 6px;
  }

  .wheel-viewport {
    position: relative;
    height: var(--wheel-height);
    overflow: hidden;
    -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 18%, #000 82%, transparent 100%);
    mask-image: linear-gradient(180deg, transparent 0%, #000 18%, #000 82%, transparent 100%);
  }

  .song-wheel-list {
    height: 100%;
    overflow-y: auto;
    scroll-snap-type: y mandatory;
    scroll-behavior: smooth;
    padding: var(--wheel-pad-y) 6px var(--wheel-pad-y) 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .song-card {
    scroll-snap-align: center;
    width: 100%;
    text-align: left;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px 16px;
    border-radius: var(--radius-lg);
    background: var(--surface-card);
    border: 1px solid var(--line-faint);
    backdrop-filter: blur(var(--glass-blur));
    color: var(--text);
    cursor: pointer;
    opacity: 0.52;
    transform: translateX(18px) scale(0.95);
    transition:
      transform 0.28s var(--ease-spring),
      opacity var(--dur-base) ease,
      background var(--dur-base) ease,
      border-color var(--dur-base) ease;
  }

  .song-card:hover {
    opacity: 0.85;
    transform: translateX(8px) scale(0.98);
  }

  .song-card.is-selected {
    opacity: 1;
    transform: translateX(-10px) scale(1.02);
    background: linear-gradient(90deg, var(--cyan-soft), rgba(20, 25, 38, 0.88) 58%);
    border-color: var(--cyan-border);
    box-shadow: 0 14px 32px rgba(0, 0, 0, 0.45);
  }

  .song-card-thumb {
    position: relative;
    width: var(--thumb-size);
    height: var(--thumb-size);
    border-radius: var(--radius-md);
    overflow: hidden;
    flex-shrink: 0;
    background: var(--surface-dark);
    display: grid;
    place-items: center;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    color: var(--muted);
  }

  .song-card-thumb img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .song-card-info { flex: 1; min-width: 0; }
  .song-card-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--song-card-title-size);
    font-weight: 800;
    letter-spacing: 0.04em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .song-card-artist { margin: 2px 0 0; font-size: 0.8rem; color: var(--muted); }

  .song-card-right { display: flex; flex-direction: column; align-items: flex-end; gap: 5px; }
  .song-card-bpm { font-family: var(--font-mono); font-size: 0.74rem; font-weight: 700; color: var(--gold); }
  .song-card-playing { display: inline-flex; align-items: flex-end; gap: 2px; height: 10px; }
  .song-card-playing i { width: 2px; height: 100%; background: var(--cyan); animation: eqBar 0.6s ease-in-out infinite alternate; }
  .song-card-playing i:nth-child(2) { animation-delay: 0.18s; background: var(--crimson); }
  .song-card-playing i:nth-child(3) { animation-delay: 0.34s; }

  .error-banner {
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--crimson-soft);
    border: 1px solid rgba(255, 46, 85, 0.4);
    color: var(--danger-text);
    font-size: 0.82rem;
  }
</style>
