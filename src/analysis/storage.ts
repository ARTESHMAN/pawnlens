import type { CachedGameAnalysis } from '../types/chess';

const DB_NAME = 'pawnlens-analysis-cache';
const DB_VERSION = 1;
const STORE_NAME = 'analyses';

const memoryFallback = new Map<string, CachedGameAnalysis>();

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'cacheKey' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadCachedAnalysis(cacheKey: string): Promise<CachedGameAnalysis | null> {
  const mem = memoryFallback.get(cacheKey);
  if (mem) return mem;

  const db = await openDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const result = (req.result as CachedGameAnalysis | undefined) ?? null;
        if (result) memoryFallback.set(cacheKey, result);
        resolve(result);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCachedAnalysis(analysis: CachedGameAnalysis): Promise<void> {
  memoryFallback.set(analysis.cacheKey, analysis);

  const db = await openDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(analysis);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function findLatestCachedAnalysisForGame(
  gameId: string,
): Promise<CachedGameAnalysis | null> {
  let best: CachedGameAnalysis | null = null;
  for (const val of memoryFallback.values()) {
    if (val.gameId === gameId && (!best || val.depth > best.depth)) {
      best = val;
    }
  }
  if (best) return best;

  const db = await openDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const all = (req.result as CachedGameAnalysis[] | undefined) ?? [];
        for (const item of all) {
          if (item.gameId === gameId && (!best || item.depth > best.depth)) {
            best = item;
          }
        }
        resolve(best);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Returns the set of game IDs that have at least one cached analysis stored locally.
 */
export async function listCachedGameIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const val of memoryFallback.values()) {
    ids.add(val.gameId);
  }

  const db = await openDb();
  if (!db) return ids;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const all = (req.result as CachedGameAnalysis[] | undefined) ?? [];
        for (const item of all) {
          ids.add(item.gameId);
        }
        resolve(ids);
      };
      req.onerror = () => resolve(ids);
    } catch {
      resolve(ids);
    }
  });
}
