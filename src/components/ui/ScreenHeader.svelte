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
    border-bottom: 1px solid rgba(255, 255, 255, 0.2);
    background-color: black;
    padding: 20px;
    padding-inline: 30px;
    width: 100%;
  }

  .screen-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--screen-title-size);
    font-weight: 800;
    text-transform: uppercase;
  }
</style>
