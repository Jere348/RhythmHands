<script>
  import ScreenHeader from "../ui/ScreenHeader.svelte";
  import CameraPanel from "../settings/CameraPanel.svelte";
  import CalibrationPanel from "../settings/CalibrationPanel.svelte";
  import { app } from "../../stores/app.svelte.ts";
</script>

<section id="screen-settings" class="screen" aria-label="Ajustes">
  <div class="settings-stage">
    <ScreenHeader
      title="AJUSTES"
      onback={() => app.showScreen("main", "back")}
    />

    <div class="settings-grid">
      <CameraPanel />
      <CalibrationPanel ondone={() => app.showScreen("main", "back")} />
    </div>
  </div>
</section>

<style>
  .settings-stage {
    width: var(--settings-max-w);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .settings-grid {
    display: grid;
    grid-template-columns: 1.12fr 0.92fr;
    gap: var(--grid-gap-settings);
    align-items: start;
  }

  @media (max-width: 940px) {
    .settings-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
