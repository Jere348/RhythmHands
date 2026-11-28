import { openSignal } from './signal-client.js';

const preview = document.querySelector('#preview');
const status = document.querySelector('#status');
const startButton = document.querySelector('#start');
const stopButton = document.querySelector('#stop');
const pairing = new URLSearchParams(location.hash.slice(1));
const token = pairing.get('room') ?? '';
const requested = Number(pairing.get('fps'));
const targetFps = [120, 90, 60, 30].includes(requested) ? requested : 120;

let session;

function closeCamera(active, message, canRetry = false) {
  if (session !== active) return;
  session = null;
  clearTimeout(active.timeout);
  active.peer?.close();
  active.socket?.close();
  void active.wakeLock?.release().catch(() => {});
  for (const track of active.stream?.getTracks() ?? []) track.stop();
  preview.srcObject = null;
  preview.hidden = true;
  startButton.hidden = false;
  startButton.disabled = !canRetry;
  stopButton.hidden = true;
  status.textContent = message;
}

async function keepScreenOn(active) {
  if (!navigator.wakeLock || !active?.stream || active.requestingWakeLock || document.hidden
    || (active.wakeLock && !active.wakeLock.released)) return;
  active.requestingWakeLock = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (session === active) active.wakeLock = lock;
    else await lock.release();
  } catch {
    // Capture also works on browsers that don't offer a screen wake lock.
  } finally {
    active.requestingWakeLock = false;
  }
}

async function captureCamera() {
  // Prefer a smaller native mode at the requested cadence over a larger one at 30 fps.
  const video = {
    facingMode: { ideal: 'environment' },
    width: { ideal: 1280, max: 1280 },
    height: { ideal: 720, max: 720 },
  };
  for (const fps of [120, 90, 60, 30].filter((fps) => fps <= targetFps)) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { ...video, frameRate: { min: fps - 1, ideal: fps, max: fps } },
      });
    } catch (error) {
      if (error.name !== 'OverconstrainedError') throw error;
    }
  }
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { ...video, frameRate: { ideal: targetFps, max: targetFps } },
  });
}

async function beginCamera() {
  const active = { stream: null, peer: null, socket: null, timeout: null };
  session = active;
  startButton.hidden = true;
  stopButton.hidden = false;
  status.textContent = 'Permite el acceso a la cámara.';
  try {
    active.stream = await captureCamera();
  } catch (error) {
    const denied = error.name === 'NotAllowedError';
    closeCamera(active, denied ? 'Habilita la cámara para esta página y vuelve a intentarlo.'
      : 'No se pudo abrir la cámara. Cierra otras apps que la estén usando y vuelve a intentarlo.', true);
    return;
  }
  if (session !== active) {
    for (const track of active.stream.getTracks()) track.stop();
    return;
  }

  preview.srcObject = active.stream;
  preview.hidden = false;
  void preview.play().catch(() => {});
  void keepScreenOn(active);
  const track = active.stream.getVideoTracks()[0];
  track.contentHint = 'motion';
  track.onended = () => closeCamera(active, 'La cámara se cerró. Escanea un código nuevo.');

  const socket = openSignal(location.origin);
  active.socket = socket;
  const send = (message) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  active.timeout = setTimeout(() => closeCamera(active, 'No se pudo enlazar. Conecta ambos equipos a la misma red y escanea un código nuevo.'), 25_000);
  status.textContent = 'Conectando con el juego…';

  const candidates = [];
  let messages = Promise.resolve();
  socket.onopen = () => send({ type: 'join', token });
  socket.onerror = () => closeCamera(active, 'Se perdió la conexión con el juego. Escanea un código nuevo.');
  socket.onclose = (event) => {
    const message = event.code === 4001
      ? 'El código venció o ya está en uso. Escanea un código nuevo.'
      : 'Se perdió la conexión con el juego. Escanea un código nuevo.';
    closeCamera(active, message);
  };

  socket.onmessage = ({ data }) => {
    messages = messages.then(async () => {
      if (session !== active) return;
      const message = JSON.parse(data);
      if (message.type === 'joined') {
        const peer = new RTCPeerConnection({ iceServers: message.iceServers });
        active.peer = peer;
        peer.onconnectionstatechange = () => {
          if (session !== active) return;
          if (peer.connectionState === 'connected') {
            clearTimeout(active.timeout);
            socket.setConnected();
            status.textContent = 'Cámara conectada. Mantén esta página abierta mientras juegas.';
          } else if (peer.connectionState === 'disconnected') {
            status.textContent = 'Recuperando señal…';
            clearTimeout(active.timeout);
            active.timeout = setTimeout(() => closeCamera(active, 'Se perdió la señal. Escanea un código nuevo.'), 12_000);
          } else if (peer.connectionState === 'failed') {
            closeCamera(active, 'Se perdió la señal. Escanea un código nuevo.');
          }
        };
        peer.onicecandidate = ({ candidate }) => {
          if (candidate?.candidate) send({ type: 'candidate', candidate: candidate.toJSON() });
        };
        peer.addTransceiver(track, {
          direction: 'sendonly',
          streams: [active.stream],
          sendEncodings: [{ maxFramerate: targetFps }],
        });
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        send({ type: 'offer', sdp: peer.localDescription.sdp });
      } else if (message.type === 'answer') {
        await active.peer.setRemoteDescription({ type: 'answer', sdp: message.sdp });
        for (const candidate of candidates.splice(0)) await active.peer.addIceCandidate(candidate);
        const sender = active.peer.getSenders()[0];
        const parameters = sender.getParameters();
        parameters.degradationPreference = 'maintain-framerate';
        await sender.setParameters(parameters).catch(() => {});
      } else if (message.type === 'candidate') {
        if (active.peer?.remoteDescription) await active.peer.addIceCandidate(message.candidate);
        else candidates.push(message.candidate);
      }
    }).catch(() => closeCamera(active, 'No se pudo conectar con el juego. Escanea un código nuevo.'));
  };
}

if (!/^[\w-]{24}$/.test(token)) {
  startButton.disabled = true;
  status.textContent = 'Abre Ajustes en RhythmHands y escanea el código de Cámara Wi-Fi.';
} else if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
  startButton.disabled = true;
  status.textContent = 'Abre el enlace HTTPS en un navegador compatible con la cámara.';
} else {
  startButton.addEventListener('click', () => { void beginCamera(); });
  stopButton.addEventListener('click', () => {
    if (!session) return;
    const usedCode = Boolean(session.socket);
    closeCamera(session, usedCode ? 'Cámara desconectada. Escanea un código nuevo.'
      : 'Coloca el celular en horizontal y encuadra ambas manos.', !usedCode);
  });
  window.addEventListener('pagehide', () => {
    if (session) closeCamera(session, 'Cámara desconectada. Escanea un código nuevo.');
  });
  document.addEventListener('visibilitychange', () => { void keepScreenOn(session); });
  startButton.disabled = false;
}
