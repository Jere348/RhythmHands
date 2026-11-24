<script>
  import Icon from './Icon.svelte';

  let {
    variant = 'primary',
    icon = '',
    iconSize = 18,
    disabled = false,
    id = undefined,
    ariaLabel = undefined,
    title = undefined,
    class: className = '',
    onclick = undefined,
    children,
  } = $props();
</script>

<button
  type="button"
  {id}
  {disabled}
  aria-label={ariaLabel}
  {title}
  class="rh-btn variant-{variant} {className}"
  {onclick}
>
  {#if icon}
    <Icon name={icon} size={iconSize} />
  {/if}
  {#if children}
    <span>{@render children()}</span>
  {/if}
</button>

<style>
  .rh-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    font-family: var(--font-display);
    font-weight: 800;
    cursor: pointer;
    transition:
      transform var(--dur-fast) var(--ease-spring),
      background var(--dur-fast) ease,
      border-color var(--dur-fast) ease,
      color var(--dur-fast) ease,
      box-shadow var(--dur-fast) ease,
      filter var(--dur-fast) ease;
  }

  .rh-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  /* Start screen hero pill */
  .variant-start {
    gap: 12px;
    padding: 15px 46px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--line-bright);
    background: var(--btn-start-bg);
    backdrop-filter: blur(var(--glass-blur));
    color: var(--text);
    font-size: 1.32rem;
    letter-spacing: 0.2em;
  }
  .variant-start:hover:not(:disabled) {
    transform: scale(1.06);
    border-color: var(--cyan);
    box-shadow: var(--btn-start-shadow);
  }

  /* Primary Crimson Launch CTA */
  .variant-launch {
    padding: 13px 34px;
    border-radius: var(--radius-pill);
    border: none;
    background: var(--btn-launch-bg);
    color: #ffffff;
    font-size: 1.22rem;
    letter-spacing: 0.14em;
    box-shadow: var(--btn-launch-shadow);
  }
  .variant-launch:hover:not(:disabled) {
    transform: translateY(-2px) scale(1.03);
    filter: brightness(1.08);
    box-shadow: var(--btn-launch-shadow-hover);
  }

  /* Cyan accent pill button */
  .variant-primary {
    padding: 11px 24px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--cyan);
    background: var(--cyan-soft);
    color: var(--text);
    font-size: 1rem;
    letter-spacing: 0.1em;
  }
  .variant-primary:hover:not(:disabled) {
    transform: translateY(-2px);
    background: rgba(36, 224, 255, 0.32);
  }

  /* Subtle ghost pill button */
  .variant-secondary {
    padding: 11px 24px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--line);
    background: var(--surface-subtle);
    color: var(--muted);
    font-size: 1rem;
    letter-spacing: 0.1em;
  }
  .variant-secondary:hover:not(:disabled) {
    transform: translateY(-2px);
    border-color: var(--line-bright);
    color: var(--text);
  }

  /* Back button */
  .variant-back {
    gap: 8px;
    padding: 8px 16px;
    border-radius: var(--radius-pill);
    background: var(--surface-subtle);
    border: 1px solid var(--line);
    color: var(--muted);
    font-size: 0.94rem;
    font-weight: 700;
    letter-spacing: 0.1em;
  }
  .variant-back:hover:not(:disabled) {
    transform: translateX(-4px);
    color: var(--text);
    border-color: var(--line-bright);
    background: rgba(255, 255, 255, 0.1);
  }

  /* Round icon-only button */
  .variant-icon {
    width: 32px;
    height: 32px;
    padding: 0;
    gap: 0;
    border-radius: 50%;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--muted);
  }
  .variant-icon:hover:not(:disabled) {
    border-color: var(--cyan);
    color: var(--text);
    transform: scale(1.08);
  }

  /* Compact inline action button */
  .variant-mini {
    gap: 5px;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--cyan-border);
    background: var(--cyan-soft);
    color: var(--text);
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }
  .variant-mini:hover:not(:disabled) {
    background: rgba(36, 224, 255, 0.28);
  }
</style>
