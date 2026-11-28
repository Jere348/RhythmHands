import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import WebSocket from 'ws';
import { createWorker } from '../phone-camera/hosted/worker.mjs';
import { createPhoneCameraServer } from '../phone-camera/server.mjs';

test('the camera page and signaling complete a private, single-use pairing', { timeout: 5000 }, async (t) => {
  const service = await createPhoneCameraServer();
  t.after(() => service.close());
  service.server.listen(0, '127.0.0.1');
  await once(service.server, 'listening');
  const base = `127.0.0.1:${service.server.address().port}`;

  const response = await fetch(`http://${base}/`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Activar cámara/);
  assert.equal(response.headers.get('permissions-policy'), 'camera=(self), microphone=()');

  async function connect() {
    const socket = new WebSocket(`ws://${base}/signal`);
    await once(socket, 'open');
    return socket;
  }

  function mail(socket, payload) {
    const response = once(socket, 'message').then(([raw]) => JSON.parse(raw.toString()));
    socket.send(JSON.stringify(payload));
    return response;
  }

  const game = await connect();
  const camera = await connect();
  const outsider = await connect();

  const { type, token } = await mail(game, { type: 'create' });
  assert.equal(type, 'created');
  assert.match(token, /^[\w-]{24}$/);

  const pairing = once(game, 'message');
  assert.equal((await mail(camera, { type: 'join', token })).type, 'joined');
  assert.deepEqual(JSON.parse((await pairing)[0].toString()), { type: 'paired' });

  const refuse = once(outsider, 'close');
  outsider.send(JSON.stringify({ type: 'join', token }));
  assert.equal((await refuse)[0], 4001);

  const offer = { type: 'offer', sdp: 'v=0\r\n' };
  const receivedOffer = once(game, 'message');
  camera.send(JSON.stringify(offer));
  assert.deepEqual(JSON.parse((await receivedOffer)[0].toString()), offer);

  const answer = { type: 'answer', sdp: 'v=0\r\n' };
  const receivedAnswer = once(camera, 'message');
  game.send(JSON.stringify(answer));
  assert.deepEqual(JSON.parse((await receivedAnswer)[0].toString()), answer);

  const ended = once(game, 'close');
  camera.close();
  assert.equal((await ended)[0], 4002);

  const expired = await connect();
  const rejected = once(expired, 'close');
  expired.send(JSON.stringify({ type: 'join', token }));
  assert.equal((await rejected)[0], 4001);
});

test('the hosted service authorizes only the two peers and relays their messages in order', async (t) => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(await readFile(new URL('../phone-camera/hosted/migrations/0000_rooms.sql', import.meta.url), 'utf8'));
  const DB = {
    prepare(sql) {
      const query = sqlite.prepare(sql);
      return {
        bind(...args) {
          return {
            first: () => query.get(...args) ?? null,
            all: () => ({ results: query.all(...args) }),
            run: () => ({ meta: { changes: query.run(...args).changes } }),
          };
        },
      };
    },
    batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map((statement) => statement.run());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  // Recreate the Worker for each request. All shared state comes from D1.
  async function signal(message) {
    const response = await createWorker({}).fetch(new Request('https://example.test/signal', {
      method: 'POST',
      body: JSON.stringify(message),
    }), { DB });
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.equal(response.status, 200);
    return response.json();
  }

  const { token, secret: gameSecret } = await signal({ type: 'create' });
  const [first, second] = await Promise.all([
    signal({ type: 'join', token }),
    signal({ type: 'join', token }),
  ]);
  assert.equal(first.type ?? second.type, 'joined');
  assert.equal(first.code ?? second.code, 4001);
  const game = { token, secret: gameSecret };
  const camera = { token, secret: first.secret ?? second.secret };
  assert.deepEqual(await signal({ type: 'poll', token, secret: token, after: 0 }), { code: 4002 });

  const offer = { type: 'offer', sdp: 'v=0\r\n' };
  await signal({ ...camera, type: 'send', message: offer });
  const { messages } = await signal({ ...game, type: 'poll', after: 0 });
  assert.deepEqual(messages.map((entry) => entry.message), [{ type: 'paired' }, offer]);
  assert.deepEqual(await signal({ ...game, type: 'poll', after: messages.at(-1).id }), { messages: [] });
  const answer = { type: 'answer', sdp: 'v=0\r\n' };
  await signal({ ...game, type: 'send', message: answer });
  assert.deepEqual((await signal({ ...camera, type: 'poll', after: 0 })).messages.map((entry) => entry.message), [answer]);
  await signal({ ...camera, type: 'close' });
  assert.deepEqual(await signal({ ...game, type: 'poll', after: 0 }), { code: 4002 });
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM signal').get().n, 0);
});
