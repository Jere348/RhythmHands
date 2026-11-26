<script>
  let { visible = false, title = "" } = $props();
</script>

{#if visible}
  <div id="prepare-overlay" class="prepare-overlay" aria-live="assertive">
    <div class="prepare-box">
      <div class="prepare-loader">
        <span></span><span></span><span></span><span></span>
      </div>
      <h2 id="prepare-subtitle" class="prepare-title">{title}</h2>
    </div>
  </div>
{/if}

<style>
  .prepare-overlay {
    position: fixed;
    inset: 0;
    z-index: 150;
    background: var(--surface-overlay);
    backdrop-filter: blur(var(--glass-blur));
    display: grid;
    place-items: center;
  }

  .prepare-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
  }

  .prepare-loader {
    display: inline-flex;
    align-items: flex-end;
    gap: 6px;
    height: 34px;
  }

  .prepare-loader span {
    width: 5px;
    height: 100%;
    border-radius: 4px;
    background: var(--cyan);
    animation: eqBar 0.5s ease-in-out infinite alternate;
  }
  .prepare-loader span:nth-child(2) {
    animation-delay: 0.12s;
    background: var(--text);
  }
  .prepare-loader span:nth-child(3) {
    animation-delay: 0.24s;
    background: var(--crimson);
  }
  .prepare-loader span:nth-child(4) {
    animation-delay: 0.36s;
    background: var(--gold);
  }

  .prepare-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.8rem;
  }
</style>
