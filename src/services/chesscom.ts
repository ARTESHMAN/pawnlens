import type { ChessComGameItem } from '../types/chess';

const DIRECT_BASE = 'https://api.chess.com';
const PROXY_BASE = '/api/chesscom';

export class ChessComImportError extends Error {
  constructor(message: string, readonly isBlockedOrCors = false) {
    super(message);
    this.name = 'ChessComImportError';
  }
}

/**
 * Fetches JSON from Chess.com PubAPI without setting forbidden browser headers
 * like `User-Agent`. In Vite dev mode, tries `/api/chesscom` proxy first (which attaches
 * a compliant User-Agent header server-side), then gracefully falls back to the direct URL.
 */
async function fetchPubApiJson<T>(path: string): Promise<T> {
  const candidates = import.meta.env.DEV
    ? [`${PROXY_BASE}${path}`, `${DIRECT_BASE}${path}`]
    : [`${DIRECT_BASE}${path}`];

  let lastStatus = 0;
  let lastError: unknown = null;

  for (const url of candidates) {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
      });

      if (response.status === 404) {
        throw new ChessComImportError('Chess.com user or archive not found (404).');
      }
      if (response.status === 429) {
        throw new ChessComImportError(
          'Rate limited by Chess.com (429). Please wait a moment or paste PGN manually.',
          true,
        );
      }
      if (!response.ok) {
        lastStatus = response.status;
        continue;
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('json')) {
        continue;
      }
      return (await response.json()) as T;
    } catch (err) {
      if (err instanceof ChessComImportError) throw err;
      lastError = err;
    }
  }

  if (lastStatus >= 400) {
    throw new ChessComImportError(
      `Chess.com API returned HTTP ${lastStatus}. You can paste the game PGN manually instead.`,
      true,
    );
  }
  const detail = lastError instanceof Error ? lastError.message : 'network/CORS error';
  throw new ChessComImportError(
    `Could not reach Chess.com API (${detail}). Paste the game PGN manually or upload a .pgn file.`,
    true,
  );
}

export interface MonthlyArchiveOption {
  year: string;
  month: string;
  label: string;
  url: string;
  path: string;
}

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const archiveCache = new Map<string, MonthlyArchiveOption[]>();
const monthlyGamesCache = new Map<string, ChessComGameItem[]>();

/**
 * Fetches the list of available monthly game archives for a Chess.com username,
 * sorted newest-first. Cached in memory so switching UI tabs never re-fetches.
 */
export async function fetchPlayerArchives(
  username: string,
  forceRefresh = false,
): Promise<MonthlyArchiveOption[]> {
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser || !/^[a-z0-9_-]{2,32}$/i.test(cleanUser)) {
    throw new ChessComImportError('Please enter a valid Chess.com username.');
  }

  if (!forceRefresh) {
    const cached = archiveCache.get(cleanUser);
    if (cached) return cached;
  }

  const data = await fetchPubApiJson<{ archives?: string[] }>(
    `/pub/player/${encodeURIComponent(cleanUser)}/games/archives`,
  );

  const archives = data.archives ?? [];
  const parsed: MonthlyArchiveOption[] = [];

  for (const url of archives) {
    const match = url.match(/\/pub\/player\/[^/]+\/games\/(\d{4})\/(\d{2})$/i);
    if (!match) continue;
    const [, year, month] = match;
    const mIdx = Math.max(0, Math.min(11, Number.parseInt(month, 10) - 1));
    parsed.push({
      year,
      month,
      label: `${MONTH_NAMES[mIdx]} ${year}`,
      url,
      path: `/pub/player/${encodeURIComponent(cleanUser)}/games/${year}/${month}`,
    });
  }

  const sorted = parsed.reverse();
  archiveCache.set(cleanUser, sorted);
  return sorted;
}

/**
 * Fetches games for a given monthly archive, newest-first. Cached in memory.
 */
export async function fetchMonthlyGames(
  archive: MonthlyArchiveOption,
  forceRefresh = false,
): Promise<ChessComGameItem[]> {
  if (!forceRefresh) {
    const cached = monthlyGamesCache.get(archive.path);
    if (cached) return cached;
  }
  const data = await fetchPubApiJson<{ games?: ChessComGameItem[] }>(archive.path);
  const games = (data.games ?? []).filter((g) => Boolean(g.pgn) && (!g.rules || g.rules === 'chess'));
  const sorted = games.sort((a, b) => (b.end_time || 0) - (a.end_time || 0));
  monthlyGamesCache.set(archive.path, sorted);
  return sorted;
}

export function clearChessComCache(): void {
  archiveCache.clear();
  monthlyGamesCache.clear();
}

export function formatTimeControl(tc?: string): string {
  if (!tc) return '';
  if (tc.includes('/')) {
    const days = Number.parseInt(tc.split('/')[1], 10);
    return Number.isFinite(days) ? `${Math.round(days / 86400)}d` : tc;
  }
  const [baseStr, incStr] = tc.split('+');
  const baseSec = Number.parseInt(baseStr, 10);
  if (!Number.isFinite(baseSec)) return tc;
  const mins = Math.floor(baseSec / 60);
  const secs = baseSec % 60;
  const baseLabel = mins > 0 ? (secs > 0 ? `${mins}:${secs.toString().padStart(2, '0')}` : `${mins}`) : `${secs}s`;
  return incStr ? `${baseLabel}+${incStr}` : baseLabel;
}
