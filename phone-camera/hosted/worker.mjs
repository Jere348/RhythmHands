const MAX_BYTES = 32 * 1024;
const PAIRING_MS = 120_000;
const SESSION_MS = 8 * 60 * 60 * 1000;
const EXPIRED = { code: 4000 };
const UNAVAILABLE = { code: 4001 };
const DISCONNECTED = { code: 4002 };
const TOKEN = /^[\w-]{24}$/;

const SIGNAL_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function json(body, status = 200) {
  return Response.json(body, { status, headers: SIGNAL_HEADERS });
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
}

async function readMessage(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let length = 0;
  let raw = '';
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(raw + decoder.decode());
      length += value.byteLength;
      if (length > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      raw += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function isSignal(message, role) {
  if (message?.type === 'candidate') {
    return typeof message.candidate?.candidate === 'string' && message.candidate.candidate.length <= 4096
      && (typeof message.candidate.sdpMid === 'string' || Number.isInteger(message.candidate.sdpMLineIndex));
  }
  return message?.type === (role === 'camera' ? 'offer' : 'answer')
    && typeof message.sdp === 'string' && message.sdp.startsWith('v=0');
}

async function signal(request, db) {
  if (request.method === 'GET') return json({ transport: 'http' });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: SIGNAL_HEADERS });
  if (request.method !== 'POST') return json({}, 405);
  const body = await readMessage(request);
  if (!body || typeof body.type !== 'string') return json({}, 400);
  const now = Date.now();

  if (body.type === 'create') {
    const token = randomToken();
    const secret = randomToken();
    const results = await db.batch([
      db.prepare('DELETE FROM room WHERE token IN (SELECT token FROM room WHERE expires <= ? ORDER BY expires LIMIT 50)').bind(now),
      db.prepare(`INSERT INTO room(token, game, expires) SELECT ?, ?, ?
        WHERE (SELECT count(*) FROM (SELECT 1 FROM room LIMIT 4096)) < 4096`).bind(token, secret, now + PAIRING_MS),
    ]);
    if (!results[1].meta.changes) return json({}, 503);
    return json({ type: 'created', token, secret, iceServers: [] });
  }

  if (typeof body.token !== 'string' || !TOKEN.test(body.token)) return json(UNAVAILABLE);
  if (body.type === 'join') {
    const secret = randomToken();
    const results = await db.batch([
      db.prepare('UPDATE room SET camera = ?, expires = ? WHERE token = ? AND camera IS NULL AND expires > ?')
        .bind(secret, now + SESSION_MS, body.token, now),
      db.prepare(`INSERT INTO signal(room_token, recipient, body)
        SELECT token, 'game', ? FROM room WHERE token = ? AND camera = ?`)
        .bind(JSON.stringify({ type: 'paired' }), body.token, secret),
    ]);
    return json(results[0].meta.changes ? { type: 'joined', token: body.token, secret, iceServers: [] } : UNAVAILABLE);
  }

  if (typeof body.secret !== 'string' || !TOKEN.test(body.secret)) return json(DISCONNECTED);
  const room = await db.prepare('SELECT game, camera, expires FROM room WHERE token = ? AND (game = ? OR camera = ?)')
    .bind(body.token, body.secret, body.secret).first();
  if (!room) return json(DISCONNECTED);
  if (body.type === 'close') {
    await db.prepare('DELETE FROM room WHERE token = ?').bind(body.token).run();
    return json({});
  }
  if (room.expires <= now) return json(EXPIRED);
  const role = room.game === body.secret ? 'game' : 'camera';

  if (body.type === 'poll') {
    if (!Number.isSafeInteger(body.after) || body.after < 0) return json({}, 400);
    const { results } = await db.prepare('SELECT id, body FROM signal WHERE room_token = ? AND recipient = ? AND id > ? ORDER BY id LIMIT 32')
      .bind(body.token, role, body.after).all();
    return json({ messages: results.map((row) => ({ id: row.id, message: JSON.parse(row.body) })) });
  }

  if (body.type === 'send' && room.camera && isSignal(body.message, role)) {
    const recipient = role === 'camera' ? 'game' : 'camera';
    // The INSERT and the bound are atomic, including concurrent messages from one peer.
    await db.prepare(`INSERT INTO signal(room_token, recipient, body)
      SELECT token, ?, ? FROM room WHERE token = ?
        AND (SELECT count(*) FROM signal WHERE room_token = ? AND recipient = ?) < 96`)
      .bind(recipient, JSON.stringify(body.message), body.token, body.token, recipient).run();
    return json({});
  }

  return json({}, 400);
}

export function createWorker(assets) {
  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      if (pathname === '/signal') {
        try {
          return await signal(request, env.DB);
        } catch (error) {
          console.error('Error de emparejamiento:', error.message);
          return json({}, 503);
        }
      }
      const asset = assets[pathname];
      if (!asset || !Object.hasOwn(assets, pathname) || !['GET', 'HEAD'].includes(request.method)) {
        return new Response('Not found', { status: 404 });
      }
      return new Response(request.method === 'HEAD' ? null : asset.body, {
        headers: {
          'Content-Type': asset.type,
          'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
          'Permissions-Policy': 'camera=(self), microphone=()',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    },
  };
}
