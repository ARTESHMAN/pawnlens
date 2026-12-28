import { describe, expect, it } from 'vitest';
import type { GameMove, PositionEvaluation } from '../types/chess';
import {
  computePlayerAccuracy,
  evalBarWhiteHeight,
  evalToCp,
  formatEval,
  isEqualOrBetterForSide,
  moveAccuracy,
  winPercent,
  winPercentForSide,
} from './metrics';
import { MultiPvCollector, parseUciInfoLine } from '../engine/uci';
import { parseFenToGame, parsePgnToGame, splitMultiPgn, uciPvToSan } from './pgn';
import { classifyMove } from './classifier';
import { detectGameOpening, lookupBookMove } from './ecoBook';
import { analyzeGame } from './pipeline';
import { SAMPLE_GAMES } from './samples';
import { isNonPawnPieceSacrifice } from './tactics';

function makeEval(fen: string, cpValues: number[], depth = 14, pvMoves: string[] = []): PositionEvaluation {
  return {
    fen,
    depth,
    lines: cpValues.map((cp, idx) => ({
      multipv: idx + 1,
      depth,
      score: { type: 'cp', value: cp },
      pv: pvMoves[idx] ? [pvMoves[idx]] : [],
    })),
  };
}

function makeMateEval(fen: string, mate: number, pv: string[] = []): PositionEvaluation {
  return {
    fen,
    depth: 14,
    lines: [{ multipv: 1, depth: 14, score: { type: 'mate', value: mate }, pv }],
  };
}

describe('metrics (Win%, Accuracy, Mate handling)', () => {
  it('computes Lichess winPercent accurately', () => {
    expect(winPercent(0)).toBeCloseTo(50, 4);
    expect(winPercent(300)).toBeCloseTo(75.11, 1);
    expect(winPercent(-300)).toBeCloseTo(24.89, 1);
    expect(winPercent(1000)).toBeGreaterThan(97);
    expect(winPercent(-1000)).toBeLessThan(3);
  });

  it('maps centipawns and mate scores safely', () => {
    expect(evalToCp({ type: 'cp', value: 2500 })).toBe(1000);
    expect(evalToCp({ type: 'cp', value: -2500 })).toBe(-1000);
    expect(evalToCp({ type: 'mate', value: 1 })).toBeGreaterThan(evalToCp({ type: 'mate', value: 5 }));
    expect(evalToCp({ type: 'mate', value: 5 })).toBeGreaterThan(evalToCp({ type: 'cp', value: 1000 }));
    expect(evalToCp({ type: 'mate', value: -1 })).toBeLessThan(evalToCp({ type: 'mate', value: -5 }));
    expect(evalToCp({ type: 'mate', value: -5 })).toBeLessThan(evalToCp({ type: 'cp', value: -1000 }));
  });

  it('formats eval scores clearly for UI', () => {
    expect(formatEval({ type: 'cp', value: 0 })).toBe('0.00');
    expect(formatEval({ type: 'cp', value: 145 })).toBe('+1.45');
    expect(formatEval({ type: 'cp', value: -230 })).toBe('-2.30');
    expect(formatEval({ type: 'mate', value: 3 })).toBe('M3');
    expect(formatEval({ type: 'mate', value: -2 })).toBe('-M2');
    expect(evalBarWhiteHeight({ type: 'mate', value: 1 })).toBe(97);
    expect(evalBarWhiteHeight({ type: 'mate', value: -1 })).toBe(3);
  });

  it('computes Lichess moveAccuracy formula and clamps properly', () => {
    expect(moveAccuracy(0)).toBeCloseTo(100, 1);
    expect(moveAccuracy(-5)).toBeCloseTo(100, 1);
    expect(moveAccuracy(5)).toBeCloseTo(79.82, 1);
    expect(moveAccuracy(10)).toBeCloseTo(63.58, 1);
    expect(moveAccuracy(20)).toBeCloseTo(40.02, 1);
    expect(moveAccuracy(100)).toBeGreaterThanOrEqual(0);
    expect(moveAccuracy(100)).toBeLessThan(5);
  });

  it('blends volatility-weighted mean and harmonic mean for player accuracy', () => {
    const perfect = computePlayerAccuracy([
      { accuracy: 100, whiteWinBefore: 50, whiteWinAfter: 50 },
      { accuracy: 100, whiteWinBefore: 50, whiteWinAfter: 55 },
    ]);
    expect(perfect).toBeCloseTo(100, 1);

    const withBlunder = computePlayerAccuracy([
      { accuracy: 100, whiteWinBefore: 50, whiteWinAfter: 50 },
      { accuracy: 100, whiteWinBefore: 50, whiteWinAfter: 52 },
      { accuracy: 100, whiteWinBefore: 52, whiteWinAfter: 54 },
      { accuracy: 10, whiteWinBefore: 54, whiteWinAfter: 12 },
    ]);
    // Must drop meaningfully below simple average (77.5%) due to volatility + harmonic mean
    expect(withBlunder).toBeLessThan(65);
    expect(withBlunder).toBeGreaterThan(20);
  });

  it('converts winPercentForSide and compares mate distances properly', () => {
    expect(winPercentForSide({ type: 'cp', value: 300 }, 'w')).toBeCloseTo(75.11, 1);
    expect(winPercentForSide({ type: 'cp', value: 300 }, 'b')).toBeCloseTo(24.89, 1);
    expect(isEqualOrBetterForSide({ type: 'mate', value: 2 }, { type: 'mate', value: 3 }, 'w')).toBe(true);
    expect(isEqualOrBetterForSide({ type: 'mate', value: 4 }, { type: 'mate', value: 3 }, 'w')).toBe(false);
    expect(isEqualOrBetterForSide({ type: 'mate', value: -2 }, { type: 'mate', value: -3 }, 'b')).toBe(true);
  });
});

describe('UCI parsing & MultiPV collector', () => {
  it('normalizes cp and mate scores to White perspective', () => {
    const wLine = parseUciInfoLine(
      'info depth 12 seldepth 16 multipv 1 score cp 85 nodes 10000 nps 50000 pv e2e4 e7e5',
      'w',
    );
    expect(wLine?.score).toEqual({ type: 'cp', value: 85 });
    expect(wLine?.pv).toEqual(['e2e4', 'e7e5']);

    const bLine = parseUciInfoLine(
      'info depth 14 multipv 2 score cp 120 pv d7d5 e4d5',
      'b',
    );
    expect(bLine?.score).toEqual({ type: 'cp', value: -120 });
    expect(bLine?.multipv).toBe(2);

    const bMate = parseUciInfoLine('info depth 10 multipv 1 score mate 3 pv f2f1q', 'b');
    expect(bMate?.score).toEqual({ type: 'mate', value: -3 });
  });

  it('keeps highest exact depth per MultiPV and ignores stale bounds', () => {
    const col = new MultiPvCollector();
    col.update(parseUciInfoLine('info depth 10 multipv 1 score cp 50 pv e2e4', 'w')!);
    col.update(parseUciInfoLine('info depth 10 multipv 1 score cp 99 lowerbound pv e2e4', 'w')!);
    col.update(parseUciInfoLine('info depth 11 multipv 2 score cp 20 pv d2d4', 'w')!);
    const lines = col.getLines();
    expect(lines).toHaveLength(2);
    expect(lines[0].score).toEqual({ type: 'cp', value: 50 });
    expect(lines[1].multipv).toBe(2);
    expect(col.getDepth()).toBe(11);
  });
});

describe('PGN, FEN, and ECO book helpers', () => {
  it('parses the Opera Game PGN accurately', () => {
    const game = parsePgnToGame(SAMPLE_GAMES[0].pgn);
    expect(game.metadata.white).toBe('Paul Morphy');
    expect(game.metadata.result).toBe('1-0');
    expect(game.moves.length).toBe(33);
    expect(game.moves[0].san).toBe('e4');
    expect(game.moves[0].uci).toBe('e2e4');
    expect(game.moves[game.moves.length - 1].san).toBe('Rd8#');
    expect(detectGameOpening(game.moves.map((m) => m.san))).toEqual({
      eco: 'C41',
      name: 'Philidor Defense: Hanham/Exchange',
    });
  });

  it('parses custom FEN, converts PV UCI to SAN, and splits multi-PGN', () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';
    const g = parseFenToGame(fen);
    expect(g.moves).toHaveLength(0);
    expect(uciPvToSan(fen, ['g8f6', 'd2d3'])).toEqual(['Nf6', 'd3']);
    expect(lookupBookMove(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])).toMatchObject({ eco: 'C60' });

    const multi = `[Event "G1"]\n[White "A"]\n[Black "B"]\n\n1. e4 e5 *\n\n[Event "G2"]\n[White "C"]\n[Black "D"]\n\n1. d4 d5 *`;
    expect(splitMultiPgn(multi)).toHaveLength(2);
  });

  it('throws on empty PGN or invalid FEN', () => {
    expect(() => parsePgnToGame('   ')).toThrow();
    expect(() => parseFenToGame('not a valid fen')).toThrow();
  });
});

describe('Move classification thresholds & special cases', () => {
  const baseMove: GameMove = {
    ply: 10,
    moveNumber: 5,
    color: 'w',
    san: 'Nf3',
    uci: 'g1f3',
    from: 'g1',
    to: 'f3',
    fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    fenAfter: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
    legalMoveCount: 25,
  };

  it('classifies Forced when only 1 legal move exists', () => {
    expect(
      classifyMove({
        move: { ...baseMove, legalMoveCount: 1 },
        evalBefore: makeEval(baseMove.fenBefore, [0], 14, ['g1f3']),
        evalAfter: makeEval(baseMove.fenAfter, [-300]),
        expectedPointsLost: 0.25,
        moverWinBefore: 50,
        moverWinAfter: 25,
        isBookMove: false,
      }),
    ).toBe('forced');
  });

  it('classifies Book moves cleanly', () => {
    expect(
      classifyMove({
        move: baseMove,
        evalBefore: makeEval(baseMove.fenBefore, [20], 14, ['d2d4']),
        evalAfter: makeEval(baseMove.fenAfter, [10]),
        expectedPointsLost: 0.01,
        moverWinBefore: 51,
        moverWinAfter: 50,
        isBookMove: true,
      }),
    ).toBe('book');
  });

  it('classifies standard Expected Points Lost thresholds', () => {
    const evalB = makeEval(baseMove.fenBefore, [50], 14, ['d2d4']);
    const evalA = makeEval(baseMove.fenAfter, [0]);

    expect(
      classifyMove({
        move: { ...baseMove, uci: 'd2d4' },
        evalBefore: evalB,
        evalAfter: makeEval(baseMove.fenAfter, [50]),
        expectedPointsLost: 0,
        moverWinBefore: 55,
        moverWinAfter: 55,
        isBookMove: false,
      }),
    ).toBe('best');

    const check = (loss: number) =>
      classifyMove({
        move: baseMove,
        evalBefore: evalB,
        evalAfter: evalA,
        expectedPointsLost: loss,
        moverWinBefore: 55,
        moverWinAfter: 55 - loss * 100,
        isBookMove: false,
      });

    expect(check(0.01)).toBe('excellent');
    expect(check(0.02)).toBe('excellent');
    expect(check(0.03)).toBe('good');
    expect(check(0.05)).toBe('good');
    expect(check(0.07)).toBe('inaccuracy');
    expect(check(0.1)).toBe('inaccuracy');
    expect(check(0.15)).toBe('mistake');
    expect(check(0.2)).toBe('mistake');
    expect(check(0.25)).toBe('blunder');
  });

  it('classifies Great when PV1 is far better than PV2', () => {
    // PV1 = +250 (~71.5%), PV2 = -80 (~42.7%) -> gap ~28.8%
    expect(
      classifyMove({
        move: { ...baseMove, uci: 'g1f3' },
        evalBefore: makeEval(baseMove.fenBefore, [250, -80], 14, ['g1f3', 'a2a3']),
        evalAfter: makeEval(baseMove.fenAfter, [250]),
        expectedPointsLost: 0,
        moverWinBefore: 71.5,
        moverWinAfter: 71.5,
        isBookMove: false,
      }),
    ).toBe('great');
  });

  it('classifies Brilliant only for near-best non-pawn sacrifices when not already crushing', () => {
    // Valid Brilliant sacrifice
    expect(
      classifyMove({
        move: { ...baseMove, uci: 'g1f3' },
        evalBefore: makeEval(baseMove.fenBefore, [120, -100], 14, ['g1f3', 'a2a3']),
        evalAfter: makeEval(baseMove.fenAfter, [120]),
        expectedPointsLost: 0,
        moverWinBefore: 61,
        moverWinAfter: 61,
        isBookMove: false,
        isSacrificeOverride: true,
      }),
    ).toBe('brilliant');

    // Already completely winning (>95%) -> should NOT award Brilliant
    expect(
      classifyMove({
        move: { ...baseMove, uci: 'g1f3' },
        evalBefore: makeEval(baseMove.fenBefore, [950, 800], 14, ['g1f3', 'a2a3']),
        evalAfter: makeEval(baseMove.fenAfter, [950]),
        expectedPointsLost: 0,
        moverWinBefore: 97,
        moverWinAfter: 97,
        isBookMove: false,
        isSacrificeOverride: true,
      }),
    ).toBe('best');
  });

  it('classifies Miss after an opponent Mistake/Blunder leaving a winning chance', () => {
    expect(
      classifyMove({
        move: baseMove,
        evalBefore: makeEval(baseMove.fenBefore, [400], 14, ['d1h5']),
        evalAfter: makeEval(baseMove.fenAfter, [10]),
        expectedPointsLost: 0.30,
        moverWinBefore: 81,
        moverWinAfter: 51,
        isBookMove: false,
        prevClassification: 'blunder',
        prevExpectedPointsLost: 0.31,
      }),
    ).toBe('miss');

    // Missed forced mate after opponent blunder -> Miss
    expect(
      classifyMove({
        move: baseMove,
        evalBefore: makeMateEval(baseMove.fenBefore, 2, ['d1h5']),
        evalAfter: makeEval(baseMove.fenAfter, [100]),
        expectedPointsLost: 0.4,
        moverWinBefore: 99,
        moverWinAfter: 59,
        isBookMove: false,
        prevClassification: 'mistake',
        prevExpectedPointsLost: 0.15,
      }),
    ).toBe('miss');

    // Dropping from winning all the way to totally lost (winAfter < 28%) stays Blunder
    expect(
      classifyMove({
        move: baseMove,
        evalBefore: makeEval(baseMove.fenBefore, [350], 14, ['d1h5']),
        evalAfter: makeEval(baseMove.fenAfter, [-500]),
        expectedPointsLost: 0.65,
        moverWinBefore: 78,
        moverWinAfter: 13,
        isBookMove: false,
        prevClassification: 'blunder',
        prevExpectedPointsLost: 0.25,
      }),
    ).toBe('blunder');
  });

  it('detects a real piece sacrifice on Morphy’s Qb8+!! in the Opera Game', () => {
    const opera = parsePgnToGame(SAMPLE_GAMES[0].pgn);
    const qb8 = opera.moves.find((m) => m.san === 'Qb8+');
    expect(qb8).toBeDefined();
    expect(isNonPawnPieceSacrifice(qb8!)).toBe(true);
  });
});

describe('analyzeGame pipeline (end-to-end with mock engine)', () => {
  it('produces analyses, coach insights, and summaries for a full game', async () => {
    const game = parsePgnToGame(`[Event "Mini"]\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`);
    const mockEngine = {
      async evaluatePosition(fen: string): Promise<PositionEvaluation> {
        return {
          fen,
          depth: 12,
          lines: [{ multipv: 1, depth: 12, score: { type: 'cp', value: 20 }, pv: [] }],
        };
      },
      stop() {},
      dispose() {},
    };

    const result = await analyzeGame(game, mockEngine, 12);
    expect(result.analyses).toHaveLength(game.moves.length);
    expect(result.analyses[result.analyses.length - 1].coach.tags).toContain('Checkmate');
    expect(result.whiteSummary.accuracy).toBeGreaterThan(0);
    expect(result.blackSummary.accuracy).toBeGreaterThanOrEqual(0);
  });
});
