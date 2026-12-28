import type { Side } from '../types/chess';

export type OnlineMessage =
  | {
      type: 'join';
      roomId: string;
      playerName: string;
      preferredColor?: Side;
      timeControl?: string;
    }
  | { type: 'joined'; roomId: string; assignedColor: Side; opponentName?: string }
  | { type: 'move'; roomId: string; uci: string; san: string; fen: string; by: Side; ts: number }
  | { type: 'resign'; roomId: string; by: Side }
  | { type: 'offer_draw'; roomId: string; by: Side }
  | { type: 'accept_draw'; roomId: string; by: Side }
  | { type: 'rematch_request'; roomId: string; by: Side }
  | { type: 'rematch_accept'; roomId: string; by: Side }
  | { type: 'chat'; roomId: string; by: string; text: string; ts: number }
  | { type: 'error'; message: string };

export interface OnlineTransport {
  connect(): Promise<void>;
  send(msg: OnlineMessage): void;
  onMessage(handler: (msg: OnlineMessage) => void): () => void;
  close(): void;
  readonly kind: 'websocket' | 'local-tab';
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function buildInviteUrl(roomId: string): string {
  if (typeof window === 'undefined') return `?room=${roomId}`;
  const url = new URL(window.location.href);
  url.searchParams.set('room', roomId);
  return url.toString();
}
