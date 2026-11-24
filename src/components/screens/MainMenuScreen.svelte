<script>
  import Icon from '../ui/Icon.svelte';
  import { studioAudio } from '../../engine/audio.js';

  let {
    focusIdx = 0,
    onfocus = () => {},
    onnavigate = () => {},
    onquit = () => {},
  } = $props();

  let logoFailed = $state(false);
  let btnEls = $state([]);

  const items = [
    { action: 'goto-songs',    title: 'JUGAR',      icon: 'play',    tone: 'primary' },
    { action: 'goto-howto',    title: 'CÓMO JUGAR', icon: 'wave',    tone: 'default' },
    { action: 'goto-settings', title: 'AJUSTES',    icon: 'sliders', tone: 'default' },
    { action: 'quit-app',      title: 'SALIR',      icon: 'power',   tone: 'danger' },
  ];

  $effect(() => {
    btnEls[focusIdx]?.focus();
  });

  function trigger(action) {
    if (action === 'goto-songs') onnavigate('songs');
    else if (action === 'goto-howto') onnavigate('howto');
    else if (action === 'goto-settings') onnavigate('settings');
    else if (action === 'quit-app') onquit();
  }
</script>

<section id="screen-main" class="screen" aria-label="Menú principal">
  <div class="main-stage">
    <div class="main-brand">
      {#if !logoFailed}
        <img
          class="main-menu-logo"
          src="assets/sprites/logo.svg"
          alt="RhythmHands"
          onerror={() => { logoFailed = true; }}
        />
      {:else}
        <h1 class="main-menu-fallback-title">RHYTHM<span>//HANDS</span></h1>
      {/if}
    </div>

    <nav class="main-menu-nav" aria-label="Menú">
      {#each items as item, idx (item.action)}
        <button
          bind:this={btnEls[idx]}
          type="button"
          class="menu-item tone-{item.tone}"
          class:is-focused={idx === focusIdx}
          data-action={item.action}
          onclick={() => trigger(item.action)}
          onmouseenter={() => {
            if (focusIdx !== idx) {
              onfocus(idx);
              studioAudio.playSfx('tick');
            }
          }}
        >
          <span class="menu-item-bar"></span>
          <span class="menu-ico"><Icon name={item.icon} size={22} /></span>
          <span class="menu-item-title">{item.title}</span>
        </button>
      {/each}
    </nav>
  </div>
</section>

<style>
  .main-stage {
    width: var(--main-max-w);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 36px;
    padding-left: clamp(8px, 4vw, 56px);
  }

  .main-menu-logo {
    width: var(--main-logo-w);
    height: auto;
    display: block;
  }

  .main-menu-fallback-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 3rem;
    letter-spacing: 0.1em;
  }
  .main-menu-fallback-title span { color: var(--cyan); }

  .main-menu-nav {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }

  .menu-item {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 16px;
    padding: 12px 26px 12px 18px;
    border: none;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--muted);
    font-family: var(--font-display);
    font-size: var(--menu-item-size);
    font-weight: 800;
    letter-spacing: 0.12em;
    cursor: pointer;
    transition: transform var(--dur-base) var(--ease-spring), color var(--dur-fast) ease, background var(--dur-fast) ease;
  }

  .menu-item-bar {
    width: 4px;
    height: 24px;
    border-radius: 4px;
    background: transparent;
    transition: height var(--dur-base) ease, background var(--dur-fast) ease;
  }

  .menu-ico {
    display: inline-flex;
    opacity: 0.55;
    transition: opacity var(--dur-fast) ease, color var(--dur-fast) ease;
  }

  .menu-item:hover,
  .menu-item.is-focused {
    transform: translateX(18px);
    color: var(--text);
    background: linear-gradient(90deg, rgba(255, 255, 255, 0.08), transparent);
  }

  .menu-item:hover .menu-item-bar,
  .menu-item.is-focused .menu-item-bar {
    height: 34px;
    background: var(--cyan);
  }

  .menu-item:hover .menu-ico,
  .menu-item.is-focused .menu-ico {
    opacity: 1;
    color: var(--cyan);
  }

  .menu-item.tone-primary:hover .menu-item-bar,
  .menu-item.tone-primary.is-focused .menu-item-bar {
    background: var(--gold);
  }

  .menu-item.tone-danger:hover .menu-ico,
  .menu-item.tone-danger.is-focused .menu-ico {
    color: var(--crimson);
  }

  .menu-item.tone-danger:hover .menu-item-bar,
  .menu-item.tone-danger.is-focused .menu-item-bar {
    background: var(--crimson);
  }
</style>
