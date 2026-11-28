<script>
  import Button from "./Button.svelte";

  let { title = "", backLabel = "MENÚ", onback = () => {} } = $props();
</script>

<div class="screen-header">
  <Button variant="back" icon="back" iconSize={18} onclick={onback}></Button>
  <h2 class="screen-title">{title}</h2>
</div>

<style>
  .screen-header {
    display: flex;
    align-items: center;
    gap: 20px;
    padding: 20px;
    padding-inline: 30px;
    width: 100%;
    background: linear-gradient(
      in oklab 180deg,
      rgb(0 0 0 / 100%) 0%,
      color-mix(in oklab, black 65%, transparent) 30%,
      color-mix(in oklab, black 25%, transparent) 62%,
      rgb(0 0 0 / 0%) 100%
    );
  }

  .screen-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--screen-title-size);
    font-weight: 800;
  }
</style>
