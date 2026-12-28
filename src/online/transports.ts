import type { OnlineMessage, OnlineTransport } from './protocol';

/**
 * WebSocket transport connecting to any PawnLens-compatible relay server
 * (configured via `VITE_WS_URL` or user settings — no forced backend dependency).
 */
export class WebSocketTransport implements OnlineTransport {
  readonly kind = 'websocket' as const;
  private socket: WebSocket | null = null;
  private listeners = new Set<(msg: OnlineMessage) => void>();

  constructor(private readonly wsUrl: string) {}

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        const ws = new WebSocket(this.wsUrl);
        this.socket = ws;
        ws.onopen = () => resolve();
        ws.onerror = () => reject(new Error(`Could not connect to WebSocket relay at ${this.wsUrl}.`));
        ws.onmessage = (event) => {
          try {
            const parsed = JSON.parse(String(event.data)) as OnlineMessage;
            for (const fn of this.listeners) fn(parsed);
          } catch {
            // ignore malformed message
          }
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  send(msg: OnlineMessage): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(msg));
    }
  }

  onMessage(handler: (msg: OnlineMessage) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  close(): void {
    this.socket?.close();
    this.socket = null;
    this.listeners.clear();
  }
}

/**
 * Zero-backend BroadcastChannel transport enabling real-time two-tab private room play
 * locally on the same machine with zero server required.
 */
export class BroadcastChannelTransport implements OnlineTransport {
  readonly kind = 'local-tab' as const;
  private channel: BroadcastChannel | null = null;
  private listeners = new Set<(msg: OnlineMessage) => void>();

  constructor(private readonly roomId: string) {}

  async connect(): Promise<void> {
    if (typeof BroadcastChannel === 'undefined') {
      throw new Error('BroadcastChannel is not supported in this browser.');
    }
    this.channel = new BroadcastChannel(`pawnlens-room-${this.roomId}`);
    this.channel.onmessage = (event: MessageEvent<OnlineMessage>) => {
      for (const fn of this.listeners) fn(event.data);
    };
  }

  send(msg: OnlineMessage): void {
    this.channel?.postMessage(msg);
  }

  onMessage(handler: (msg: OnlineMessage) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  close(): void {
    this.channel?.close();
    this.channel = null;
    this.listeners.clear();
  }
}
