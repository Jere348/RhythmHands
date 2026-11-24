<script>
  import Icon from './Icon.svelte';

  let {
    options = [],
    value = '',
    accent = 'cyan', // 'cyan' | 'gold'
    fullWidth = false,
    id = undefined,
    ariaLabel = undefined,
    onselect = () => {},
  } = $props();
</script>

<div
  {id}
  class="pill-group"
  class:full-width={fullWidth}
  style:--pill-cols={options.length}
  role="radiogroup"
  aria-label={ariaLabel}
>
  {#each options as opt (opt.value)}
    {@const active = opt.value === value}
    <button
      type="button"
      class="pill-btn accent-{accent}"
      class:is-active={active}
      role="radio"
      aria-checked={active ? 'true' : 'false'}
      data-value={opt.value}
      onclick={() => onselect(opt.value)}
    >
      {#if opt.icon}
        <Icon name={opt.icon} size={15} />
      {/if}
      <span>{opt.label}</span>
      {#if opt.pips}
        <span class="diff-pips" aria-hidden="true">
          {#each [1, 2, 3] as k}
            <i class:is-lit={k <= opt.pips}></i>
          {/each}
        </span>
      {/if}
    </button>
  {/each}
</div>

<style>
  .pill-group {
    display: inline-flex;
    gap: 6px;
    padding: 4px;
    border-radius: var(--radius-lg);
    background: var(--surface-strong);
    border: 1px solid var(--line);
    backdrop-filter: blur(var(--glass-blur));
  }

  .pill-group.full-width {
    display: grid;
    grid-template-columns: repeat(var(--pill-cols, 2), 1fr);
    width: 100%;
  }

  .pill-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    padding: 9px 16px;
    border-radius: var(--radius-md);
    border: 1px solid transparent;
    background: transparent;
    color: var(--muted);
    font-family: var(--font-display);
    font-size: 0.96rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    cursor: pointer;
    transition: background var(--dur-fast) ease, color var(--dur-fast) ease, border-color var(--dur-fast) ease;
  }

  .pill-btn:hover {
    color: var(--text);
    background: var(--surface-subtle);
  }

  .pill-btn.is-active.accent-cyan {
    background: var(--cyan-soft);
    border-color: var(--cyan-border);
    color: var(--text);
  }

  .pill-btn.is-active.accent-gold {
    background: var(--gold-soft);
    border-color: var(--gold-border);
    color: var(--text);
  }

  .diff-pips {
    display: inline-flex;
    gap: 3px;
  }

  .diff-pips i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.18);
  }

  .diff-pips i.is-lit {
    background: var(--gold);
  }
</style>
