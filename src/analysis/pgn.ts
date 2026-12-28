import { Chess } from 'chess.js';
import type { GameMetadata, GameMove, LoadedGame } from '../types/chess';
import { DEFAULT_START_FEN } from './ecoBook';

function hashString(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function parseClockFromComment(comment?: string): string | undefined {
  if (!comment) return undefined;
  const match = comment.match(/\[%clk\s+([\d:.]+)\]/);
  return match ? match[1] : undefined;
}

function parseOptionalInt(value?: string): number | undefined {
  if (!value) return undefined;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Cleans common PGN quirks (BOM, stray CRLFs, Chess.com double comments) before parsing.
 */
function normalizePgn(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .trim();
}

/**
 * Parses a PGN string into a `LoadedGame` with per-ply FENs, UCI moves,
 * legal move counts, clock annotations, and metadata.
 */
export function parsePgnToGame(rawPgn: string, extraMeta?: Partial<GameMetadata>): LoadedGame {
  const pgn = normalizePgn(rawPgn);
  if (!pgn) {
    throw new Error('PGN text is empty.');
  }

  const parser = new Chess();
  parser.loadPgn(pgn);

  const headers = parser.getHeaders();
  const initialFen = headers.FEN?.trim() || DEFAULT_START_FEN;

  const metadata: GameMetadata = {
    white: extraMeta?.white || headers.White || 'White',
    black: extraMeta?.black || headers.Black || 'Black',
    whiteElo: extraMeta?.whiteElo ?? parseOptionalInt(headers.WhiteElo),
    blackElo: extraMeta?.blackElo ?? parseOptionalInt(headers.BlackElo),
    result: extraMeta?.result || headers.Result || '*',
    date: extraMeta?.date || headers.Date,
    event: extraMeta?.event || headers.Event,
    site: extraMeta?.site || headers.Site,
    timeControl: extraMeta?.timeControl || headers.TimeControl,
    eco: extraMeta?.eco || headers.ECO,
    opening: extraMeta?.opening || headers.Opening || headers.ECOUrl?.split('/').pop()?.replace(/-/g, ' '),
    url: extraMeta?.url || headers.Link || (headers.Site?.startsWith('http') ? headers.Site : undefined),
    startingFen: headers.FEN?.trim(),
  };

  // Extract comments keyed by FEN produced after each move
  const commentsByFen = new Map<string, string>();
  for (const entry of parser.getComments()) {
    commentsByFen.set(entry.fen, entry.comment);
  }

  const verboseMoves = parser.history({ verbose: true });
  const replay = new Chess(initialFen);
  const moves: GameMove[] = [];

  for (let i = 0; i < verboseMoves.length; i++) {
    const vm = verboseMoves[i];
    const fenBefore = replay.fen();
    const legalMoveCount = replay.moves().length;
    const moveNumber = Math.floor(i / 2) + (replay.turn() === 'w' ? 1 : 0);
    const fullMoveNum = Number.parseInt(fenBefore.split(/\s+/)[5] || '1', 10) || moveNumber || 1;

    const applied = replay.move(vm.san);
    if (!applied) {
      throw new Error(`Failed to replay move "${vm.san}" at ply ${i + 1}.`);
    }
    const fenAfter = replay.fen();
    const comment = commentsByFen.get(fenAfter);
    const clock = parseClockFromComment(comment);

    moves.push({
      ply: i + 1,
      moveNumber: fullMoveNum,
      color: applied.color,
      san: applied.san,
      uci: `${applied.from}${applied.to}${applied.promotion ?? ''}`,
      from: applied.from,
      to: applied.to,
      promotion: applied.promotion,
      captured: applied.captured,
      fenBefore,
      fenAfter,
      clock,
      comment: comment?.replace(/\[%[^\]]*\]/g, '').trim() || undefined,
      legalMoveCount,
    });
  }

  return {
    id: `game_${hashString(`${initialFen}|${moves.map((m) => m.uci).join(',')}`)}`,
    pgn,
    initialFen,
    metadata,
    moves,
  };
}

/**
 * Creates a `LoadedGame` starting from an arbitrary FEN position (no moves yet).
 */
export function parseFenToGame(rawFen: string): LoadedGame {
  const fen = rawFen.trim();
  const chess = new Chess(fen); // throws if invalid FEN
  const canonicalFen = chess.fen();
  return {
    id: `fen_${hashString(canonicalFen)}`,
    pgn: `[SetUp "1"]\n[FEN "${canonicalFen}"]\n\n*`,
    initialFen: canonicalFen,
    metadata: {
      white: 'White',
      black: 'Black',
      result: '*',
      event: 'FEN Position Analysis',
      startingFen: canonicalFen,
    },
    moves: [],
  };
}

/**
 * Converts a sequence of UCI moves from a given FEN into SAN moves for display.
 */
export function uciPvToSan(fen: string, uciMoves: string[], maxMoves = 8): string[] {
  const board = new Chess(fen);
  const sans: string[] = [];
  for (let i = 0; i < Math.min(uciMoves.length, maxMoves); i++) {
    const uci = uciMoves[i];
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const m = board.move({ from, to, promotion });
      if (!m) break;
      sans.push(m.san);
    } catch {
      break;
    }
  }
  return sans;
}

/**
 * Converts a single UCI move from `fen` to SAN string, returning null if illegal.
 */
export function uciToSan(fen: string, uci: string | null | undefined): string | null {
  if (!uci || uci.length < 4) return null;
  const res = uciPvToSan(fen, [uci], 1);
  return res.length > 0 ? res[0] : null;
}

/**
 * Builds a clean multi-game splitter if someone pastes or uploads a `.pgn` file with multiple games.
 */
export function splitMultiPgn(text: string): string[] {
  const normalized = normalizePgn(text);
  if (!normalized) return [];
  const parts = normalized
    .split(/\n{2,}(?=\[Event\s)/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [normalized];
}

/**
 * Replays a slice of UCI moves starting from `fen` and returns the resulting FEN
 * and the last move's `{ from, to, san }`, or `null` if invalid.
 * Shared across Stockfish PV previews and ACI v3 policy previews.
 */
export function simulateUciLine(
  fen: string,
  uciMoves: string[],
  endIndex = uciMoves.length - 1,
): { fen: string; from: string; to: string; san: string } | null {
  if (uciMoves.length === 0 || endIndex < 0) return null;
  const sim = new Chess(fen);
  let last: { from: string; to: string; san: string } | null = null;
  const limit = Math.min(endIndex, uciMoves.length - 1);
  for (let i = 0; i <= limit; i++) {
    const uci = uciMoves[i];
    if (!uci || uci.length < 4) break;
    try {
      const mv = sim.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      if (!mv) break;
      last = { from: mv.from, to: mv.to, san: mv.san };
    } catch {
      break;
    }
  }
  return last ? { fen: sim.fen(), ...last } : null;
}
