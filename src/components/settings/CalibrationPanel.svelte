<script>
  import Button from '../ui/Button.svelte';
  import RangeSlider from '../ui/RangeSlider.svelte';
  import { app } from '../../stores/app.svelte.js';

  let { ondone = () => {} } = $props();
</script>

<div class="settings-col settings-col-right">
  <div class="col-head">
    <span class="col-title">CALIBRACIÓN</span>
  </div>

  <div class="settings-sliders">
    <RangeSlider
      id="set-speed"
      label="Velocidad"
      min={0.5}
      max={3}
      step={0.1}
      value={app.settings.speed}
      displayValue={`${Number(app.settings.speed).toFixed(1)}x`}
      oninput={(v) => app.setCalibration('speed', v)}
    />

    <RangeSlider
      id="set-latency"
      label="Latencia"
      min={0}
      max={250}
      step={5}
      value={app.settings.latency}
      displayValue={`${Math.round(app.settings.latency)} ms`}
      oninput={(v) => app.setCalibration('latency', v)}
    />

    <RangeSlider
      id="set-sens"
      label="Rango vertical"
      min={0.6}
      max={3}
      step={0.1}
      value={app.settings.sens}
      displayValue={Number(app.settings.sens).toFixed(1)}
      oninput={(v) => app.setCalibration('sens', v)}
    />
  </div>

  <div class="settings-actions">
    <Button id="btn-reset-settings" variant="secondary" onclick={() => app.resetSettings()}>
      RESTAURAR
    </Button>
    <Button variant="primary" onclick={ondone}>
      LISTO
    </Button>
  </div>
</div>

<style>
  .settings-col {
    display: flex;
    flex-direction: column;
    gap: 24px;
    padding: 18px 22px;
    border-radius: var(--radius-xl);
    background: var(--surface-glass);
    border: 1px solid var(--line-soft);
    backdrop-filter: blur(var(--glass-blur-strong));
  }

  .col-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .col-title {
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    letter-spacing: 0.14em;
    color: var(--text);
  }

  .settings-sliders {
    display: flex;
    flex-direction: column;
    gap: 22px;
  }

  .settings-actions {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    margin-top: 8px;
  }
</style>
