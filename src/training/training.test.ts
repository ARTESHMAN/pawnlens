import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { TrainingItemRecord } from '../persistence/db';
import { applySm2Review, dailySeedFromDate, selectDailyPuzzles } from './srs';
import { ENDGAME_DRILLS, OPENING_DRILLS, buildOpeningDrillFen, exportOpeningDrillPgn } from './drills';

describe('Phase 2E Training System & SM-2 SRS', () => {
  const baseItem: TrainingItemRecord = {
    id: 'item1',
    kind: 'mistake',
    fen: '8/8/8/8/8/4k3/4P3/4K3 w - - 0 1',
    bestMove: 'e1d1',
    turn: 'w',
    rating: 1200,
    themes: ['endgame'],
    label: 'Test',
    intervalDays: 0,
    easeFactor: 2.5,
    repetitions: 0,
    lapses: 0,
    dueAt: 0,
    createdAt: 0,
  };

  it('schedules intervals properly with SM-2 on good, easy, and again grades', () => {
    const t0 = 1_000_000;
    const r1 = applySm2Review(baseItem, 'good', t0);
    expect(r1.repetitions).toBe(1);
    expect(r1.intervalDays).toBe(1);

    const r2 = applySm2Review(r1, 'good', t0);
    expect(r2.repetitions).toBe(2);
    expect(r2.intervalDays).toBe(6);

    const r3 = applySm2Review(r2, 'easy', t0);
    expect(r3.intervalDays).toBeGreaterThan(10);

    const lapse = applySm2Review(r3, 'again', t0);
    expect(lapse.repetitions).toBe(0);
    expect(lapse.lapses).toBe(1);
    expect(lapse.intervalDays).toBe(1);
  });

  it('selects deterministic Daily Challenge puzzles by date', () => {
    const puzzles = Array.from({ length: 20 }, (_, i) => ({
      id: `p${i}`,
      fen: '8/8/8/8/8/8/8/4K2k w - - 0 1',
      bestMove: 'e1d1',
      turn: 'w' as const,
      rating: 1000 + i * 50,
      themes: ['endgame'],
    }));
    expect(dailySeedFromDate('2026-12-28')).toBe(dailySeedFromDate('2026-12-28'));
    const day1a = selectDailyPuzzles(puzzles, '2026-12-28', 3).map((p) => p.id);
    const day1b = selectDailyPuzzles(puzzles, '2026-12-28', 3).map((p) => p.id);
    const day2 = selectDailyPuzzles(puzzles, '2026-12-29', 3).map((p) => p.id);
    expect(day1a).toEqual(day1b);
    expect(day1a).not.toEqual(day2);
  });

  it('validates all built-in opening and endgame drills are legal positions', () => {
    for (const d of OPENING_DRILLS) {
      const fen = buildOpeningDrillFen(d, d.moves.length);
      expect(fen.split(' ').length).toBeGreaterThanOrEqual(4);
      const pgn = exportOpeningDrillPgn(d);
      expect(pgn).toContain(`[ECO "${d.eco}"]`);
    }
    for (const e of ENDGAME_DRILLS) {
      const b = new Chess(e.fen);
      const seq = e.moves && e.moves.length > 0 ? e.moves : [e.bestMoveUci];
      for (const uci of seq) {
        const mv = b.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci.length > 4 ? uci[4] : undefined,
        });
        expect(mv, `${e.id}: ${uci}`).not.toBeNull();
      }
    }
  });
});
