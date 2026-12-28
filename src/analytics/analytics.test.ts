import { describe, expect, it } from 'vitest';
import { buildGameAnalysis } from '../analysis/pipeline';
import { parsePgnToGame } from '../analysis/pgn';
import type { PositionEvaluation } from '../types/chess';
import { computePlayerAnalytics } from './playerAnalytics';

describe('Phase 2F Player Analytics', () => {
  it('handles empty input gracefully', () => {
    const snap = computePlayerAnalytics([]);
    expect(snap.gamesAnalyzed).toBe(0);
    expect(snap.recommendations.length).toBeGreaterThan(0);
  });

  it('aggregates phase stats, weaknesses, trend, and recommendations', () => {
    const g = parsePgnToGame(
      '[Event "Sample"]\n[White "Hero"]\n[Black "Rival"]\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0',
    );
    const positions: Record<string, PositionEvaluation> = {};
    const add = (fen: string, cp: number, pv: string[]) => {
      positions[fen.split(' ').slice(0, 4).join(' ')] = {
        fen,
        depth: 12,
        lines: [{ multipv: 1, depth: 12, score: { type: 'cp', value: cp }, pv }],
      };
    };
    add(g.initialFen, 20, ['e2e4']);
    for (const m of g.moves) {
      add(m.fenAfter, m.san === 'Nf6' ? 950 : 20, m.san === 'Nf6' ? ['h5f7'] : []);
    }
    const analysis = buildGameAnalysis(g, positions, 12);
    const snap = computePlayerAnalytics([analysis], 'Hero');

    expect(snap.gamesAnalyzed).toBe(1);
    expect(snap.phases.opening.moves).toBeGreaterThan(0);
    expect(snap.trend).toHaveLength(1);
    expect(snap.recommendations.length).toBeGreaterThan(0);
  });
});
