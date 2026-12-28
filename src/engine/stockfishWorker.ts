import { Chess } from 'chess.js';
import type { PositionEvaluation, PvLine } from '../types/chess';
import { MultiPvCollector, fenSideToMove, parseUciInfoLine } from './uci';

export interface EngineOptions {
  skillLevel?: number; // 0..20
  limitStrength?: boolean;
  elo?: number; // 1320..3190 in Stockfish
  hashMb?: number; // 16..128
}

export interface SearchConfig {
  depth?: number;
  movetimeMs?: number;
  multiPv?: number;
  onProgress?: (partial: PositionEvaluation) => void;
  signal?: AbortSignal;
}

export interface PositionEvaluator {
  evaluatePosition(
    fen: string,
    depth: number,
    multiPv?: number,
    onProgress?: (partial: PositionEvaluation) => void,
    signal?: AbortSignal,
  ): Promise<PositionEvaluation>;
  searchBestMove?(fen: string, config: SearchConfig): Promise<PositionEvaluation>;
  newGame?(): Promise<void>;
  setOptions?(options: EngineOptions): Promise<void>;
  stop(): void;
  dispose(): void;
}

/**
 * Checks if a position has zero legal moves (checkmate or stalemate) and returns
 * its exact terminal evaluation immediately without querying the engine.
 */
export function getTerminalEvaluation(fen: string): PositionEvaluation | null {
  try {
    const chess = new Chess(fen);
    if (chess.isCheckmate()) {
      const loser = chess.turn();
      const score = { type: 'mate' as const, value: loser === 'w' ? -1 : 1 };
      return {
        fen,
        depth: 0,
        isTerminal: true,
        lines: [{ multipv: 1, depth: 0, score, pv: [] }],
      };
    }
    if (chess.isStalemate() || chess.isInsufficientMaterial()) {
      return {
        fen,
        depth: 0,
        isTerminal: true,
        lines: [{ multipv: 1, depth: 0, score: { type: 'cp', value: 0 }, pv: [] }],
      };
    }
  } catch {
    // Let caller handle invalid FEN
  }
  return null;
}

interface ActiveSearch {
  fen: string;
  multiPv: number;
  collector: MultiPvCollector;
  onProgress?: (partial: PositionEvaluation) => void;
  resolve: (value: PositionEvaluation) => void;
  reject: (err: unknown) => void;
  aborted: boolean;
  lastProgressTime: number;
}

/**
 * Browser Web Worker wrapper for single-threaded Stockfish 19 lite WASM.
 * Works locally offline with zero COOP/COEP headers required.
 */
export class StockfishWorkerEngine implements PositionEvaluator {
  private worker: Worker | null = null;
  private initPromise: Promise<void> | null = null;
  private currentMultiPv = 3;
  private activeSearch: ActiveSearch | null = null;
  private disposed = false;
  private waitingForStopBestMove: Array<() => void> = [];

  private ensureWorker(): Promise<void> {
    if (this.disposed) {
      return Promise.reject(new Error('Engine has been disposed.'));
    }
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve, reject) => {
      try {
        const worker = new Worker('/stockfish/stockfish-19-lite-single.js');
        this.worker = worker;

        let uciOk = false;
        let settled = false;

        const initTimer = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            reject(new Error('Stockfish engine timed out while initializing.'));
          }
        }, 20000);

        worker.onerror = (event) => {
          if (!settled) {
            settled = true;
            window.clearTimeout(initTimer);
            reject(new Error(`Stockfish worker error: ${event.message || 'failed to load'}`));
          } else if (this.activeSearch) {
            const search = this.activeSearch;
            this.activeSearch = null;
            search.reject(new Error(`Stockfish worker error: ${event.message || 'runtime failure'}`));
          }
        };

        worker.onmessage = (event: MessageEvent) => {
          const raw = typeof event.data === 'string' ? event.data : String(event.data ?? '');
          const lines = raw.split(/\r?\n/);

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;

            if (!uciOk && trimmed === 'uciok') {
              uciOk = true;
              worker.postMessage(`setoption name MultiPV value ${this.currentMultiPv}`);
              worker.postMessage('isready');
              continue;
            }

            if (!settled && uciOk && trimmed === 'readyok') {
              settled = true;
              window.clearTimeout(initTimer);
              resolve();
              continue;
            }

            this.handleEngineLine(trimmed);
          }
        };

        worker.postMessage('uci');
      } catch (err) {
        this.initPromise = null;
        reject(err);
      }
    });

    return this.initPromise;
  }

  private handleEngineLine(line: string): void {
    const search = this.activeSearch;

    if (line.startsWith('info ') && search && !search.aborted) {
      const side = fenSideToMove(search.fen);
      const parsed = parseUciInfoLine(line, side);
      if (parsed) {
        search.collector.update(parsed);
        const now = performance.now();
        if (search.onProgress && now - search.lastProgressTime > 120) {
          search.lastProgressTime = now;
          search.onProgress({
            fen: search.fen,
            depth: search.collector.getDepth(),
            lines: search.collector.getLines(),
          });
        }
      }
      return;
    }

    if (line.startsWith('bestmove')) {
      // Flush any stop waiters
      if (this.waitingForStopBestMove.length > 0) {
        const waiters = this.waitingForStopBestMove.splice(0);
        for (const w of waiters) w();
      }

      if (search) {
        this.activeSearch = null;
        if (search.aborted) {
          search.reject(new DOMException('Analysis aborted', 'AbortError'));
          return;
        }
        const parts = line.split(/\s+/);
        const bestMove = parts[1];
        let lines: PvLine[] = search.collector.getLines();
        // Guarantee PV1 matches bestmove if engine returned a move but collector skipped depth 0
        if (lines.length === 0 && bestMove && bestMove !== '(none)') {
          lines = [{ multipv: 1, depth: 1, score: { type: 'cp', value: 0 }, pv: [bestMove] }];
        }
        search.resolve({
          fen: search.fen,
          depth: search.collector.getDepth(),
          lines,
        });
      }
    }
  }

  private async cancelActiveAndWait(): Promise<void> {
    if (!this.activeSearch || !this.worker) return;
    const prev = this.activeSearch;
    prev.aborted = true;
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 600);
      this.waitingForStopBestMove.push(() => {
        window.clearTimeout(timer);
        resolve();
      });
      this.worker?.postMessage('stop');
    });
    if (this.activeSearch === prev) {
      this.activeSearch = null;
      prev.reject(new DOMException('Analysis aborted', 'AbortError'));
    }
  }

  async newGame(): Promise<void> {
    await this.ensureWorker();
    if (!this.worker || this.disposed) return;
    if (this.activeSearch) {
      await this.cancelActiveAndWait();
    }
    this.worker.postMessage('ucinewgame');
    this.worker.postMessage('isready');
  }

  async setOptions(options: EngineOptions): Promise<void> {
    await this.ensureWorker();
    if (!this.worker || this.disposed) return;
    if (this.activeSearch) {
      await this.cancelActiveAndWait();
    }
    if (options.hashMb !== undefined) {
      const clampedHash = Math.max(16, Math.min(256, Math.round(options.hashMb)));
      this.worker.postMessage(`setoption name Hash value ${clampedHash}`);
    }
    if (options.limitStrength !== undefined) {
      this.worker.postMessage(
        `setoption name UCI_LimitStrength value ${options.limitStrength ? 'true' : 'false'}`,
      );
    }
    if (options.elo !== undefined) {
      const clampedElo = Math.max(1320, Math.min(3190, Math.round(options.elo)));
      this.worker.postMessage(`setoption name UCI_Elo value ${clampedElo}`);
    }
    if (options.skillLevel !== undefined) {
      const clampedSkill = Math.max(0, Math.min(20, Math.round(options.skillLevel)));
      this.worker.postMessage(`setoption name Skill Level value ${clampedSkill}`);
    }
    this.worker.postMessage('isready');
  }

  async searchBestMove(fen: string, config: SearchConfig): Promise<PositionEvaluation> {
    const { depth, movetimeMs, multiPv = 3, onProgress, signal } = config;
    if (signal?.aborted) {
      throw new DOMException('Analysis aborted', 'AbortError');
    }
    const terminal = getTerminalEvaluation(fen);
    if (terminal) {
      onProgress?.(terminal);
      return terminal;
    }

    await this.ensureWorker();
    if (!this.worker || this.disposed) {
      throw new Error('Stockfish worker unavailable.');
    }
    if (this.activeSearch) {
      await this.cancelActiveAndWait();
    }
    if (signal?.aborted) {
      throw new DOMException('Analysis aborted', 'AbortError');
    }

    let effectiveMultiPv = multiPv;
    try {
      const legalCount = new Chess(fen).moves().length;
      effectiveMultiPv = Math.max(1, Math.min(multiPv, legalCount));
    } catch {
      effectiveMultiPv = multiPv;
    }
    if (effectiveMultiPv !== this.currentMultiPv) {
      this.currentMultiPv = effectiveMultiPv;
      this.worker.postMessage(`setoption name MultiPV value ${effectiveMultiPv}`);
    }

    return new Promise<PositionEvaluation>((resolve, reject) => {
      const search: ActiveSearch = {
        fen,
        multiPv: effectiveMultiPv,
        collector: new MultiPvCollector(),
        onProgress,
        resolve,
        reject,
        aborted: false,
        lastProgressTime: 0,
      };
      this.activeSearch = search;

      const onAbort = () => {
        if (this.activeSearch === search) {
          search.aborted = true;
          this.worker?.postMessage('stop');
        }
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      const origResolve = search.resolve;
      const origReject = search.reject;
      search.resolve = (val) => {
        signal?.removeEventListener('abort', onAbort);
        origResolve(val);
      };
      search.reject = (err) => {
        signal?.removeEventListener('abort', onAbort);
        origReject(err);
      };

      this.worker!.postMessage(`position fen ${fen}`);
      if (movetimeMs !== undefined && movetimeMs > 0) {
        this.worker!.postMessage(`go movetime ${Math.round(movetimeMs)}`);
      } else {
        const targetDepth = Math.max(1, Math.min(24, Math.round(depth ?? 14)));
        this.worker!.postMessage(`go depth ${targetDepth}`);
      }
    });
  }

  async evaluatePosition(
    fen: string,
    depth: number,
    multiPv = 3,
    onProgress?: (partial: PositionEvaluation) => void,
    signal?: AbortSignal,
  ): Promise<PositionEvaluation> {
    return this.searchBestMove(fen, { depth, multiPv, onProgress, signal });
  }

  stop(): void {
    if (this.activeSearch && this.worker) {
      this.activeSearch.aborted = true;
      this.worker.postMessage('stop');
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.initPromise = null;
    this.activeSearch = null;
  }
}
