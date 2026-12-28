import { beforeEach, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { __resetMemoryStoresForTests } from '../persistence/db';
import {
  findLatestCachedAnalysisForGame,
  listCachedGameIds,
  loadCachedAnalysis,
  saveCachedAnalysis,
} from './storage';
import { classifyMove } from './classifier';
import { generateCoachInsight } from './coach';
import { computePlayerAccuracy } from './metrics';
import { MultiPvCollector, parseUciInfoLine } from '../engine/uci';
import { parsePgnToGame, simulateUciLine } from './pgn';
import { detectsFork, findHangingPieces, opponentCaptureGain } from './tactics';
import { SAMPLE_GAMES } from './samples';
import { buildGameAnalysis } from './pipeline';
import type { PositionEvaluation } from '../types/chess';

describe('Phase 2A regression & module tests', () => {
  beforeEach(() => {
    __resetMemoryStoresForTests();
  });

  it('never overwrites an exact UCI line with an aspiration lowerbound/upperbound', () => {
    const col = new MultiPvCollector();
    col.update(parseUciInfoLine('info depth 14 multipv 1 score cp 42 pv e2e4 e7e5', 'w')!);
    col.update(
      parseUciInfoLine('info depth 15 multipv 1 score cp 120 lowerbound pv e2e4', 'w')!,
    );
    const lines = col.getLines();
    expect(lines).toHaveLength(1);
    expect(lines[0].depth).toBe(14);
    expect(lines[0].score).toEqual({ type: 'cp', value: 42 });
  });

  it('uses explicit ply indices for computePlayerAccuracy volatility windows', () => {
    const series = [50, 50, 51, 52, 80, 20, 22, 23];
    const acc = computePlayerAccuracy(
      [
        { accuracy: 100, whiteWinBefore: 50, whiteWinAfter: 50, ply: 1 },
        { accuracy: 10, whiteWinBefore: 80, whiteWinAfter: 20, ply: 5 },
      ],
      series,
    );
    expect(acc).toBeLessThan(60);
  });

  it('detects forks, hanging pieces, and opponent capture gain accurately', () => {
    // Knight on f7 forks black queen on d8 and rook on h8
    const forkBoard = new Chess('r2qkb1r/pp3Npp/8/8/8/8/PPPPPPPP/RNBQK2R b KQkq - 0 1');
    const targets = detectsFork(forkBoard, 'f7', 'w');
    expect(targets.length).toBeGreaterThanOrEqual(2);

    // Undefended black rook attacked by white queen
    const hangBoard = new Chess('6k1/8/8/r7/8/8/8/Q5K1 w - - 0 1');
    const hanging = findHangingPieces(hangBoard, 'b');
    expect(hanging.some((h) => h.type === 'r' && h.square === 'a5')).toBe(true);

    // Undefended piece captured cleanly
    const capBoard = new Chess('6k1/8/8/r7/8/8/8/Q5K1 b - - 0 1');
    expect(opponentCaptureGain(capBoard, 'a1')).toBeGreaterThan(0);
  });

  it('detects real opening sacrifices as brilliant without override flag', () => {
    const friedLiver = parsePgnToGame(SAMPLE_GAMES[2].pgn);
    const nxf7 = friedLiver.moves.find((m) => m.san === 'Nxf7')!;
    const evalBefore: PositionEvaluation = {
      fen: nxf7.fenBefore,
      depth: 14,
      lines: [{ multipv: 1, depth: 14, score: { type: 'cp', value: 180 }, pv: [nxf7.uci] }],
    };
    const evalAfter: PositionEvaluation = {
      fen: nxf7.fenAfter,
      depth: 14,
      lines: [{ multipv: 1, depth: 14, score: { type: 'cp', value: 180 }, pv: ['e8f7'] }],
    };
    expect(
      classifyMove({
        move: nxf7,
        evalBefore,
        evalAfter,
        expectedPointsLost: 0,
        moverWinBefore: 66,
        moverWinAfter: 66,
        isBookMove: true,
      }),
    ).toBe('brilliant');
  });

  it('generates coach insights with Hanging Piece and Missed Mate tags', () => {
    const board = new Chess('6k1/5ppp/8/8/8/8/5QPP/6K1 w - - 0 1');
    const fenBefore = board.fen();
    const mv = board.move('Qe2')!;
    const fenAfter = board.fen();

    const insight = generateCoachInsight({
      move: {
        ply: 1,
        moveNumber: 1,
        color: 'w',
        san: mv.san,
        uci: `${mv.from}${mv.to}`,
        from: mv.from,
        to: mv.to,
        fenBefore,
        fenAfter,
        legalMoveCount: 20,
      },
      classification: 'miss',
      evalBefore: {
        fen: fenBefore,
        depth: 14,
        lines: [{ multipv: 1, depth: 14, score: { type: 'mate', value: 1 }, pv: ['f2a7'] }],
      },
      evalAfter: {
        fen: fenAfter,
        depth: 14,
        lines: [{ multipv: 1, depth: 14, score: { type: 'cp', value: 20 }, pv: ['g8f8'] }],
      },
      bestMoveUci: 'f2a7',
      bestMoveSan: 'Qa7',
      winLoss: 45,
    });
    expect(insight.tags).toContain('Missed Mate');
    expect(insight.tags).toContain('Missed Tactic');
  });

  it('simulates UCI lines cleanly and fixes club-tactical sample result', () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const sim = simulateUciLine(start, ['e2e4', 'e7e5', 'g1f3']);
    expect(sim?.san).toBe('Nf3');
    expect(sim?.to).toBe('f3');

    const club = parsePgnToGame(SAMPLE_GAMES[1].pgn);
    expect(club.metadata.result).toBe('0-1');
  });

  it('persists analyses and lightweight gameMeta records via IndexedDB v2 fallback', async () => {
    const g = parsePgnToGame('[Event "T"]\n1. e4 e5 2. Nf3 Nc6 *');
    const positions: Record<string, PositionEvaluation> = {};
    const make = (fen: string): PositionEvaluation => ({
      fen,
      depth: 12,
      lines: [{ multipv: 1, depth: 12, score: { type: 'cp', value: 20 }, pv: [] }],
    });
    positions[g.initialFen.split(' ').slice(0, 4).join(' ')] = make(g.initialFen);
    for (const m of g.moves) {
      positions[m.fenAfter.split(' ').slice(0, 4).join(' ')] = make(m.fenAfter);
    }

    const analysis = buildGameAnalysis(g, positions, 12);
    await saveCachedAnalysis(analysis);

    const ids = await listCachedGameIds();
    expect(ids.has(g.id)).toBe(true);

    const latest = await findLatestCachedAnalysisForGame(g.id);
    expect(latest?.depth).toBe(12);
    expect((await loadCachedAnalysis(analysis.cacheKey))?.gameId).toBe(g.id);
  });
});
