import type { ChessComGameItem } from '../types/chess';

const DIRECT_BASE = 'https://api.chess.com';
const PROXY_BASE = '/api/chesscom';
const REQUEST_TIMEOUT_MS = 12_000;

export class ChessComImportError extends Error {
  constructor(message: string, readonly isBlockedOrCors = false) {
    super(message);
    this.name = 'ChessComImportError';
  }
}

/**
 * Extracts and normalizes a Chess.com username from plain input, `@handle`,
 * or profile URLs such as `https://www.chess.com/member/hikaru`.
 */
export function normalizeChessComUsername(input: string): string {
  let clean = input.trim();
  if (!clean) return '';

  // Handle full or partial Chess.com profile URLs
  const urlMatch = clean.match(/chess\.com\/(?:member|players)\/([^/?#\s]+)/i);
  if (urlMatch?.[1]) {
    clean = urlMatch[1];
  }

  // Strip leading @ and trailing slashes
  clean = clean.replace(/^@+/, '').replace(/\/+$/, '').trim().toLowerCase();
  return clean;
}

function shouldTryLocalProxy(): boolean {
  if (import.meta.env.DEV) return true;
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  const proto = window.location.protocol;
  // Electron desktop serves dist/ over http://127.0.0.1:<port> with built-in /api/chesscom proxy
  return (proto === 'http:' || proto === 'https:') && (host === '127.0.0.1' || host === 'localhost');
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/**
 * Fetches JSON from Chess.com PubAPI without setting forbidden browser headers
 * like `User-Agent`. Uses the local `/api/chesscom` proxy whenever available
 * (Vite dev server & Electron desktop app), then gracefully falls back to
 * `https://api.chess.com` directly (used on Android APK and hosted web builds).
 */
async function fetchPubApiJson<T>(path: string): Promise<T> {
  const candidates = shouldTryLocalProxy()
    ? [`${PROXY_BASE}${path}`, `${DIRECT_BASE}${path}`]
    : [`${DIRECT_BASE}${path}`];

  let lastStatus = 0;
  let lastError: unknown = null;

  for (const url of candidates) {
    try {
      const response = await fetchWithTimeout(url);

      if (response.status === 404 || response.status === 410) {
        throw new ChessComImportError(
          'Chess.com user or archive not found (404). Check spelling of your username.',
        );
      }
      if (response.status === 429) {
        throw new ChessComImportError(
          'Rate limited by Chess.com (429). Please wait a moment and try again, or paste PGN manually.',
          true,
        );
      }
      if (!response.ok) {
        lastStatus = response.status;
        continue;
      }

      const rawText = await response.text();
      if (!rawText.trim()) {
        continue;
      }
      try {
        return JSON.parse(rawText) as T;
      } catch {
        // Non-JSON response (e.g. SPA fallback HTML when no proxy exists on localhost)
        continue;
      }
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
  const detail =
    lastError instanceof Error
      ? lastError.name === 'AbortError'
        ? 'request timed out'
        : lastError.message
      : 'network/CORS error';
  throw new ChessComImportError(
    `Could not reach Chess.com API (${detail}). Check your internet connection or paste the game PGN manually.`,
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
  const cleanUser = normalizeChessComUsername(username);
  if (!cleanUser || !/^[a-z0-9._-]{2,40}$/i.test(cleanUser)) {
    throw new ChessComImportError(
      'Please enter a valid Chess.com username (or paste your chess.com/member/... link).',
    );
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
 * Fetches standard chess games with PGN for a given monthly archive, newest-first.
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

/**
 * Fetches the newest archive month that actually contains standard chess games
 * (checks up to `maxLookback` recent months so players whose newest month is empty
 * or only contains variant games still immediately see their recent games).
 */
export async function fetchLatestNonEmptyGames(
  archives: MonthlyArchiveOption[],
  forceRefresh = false,
  maxLookback = 4,
): Promise<{ archive: MonthlyArchiveOption; games: ChessComGameItem[] } | null> {
  const limit = Math.min(maxLookback, archives.length);
  for (let i = 0; i < limit; i++) {
    const candidate = archives[i];
    const games = await fetchMonthlyGames(candidate, forceRefresh);
    if (games.length > 0) {
      return { archive: candidate, games };
    }
  }
  return archives[0] ? { archive: archives[0], games: [] } : null;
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
