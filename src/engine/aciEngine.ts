import { Chess } from 'chess.js';
import type { AciAnalysisResult, AciMoveSuggestion } from '../types/chess';

export const ACI_MODEL_URL = '/models/aci_v3_multitask_int8.onnx';
export const ACI_TENSOR_CHANNELS = 18;
export const ACI_TENSOR_SIZE = ACI_TENSOR_CHANNELS * 8 * 8; // 1152

const PIECE_CHANNEL_MAP: Record<string, number> = {
  P: 0,
  N: 1,
  B: 2,
  R: 3,
  Q: 4,
  K: 5,
  p: 6,
  n: 7,
  b: 8,
  r: 9,
  q: 10,
  k: 11,
};

/**
 * Converts algebraic square notation to 0..63 index where a1=0, h1=7, a8=56, h8=63.
 */
export function squareToIndex(square: string): number {
  const file = square.charCodeAt(0) - 97; // 'a' = 0 .. 'h' = 7
  const rank = square.charCodeAt(1) - 49; // '1' = 0 .. '8' = 7
  if (file < 0 || file > 7 || rank < 0 || rank > 7) {
    throw new Error(`Invalid algebraic square: "${square}"`);
  }
  return rank * 8 + file;
}

function fillPlane(tensor: Float32Array, channel: number, value: number): void {
  const offset = channel * 64;
  tensor.fill(value, offset, offset + 64);
}

/**
 * Encodes a FEN string into the 18x8x8 float32 board tensor expected by ACI v3:
 * - Channels 0–5: White pieces (P, N, B, R, Q, K)
 * - Channels 6–11: Black pieces (p, n, b, r, q, k)
 * - Row mapping: row = 7 - rank (rank 8 is row 0), col = file (a=0..h=7)
 * - Channel 12: all 1.0 if White to move, else 0.0
 * - Channel 13: White kingside castling (K)
 * - Channel 14: White queenside castling (Q)
 * - Channel 15: Black kingside castling (k)
 * - Channel 16: Black queenside castling (q)
 * - Channel 17: 1.0 at en passant target square (row, col) if present
 */
export function encodeFenToBoardTensor(fen: string): Float32Array {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) {
    throw new Error(`Invalid FEN string: "${fen}"`);
  }
  const [placement, sideToMove, castling, epSquare] = parts;
  const tensor = new Float32Array(ACI_TENSOR_SIZE);

  const ranks = placement.split('/');
  if (ranks.length !== 8) {
    throw new Error(`Invalid FEN board placement: "${placement}"`);
  }

  for (let fenRow = 0; fenRow < 8; fenRow++) {
    // fenRow 0 is rank 8 (row = 7 - 7 = 0), fenRow 7 is rank 1 (row = 7 - 0 = 7)
    const rankStr = ranks[fenRow];
    let col = 0;
    for (let i = 0; i < rankStr.length; i++) {
      const ch = rankStr[i];
      if (ch >= '1' && ch <= '8') {
        col += Number.parseInt(ch, 10);
      } else {
        const channel = PIECE_CHANNEL_MAP[ch];
        if (channel === undefined || col > 7) {
          throw new Error(`Invalid FEN piece "${ch}" at row ${fenRow}, col ${col}`);
        }
        tensor[channel * 64 + fenRow * 8 + col] = 1.0;
        col++;
      }
    }
    if (col !== 8) {
      throw new Error(`Invalid FEN rank width in "${rankStr}"`);
    }
  }

  // Channel 12: side to move (1.0 if White)
  if (sideToMove === 'w') {
    fillPlane(tensor, 12, 1.0);
  }

  // Channels 13–16: castling rights
  if (castling.includes('K')) fillPlane(tensor, 13, 1.0);
  if (castling.includes('Q')) fillPlane(tensor, 14, 1.0);
  if (castling.includes('k')) fillPlane(tensor, 15, 1.0);
  if (castling.includes('q')) fillPlane(tensor, 16, 1.0);

  // Channel 17: en passant target square
  if (epSquare && epSquare !== '-' && /^[a-h][1-8]$/.test(epSquare)) {
    const col = epSquare.charCodeAt(0) - 97;
    const rankIdx = epSquare.charCodeAt(1) - 49;
    const row = 7 - rankIdx;
    tensor[17 * 64 + row * 8 + col] = 1.0;
  }

  return tensor;
}

/**
 * Masks raw 4096-element `policy_logits` (indexed by `from * 64 + to`, a1=0..h8=63)
 * to legal moves for `fen`, deduplicates multi-promotion pairs (preferring queen
 * promotion so promotion mass isn't artificially inflated 4x), applies numerically
 * stable softmax, and returns the top K moves sorted descending by probability.
 */
export function maskPolicyLogits(
  fen: string,
  policyLogits: ArrayLike<number>,
  topK = 5,
): AciMoveSuggestion[] {
  if (policyLogits.length < 4096) {
    throw new Error(`Expected 4096 policy logits, received ${policyLogits.length}`);
  }
  const chess = new Chess(fen);
  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) return [];

  // Deduplicate by (from * 64 + to); prefer queen promotion when several share the pair
  const byPair = new Map<number, { uci: string; san: string; logit: number; promotion?: string }>();
  for (const m of legalMoves) {
    const pairIdx = squareToIndex(m.from) * 64 + squareToIndex(m.to);
    const uci = `${m.from}${m.to}${m.promotion ?? ''}`;
    const existing = byPair.get(pairIdx);
    if (!existing || (m.promotion === 'q' && existing.promotion !== 'q')) {
      byPair.set(pairIdx, {
        uci,
        san: m.san,
        logit: Number(policyLogits[pairIdx]),
        promotion: m.promotion,
      });
    }
  }

  const candidates = Array.from(byPair.values());
  let maxLogit = -Infinity;
  for (const c of candidates) {
    if (c.logit > maxLogit) maxLogit = c.logit;
  }

  let expSum = 0;
  const exps = candidates.map((c) => {
    const v = Math.exp(c.logit - maxLogit);
    expSum += v;
    return v;
  });

  const safeSum = expSum > 0 && Number.isFinite(expSum) ? expSum : candidates.length;

  return candidates
    .map((c, idx) => ({
      uci: c.uci,
      san: c.san,
      prob: expSum > 0 && Number.isFinite(expSum) ? exps[idx] / safeSum : 1 / safeSum,
    }))
    .sort((a, b) => b.prob - a.prob)
    .slice(0, Math.max(1, topK));
}

// ---------- Dedicated Web Worker ONNX Runtime bridge ----------

interface WorkerSuccess {
  id: number;
  ok: true;
  rawValue: number;
  policyLogits: Float32Array;
}

interface WorkerFailure {
  id: number;
  ok: false;
  error: string;
}

type WorkerReply = WorkerSuccess | WorkerFailure;

interface PendingJob {
  resolve: (value: { rawValue: number; policyLogits: Float32Array }) => void;
  reject: (err: unknown) => void;
}

let workerInstance: Worker | null = null;
let nextRequestId = 1;
const pendingJobs = new Map<number, PendingJob>();
const resultCache = new Map<string, { rawValue: number; policyLogits: Float32Array }>();

function getAciWorker(): Worker {
  if (typeof Worker === 'undefined') {
    throw new Error('Web Workers are not available in this environment.');
  }
  if (!workerInstance) {
    const worker = new Worker(new URL('./aciWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const msg = event.data;
      const pending = pendingJobs.get(msg.id);
      if (!pending) return;
      pendingJobs.delete(msg.id);
      if (msg.ok) {
        pending.resolve({ rawValue: msg.rawValue, policyLogits: msg.policyLogits });
      } else {
        pending.reject(new Error(msg.error));
      }
    };
    worker.onerror = (event) => {
      const err = new Error(`ACI v3 worker error: ${event.message || 'failed to load'}`);
      for (const job of pendingJobs.values()) {
        job.reject(err);
      }
      pendingJobs.clear();
      workerInstance?.terminate();
      workerInstance = null;
    };
    workerInstance = worker;
  }
  return workerInstance;
}

export interface AciAnalyzeOptions {
  signal?: AbortSignal;
}

/**
 * Runs the ACI v3 INT8 multi-task chess ResNet on `fen` inside a dedicated Web Worker
 * (never blocking the main UI thread) and returns:
 * - `evalCp`: approximate centipawns from White's perspective (`value * 1000`)
 * - `rawValue`: raw tanh value output in `[-1, 1]`
 * - `topMoves`: top K legal moves with masked softmax probabilities
 */
export async function analyzeWithACI(
  fen: string,
  topK = 5,
  options?: AciAnalyzeOptions,
): Promise<AciAnalysisResult> {
  if (options?.signal?.aborted) {
    throw new DOMException('ACI analysis aborted', 'AbortError');
  }

  const cacheKey = fen.trim().split(/\s+/).slice(0, 4).join(' ');
  const cached = resultCache.get(cacheKey);
  if (cached) {
    return {
      evalCp: Math.round(cached.rawValue * 1000),
      rawValue: cached.rawValue,
      topMoves: maskPolicyLogits(fen, cached.policyLogits, topK),
    };
  }

  const worker = getAciWorker();
  const boardData = encodeFenToBoardTensor(fen);
  const id = nextRequestId++;

  const raw = await new Promise<{ rawValue: number; policyLogits: Float32Array }>(
    (resolve, reject) => {
      const onAbort = () => {
        if (pendingJobs.delete(id)) {
          reject(new DOMException('ACI analysis aborted', 'AbortError'));
        }
      };
      options?.signal?.addEventListener('abort', onAbort, { once: true });

      pendingJobs.set(id, {
        resolve: (val) => {
          options?.signal?.removeEventListener('abort', onAbort);
          resolve(val);
        },
        reject: (err) => {
          options?.signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
      });

      worker.postMessage({ id, boardData }, [boardData.buffer]);
    },
  );

  // Keep cache bounded so long sessions don't grow unbounded
  if (resultCache.size > 300) {
    const oldest = resultCache.keys().next().value;
    if (oldest) resultCache.delete(oldest);
  }
  resultCache.set(cacheKey, raw);

  return {
    evalCp: Math.round(raw.rawValue * 1000),
    rawValue: raw.rawValue,
    topMoves: maskPolicyLogits(fen, raw.policyLogits, topK),
  };
}

/**
 * Formats ACI approximate centipawns from White's perspective (e.g. "+1.40", "-0.35").
 */
export function formatAciEval(evalCp: number): string {
  const pawns = evalCp / 100;
  if (Math.abs(pawns) < 0.005) return '0.00';
  return pawns > 0 ? `+${pawns.toFixed(2)}` : pawns.toFixed(2);
}

/**
 * Disposes the background ACI Web Worker and clears pending requests.
 */
export function disposeAciWorker(): void {
  for (const job of pendingJobs.values()) {
    job.reject(new DOMException('ACI worker disposed', 'AbortError'));
  }
  pendingJobs.clear();
  workerInstance?.terminate();
  workerInstance = null;
}
