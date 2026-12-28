import type { TrainingItemRecord } from '../persistence/db';
import type { PlyAnalysis, PuzzleItem } from '../types/chess';

export type SrsGrade = 'again' | 'hard' | 'good' | 'easy';

const DAY_MS = 86_400_000;

/**
 * Pure SM-2 Spaced Repetition scheduler.
 * Updates interval, ease factor, repetition count, lapse count, and next `dueAt` timestamp.
 */
export function applySm2Review(
  item: TrainingItemRecord,
  grade: SrsGrade,
  now = Date.now(),
): TrainingItemRecord {
  const quality = grade === 'again' ? 1 : grade === 'hard' ? 3 : grade === 'good' ? 4 : 5;
  let { intervalDays, easeFactor, repetitions, lapses } = item;

  if (quality < 3) {
    repetitions = 0;
    lapses += 1;
    intervalDays = 1;
    easeFactor = Math.max(1.3, easeFactor - 0.2);
  } else {
    if (repetitions === 0) intervalDays = 1;
    else if (repetitions === 1) intervalDays = 6;
    else intervalDays = Math.round(intervalDays * easeFactor);

    if (grade === 'hard') intervalDays = Math.max(1, Math.round(intervalDays * 0.8));
    if (grade === 'easy') intervalDays = Math.round(intervalDays * 1.3);

    repetitions += 1;
    easeFactor = Math.max(
      1.3,
      easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)),
    );
  }

  return {
    ...item,
    intervalDays,
    easeFactor: Number(easeFactor.toFixed(2)),
    repetitions,
    lapses,
    dueAt: now + intervalDays * DAY_MS,
    lastReviewedAt: now,
  };
}

/**
 * Creates a new SM-2 `TrainingItemRecord` from a mistake/inaccuracy/blunder in an analyzed game.
 */
export function createTrainingItemFromMistake(
  gameId: string,
  analysis: PlyAnalysis,
  now = Date.now(),
): TrainingItemRecord | null {
  if (!analysis.bestMoveUci) return null;
  return {
    id: `mistake_${gameId}_p${analysis.ply}`,
    kind: 'mistake',
    fen: analysis.move.fenBefore,
    bestMove: analysis.bestMoveUci,
    playedMove: analysis.move.san,
    turn: analysis.move.color,
    rating: 1200,
    themes: analysis.coach.tags.length > 0 ? analysis.coach.tags : [analysis.classification],
    label: `Move ${analysis.move.moveNumber}: better than ${analysis.move.san}`,
    sourceGameId: gameId,
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    lapses: 0,
    dueAt: now,
    createdAt: now,
  };
}

/**
 * Deterministic PRNG for Daily Challenge seeding (same challenges all day for a given YYYY-MM-DD).
 */
export function dailySeedFromDate(dateStr: string): number {
  let h = 2166136261;
  for (let i = 0; i < dateStr.length; i++) {
    h ^= dateStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function selectDailyPuzzles(
  puzzles: PuzzleItem[],
  dateStr: string = new Date().toISOString().slice(0, 10),
  count = 3,
): PuzzleItem[] {
  if (puzzles.length === 0) return [];
  const seed = dailySeedFromDate(dateStr);
  const picks: PuzzleItem[] = [];
  const used = new Set<number>();
  let step = 0;
  while (picks.length < Math.min(count, puzzles.length) && step < 50) {
    const idx = Math.abs(seed + step * 7919) % puzzles.length;
    step++;
    if (used.has(idx)) continue;
    used.add(idx);
    picks.push(puzzles[idx]);
  }
  return picks;
}
