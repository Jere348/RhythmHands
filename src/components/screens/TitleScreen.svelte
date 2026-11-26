<script>
  import Button from "../ui/Button.svelte";

  let { onstart = () => {} } = $props();
  let logoFailed = $state(false);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
  id="screen-title"
  class="screen title-screen"
  aria-label="Portada"
  onclick={onstart}
>
  <div class="title-center">
    <div class="logo-stage">
      {#if !logoFailed}
        <img
          id="title-logo-img"
          class="title-logo-img"
          src="assets/sprites/logo.svg"
          alt="RhythmHands"
          width="1000"
          height="150"
          onerror={() => {
            logoFailed = true;
          }}
        />
      {:else}
        <div class="title-logo-fallback">
          <span class="logo-word-1">RHYTHM</span><span class="logo-slash"
            >//</span
          ><span class="logo-word-2">HANDS</span>
        </div>
      {/if}
    </div>

    <Button
      id="btn-start-title"
      variant="start"
      icon="play"
      onclick={(e) => {
        e.stopPropagation();
        onstart();
      }}
    >
      JUGAR
    </Button>
  </div>
</section>

<style>
  .screen {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
  }

  .title-screen {
    cursor: pointer;
  }

  .title-center {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--title-gap);
    width: var(--title-max-w);
    margin-bottom: 6vh;
  }

  .logo-stage {
    width: 100%;
    animation: titlePop 0.8s var(--ease-spring) both;
  }

  @keyframes titlePop {
    from {
      opacity: 0;
      transform: translateY(16px) scale(0.96);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .title-logo-img {
    width: 100%;
    height: auto;
    display: block;
    filter: drop-shadow(0 18px 42px rgba(0, 0, 0, 0.65));
  }

  .title-logo-fallback {
    font-family: var(--font-display);
    font-size: clamp(3rem, 7vw, 5.2rem);
    font-weight: 800;
    text-align: center;
  }

  .logo-slash {
    color: var(--cyan);
    margin: 0 8px;
  }
  .logo-word-2 {
    font-weight: 300;
    color: var(--muted);
  }
</style>
