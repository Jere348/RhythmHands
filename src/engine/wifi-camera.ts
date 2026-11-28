import { openSignal } from '../../phone-camera/signal-client.js';

export interface WifiCameraVideoStats {
  fps: number | null;
  width: number;
  height: number;
  bufferMs: number | null;
}

type ReceiverEvent =
  | { type: 'qr'; url: string }
  | { type: 'connecting' }
  | { type: 'stream'; stream: MediaStream }
  | { type: 'error'; message: string };

type Signal =
  | { type: 'created'; token: string; iceServers: RTCIceServer[] }
  | { type: 'paired' }
  | { type: 'offer'; sdp: string }
  | { type: 'candidate'; candidate: RTCIceCandidateInit };

interface VideoReport extends RTCStats {
  type: 'inbound-rtp';
  kind: string;
  framesDecoded?: number;
  framesPerSecond?: number;
  frameWidth?: number;
  frameHeight?: number;
  jitterBufferDelay?: number;
  jitterBufferEmittedCount?: number;
}

export function wifiCameraOrigin(input: string): URL {
  let url: URL;
  try { url = new URL(input.trim()); } catch {
    throw new Error('Escribe la URL HTTPS del servicio de cámara.');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Usa la URL base HTTPS del servicio de cámara, sin rutas.');
  }
  return url;
}

export class WifiCameraReceiver {
  private readonly socket: ReturnType<typeof openSignal>;
  private readonly origin: URL;
  private readonly targetFps: number;
  private readonly notify: (event: ReceiverEvent) => void;
  private peer: RTCPeerConnection | null = null;
  private track: MediaStreamTrack | null = null;
  private closed = false;
  private connectionTimer: ReturnType<typeof setTimeout> | undefined;
  private statsTimer: ReturnType<typeof setInterval> | undefined;
  private previousReport: VideoReport | undefined;
  private collectingStats = false;
  private videoStats: WifiCameraVideoStats = { fps: null, width: 0, height: 0, bufferMs: null };

  constructor(origin: URL, targetFps: number, notify: (event: ReceiverEvent) => void) {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('Este navegador no permite recibir la cámara por Wi-Fi.');
    }
    this.origin = origin;
    this.targetFps = targetFps;
    this.notify = notify;
    this.socket = openSignal(this.origin);
    this.armTimeout(8000, 'No se pudo contactar con el servicio de cámara. Revisa la URL.');
    this.socket.onopen = () => this.send({ type: 'create' });
    this.socket.onclose = ({ code }) => {
      const message = code === 4000 ? 'El QR venció. Genera un código nuevo.'
        : code === 4002 ? 'El celular se desconectó. Genera un código nuevo para volver a enlazarlo.'
        : 'Se perdió la conexión con el servicio de cámara. Revisa la URL y vuelve a intentarlo.';
      this.fail(message);
    };
    this.socket.onerror = () => this.fail('No se pudo contactar con el servicio de cámara. Revisa la URL.');
    let messages = Promise.resolve();
    this.socket.onmessage = ({ data }) => {
      messages = messages.then(() => this.receive(JSON.parse(data) as Signal))
        .catch(() => this.fail('No se pudo enlazar la cámara. Genera un código nuevo.'));
    };
  }

  getStats(): WifiCameraVideoStats {
    return this.videoStats;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.connectionTimer);
    clearInterval(this.statsTimer);
    this.track?.stop();
    this.peer?.close();
    this.socket.close();
  }

  private armTimeout(ms: number, message: string): void {
    clearTimeout(this.connectionTimer);
    this.connectionTimer = setTimeout(() => this.fail(message), ms);
  }

  private fail(message: string): void {
    if (this.closed) return;
    this.close();
    this.notify({ type: 'error', message });
  }

  private send(message: Record<string, unknown>): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private readonly pendingCandidates: RTCIceCandidateInit[] = [];

  private async receive(message: Signal): Promise<void> {
    if (this.closed) return;
    if (message.type === 'created') {
      const url = new URL(this.origin);
      url.hash = new URLSearchParams({ room: message.token, fps: String(this.targetFps) }).toString();
      this.createPeer(message.iceServers);
      this.armTimeout(125_000, 'El QR venció. Genera un código nuevo.');
      this.notify({ type: 'qr', url: url.href });
    } else if (message.type === 'paired') {
      this.armTimeout(25_000, 'No llegó el video. Revisa que ambos equipos estén en la misma red.');
      this.notify({ type: 'connecting' });
    } else if (message.type === 'offer' && this.peer) {
      const peer = this.peer;
      await peer.setRemoteDescription({ type: 'offer', sdp: message.sdp });
      for (const candidate of this.pendingCandidates.splice(0)) await peer.addIceCandidate(candidate);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      this.send({ type: 'answer', sdp: peer.localDescription?.sdp });
    } else if (message.type === 'candidate') {
      if (this.peer?.remoteDescription) await this.peer.addIceCandidate(message.candidate);
      else this.pendingCandidates.push(message.candidate);
    }
  }

  private createPeer(iceServers: RTCIceServer[]): void {
    const peer = new RTCPeerConnection({ iceServers });
    this.peer = peer;
    peer.onicecandidate = ({ candidate }) => {
      if (candidate?.candidate) this.send({ type: 'candidate', candidate: candidate.toJSON() });
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'failed') {
        this.fail('Se perdió la señal Wi-Fi. Conecta ambos equipos a la misma red y vuelve a enlazar.');
      } else if (peer.connectionState === 'disconnected') {
        this.armTimeout(12_000, 'Se perdió la señal Wi-Fi. Vuelve a enlazar el celular.');
      } else if (peer.connectionState === 'connected') {
        this.socket.setConnected();
        if (this.statsTimer) clearTimeout(this.connectionTimer);
      }
    };
    peer.ontrack = ({ track }) => {
      if (track.kind !== 'video' || this.track) return;
      this.track = track;
      const startStream = () => {
        if (this.closed) return;
        clearTimeout(this.connectionTimer);
        this.statsTimer = setInterval(() => { void this.sampleStats(peer); }, 1000);
        this.notify({ type: 'stream', stream: new MediaStream([track]) });
      };
      track.addEventListener('ended', () => this.fail('El celular dejó de enviar video. Vuelve a enlazarlo.'), { once: true });
      if (track.muted) track.addEventListener('unmute', startStream, { once: true });
      else startStream();
    };
  }

  private async sampleStats(peer: RTCPeerConnection): Promise<void> {
    if (this.closed || this.collectingStats) return;
    this.collectingStats = true;
    try {
      const reports = await peer.getStats();
      if (this.closed) return;
      reports.forEach((report) => {
        if (report.type !== 'inbound-rtp' || report.kind !== 'video') return;
        const current = report as VideoReport;
        const previous = this.previousReport?.id === current.id ? this.previousReport : undefined;
        const seconds = (current.timestamp - (previous?.timestamp ?? current.timestamp)) / 1000;
        const decoded = (current.framesDecoded ?? 0) - (previous?.framesDecoded ?? 0);
        const emitted = (current.jitterBufferEmittedCount ?? 0) - (previous?.jitterBufferEmittedCount ?? 0);
        const delay = (current.jitterBufferDelay ?? 0) - (previous?.jitterBufferDelay ?? 0);
        this.videoStats = {
          fps: seconds > 0 && decoded >= 0 && current.framesDecoded !== undefined && previous?.framesDecoded !== undefined
            ? Math.round(decoded / seconds) : current.framesPerSecond ?? null,
          width: current.frameWidth ?? 0,
          height: current.frameHeight ?? 0,
          bufferMs: previous && emitted > 0 && delay >= 0 ? Math.round(delay * 1000 / emitted) : null,
        };
        this.previousReport = current;
      });
    } catch {
      // The last sample remains available if WebRTC cannot report a new one.
    } finally {
      this.collectingStats = false;
    }
  }
}
