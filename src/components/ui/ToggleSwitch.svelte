<script>
  import Icon from './Icon.svelte';

  let {
    id = undefined,
    checked = false,
    label = '',
    icon = '',
    onchange = () => {},
  } = $props();
</script>

<label class="studio-toggle" for={id}>
  <input
    {id}
    type="checkbox"
    {checked}
    onchange={(e) => onchange(e.currentTarget.checked)}
  />
  <span class="studio-toggle-track"></span>
  {#if icon}
    <Icon name={icon} size={15} />
  {/if}
  <span class="studio-toggle-text">{label}</span>
</label>

<style>
  .studio-toggle {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    padding: 8px 12px;
    border-radius: var(--radius-md);
    background: var(--surface-input);
    border: 1px solid var(--line);
    cursor: pointer;
  }

  .studio-toggle input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
  }

  .studio-toggle-track {
    position: relative;
    width: 34px;
    height: 18px;
    border-radius: var(--radius-pill);
    background: rgba(255, 255, 255, 0.16);
    transition: background var(--dur-fast) ease;
    flex-shrink: 0;
  }

  .studio-toggle-track::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #ffffff;
    transition: transform var(--dur-fast) ease;
  }

  .studio-toggle input:checked + .studio-toggle-track {
    background: var(--cyan);
  }

  .studio-toggle input:checked + .studio-toggle-track::after {
    transform: translateX(16px);
  }

  .studio-toggle-text {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text);
  }
</style>
