<script>
  import ScreenHeader from "../ui/ScreenHeader.svelte";
  import { app } from "../../stores/app.svelte.ts";

  const cards = [
    { img: "assets/sprites/howto-wings.svg", title: "2 DEDOS", tone: "cyan" },
    { img: "assets/sprites/howto-orbs.svg", title: "ALTURA", tone: "gold" },
    {
      img: "assets/sprites/howto-ribbons.svg",
      title: "CINTAS",
      tone: "crimson",
    },
  ];

  const shortcuts = [
    { label: "IZQ", keys: ["W", "S"] },
    { label: "DER", keys: ["↑", "↓"] },
    { label: "CLÁSICO", keys: ["1-4", "Q-R", "A-F"] },
    { label: "SALIR", keys: ["ESC"] },
  ];
</script>

<section id="screen-howto" class="screen" aria-label="Cómo jugar">
  <div class="howto-stage">
    <ScreenHeader
      title="CÓMO JUGAR"
      onback={() => app.showScreen("main", "back")}
    />

    <div class="howto-cards-grid">
      {#each cards as card (card.title)}
        <article class="howto-card card-{card.tone}">
          <img src={card.img} alt={card.title} />
          <h3 class="card-title">{card.title}</h3>
        </article>
      {/each}
    </div>

    <div class="kb-strip">
      {#each shortcuts as s (s.label)}
        <div class="kb-chip">
          <span>{s.label}</span>
          {#each s.keys as k}
            <kbd>{k}</kbd>
          {/each}
        </div>
      {/each}
    </div>
  </div>
</section>

<style>
  .screen {
    width: 100%;
    height: 100%;
    border: 1px solid red;
  }

  .howto-stage {
    display: flex;
    flex-direction: column;
    gap: 24px;
    width: 100%;
  }

  .howto-cards-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--grid-gap-howto);
    padding: 20px;
    padding-inline: 50px;
  }

  .howto-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    padding: 16px;
    border-radius: var(--radius-xl);
    background: var(--surface);
    border: 1px solid var(--line);
    backdrop-filter: blur(var(--glass-blur));
    transition:
      transform var(--dur-base) var(--ease-spring),
      border-color var(--dur-base) ease;
  }

  .howto-card:hover {
    transform: translateY(-4px);
  }
  .card-cyan:hover {
    border-color: var(--cyan-border);
  }
  .card-gold:hover {
    border-color: var(--gold-border);
  }
  .card-crimson:hover {
    border-color: rgba(255, 46, 85, 0.5);
  }

  .howto-card img {
    width: 100%;
    height: auto;
    border-radius: var(--radius-md);
    display: block;
  }

  .card-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 800;
  }

  .kb-strip {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 14px;
  }

  .kb-chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    border-radius: var(--radius-pill);
    background: var(--surface);
    border: 1px solid var(--line);
    font-family: var(--font-mono);
    font-size: 0.74rem;
    color: var(--muted);
  }

  kbd {
    padding: 2px 7px;
    border-radius: var(--radius-xs);
    background: rgba(255, 255, 255, 0.08);
    color: var(--cyan);
    font-family: var(--font-mono);
    font-size: 0.74rem;
    font-weight: 700;
  }

  @media (max-width: 940px) {
    .howto-cards-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
