import type { CachedGameAnalysis } from '../types/chess';
import {
  STORES,
  dbGet,
  dbGetAll,
  dbPut,
  extractAnalysisMeta,
  type AnalysisMetaRecord,
} from '../persistence/db';

export async function loadCachedAnalysis(cacheKey: string): Promise<CachedGameAnalysis | null> {
  return dbGet<CachedGameAnalysis>(STORES.analyses, cacheKey);
}

export async function saveCachedAnalysis(analysis: CachedGameAnalysis): Promise<void> {
  await dbPut(
    STORES.analyses,
    analysis as unknown as Record<string, unknown>,
    'cacheKey',
  );
  // Save lightweight metadata record separately so lookups never deserialize full PV payloads
  const meta = extractAnalysisMeta(analysis);
  await dbPut(
    STORES.gameMeta,
    meta as unknown as Record<string, unknown>,
    'cacheKey',
  );
}

export async function findLatestCachedAnalysisForGame(
  gameId: string,
): Promise<CachedGameAnalysis | null> {
  // Check lightweight metadata store first
  const metas = await dbGetAll<AnalysisMetaRecord>(STORES.gameMeta);
  let bestMeta: AnalysisMetaRecord | null = null;
  for (const m of metas) {
    if (m.gameId === gameId && (!bestMeta || m.depth > bestMeta.depth)) {
      bestMeta = m;
    }
  }
  if (bestMeta) {
    return loadCachedAnalysis(bestMeta.cacheKey);
  }

  // Backward-compatible fallback for v1 caches created before gameMeta store existed
  const all = await dbGetAll<CachedGameAnalysis>(STORES.analyses);
  let best: CachedGameAnalysis | null = null;
  for (const item of all) {
    if (item.gameId === gameId && (!best || item.depth > best.depth)) {
      best = item;
    }
  }
  if (best) {
    // Backfill lightweight metadata once
    await dbPut(
      STORES.gameMeta,
      extractAnalysisMeta(best) as unknown as Record<string, unknown>,
      'cacheKey',
    );
  }
  return best;
}

/**
 * Returns cached game IDs using the lightweight `gameMeta` index (no full PV payload scans).
 */
export async function listCachedGameIds(): Promise<Set<string>> {
  const metas = await dbGetAll<AnalysisMetaRecord>(STORES.gameMeta);
  const ids = new Set<string>();
  for (const m of metas) {
    ids.add(m.gameId);
  }
  return ids;
}
