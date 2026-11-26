<script>
  import Icon from "../ui/Icon.svelte";

  let {
    showBrand = false,
    muted = false,
    hidden = false,
    ontoggleaudio = () => {},
  } = $props();
</script>

{#if !hidden}
  <header class="top-bar">
    {#if showBrand}
      <div class="brand-mini" id="top-brand">
        <span class="brand-rhythm">RHYTHM</span><span class="brand-slash"
          >//</span
        ><span class="brand-hands">HANDS</span>
      </div>
    {/if}

    <button
      id="btn-audio-toggle"
      class="audio-btn"
      class:is-muted={muted}
      type="button"
      aria-label="Música"
      title="Música"
      onclick={(e) => {
        e.stopPropagation();
        ontoggleaudio();
      }}
    >
      <Icon name={muted ? "mute" : "volume"} size={18} />
      <span class="mini-eq" aria-hidden="true"><i></i><i></i><i></i></span>
    </button>
  </header>
{/if}

<style>
  .top-bar {
    position: relative;
    z-index: 30;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--top-bar-pad-top) var(--top-bar-pad-x) 0;
    min-height: 52px;
    pointer-events: none;
  }

  .top-bar > :global(*) {
    pointer-events: auto;
  }

  .brand-mini {
    font-family: var(--font-display);
    font-size: var(--brand-size);
    font-weight: 800;
    display: inline-flex;
    gap: 4px;
    opacity: 0.85;
  }

  .brand-slash {
    color: var(--cyan);
  }
  .brand-hands {
    color: var(--muted);
    font-weight: 400;
  }

  .audio-btn {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 13px;
    border-radius: var(--radius-pill);
    background: var(--surface);
    border: 1px solid var(--line);
    backdrop-filter: blur(var(--glass-blur));
    color: var(--text);
    cursor: pointer;
    transition:
      border-color var(--dur-fast) ease,
      background var(--dur-fast) ease,
      transform var(--dur-fast) ease;
  }

  .audio-btn:hover {
    border-color: var(--cyan);
    background: var(--surface-hover);
    transform: scale(1.04);
  }

  .audio-btn.is-muted {
    color: var(--dim);
  }

  .mini-eq {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    height: 11px;
  }

  .mini-eq i {
    width: 2px;
    height: 100%;
    background: var(--cyan);
    transform-origin: bottom;
    animation: eqBar 0.72s ease-in-out infinite alternate;
  }
  .mini-eq i:nth-child(2) {
    animation-delay: 0.18s;
    background: var(--text);
  }
  .mini-eq i:nth-child(3) {
    animation-delay: 0.34s;
    background: var(--crimson);
  }
  .audio-btn.is-muted .mini-eq i {
    animation: none;
    transform: scaleY(0.2);
    background: var(--dim);
  }
</style>
