import type { CachedGameAnalysis, Side } from '../types/chess';

const DB_NAME = 'pawnlens-analysis-cache';
const DB_VERSION = 3;

export const STORES = {
  analyses: 'analyses',
  gameMeta: 'gameMeta',
  gameHistory: 'gameHistory',
  trainingItems: 'trainingItems',
  onlineHistory: 'onlineHistory',
  settings: 'settings',
  puzzles: 'puzzles',
  puzzleProgress: 'puzzleProgress',
} as const;

export interface AnalysisMetaRecord {
  cacheKey: string;
  gameId: string;
  depth: number;
  timestamp: number;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  result: string;
  whiteAccuracy: number;
  blackAccuracy: number;
  openingEco?: string;
  openingName?: string;
}

export interface StoredGameRecord {
  id: string;
  source: 'chesscom' | 'pgn' | 'bot' | 'online' | 'sample';
  pgn: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  userColor?: Side;
  result: string;
  timeControl?: string;
  date: string;
  timestamp: number;
  eco?: string;
  opening?: string;
  whiteAccuracy?: number;
  blackAccuracy?: number;
  botStyle?: string;
  botElo?: number;
}

export interface TrainingItemRecord {
  id: string;
  kind: 'puzzle' | 'mistake' | 'opening' | 'endgame';
  fen: string;
  bestMove: string;
  playedMove?: string;
  turn: Side;
  rating: number;
  themes: string[];
  label: string;
  sourceGameId?: string;
  /** SM-2 Spaced Repetition state */
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  lapses: number;
  dueAt: number;
  lastReviewedAt?: number;
  createdAt: number;
}

export interface OnlineGameHistoryRecord {
  id: string;
  roomId: string;
  opponent: string;
  myColor: Side;
  result: string;
  pgn: string;
  timeControl: string;
  endedAt: number;
}

export interface PuzzleProgressRecord {
  puzzleId: string;
  completed: boolean;
  revealed: boolean;
  attempts: number;
  mistakes: number;
  hintsUsed: number;
  bestTimeMs?: number;
  lastTimeMs: number;
  bestAccuracy: number;
  lastAccuracy: number;
  completedAt?: number;
  updatedAt: number;
}

export interface SettingsRecord<T = unknown> {
  key: string;
  value: T;
}

// In-memory fallback map per store (used seamlessly in Node/Vitest or private browsers)
const memoryStores: Record<string, Map<string, unknown>> = {
  analyses: new Map(),
  gameMeta: new Map(),
  gameHistory: new Map(),
  trainingItems: new Map(),
  onlineHistory: new Map(),
  settings: new Map(),
  puzzles: new Map(),
  puzzleProgress: new Map(),
};

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORES.analyses)) {
          db.createObjectStore(STORES.analyses, { keyPath: 'cacheKey' });
        }
        if (!db.objectStoreNames.contains(STORES.gameMeta)) {
          const metaStore = db.createObjectStore(STORES.gameMeta, { keyPath: 'cacheKey' });
          metaStore.createIndex('byGameId', 'gameId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.gameHistory)) {
          db.createObjectStore(STORES.gameHistory, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.trainingItems)) {
          const trStore = db.createObjectStore(STORES.trainingItems, { keyPath: 'id' });
          trStore.createIndex('byDueAt', 'dueAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.onlineHistory)) {
          db.createObjectStore(STORES.onlineHistory, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.settings)) {
          db.createObjectStore(STORES.settings, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORES.puzzles)) {
          const pStore = db.createObjectStore(STORES.puzzles, { keyPath: 'id' });
          pStore.createIndex('byRating', 'rating', { unique: false });
          pStore.createIndex('bySource', 'source', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.puzzleProgress)) {
          const progStore = db.createObjectStore(STORES.puzzleProgress, { keyPath: 'puzzleId' });
          progStore.createIndex('byCompleted', 'completed', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function dbGet<T>(storeName: keyof typeof STORES, key: string): Promise<T | null> {
  const mem = memoryStores[storeName].get(key);
  if (mem !== undefined) return mem as T;

  const db = await openDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => {
        const val = (req.result as T | undefined) ?? null;
        if (val !== null) memoryStores[storeName].set(key, val);
        resolve(val);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function dbPut<T extends Record<string, unknown>>(
  storeName: keyof typeof STORES,
  value: T,
  keyField: keyof T,
): Promise<void> {
  const key = String(value[keyField]);
  memoryStores[storeName].set(key, value);

  const db = await openDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function dbGetAll<T>(storeName: keyof typeof STORES): Promise<T[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(memoryStores[storeName].values()) as T[];
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => {
        const rows = (req.result as T[] | undefined) ?? [];
        resolve(rows);
      };
      req.onerror = () => resolve(Array.from(memoryStores[storeName].values()) as T[]);
    } catch {
      resolve(Array.from(memoryStores[storeName].values()) as T[]);
    }
  });
}

export async function dbPutMany<T extends Record<string, unknown>>(
  storeName: keyof typeof STORES,
  values: T[],
  keyField: keyof T,
): Promise<void> {
  if (values.length === 0) return;
  for (const value of values) {
    memoryStores[storeName].set(String(value[keyField]), value);
  }

  const db = await openDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      for (const value of values) {
        store.put(value);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function dbClear(storeName: keyof typeof STORES): Promise<void> {
  memoryStores[storeName].clear();
  const db = await openDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function dbDelete(storeName: keyof typeof STORES, key: string): Promise<void> {
  memoryStores[storeName].delete(key);
  const db = await openDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Convenience helpers for lightweight analysis metadata */
export function extractAnalysisMeta(analysis: CachedGameAnalysis): AnalysisMetaRecord {
  return {
    cacheKey: analysis.cacheKey,
    gameId: analysis.gameId,
    depth: analysis.depth,
    timestamp: analysis.timestamp,
    white: analysis.whiteSummary.name,
    black: analysis.blackSummary.name,
    whiteElo: analysis.whiteSummary.rating,
    blackElo: analysis.blackSummary.rating,
    result: '*',
    whiteAccuracy: analysis.whiteSummary.accuracy,
    blackAccuracy: analysis.blackSummary.accuracy,
    openingEco: analysis.opening?.eco,
    openingName: analysis.opening?.name,
  };
}

/** Resets memory fallback stores (for unit tests) */
export function __resetMemoryStoresForTests(): void {
  for (const map of Object.values(memoryStores)) {
    map.clear();
  }
}
