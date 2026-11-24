<script>
  import Button from './Button.svelte';

  let { title = '', backLabel = 'MENÚ', onback = () => {} } = $props();
</script>

<div class="screen-header">
  <Button variant="back" icon="back" iconSize={18} onclick={onback}>{backLabel}</Button>
  <h2 class="screen-title">{title}</h2>
</div>

<style>
  .screen-header {
    display: flex;
    align-items: center;
    gap: 20px;
    margin-bottom: 18px;
  }

  .screen-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--screen-title-size);
    font-weight: 800;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }
</style>
