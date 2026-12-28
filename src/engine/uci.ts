import type { EvalScore, PvLine, Side } from '../types/chess';

export interface ParsedUciInfo {
  depth: number;
  seldepth?: number;
  multipv: number;
  score: EvalScore; // Normalized to WHITE's perspective
  pv: string[];
  nodes?: number;
  nps?: number;
  isLowerbound?: boolean;
  isUpperbound?: boolean;
}

/**
 * Parses a single UCI `info ...` line emitted by Stockfish.
 * Engine scores in UCI are ALWAYS from the perspective of `sideToMove`;
 * this function converts them into WHITE's perspective.
 */
export function parseUciInfoLine(line: string, sideToMove: Side): ParsedUciInfo | null {
  if (!line.startsWith('info ')) return null;
  if (!line.includes(' score ')) return null;

  const tokens = line.trim().split(/\s+/);
  let depth: number | null = null;
  let seldepth: number | undefined;
  let multipv = 1;
  let nodes: number | undefined;
  let nps: number | undefined;
  let score: EvalScore | null = null;
  let pv: string[] = [];
  let isLowerbound = false;
  let isUpperbound = false;

  const sign = sideToMove === 'w' ? 1 : -1;

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'depth' && i + 1 < tokens.length) {
      depth = Number.parseInt(tokens[++i], 10);
    } else if (t === 'seldepth' && i + 1 < tokens.length) {
      seldepth = Number.parseInt(tokens[++i], 10);
    } else if (t === 'multipv' && i + 1 < tokens.length) {
      multipv = Math.max(1, Number.parseInt(tokens[++i], 10) || 1);
    } else if (t === 'nodes' && i + 1 < tokens.length) {
      nodes = Number.parseInt(tokens[++i], 10);
    } else if (t === 'nps' && i + 1 < tokens.length) {
      nps = Number.parseInt(tokens[++i], 10);
    } else if (t === 'score' && i + 2 < tokens.length) {
      const kind = tokens[++i];
      const raw = Number.parseInt(tokens[++i], 10);
      if (Number.isNaN(raw)) return null;
      if (tokens[i + 1] === 'lowerbound') {
        isLowerbound = true;
        i++;
      } else if (tokens[i + 1] === 'upperbound') {
        isUpperbound = true;
        i++;
      }
      if (kind === 'cp') {
        score = { type: 'cp', value: raw * sign };
      } else if (kind === 'mate') {
        if (raw === 0) {
          // Side to move is checkmated -> opposite side won
          score = { type: 'mate', value: sideToMove === 'w' ? -1 : 1 };
        } else {
          score = { type: 'mate', value: raw * sign };
        }
      }
    } else if (t === 'pv') {
      pv = tokens.slice(i + 1).filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(m));
      break;
    }
  }

  if (depth === null || Number.isNaN(depth) || !score) return null;

  return {
    depth,
    seldepth,
    multipv,
    score,
    pv,
    nodes,
    nps,
    isLowerbound,
    isUpperbound,
  };
}

/**
 * Maintains the latest best MultiPV lines for a single position evaluation.
 */
export class MultiPvCollector {
  private readonly byMultipv = new Map<number, PvLine>();
  private maxDepth = 0;

  update(info: ParsedUciInfo): void {
    // Skip bound-only aspiration lines when a real exact score at equal/greater depth exists
    const existing = this.byMultipv.get(info.multipv);
    if (
      (info.isLowerbound || info.isUpperbound) &&
      existing &&
      existing.depth >= info.depth
    ) {
      return;
    }
    if (!existing || info.depth >= existing.depth) {
      this.byMultipv.set(info.multipv, {
        multipv: info.multipv,
        depth: info.depth,
        score: info.score,
        pv: info.pv,
        nodes: info.nodes,
        nps: info.nps,
      });
      if (info.depth > this.maxDepth) {
        this.maxDepth = info.depth;
      }
    }
  }

  getLines(): PvLine[] {
    return Array.from(this.byMultipv.values()).sort((a, b) => a.multipv - b.multipv);
  }

  getDepth(): number {
    return this.maxDepth;
  }

  clear(): void {
    this.byMultipv.clear();
    this.maxDepth = 0;
  }
}

/**
 * Extracts the side-to-move ('w' | 'b') from a FEN string.
 */
export function fenSideToMove(fen: string): Side {
  const parts = fen.trim().split(/\s+/);
  return parts[1] === 'b' ? 'b' : 'w';
}

/**
 * Normalizes a FEN for cache keying (board + side + castling + en passant).
 */
export function normalizeFenKey(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  return parts.slice(0, 4).join(' ');
}
