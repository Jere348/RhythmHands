<script lang="ts">
  import Button from "../ui/Button.svelte";
  import ToggleSwitch from "../ui/ToggleSwitch.svelte";
  import CameraPreview from "../ui/CameraPreview.svelte";
  import { app } from "../../stores/app.svelte.ts";
  import { audioEngine } from "../../engine/audio.ts";

  interface CameraStats {
    cameraFps?: number;
    requestedFps?: number;
    deviceLabel?: string;
    width?: number;
    height?: number;
    fps?: number;
    delegate?: string;
  }

  let previewVideoEl = $state<HTMLVideoElement | null>(null);

  let activeStream = $derived.by(() => {
    void app.cameraStatus;
    const s = app.getStream() as MediaStream | null;
    return s && app.cameraStatus.state === "ready" ? s : null;
  });

  let liveStats = $derived.by(() => {
    void app.cameraStatus;
    void activeStream;
    return app.getStats() as CameraStats | null;
  });

  let hudDevice = $derived.by(() => {
    if (app.cameraStatus.state === "error") return "—";
    if (app.cameraStatus.state === "loading" || !liveStats) return "";
    return liveStats.deviceLabel || "";
  });

  let hudMetrics = $derived.by(() => {
    if (app.cameraStatus.state !== "ready" || !liveStats) return "";
    const resText =
      liveStats.width && liveStats.height
        ? `${liveStats.width}x${liveStats.height}`
        : "";
    const handFps = Math.round(liveStats.fps || 0);
    return [resText, handFps ? `${handFps} FPS` : "", liveStats.delegate]
      .filter(Boolean)
      .join(" · ");
  });

  let placeholderText = $derived(
    app.cameraStatus.state === "loading"
      ? "Conectando…"
      : app.cameraStatus.message || "Sin señal",
  );

  function handleWebcamChange(
    e: Event & { currentTarget: HTMLSelectElement },
  ): void {
    audioEngine.playSfx("switch");
    app.settings.camera.deviceId = e.currentTarget.value;
    void app.applyCameraConfig();
  }

  function handleFpsChange(
    e: Event & { currentTarget: HTMLSelectElement },
  ): void {
    audioEngine.playSfx("switch");
    const val = e.currentTarget.value;
    app.settings.camera.targetFps =
      val === "max" ? "max" : Number(val) || "max";
    void app.applyCameraConfig();
  }
</script>

<div class="settings-col">
  <div class="cam-preview-box">
    <CameraPreview
      bind:video={previewVideoEl}
      stream={activeStream}
      mirror={app.settings.camera.mirror !== false}
    />

    {#if !activeStream}
      <div class="cam-preview-placeholder">
        <span>{placeholderText}</span>
      </div>
    {/if}

    <div class="cam-preview-hud">
      <span>{hudDevice}</span>
      <span>{hudMetrics}</span>
    </div>
  </div>

  <div class="cam-subpanel">
    <div class="cam-field">
      <label for="set-webcam-device" class="cam-label">Dispositivo</label>
      <div class="cam-inline-row">
        <select
          id="set-webcam-device"
          class="studio-select"
          value={app.settings.camera.deviceId}
          onchange={handleWebcamChange}
        >
          <option value="">Automática</option>
          {#each app.webcams as dev (dev.deviceId)}
            <option value={dev.deviceId}>{dev.label}</option>
          {/each}
          {#if app.settings.camera.deviceId && !app.webcams.some((d) => d.deviceId === app.settings.camera.deviceId)}
            <option value={app.settings.camera.deviceId}
              >Dispositivo guardado (desconectado)</option
            >
          {/if}
        </select>
        <Button
          id="btn-refresh-webcams"
          variant="icon"
          icon="refresh"
          iconSize={15}
          ariaLabel="Actualizar"
          onclick={() => {
            audioEngine.playSfx("tick");
            void app.reconnectCamera();
          }}
        />
      </div>
    </div>
  </div>

  <div class="cam-grid-2">
    <div class="cam-field">
      <label for="set-cam-fps" class="cam-label">FPS</label>
      <select
        id="set-cam-fps"
        class="studio-select"
        value={String(app.settings.camera.targetFps ?? "max")}
        onchange={handleFpsChange}
      >
        <option value="max">Máximo (60+)</option>
        <option value="120">120 FPS</option>
        <option value="60">60 FPS</option>
        <option value="30">30 FPS</option>
      </select>
    </div>

    <div class="cam-field">
      <span class="cam-label">Espejo</span>
      <ToggleSwitch
        id="set-cam-mirror"
        checked={app.settings.camera.mirror !== false}
        label={app.settings.camera.mirror !== false ? "Sí" : "No"}
        onchange={(checked: boolean) => app.setMirror(checked)}
      />
    </div>
  </div>
</div>

<style>
  .settings-col {
    display: flex;
    flex-direction: column;
    gap: 11px;
    padding: 18px 22px;
    background: var(--surface-glass);
    border: 1px solid var(--line-soft);
    backdrop-filter: blur(var(--glass-blur-strong));
  }

  .cam-preview-box {
    position: relative;
    width: min(100%, calc(var(--preview-box-max-h) * 16 / 9));
    margin-inline: auto;
    aspect-ratio: 16 / 9;
    /* remove: max-height: var(--preview-box-max-h); */
    border-radius: var(--radius-md);
    overflow: hidden;
    background: var(--bg);
    border: 1px solid var(--line);
  }
  .cam-preview-box :global(.preview) {
    width: 100%;
    height: 100%;
    aspect-ratio: auto;
    border: none;
  }

  .cam-preview-placeholder {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 16px;
    text-align: center;
    background: rgba(7, 9, 13, 0.88);
    color: var(--muted);
    font-size: 0.84rem;
  }

  .cam-preview-hud {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    justify-content: space-between;
    padding: 6px 10px;
    background: linear-gradient(180deg, transparent, rgba(5, 7, 11, 0.88) 45%);
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--text);
  }

  .cam-subpanel {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .cam-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .cam-label {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    text-transform: uppercase;
    color: var(--muted);
  }

  .cam-inline-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .cam-grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  .studio-select {
    width: 100%;
    padding: 9px 12px;
    border-radius: var(--radius-md);
    background: var(--surface-input);
    border: 1px solid var(--line);
    color: var(--text);
    font-family: var(--font-sans);
    font-size: 0.86rem;
    font-weight: 600;
    cursor: pointer;
  }

  .studio-select:hover {
    border-color: var(--cyan);
  }

  .studio-select option {
    background: var(--surface-dark);
    color: var(--text);
  }
</style>
