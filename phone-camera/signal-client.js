// The local service uses WebSocket. The hosted service exchanges the same
// messages over HTTPS so requests can be served by different Worker isolates.
export function openSignal(origin) {
  return new SignalSocket(origin);
}

class SignalSocket {
  readyState = WebSocket.CONNECTING;
  onopen = null;
  onmessage = null;
  onerror = null;
  onclose = null;
  #url;
  #ws;
  #credentials;
  #cursor = 0;
  #pollDelay = 350;
  #pollErrors = 0;
  #pollTimer;
  #queue = Promise.resolve();
  #abort = new AbortController();

  constructor(origin) {
    this.#url = new URL('/signal', origin);
    void this.#connect();
  }

  async #connect() {
    try {
      const response = await fetch(this.#url, { signal: this.#abort.signal, cache: 'no-store' });
      if (response.ok && (await response.json()).transport === 'http') {
        if (this.readyState !== WebSocket.CONNECTING) return;
        this.readyState = WebSocket.OPEN;
        this.onopen?.();
        return;
      }
    } catch {
      // A local server accepts WebSocket upgrades and has no HTTP discovery endpoint.
    }
    if (this.readyState !== WebSocket.CONNECTING) return;
    const url = new URL(this.#url);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    try {
      this.#ws = new WebSocket(url);
      this.#ws.onopen = () => {
        this.readyState = WebSocket.OPEN;
        this.onopen?.();
      };
      this.#ws.onmessage = (event) => this.onmessage?.(event);
      this.#ws.onerror = () => this.onerror?.();
      this.#ws.onclose = ({ code }) => this.#end(code);
    } catch {
      this.onerror?.();
      this.#end(1006);
    }
  }

  send(raw) {
    if (this.readyState !== WebSocket.OPEN) return;
    if (this.#ws) {
      this.#ws.send(raw);
      return;
    }
    const message = JSON.parse(raw);
    this.#queue = this.#queue.then(async () => {
      if (this.readyState !== WebSocket.OPEN) return;
      if (message.type === 'create' || message.type === 'join') {
        // Don't abort create/join in flight. A response arriving after cancel can
        // still be used to release the room promptly.
        const room = await this.#request(message, true);
        if (this.readyState !== WebSocket.OPEN) {
          if (room.secret) void this.#request({ type: 'close', token: room.token, secret: room.secret }, true).catch(() => {});
          return;
        }
        if (room.code) return this.#end(room.code);
        this.#credentials = { token: room.token, secret: room.secret };
        const { secret, ...event } = room;
        this.#receive(event);
        void this.#poll();
      } else {
        const reply = await this.#request({ ...this.#credentials, type: 'send', message });
        if (reply.code) this.#end(reply.code);
      }
    }).catch(() => {
      if (this.readyState === WebSocket.OPEN) this.onerror?.();
    });
  }

  setConnected() {
    this.#pollDelay = 3000;
  }

  close() {
    if (this.readyState >= WebSocket.CLOSING) return;
    this.readyState = WebSocket.CLOSING;
    this.#abort.abort();
    clearTimeout(this.#pollTimer);
    if (this.#ws) this.#ws.close();
    if (this.#credentials) {
      void this.#request({ ...this.#credentials, type: 'close' }, true).catch(() => {});
    }
  }

  #end(code) {
    if (this.readyState === WebSocket.CLOSED) return;
    const intentional = this.readyState === WebSocket.CLOSING;
    this.close();
    this.readyState = WebSocket.CLOSED;
    if (!intentional) this.onclose?.({ code });
  }

  #receive(message) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  async #poll() {
    if (this.readyState !== WebSocket.OPEN) return;
    try {
      const reply = await this.#request({ ...this.#credentials, type: 'poll', after: this.#cursor });
      if (this.readyState !== WebSocket.OPEN) return;
      if (reply.code) return this.#end(reply.code);
      this.#pollErrors = 0;
      for (const entry of reply.messages) {
        this.#cursor = entry.id;
        this.#receive(entry.message);
      }
    } catch {
      if (this.readyState !== WebSocket.OPEN) return;
      if (++this.#pollErrors >= 3) return this.#end(1006);
    }
    if (this.readyState === WebSocket.OPEN) {
      this.#pollTimer = setTimeout(() => { void this.#poll(); }, this.#pollDelay);
    }
  }

  async #request(body, keepalive = false) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, 6000);
    if (!keepalive) {
      if (this.#abort.signal.aborted) abort();
      else this.#abort.signal.addEventListener('abort', abort, { once: true });
    }
    try {
      const response = await fetch(this.#url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
        keepalive,
      });
      if (!response.ok) throw new Error(`Error de emparejamiento (HTTP ${response.status})`);
      return await response.json();
    } finally {
      clearTimeout(timer);
      this.#abort.signal.removeEventListener('abort', abort);
    }
  }
}
