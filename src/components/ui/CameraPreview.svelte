<script lang="ts">
    import { onMount } from "svelte";
    import { onCameraStatus, type CameraStatus } from "../../engine/game.ts";
    import Icon from "./Icon.svelte";

    let {
        video = $bindable<HTMLVideoElement | null>(null),
        mirror = true,
        stream = null,
    }: {
        video?: HTMLVideoElement | null;
        mirror?: boolean;
        stream?: MediaStream | null;
    } = $props();

    let status = $state<CameraStatus | null>(null);

    onMount(() => onCameraStatus((s) => (status = s)));

    $effect(() => {
        if (!video) return;
        if (stream) {
            if (video.srcObject !== stream) {
                video.srcObject = stream;
                video.play().catch(() => {});
            }
        } else if (!status && video.srcObject) {
            video.srcObject = null;
        }
    });

    let showOverlay = $derived(
        stream !== null ? !stream : Boolean(status && status.state !== "ready"),
    );
    let isError = $derived(stream !== null ? false : status?.state === "error");
</script>

<div class="preview">
    <video bind:this={video} class:mirror autoplay muted playsinline></video>
    {#if showOverlay}
        <div class="overlay" class:error={isError}>
            <span class="blink">
                <Icon name="error" size={18}></Icon>
            </span>
        </div>
    {/if}
</div>

<style>
    .preview {
        position: relative;
        width: 176px;
        aspect-ratio: 16 / 9;
        border: 1px solid var(--line);
        background: var(--surface-dark);
        overflow: hidden;
    }

    video {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }

    video.mirror {
        transform: scaleX(-1);
    }

    .overlay {
        position: absolute;
        inset: 0;
        display: grid;
        place-items: center;
        padding: 8px;
        text-align: center;
        font-size: 0.72rem;
        color: var(--muted);
        background: var(--surface-overlay);
    }

    .overlay.error {
        color: var(--danger-text);
    }

    .blink {
        display: inline-flex;
        animation: blink 1s step-end infinite;
    }

    @keyframes blink {
        0%,
        50% {
            visibility: visible;
        }
        50.01%,
        100% {
            visibility: hidden;
        }
    }

    @media (prefers-reduced-motion: reduce) {
        .blink {
            animation: none;
        }
    }
</style>
