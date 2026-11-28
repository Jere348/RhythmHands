interface SignalSocket {
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((event: { data: string }) => void) | null;
  onerror: (() => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  send(data: string): void;
  setConnected(): void;
  close(): void;
}

export function openSignal(origin: string | URL): SignalSocket;
