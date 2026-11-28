export interface PhoneCameraMeta {
  width?: number;
  height?: number;
}

export interface PhoneH264Packet {
  data: Uint8Array | ArrayBuffer;
  isConfig?: boolean;
  isKeyFrame?: boolean;
  ptsUs?: number;
}

export interface PhoneCameraStartOptions {
  cameraId?: string;
  facing?: 'front' | 'back' | string;
  targetFps?: 'max' | number;
  rotation?: number;
  torch?: boolean;
}

export interface PhoneCameraStreamInfo {
  cancelled?: boolean;
  width?: number;
  height?: number;
  deviceName?: string;
  cameraId?: string;
  facing?: string;
  requestedFps?: number;
  highSpeed?: boolean;
  torch?: boolean;
}

export interface PhoneCameraProbeResult {
  adbAvailable: boolean;
  status: string;
  devices: unknown[];
  cameras: unknown[];
  message?: string;
}

export interface PhoneCameraBridgeApi {
  probe: () => Promise<PhoneCameraProbeResult>;
  start: (opts: PhoneCameraStartOptions) => Promise<PhoneCameraStreamInfo>;
  stop: () => Promise<void>;
  onMeta: (cb: (meta: PhoneCameraMeta) => void) => () => void;
  onPacket: (cb: (packet: PhoneH264Packet) => void) => () => void;
  onStatus: (cb: (status: unknown) => void) => () => void;
}

export interface PhoneCameraStreamOptions {
  onFrame?: (frame: VideoFrame, now: number) => void;
  onStatus?: (status: unknown) => void;
  onError?: (err: unknown) => void;
}

export interface StartedPhoneStream {
  cancelled?: boolean;
  stream?: MediaStream;
  info?: PhoneCameraStreamInfo;
}

declare global {
  interface Window {
    rhythmHands?: {
      phoneCamera?: PhoneCameraBridgeApi;
    };
  }
}

const HEX = (b: number): string => b.toString(16).padStart(2, '0');

export function parseH264CodecFromAnnexB(bytes: Uint8Array | null | undefined): string | null {
  if (!bytes || bytes.length < 7) return null;
  for (let i = 0; i < bytes.length - 6; i++) {
    let startLen = 0;
    if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1) startLen = 3;
    else if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 0 && bytes[i + 3] === 1) startLen = 4;
    if (!startLen) continue;

    const nalStart = i + startLen;
    if (nalStart + 3 >= bytes.length) break;
    if ((bytes[nalStart]! & 0x1f) === 7) {
      return `avc1.${HEX(bytes[nalStart + 1]!)}${HEX(bytes[nalStart + 2]!)}${HEX(bytes[nalStart + 3]!)}`;
    }
    i = nalStart;
  }
  return null;
}

export function hasSpsNal(bytes: Uint8Array | null | undefined): boolean {
  return parseH264CodecFromAnnexB(bytes) !== null;
}

export function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.byteLength + b.byteLength);
  out.set(a, 0);
  out.set(b, a.byteLength);
  return out;
}

export function isPhoneCameraSupported(): boolean {
  return Boolean(
    typeof window !== 'undefined'
    && window.rhythmHands?.phoneCamera
    && typeof VideoDecoder !== 'undefined'
    && typeof EncodedVideoChunk !== 'undefined'
    //@ts-ignore
    && typeof MediaStreamTrackGenerator !== 'undefined',
  );
}

export async function probePhoneCamera(): Promise<PhoneCameraProbeResult> {
  const api = typeof window !== 'undefined' ? window.rhythmHands?.phoneCamera : undefined;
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
  private readonly onFrame?: (frame: VideoFrame, now: number) => void;
  private readonly onStatus?: (status: unknown) => void;
  private readonly onError?: (err: unknown) => void;

  private decoder: VideoDecoder | null = null;
  //@ts-ignore
  private generator: MediaStreamTrackGenerator<'video'> | null = null;
  private writer: WritableStreamDefaultWriter<VideoFrame> | null = null;
  private stream: MediaStream | null = null;
  private unsubs: Array<() => void> = [];

  private meta: PhoneCameraMeta | null = null;
  private configBytes: Uint8Array | null = null;
  private configuredCodec: string | null = null;
  private waitingForKeyFrame = true;
  private writingToStream = false;
  private stopped = false;

  private frameTimes: number[] = [];
  private width = 0;
  private height = 0;

  private pendingFrame: { frame: VideoFrame; now: number } | null = null;
  private dispatchScheduled = false;
  private channel: MessageChannel | null = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
  private firstFrameResolve: (() => void) | null = null;

  constructor({ onFrame, onStatus, onError }: PhoneCameraStreamOptions = {}) {
    this.onFrame = onFrame;
    this.onStatus = onStatus;
    this.onError = onError;

    if (this.channel) {
      this.channel.port1.onmessage = () => this.drainPendingFrame();
    }
  }

  getFps(): number {
    const now = performance.now();
    while (this.frameTimes.length && now - this.frameTimes[0]! > 1000) this.frameTimes.shift();
    return this.frameTimes.length;
  }

  async start(opts: PhoneCameraStartOptions = {}): Promise<StartedPhoneStream> {
    if (!isPhoneCameraSupported()) {
      throw new Error('Tu entorno no soporta el puente de cámara USB del celular (requiere Electron con WebCodecs).');
    }

    const api = window.rhythmHands!.phoneCamera!;
    this.stopped = false;
    this.meta = null;
    this.configBytes = null;
    this.configuredCodec = null;
    this.waitingForKeyFrame = true;
    this.frameTimes = [];

    //? MediaStreamTrackGenerator is a experimental API
    //@ts-ignore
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

    const firstFramePromise = new Promise<void>((resolve) => {
      this.firstFrameResolve = resolve;
    });

    this.unsubs.push(
      api.onMeta((meta) => {
        if (this.stopped) return;
        this.meta = meta;
        this.width = meta.width || this.width;
        this.height = meta.height || this.height;
      }),
      api.onPacket((packet) => {
        if (!this.stopped) this.handlePacket(packet);
      }),
      api.onStatus((status) => {
        if (!this.stopped) this.onStatus?.(status);
      }),
    );

    try {
      const info = await api.start(opts);
      if (!info || info.cancelled) {
        await this.stop();
        return { cancelled: true };
      }

      await Promise.race([
        firstFramePromise,
        new Promise<void>((resolve) => setTimeout(resolve, 3500)),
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

  private configureDecoder(codecHint: string | null): void {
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
    } catch {
      this.decoder.configure({
        codec: 'avc1.42001f',
        codedWidth,
        codedHeight,
        optimizeForLatency: true,
      });
      this.configuredCodec = 'avc1.42001f';
    }
  }

  private handlePacket(packet: PhoneH264Packet): void {
    if (!this.decoder || this.decoder.state === 'closed' || !packet?.data?.byteLength) return;
    const bytes = packet.data instanceof Uint8Array ? packet.data : new Uint8Array(packet.data);

    if (packet.isConfig) {
      this.configBytes = bytes;
      this.configureDecoder(parseH264CodecFromAnnexB(bytes) || this.configuredCodec);
      this.waitingForKeyFrame = true;
      return;
    }

    if (this.decoder.state !== 'configured') {
      const inlineCodec = parseH264CodecFromAnnexB(bytes);
      const configCodec = parseH264CodecFromAnnexB(this.configBytes);
      if (!inlineCodec && !configCodec) return;
      this.configureDecoder(inlineCodec || configCodec);
    }

    if (this.waitingForKeyFrame && !packet.isKeyFrame) return;
    if (this.decoder.decodeQueueSize > 8 && !packet.isKeyFrame) {
      this.waitingForKeyFrame = true;
      return;
    }

    const chunkData = packet.isKeyFrame && this.configBytes && !hasSpsNal(bytes)
      ? concatBytes(this.configBytes, bytes)
      : bytes;

    try {
      this.decoder.decode(new EncodedVideoChunk({
        type: packet.isKeyFrame ? 'key' : 'delta',
        timestamp: Number.isFinite(packet.ptsUs) ? packet.ptsUs! : Math.round(performance.now() * 1000),
        data: chunkData,
      }));
      if (packet.isKeyFrame) this.waitingForKeyFrame = false;
    } catch (err) {
      console.warn('[PhoneCameraStream] Error decodificando paquete:', err);
      this.waitingForKeyFrame = true;
    }
  }

  private handleDecodedFrame(frame: VideoFrame): void {
    if (this.stopped) {
      frame.close();
      return;
    }

    const now = performance.now();
    this.frameTimes.push(now);
    while (this.frameTimes.length && now - this.frameTimes[0]! > 1000) this.frameTimes.shift();
    this.width = frame.displayWidth || frame.codedWidth || this.width;
    this.height = frame.displayHeight || frame.codedHeight || this.height;

    if (this.firstFrameResolve) {
      const resolve = this.firstFrameResolve;
      this.firstFrameResolve = null;
      resolve();
    }

    if (this.writer && !this.writingToStream) {
      try {
        const forStream = frame.clone();
        this.writingToStream = true;
        this.writer.write(forStream)
          .catch(() => { try { forStream.close(); } catch { } })
          .finally(() => { this.writingToStream = false; });
      } catch { }
    }

    if (this.onFrame) {
      if (this.pendingFrame) {
        try { this.pendingFrame.frame.close(); } catch { }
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

  private drainPendingFrame(): void {
    this.dispatchScheduled = false;
    const item = this.pendingFrame;
    this.pendingFrame = null;
    if (!item) return;
    try {
      if (!this.stopped) this.onFrame?.(item.frame, item.now);
    } finally {
      try { item.frame.close(); } catch { }
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.firstFrameResolve) {
      const resolve = this.firstFrameResolve;
      this.firstFrameResolve = null;
      resolve();
    }
    while (this.unsubs.length) {
      try { this.unsubs.pop()?.(); } catch { }
    }
    if (this.pendingFrame) {
      try { this.pendingFrame.frame.close(); } catch { }
      this.pendingFrame = null;
    }
    if (this.decoder) {
      try { if (this.decoder.state !== 'closed') this.decoder.close(); } catch { }
      this.decoder = null;
    }
    if (this.writer) {
      try { await this.writer.close(); } catch { }
      this.writer = null;
    }
    if (this.generator) {
      try { this.generator.stop(); } catch { }
      this.generator = null;
    }
    this.stream = null;
    if (window.rhythmHands?.phoneCamera) {
      await window.rhythmHands.phoneCamera.stop().catch(() => { });
    }
  }
}