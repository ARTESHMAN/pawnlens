import type { PuzzleItem } from '../types/chess';
import {
  STORES,
  dbClear,
  dbGetAll,
  dbPut,
  dbPutMany,
  type PuzzleProgressRecord,
} from '../persistence/db';

const STATS_STORAGE_KEY = 'pawnlens:puzzle-stats';
const DAILY_STORAGE_KEY = 'pawnlens:daily-challenge';
const SEEN_STORAGE_KEY = 'pawnlens:seen-puzzles';
const MAX_SEEN_HISTORY = 500;

export function readSeenPuzzleIds(): string[] {
  try {
    const raw = window.localStorage.getItem(SEEN_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function markPuzzleSeen(puzzleId: string): string[] {
  const prev = readSeenPuzzleIds().filter((id) => id !== puzzleId);
  const next = [...prev, puzzleId].slice(-MAX_SEEN_HISTORY);
  try {
    window.localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function clearSeenPuzzleIds(): void {
  try {
    window.localStorage.removeItem(SEEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

/** Fisher-Yates shuffle returning a new randomized array. */
export function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export interface PuzzleGlobalStats {
  solvedCount: number;
  attemptedCount: number;
  streak: number;
  bestStreak: number;
  totalAccuracySum: number;
  accuracySamples: number;
  totalTimeMs: number;
}

export interface DailyChallengeRecord {
  date: string;
  solvedIds: string[];
}

export function defaultPuzzleStats(): PuzzleGlobalStats {
  return {
    solvedCount: 0,
    attemptedCount: 0,
    streak: 0,
    bestStreak: 0,
    totalAccuracySum: 0,
    accuracySamples: 0,
    totalTimeMs: 0,
  };
}

export function readPuzzleGlobalStats(): PuzzleGlobalStats {
  try {
    const raw = window.localStorage.getItem(STATS_STORAGE_KEY);
    if (!raw) return defaultPuzzleStats();
    const parsed = JSON.parse(raw) as Partial<PuzzleGlobalStats>;
    return {
      solvedCount: Number(parsed.solvedCount) || 0,
      attemptedCount: Number(parsed.attemptedCount) || 0,
      streak: Number(parsed.streak) || 0,
      bestStreak: Number(parsed.bestStreak) || 0,
      totalAccuracySum: Number(parsed.totalAccuracySum) || 0,
      accuracySamples: Number(parsed.accuracySamples) || 0,
      totalTimeMs: Number(parsed.totalTimeMs) || 0,
    };
  } catch {
    return defaultPuzzleStats();
  }
}

export function writePuzzleGlobalStats(stats: PuzzleGlobalStats): void {
  try {
    window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
}

export function getAverageAccuracy(stats: PuzzleGlobalStats): number | null {
  if (stats.accuracySamples <= 0) return null;
  return Math.round(stats.totalAccuracySum / stats.accuracySamples);
}

export function getAverageSolveTimeMs(stats: PuzzleGlobalStats): number | null {
  if (stats.solvedCount <= 0 || stats.totalTimeMs <= 0) return null;
  return Math.round(stats.totalTimeMs / stats.solvedCount);
}

export function readDailyChallengeRecord(dateStr: string): DailyChallengeRecord {
  try {
    const raw = window.localStorage.getItem(DAILY_STORAGE_KEY);
    if (!raw) return { date: dateStr, solvedIds: [] };
    const parsed = JSON.parse(raw) as Partial<DailyChallengeRecord>;
    if (parsed.date !== dateStr) return { date: dateStr, solvedIds: [] };
    return {
      date: dateStr,
      solvedIds: Array.isArray(parsed.solvedIds) ? parsed.solvedIds.filter((x) => typeof x === 'string') : [],
    };
  } catch {
    return { date: dateStr, solvedIds: [] };
  }
}

export function writeDailyChallengeRecord(record: DailyChallengeRecord): void {
  try {
    window.localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
}

export async function saveImportedPuzzles(puzzles: PuzzleItem[]): Promise<void> {
  if (puzzles.length === 0) return;
  await dbPutMany(
    STORES.puzzles,
    puzzles as unknown as Record<string, unknown>[],
    'id',
  );
}

export async function loadImportedPuzzles(): Promise<PuzzleItem[]> {
  return dbGetAll<PuzzleItem>(STORES.puzzles);
}

export async function clearImportedPuzzles(): Promise<void> {
  await dbClear(STORES.puzzles);
}

export async function loadAllPuzzleProgress(): Promise<Map<string, PuzzleProgressRecord>> {
  const rows = await dbGetAll<PuzzleProgressRecord>(STORES.puzzleProgress);
  const map = new Map<string, PuzzleProgressRecord>();
  for (const row of rows) {
    map.set(row.puzzleId, row);
  }
  return map;
}

export async function savePuzzleProgress(record: PuzzleProgressRecord): Promise<void> {
  await dbPut(
    STORES.puzzleProgress,
    record as unknown as Record<string, unknown>,
    'puzzleId',
  );
}

export async function clearAllPuzzleProgress(): Promise<void> {
  await dbClear(STORES.puzzleProgress);
}

export function buildUpdatedProgressRecord(
  prev: PuzzleProgressRecord | undefined,
  puzzleId: string,
  outcome: {
    completed: boolean;
    revealed?: boolean;
    mistakes: number;
    hintsUsed: number;
    elapsedMs: number;
    accuracy: number;
    now?: number;
  },
): PuzzleProgressRecord {
  const now = outcome.now ?? Date.now();
  const attempts = (prev?.attempts ?? 0) + 1;
  const completed = Boolean(prev?.completed || outcome.completed);
  const bestTimeMs = outcome.completed
    ? prev?.bestTimeMs !== undefined
      ? Math.min(prev.bestTimeMs, outcome.elapsedMs)
      : outcome.elapsedMs
    : prev?.bestTimeMs;

  return {
    puzzleId,
    completed,
    revealed: Boolean(prev?.revealed || outcome.revealed),
    attempts,
    mistakes: (prev?.mistakes ?? 0) + outcome.mistakes,
    hintsUsed: (prev?.hintsUsed ?? 0) + outcome.hintsUsed,
    bestTimeMs,
    lastTimeMs: outcome.elapsedMs,
    bestAccuracy: outcome.completed
      ? Math.max(prev?.bestAccuracy ?? 0, outcome.accuracy)
      : prev?.bestAccuracy ?? 0,
    lastAccuracy: outcome.accuracy,
    completedAt: outcome.completed ? now : prev?.completedAt,
    updatedAt: now,
  };
}
