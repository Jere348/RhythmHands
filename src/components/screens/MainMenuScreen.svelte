<script lang="ts">
  import { onMount } from "svelte";
  import Icon, { type IconName } from "../ui/Icon.svelte";
  import RadialVisualizer from "../ui/RadialVisualizer.svelte";
  import { audioEngine } from "../../engine/audio.ts";

  let {
    focusIdx = 0,
    onfocus = () => {},
    onnavigate = () => {},
    onquit = () => {},
  } = $props();

  let btnEls: HTMLButtonElement[] = $state([]);
  let screenEl: null | HTMLElement = $state(null);
  let beatVal = $state(0);
  let beatStrongVal = $state(0);

  const rootStyle = getComputedStyle(document.documentElement);
  const angleTop =
    parseFloat(rootStyle.getPropertyValue("--main-item-angle-top")) || 72;
  const angleStep =
    parseFloat(rootStyle.getPropertyValue("--main-item-angle-step")) || 20;

  type MenuItem = { action: string; title: string; icon: IconName };

  const baseItems: MenuItem[] = [
    { action: "goto-songs", title: "JUGAR", icon: "play" },
    { action: "goto-howto", title: "CÓMO JUGAR", icon: "wave" },
    { action: "goto-settings", title: "AJUSTES", icon: "sliders" },
    { action: "quit-app", title: "SALIR", icon: "power" },
  ];

  const items = baseItems.map((item, i) => ({
    ...item,
    angle: angleTop - i * angleStep,
  }));

  const focusAngle = $derived(items[focusIdx]?.angle ?? angleTop);

  $effect(() => {
    btnEls[focusIdx]?.focus({ preventScroll: true });
  });

  onMount(() => {
    let raf = 0;
    let last = performance.now();

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;

      const { pulse } = audioEngine.updateBeat(now);
      const strong = pulse * pulse;
      beatVal = pulse;
      beatStrongVal = strong;

      if (screenEl) {
        screenEl.style.setProperty("--beat", pulse.toFixed(4));
        screenEl.style.setProperty("--beat-strong", strong.toFixed(4));
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  function trigger(action: string) {
    if (action === "goto-songs") onnavigate("songs");
    else if (action === "goto-howto") onnavigate("howto");
    else if (action === "goto-settings") onnavigate("settings");
    else if (action === "quit-app") onquit();
  }
</script>

<section
  bind:this={screenEl}
  id="screen-main"
  class="screen"
  aria-label="Menú principal"
>
  <RadialVisualizer
    {focusAngle}
    beat={beatVal}
    beatStrong={beatStrongVal}
    color="#c8a8ff"
  />

  <div class="main-brand">
    <img
      class="main-menu-logo"
      src="assets/sprites/logo.svg"
      alt="RhythmHands"
    />
  </div>

  <nav class="wheel" aria-label="Menú">
    <div class="beat-core" aria-hidden="true"></div>

    {#each items as item, idx (item.action)}
      <button
        bind:this={btnEls[idx]}
        type="button"
        class="menu-item"
        class:is-focused={idx === focusIdx}
        style="--a: {item.angle}"
        data-action={item.action}
        onclick={() => trigger(item.action)}
        onmouseenter={() => {
          if (focusIdx !== idx) {
            onfocus(idx);
            audioEngine.playSfx("tick");
          }
        }}
      >
        <span class="menu-inner">
          <span class="menu-ico"><Icon name={item.icon} size={32} /></span>
          <span class="menu-item-title">{item.title}</span>
        </span>
      </button>
    {/each}
  </nav>
</section>

<style>
  .screen {
    --beat: 0;
    --beat-strong: 0;
    --menu-scale: 1.24;
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    overflow: hidden;
    align-items: stretch;
    justify-content: flex-start;
  }

  .main-brand {
    align-self: flex-end;
    margin-top: 28px;
    margin-right: 44px;
    position: relative;
    z-index: 3;
    transform: translateY(calc(var(--beat) * -1.5px))
      scale(calc(1 + var(--beat) * 0.006));
    will-change: transform;
  }

  .main-menu-logo {
    width: var(--main-logo-w);
    height: auto;
    display: block;
  }

  .wheel {
    position: fixed;
    left: 0;
    bottom: 0;
    width: 0;
    height: 0;
    z-index: 4;
  }

  .beat-core {
    position: absolute;
    left: 0;
    bottom: 0;
    width: 300px;
    height: 300px;
    border-radius: 50%;
    background: radial-gradient(
      circle at 38% 38%,
      color-mix(in srgb, #c8a8ff 65%, #ffffff 35%),
      #c8a8ff 58%,
      color-mix(in srgb, #c8a8ff 52%, #050811 48%) 100%
    );
    transform-origin: 0% 100%;
    transform: translate(-34%, 34%)
      translateY(calc(var(--beat-strong) * -4px + var(--beat) * -1.5px))
      scale(calc(1 + var(--beat) * 0.02 + var(--beat-strong) * 0.035));
    box-shadow:
      0 0 calc(158px + var(--beat-strong) * 1056px)
        color-mix(in srgb, #c8a8ff 88%, transparent),
      0 0 calc(172px + var(--beat-strong) * 1050px)
        color-mix(in srgb, #c8a8ff 60%, transparent),
      inset 0 0 22px rgba(255, 255, 255, 0.5);
    pointer-events: none;
    will-change: transform, box-shadow;
  }

  .menu-item {
    --menu-gap: 48px;
    position: absolute;
    left: 0;
    top: 0;
    z-index: 2;
    padding: 8px 0;
    border: none;
    background: transparent;
    color: var(--muted);
    font-family: var(--font-display);
    font-size: calc(var(--main-item-size, 1.45rem) * var(--menu-scale));
    font-weight: 800;
    white-space: nowrap;
    cursor: pointer;
    text-shadow:
      0 0 10px var(--bg),
      0 0 4px var(--bg);
    transform-origin: 0 0;
    transform: rotate(calc(var(--a) * -1deg))
      translateX(calc(var(--main-item-radius) + var(--menu-gap)))
      translateY(-50%);
    transition: color var(--dur-base) ease;
  }

  .menu-item:focus-visible {
    outline: none;
  }

  .menu-inner {
    position: relative;
    display: inline-flex;
    align-items: center;
    padding: 6px 18px 6px 14px;
    border-radius: 10px;
    transform-origin: 0 50%;
    transform: translateY(calc(var(--beat) * -1px))
      scale(calc(1 + var(--beat) * 0.005));
    transition:
      transform var(--dur-base) var(--ease-spring),
      filter 120ms ease;
    will-change: transform;
  }

  .menu-inner::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--bg, #090b10) 82%, transparent) 0%,
      color-mix(in srgb, var(--bg, #090b10) 48%, transparent) 65%,
      transparent 100%
    );
    opacity: 0.72;
    pointer-events: none;
    transition:
      opacity var(--dur-base) ease,
      background var(--dur-base) ease;
  }

  .menu-ico {
    display: inline-flex;
    max-width: 0;
    margin-right: 0;
    overflow: hidden;
    opacity: 0;
    color: var(--white);
    transition:
      max-width var(--dur-base) var(--ease-spring),
      margin-right var(--dur-base) var(--ease-spring),
      opacity var(--dur-base) ease;
  }

  .menu-item:hover,
  .menu-item.is-focused {
    color: var(--text);
  }

  .menu-item:hover .menu-inner::before,
  .menu-item.is-focused .menu-inner::before {
    opacity: 1;
    background: linear-gradient(
      90deg,
      color-mix(in srgb, #c8a8ff 24%, var(--bg, #090b10) 76%) 0%,
      color-mix(in srgb, var(--bg, #090b10) 68%, transparent) 72%,
      transparent 100%
    );
  }

  .menu-item:hover .menu-inner,
  .menu-item.is-focused .menu-inner {
    transform: translateY(calc(var(--beat-strong) * -4px + var(--beat) * -1px))
      scale(calc(var(--main-hover-scale) + var(--beat-strong) * 0.025));
    filter: brightness(calc(1 + var(--beat-strong) * 0.16));
  }

  .menu-item:hover .menu-ico,
  .menu-item.is-focused .menu-ico {
    max-width: 44px;
    margin-right: 14px;
    opacity: 1;
  }
</style>
