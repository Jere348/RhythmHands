<script lang="ts">
  import Button from "../ui/Button.svelte";
  import PillGroup from "../ui/PillGroup.svelte";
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

  interface PhoneCamera {
    id: string | number;
    facing?: string;
    maxFps?: number;
  }

  type CameraSource = "webcam" | "phone";

  let previewVideoEl = $state<HTMLVideoElement | null>(null);

  const sourceOptions: { value: CameraSource; label: string; icon: string }[] =
    [
      { value: "webcam", label: "Webcam", icon: "cam-pc" },
      { value: "phone", label: "Celular USB", icon: "cam-phone" },
    ];

  function formatPhoneFacing(facing?: string): string {
    if (facing === "front") return "Frontal";
    if (facing === "back") return "Trasera";
    return facing ? facing.toUpperCase() : "Cámara";
  }

  function persistOrApplyCamera(source: CameraSource): void {
    if (app.settings.camera.source === source) app.applyCameraConfig();
    else app.saveSettings();
  }

  let isPhone = $derived(app.settings.camera.source === "phone");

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

  let phoneCameraOptions = $derived.by(() => {
    const cams = (app.phoneProbe?.cameras as PhoneCamera[] | undefined) || [];
    if (cams.length) {
      return cams.map((c) => ({
        value: `id:${c.id}`,
        label: `${formatPhoneFacing(c.facing)} #${c.id}${c.maxFps ? ` · ${c.maxFps} FPS` : ""}`,
      }));
    }
    return [
      { value: "facing:front", label: "Frontal" },
      { value: "facing:back", label: "Trasera" },
    ];
  });

  let phoneCameraValue = $derived.by(() => {
    const cams = (app.phoneProbe?.cameras as PhoneCamera[] | undefined) || [];
    if (cams.length && app.settings.camera.phoneCameraId !== "auto") {
      const match = `id:${app.settings.camera.phoneCameraId}`;
      if (phoneCameraOptions.some((o) => o.value === match)) return match;
    }
    return app.settings.camera.phoneFacing === "back"
      ? "facing:back"
      : "facing:front";
  });

  let maxFpsLabel = $derived.by(() => {
    const cams = (app.phoneProbe?.cameras as PhoneCamera[] | undefined) || [];
    if (!isPhone || !cams.length) return "Máximo (60+)";
    const activeCam =
      cams.find(
        (c) => String(c.id) === String(app.settings.camera.phoneCameraId),
      ) || cams.find((c) => c.facing === app.settings.camera.phoneFacing);
    const maxFps = activeCam?.maxFps || 0;
    return maxFps >= 60 ? `Máximo (${Math.min(maxFps, 120)}+)` : "Máximo (60+)";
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
    persistOrApplyCamera("webcam");
  }

  function handlePhoneCameraChange(
    e: Event & { currentTarget: HTMLSelectElement },
  ): void {
    audioEngine.playSfx("switch");
    const val = e.currentTarget.value || "";
    const cams = (app.phoneProbe?.cameras as PhoneCamera[] | undefined) || [];
    if (val.startsWith("id:")) {
      const id = val.slice(3);
      app.settings.camera.phoneCameraId = id;
      const found = cams.find((c) => String(c.id) === id);
      if (found) {
        app.settings.camera.phoneFacing =
          found.facing === "back" ? "back" : "front";
      }
    } else if (val.startsWith("facing:")) {
      app.settings.camera.phoneCameraId = "auto";
      app.settings.camera.phoneFacing =
        val.slice(7) === "back" ? "back" : "front";
    }
    persistOrApplyCamera("phone");
  }

  function handleRotationChange(
    e: Event & { currentTarget: HTMLSelectElement },
  ): void {
    audioEngine.playSfx("switch");
    app.settings.camera.rotation = Number(e.currentTarget.value) || 0;
    persistOrApplyCamera("phone");
  }

  function handleFpsChange(
    e: Event & { currentTarget: HTMLSelectElement },
  ): void {
    audioEngine.playSfx("switch");
    const val = e.currentTarget.value;
    app.settings.camera.targetFps =
      val === "max" ? "max" : Number(val) || "max";
    app.applyCameraConfig();
  }
</script>

<div class="settings-col">
  <PillGroup
    id="cam-source-group"
    options={sourceOptions}
    value={app.settings.camera.source}
    accent="cyan"
    fullWidth={true}
    ariaLabel="Tipo de cámara"
    onselect={(src: string) => app.switchCameraSource(src as CameraSource)}
  />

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

  {#if !isPhone}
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
          </select>
          <Button
            id="btn-refresh-webcams"
            variant="icon"
            icon="refresh"
            iconSize={15}
            ariaLabel="Actualizar"
            onclick={() => {
              audioEngine.playSfx("tick");
              app.refreshWebcams().catch(() => {});
            }}
          />
        </div>
      </div>
    </div>
  {:else}
    <div class="cam-subpanel">
      <div class="phone-status-box state-{app.phoneStatus.kind}">
        <span class="phone-status-text">{app.phoneStatus.text}</span>
        <Button
          id="btn-probe-phone"
          variant="mini"
          icon="refresh"
          iconSize={14}
          onclick={() => {
            audioEngine.playSfx("tick");
            app.refreshPhoneProbe({ autoConnect: true });
          }}
        >
          Detectar
        </Button>
      </div>

      <div class="cam-grid-2">
        <div class="cam-field">
          <label for="set-phone-camera" class="cam-label">Lente</label>
          <select
            id="set-phone-camera"
            class="studio-select"
            value={phoneCameraValue}
            onchange={handlePhoneCameraChange}
          >
            {#each phoneCameraOptions as opt (opt.value)}
              <option value={opt.value}>{opt.label}</option>
            {/each}
          </select>
        </div>

        <div class="cam-field">
          <label for="set-phone-rotation" class="cam-label">Rotación</label>
          <select
            id="set-phone-rotation"
            class="studio-select"
            value={String(app.settings.camera.rotation || 0)}
            onchange={handleRotationChange}
          >
            <option value="0">0°</option>
            <option value="90">90°</option>
            <option value="180">180°</option>
            <option value="270">270°</option>
          </select>
        </div>
      </div>

      <ToggleSwitch
        id="set-phone-torch"
        checked={app.settings.camera.phoneTorch !== false}
        icon="torch"
        label={app.settings.camera.phoneTorch !== false
          ? "Linterna trasera"
          : "Linterna apagada"}
        onchange={(checked: boolean) => app.setPhoneTorch(checked)}
      />
    </div>
  {/if}

  <div class="cam-grid-2">
    <div class="cam-field">
      <label for="set-cam-fps" class="cam-label">FPS</label>
      <select
        id="set-cam-fps"
        class="studio-select"
        value={String(app.settings.camera.targetFps ?? "max")}
        onchange={handleFpsChange}
      >
        <option value="max">{maxFpsLabel}</option>
        <option value="240">240 FPS</option>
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
    width: 100%;
    aspect-ratio: 16 / 9;
    max-height: var(--preview-box-max-h);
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

  .phone-status-box {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 12px;
    border-radius: var(--radius-md);
    background: rgba(7, 9, 13, 0.6);
    border: 1px solid var(--line);
    font-size: 0.78rem;
  }

  .phone-status-box.state-ready {
    border-color: rgba(46, 230, 168, 0.45);
    color: var(--ready-text);
  }

  .phone-status-box.state-loading {
    border-color: var(--gold-border);
    color: var(--gold);
  }

  .phone-status-box.state-warn {
    border-color: var(--gold-border);
    color: var(--warn-text);
  }

  .phone-status-box.state-error {
    border-color: rgba(255, 46, 85, 0.55);
    color: var(--danger-text);
  }

  .phone-status-text {
    flex: 1;
    min-width: 0;
  }
</style>
