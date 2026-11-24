// Renderer-side WebCodecs H.264 decoder for the Electron ADB phone camera bridge.
// Decodes raw H.264 Annex-B packets from scrcpy-server at 60-120+ FPS into:
//   1) A real MediaStream (via MediaStreamTrackGenerator) for <video> rendering & preview
//   2) Direct low-latency VideoFrame delivery to MediaPipe (uncapped by 60Hz display vsync)

const HEX = (b) => b.toString(16).padStart(2, '0');

// Finds the first H.264 SPS NAL unit (type 7) inside an Annex-B buffer and builds "avc1.PPCCLL".
export function parseH264CodecFromAnnexB(bytes) {
  if (!bytes || bytes.length < 7) return null;
  for (let i = 0; i < bytes.length - 6; i++) {
    let startLen = 0;
    if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1) {
      startLen = 3;
    } else if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 0 && bytes[i + 3] === 1) {
      startLen = 4;
    }
    if (!startLen) continue;
    const nalStart = i + startLen;
    if (nalStart + 3 >= bytes.length) break;
    const nalType = bytes[nalStart] & 0x1f;
    if (nalType === 7) {
      const profile = bytes[nalStart + 1];
      const compat = bytes[nalStart + 2];
      const level = bytes[nalStart + 3];
      return `avc1.${HEX(profile)}${HEX(compat)}${HEX(level)}`;
    }
    i = nalStart;
  }
  return null;
}

export function hasSpsNal(bytes) {
  return parseH264CodecFromAnnexB(bytes) !== null;
}

export function concatBytes(a, b) {
  const out = new Uint8Array(a.byteLength + b.byteLength);
  out.set(a, 0);
  out.set(b, a.byteLength);
  return out;
}

export function isPhoneCameraSupported() {
  return Boolean(
    typeof window !== 'undefined'
    && window.rhythmHands?.phoneCamera
    && typeof VideoDecoder !== 'undefined'
    && typeof EncodedVideoChunk !== 'undefined'
    && typeof MediaStreamTrackGenerator !== 'undefined',
  );
}

export async function probePhoneCamera() {
  const api = typeof window !== 'undefined' ? window.rhythmHands?.phoneCamera : null;
  if (!api) {
    return {
      adbAvailable: false,
      status: 'no-electron',
      devices: [],
      cameras: [],
      message: 'La cámara de celular por cable USB requiere abrir RhythmHands en la aplicación de escritorio (Electron).',
    };
  }
  return api.probe();
}

export class PhoneCameraStream {
  constructor({ onFrame, onStatus, onError } = {}) {
    this.onFrame = onFrame;
    this.onStatus = onStatus;
    this.onError = onError;

    this.decoder = null;
    this.generator = null;
    this.writer = null;
    this.stream = null;
    this.unsubs = [];

    this.meta = null;
    this.configBytes = null;
    this.configuredCodec = null;
    this.waitingForKeyFrame = true;
    this.writingToStream = false;
    this.stopped = false;

    this.frameTimes = [];
    this.measuredFps = 0;
    this.width = 0;
    this.height = 0;

    // Latest-frame slot for MediaPipe so 120+ FPS never queues stale frames.
    this.pendingFrame = null;
    this.dispatchScheduled = false;
    this.channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
    if (this.channel) {
      this.channel.port1.onmessage = () => this.drainPendingFrame();
    }

    this.firstFrameResolve = null;
  }

  getFps() {
    const now = performance.now();
    while (this.frameTimes.length && now - this.frameTimes[0] > 1000) this.frameTimes.shift();
    return this.frameTimes.length;
  }

  async start(opts = {}) {
    if (!isPhoneCameraSupported()) {
      throw new Error('Tu entorno no soporta el puente de cámara USB del celular (requiere Electron con WebCodecs).');
    }

    const api = window.rhythmHands.phoneCamera;
    this.stopped = false;
    this.meta = null;
    this.configBytes = null;
    this.configuredCodec = null;
    this.waitingForKeyFrame = true;
    this.frameTimes = [];
    this.measuredFps = 0;

    this.generator = new MediaStreamTrackGenerator({ kind: 'video' });
    this.writer = this.generator.writable.getWriter();
    this.stream = new MediaStream([this.generator]);

    this.decoder = new VideoDecoder({
      output: (frame) => this.handleDecodedFrame(frame),
      error: (err) => {
        console.error('[PhoneCameraStream] VideoDecoder error:', err);
        this.waitingForKeyFrame = true;
        this.onError?.(err);
      },
    });

    const firstFramePromise = new Promise((resolve) => {
      this.firstFrameResolve = resolve;
    });

    // Subscribe BEFORE starting so the initial SPS/PPS config packet is never missed.
    this.unsubs.push(
      api.onMeta((meta) => {
        if (this.stopped) return;
        this.meta = meta;
        this.width = meta.width || this.width;
        this.height = meta.height || this.height;
      }),
      api.onPacket((packet) => {
        if (this.stopped) return;
        this.handlePacket(packet);
      }),
      api.onStatus((status) => {
        if (this.stopped) return;
        this.onStatus?.(status);
      }),
    );

    let info;
    try {
      info = await api.start(opts);
      if (!info || info.cancelled) {
        await this.stop();
        return { cancelled: true };
      }
      // Wait briefly for the first decoded frame so <video> dimensions & MediaPipe are immediately live.
      await Promise.race([
        firstFramePromise,
        new Promise((resolve) => setTimeout(resolve, 3500)),
      ]);
      return {
        stream: this.stream,
        info: {
          ...info,
          width: this.width || info.width,
          height: this.height || info.height,
        },
      };
    } catch (err) {
      await this.stop();
      throw err;
    }
  }

  configureDecoder(codecHint) {
    if (!this.decoder || this.decoder.state === 'closed') return;
    const codec = codecHint || 'avc1.640028';
    const codedWidth = this.meta?.width || undefined;
    const codedHeight = this.meta?.height || undefined;
    if (this.configuredCodec === codec && this.decoder.state === 'configured') return;
    try {
      this.decoder.configure({
        codec,
        codedWidth,
        codedHeight,
        optimizeForLatency: true,
        hardwareAcceleration: 'prefer-hardware',
      });
      this.configuredCodec = codec;
    } catch (err) {
      console.warn('[PhoneCameraStream] Fallback codec avc1.42001f tras fallo con', codec, err);
      this.decoder.configure({
        codec: 'avc1.42001f',
        codedWidth,
        codedHeight,
        optimizeForLatency: true,
      });
      this.configuredCodec = 'avc1.42001f';
    }
  }

  handlePacket(packet) {
    if (!this.decoder || this.decoder.state === 'closed' || !packet?.data?.byteLength) return;
    const bytes = packet.data instanceof Uint8Array ? packet.data : new Uint8Array(packet.data);

    if (packet.isConfig) {
      this.configBytes = bytes;
      const detectedCodec = parseH264CodecFromAnnexB(bytes);
      this.configureDecoder(detectedCodec || this.configuredCodec);
      this.waitingForKeyFrame = true;
      return;
    }

    if (this.decoder.state !== 'configured') {
      const inlineCodec = parseH264CodecFromAnnexB(bytes);
      if (!inlineCodec && !this.configBytes) return;
      this.configureDecoder(inlineCodec || parseH264CodecFromAnnexB(this.configBytes));
    }

    if (this.waitingForKeyFrame && !packet.isKeyFrame) {
      return;
    }

    // Drop backlog cleanly only if decoder falls severely behind, then resync at next keyframe.
    if (this.decoder.decodeQueueSize > 8 && !packet.isKeyFrame) {
      this.waitingForKeyFrame = true;
      return;
    }

    let chunkData = bytes;
    if (packet.isKeyFrame && this.configBytes && !hasSpsNal(bytes)) {
      chunkData = concatBytes(this.configBytes, bytes);
    }

    try {
      this.decoder.decode(new EncodedVideoChunk({
        type: packet.isKeyFrame ? 'key' : 'delta',
        timestamp: Number.isFinite(packet.ptsUs) ? packet.ptsUs : Math.round(performance.now() * 1000),
        data: chunkData,
      }));
      if (packet.isKeyFrame) this.waitingForKeyFrame = false;
    } catch (err) {
      console.warn('[PhoneCameraStream] Error decodificando paquete:', err);
      this.waitingForKeyFrame = true;
    }
  }

  handleDecodedFrame(frame) {
    if (this.stopped) {
      frame.close();
      return;
    }

    const now = performance.now();
    this.frameTimes.push(now);
    while (this.frameTimes.length && now - this.frameTimes[0] > 1000) this.frameTimes.shift();
    this.measuredFps = this.frameTimes.length;
    this.width = frame.displayWidth || frame.codedWidth || this.width;
    this.height = frame.displayHeight || frame.codedHeight || this.height;

    if (this.firstFrameResolve) {
      const resolve = this.firstFrameResolve;
      this.firstFrameResolve = null;
      resolve();
    }

    // 1. Feed MediaStreamTrackGenerator without queuing stale frames.
    if (this.writer && !this.writingToStream) {
      try {
        const forStream = frame.clone();
        this.writingToStream = true;
        this.writer.write(forStream)
          .catch(() => { try { forStream.close(); } catch {} })
          .finally(() => { this.writingToStream = false; });
      } catch {}
    }

    // 2. Deliver latest decoded frame directly to MediaPipe (supports >60 FPS even on 60Hz screens).
    if (this.onFrame) {
      if (this.pendingFrame) {
        try { this.pendingFrame.frame.close(); } catch {}
      }
      this.pendingFrame = { frame, now };
      if (!this.dispatchScheduled) {
        this.dispatchScheduled = true;
        if (this.channel) this.channel.port2.postMessage(null);
        else queueMicrotask(() => this.drainPendingFrame());
      }
    } else {
      frame.close();
    }
  }

  drainPendingFrame() {
    this.dispatchScheduled = false;
    const item = this.pendingFrame;
    this.pendingFrame = null;
    if (!item) return;
    try {
      if (!this.stopped) this.onFrame?.(item.frame, item.now);
    } finally {
      try { item.frame.close(); } catch {}
    }
  }

  async stop() {
    this.stopped = true;
    if (this.firstFrameResolve) {
      const resolve = this.firstFrameResolve;
      this.firstFrameResolve = null;
      resolve();
    }
    while (this.unsubs.length) {
      const off = this.unsubs.pop();
      try { off?.(); } catch {}
    }
    if (this.pendingFrame) {
      try { this.pendingFrame.frame.close(); } catch {}
      this.pendingFrame = null;
    }
    if (this.decoder) {
      try {
        if (this.decoder.state !== 'closed') this.decoder.close();
      } catch {}
      this.decoder = null;
    }
    if (this.writer) {
      try { await this.writer.close(); } catch {}
      this.writer = null;
    }
    if (this.generator) {
      try { this.generator.stop(); } catch {}
      this.generator = null;
    }
    this.stream = null;
    if (window.rhythmHands?.phoneCamera) {
      await window.rhythmHands.phoneCamera.stop().catch(() => {});
    }
  }
}
