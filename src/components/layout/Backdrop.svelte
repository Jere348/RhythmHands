<script>
  let { coverUrl = "", showAlbumBlur = false } = $props();
</script>

<div class="bg-photo" aria-hidden="true"></div>
<div
  id="bg-album-blur"
  class="bg-album-blur"
  class:is-visible={showAlbumBlur && Boolean(coverUrl)}
  style:background-image={coverUrl ? `url("${coverUrl}")` : ""}
  aria-hidden="true"
></div>

<style>
  .bg-photo {
    position: fixed;
    inset: -24px;
    z-index: 0;
    background:
      var(--bg-vignette),
      var(--bg-image) center center / cover no-repeat;
    animation: gentleDrift var(--bg-drift-duration) ease-in-out infinite
      alternate;
    pointer-events: none;
  }

  .bg-album-blur {
    position: fixed;
    inset: -40px;
    z-index: 1;
    background-size: cover;
    background-position: center;
    filter: blur(var(--bg-album-blur)) saturate(var(--bg-album-saturate))
      brightness(var(--bg-album-brightness));
    opacity: 0;
    transition: opacity var(--dur-backdrop) ease;
    pointer-events: none;
  }

  .bg-album-blur.is-visible {
    opacity: 1;
  }

  @keyframes gentleDrift {
    0% {
      transform: scale(1.03) translate3d(0, 0, 0);
    }
    100% {
      transform: scale(1.08) translate3d(-12px, -6px, 0);
    }
  }
</style>
