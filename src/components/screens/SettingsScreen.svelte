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
  .screen {
    border: 1px solid red;
    padding: 0px;
    margin: 0px;
  }
  .settings-stage {
    width: 100%;
    height: 100%;
  }

  .settings-grid {
    display: grid;
    grid-template-columns: 1.12fr 0.92fr;
    gap: var(--grid-gap-settings);
    align-items: start;
    padding: 20px;
    padding-inline: 50px;
  }

  @media (max-width: 940px) {
    .settings-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
