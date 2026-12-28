export type TablebaseCategory =
  | 'win'
  | 'maybe-win'
  | 'cursed-win'
  | 'draw'
  | 'blessed-loss'
  | 'maybe-loss'
  | 'loss'
  | 'unknown';

export interface TablebaseMoveEntry {
  uci: string;
  san: string;
  category: TablebaseCategory;
  dtz: number | null;
  dtm: number | null;
  zeroing: boolean;
}

export interface TablebaseResult {
  fen: string;
  pieceCount: number;
  category: TablebaseCategory;
  dtz: number | null;
  dtm: number | null;
  checkmate: boolean;
  stalemate: boolean;
  moves: TablebaseMoveEntry[];
}

const LICHESS_TB_URL = 'https://tablebase.lichess.ovh/standard';
const tbCache = new Map<string, TablebaseResult>();

/**
 * Counts total pieces (including kings) from a FEN placement string.
 */
export function countPiecesInFen(fen: string): number {
  const placement = fen.trim().split(/\s+/)[0] ?? '';
  let count = 0;
  for (let i = 0; i < placement.length; i++) {
    const ch = placement[i];
    if (/[pnbrqkPNBRQK]/.test(ch)) count++;
  }
  return count;
}

/**
 * Parses a raw Lichess Syzygy REST response into a strongly typed `TablebaseResult`.
 */
export function parseTablebaseResponse(
  fen: string,
  raw: Record<string, unknown>,
): TablebaseResult {
  const movesRaw = Array.isArray(raw.moves) ? (raw.moves as Array<Record<string, unknown>>) : [];
  const moves: TablebaseMoveEntry[] = movesRaw.slice(0, 8).map((m) => ({
    uci: String(m.uci ?? ''),
    san: String(m.san ?? m.uci ?? ''),
    category: (String(m.category ?? 'unknown') as TablebaseCategory),
    dtz: typeof m.dtz === 'number' ? m.dtz : null,
    dtm: typeof m.dtm === 'number' ? m.dtm : null,
    zeroing: Boolean(m.zeroing),
  }));

  return {
    fen,
    pieceCount: countPiecesInFen(fen),
    category: (String(raw.category ?? 'unknown') as TablebaseCategory),
    dtz: typeof raw.dtz === 'number' ? raw.dtz : null,
    dtm: typeof raw.dtm === 'number' ? raw.dtm : null,
    checkmate: Boolean(raw.checkmate),
    stalemate: Boolean(raw.stalemate),
    moves,
  };
}

/**
 * Queries the public Lichess Syzygy 7-man endgame tablebase when `fen` has `<= 7` pieces.
 * Returns `null` when >7 pieces, offline, timed out, or unavailable — never throws.
 */
export async function queryEndgameTablebase(
  fen: string,
  signal?: AbortSignal,
): Promise<TablebaseResult | null> {
  const pieceCount = countPiecesInFen(fen);
  if (pieceCount === 0 || pieceCount > 7) return null;

  const cacheKey = fen.trim().split(/\s+/).slice(0, 4).join(' ');
  const cached = tbCache.get(cacheKey);
  if (cached) return cached;

  const timeoutController = new AbortController();
  const timer = globalThis.setTimeout(() => timeoutController.abort(), 5000);
  const onParentAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const url = `${LICHESS_TB_URL}?fen=${encodeURIComponent(fen)}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: timeoutController.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, unknown>;
    const parsed = parseTablebaseResponse(fen, json);
    if (tbCache.size > 200) {
      const oldest = tbCache.keys().next().value;
      if (oldest) tbCache.delete(oldest);
    }
    tbCache.set(cacheKey, parsed);
    return parsed;
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

export function formatTablebaseCategory(category: TablebaseCategory): string {
  switch (category) {
    case 'win':
    case 'maybe-win':
      return 'Theoretical Win';
    case 'cursed-win':
      return 'Cursed Win (50-move draw)';
    case 'draw':
      return 'Theoretical Draw';
    case 'blessed-loss':
      return 'Blessed Loss (50-move draw)';
    case 'loss':
    case 'maybe-loss':
      return 'Theoretical Loss';
    default:
      return 'Unknown';
  }
}
