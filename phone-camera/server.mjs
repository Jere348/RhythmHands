import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

const JOIN_TIMEOUT = 120_000;
const MAX_CLIENTS = 512;
const ASSETS = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/camera.css', ['camera.css', 'text/css; charset=utf-8']],
  ['/camera.js', ['camera.js', 'text/javascript; charset=utf-8']],
  ['/signal-client.js', ['signal-client.js', 'text/javascript; charset=utf-8']],
]);

function send(socket, data) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
}

function isSignal(message, role) {
  if (message.type === 'candidate') {
    return typeof message.candidate?.candidate === 'string'
      && message.candidate.candidate.length <= 4096
      && (typeof message.candidate.sdpMid === 'string'
        || Number.isInteger(message.candidate.sdpMLineIndex));
  }
  return message.type === (role === 'camera' ? 'offer' : 'answer')
    && typeof message.sdp === 'string' && message.sdp.startsWith('v=0');
}

export async function createPhoneCameraServer({ tls, iceServers = [] } = {}) {
  const assets = new Map(await Promise.all([...ASSETS].map(async ([url, [file, type]]) => [
    url, { body: await readFile(new URL(file, import.meta.url)), type },
  ])));
  const requestListener = (req, res) => {
    const asset = assets.get(req.url?.split('?')[0]);
    if (req.method === 'GET' && req.url === '/signal') {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      }).end(JSON.stringify({ transport: 'ws' }));
      return;
    }
    if (!asset || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': asset.type,
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; media-src 'self' blob:; connect-src 'self' wss: ws://localhost:* ws://127.0.0.1:*; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      'Permissions-Policy': 'camera=(self), microphone=()',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    }).end(req.method === 'HEAD' ? undefined : asset.body);
  };

  const server = tls ? createHttpsServer(tls, requestListener) : createHttpServer(requestListener);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });
  const rooms = new Map();

  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/signal' || sockets.clients.size >= MAX_CLIENTS) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws));
  });

  sockets.on('connection', (socket) => {
    let room;
    let role;
    socket.isAlive = true;
    socket.on('pong', () => { socket.isAlive = true; });
    socket.on('error', () => socket.terminate());
    const handshake = setTimeout(() => socket.close(1008, 'Handshake timeout'), 5000);
    handshake.unref();

    socket.on('message', (raw, binary) => {
      if (binary) return socket.close(1003, 'JSON only');
      let message;
      try { message = JSON.parse(raw.toString()); } catch { return socket.close(1008, 'Invalid message'); }
      if (!message || typeof message !== 'object') return socket.close(1008, 'Invalid message');

      if (!role && message.type === 'create') {
        clearTimeout(handshake);
        role = 'game';
        const token = randomBytes(18).toString('base64url');
        const expires = setTimeout(() => socket.close(4000, 'QR vencido'), JOIN_TIMEOUT);
        expires.unref();
        room = { token, expires, game: socket, camera: null };
        rooms.set(token, room);
        send(socket, { type: 'created', token, iceServers });
        return;
      }

      if (!role && message.type === 'join') {
        const available = rooms.get(message.token);
        if (!available || available.game.readyState !== WebSocket.OPEN || available.camera) {
          socket.close(4001, 'Código vencido o en uso');
          return;
        }
        clearTimeout(handshake);
        clearTimeout(available.expires);
        role = 'camera';
        room = available;
        room.camera = socket;
        send(socket, { type: 'joined', iceServers });
        send(room.game, { type: 'paired' });
        return;
      }

      if (!room?.camera || !isSignal(message, role)) return socket.close(1008, 'Invalid signal');
      send(role === 'camera' ? room.game : room.camera, message);
    });

    socket.on('close', () => {
      clearTimeout(handshake);
      if (!room) return;
      clearTimeout(room.expires);
      rooms.delete(room.token);
      const peer = role === 'game' ? room.camera : room.game;
      peer?.close(4002, 'El otro dispositivo se desconectó');
    });
  });

  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!socket.isAlive) socket.terminate();
      else if (socket.readyState === WebSocket.OPEN) {
        socket.isAlive = false;
        socket.ping();
      }
    }
  }, 15_000);
  heartbeat.unref();

  return {
    server,
    close() {
      clearInterval(heartbeat);
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
      return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { PHONE_CAMERA_HOST, PHONE_CAMERA_PORT, PHONE_CAMERA_TLS_CERT, PHONE_CAMERA_TLS_KEY, PHONE_CAMERA_ICE_SERVERS } = process.env;
  if (Boolean(PHONE_CAMERA_TLS_CERT) !== Boolean(PHONE_CAMERA_TLS_KEY)) {
    throw new Error('Configura tanto PHONE_CAMERA_TLS_CERT como PHONE_CAMERA_TLS_KEY.');
  }
  const tls = PHONE_CAMERA_TLS_CERT ? {
    cert: await readFile(PHONE_CAMERA_TLS_CERT),
    key: await readFile(PHONE_CAMERA_TLS_KEY),
  } : undefined;
  const iceServers = PHONE_CAMERA_ICE_SERVERS ? JSON.parse(PHONE_CAMERA_ICE_SERVERS) : [];
  if (!Array.isArray(iceServers)) throw new Error('PHONE_CAMERA_ICE_SERVERS debe ser una lista JSON.');
  const { server } = await createPhoneCameraServer({ tls, iceServers });
  const host = PHONE_CAMERA_HOST || '127.0.0.1';
  const port = Number(PHONE_CAMERA_PORT || 8787);
  server.listen(port, host, () => {
    console.log(`Cámara Wi-Fi de RhythmHands en ${tls ? 'https' : 'http'}://${host}:${server.address().port}`);
  });
}
