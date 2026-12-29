import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { PuzzleItem } from '../types/chess';
import { __resetMemoryStoresForTests } from '../persistence/db';
import { BUILTIN_PUZZLES } from './builtinPuzzles';
import {
  applyOpponentResponse,
  buildSolutionReview,
  computePuzzleAccuracy,
  createPuzzleSession,
  explainWrongPuzzleMove,
  getPuzzleDifficulty,
  getPuzzleLengthLabel,
  getPuzzleMateDistance,
  getRemainingPlayerMoves,
  isPuzzleComplete,
  matchesDifficultyFilter,
  matchesLengthFilter,
  parseAndValidateLichessCsv,
  recommendAdaptivePuzzles,
  requestPuzzleHint,
  resetPuzzleSession,
  revealPuzzleSolution,
  submitPlayerMove,
  undoPuzzleMove,
  validatePuzzle,
} from './puzzleEngine';
import {
  buildUpdatedProgressRecord,
  clearImportedPuzzles,
  loadAllPuzzleProgress,
  loadImportedPuzzles,
  saveImportedPuzzles,
  savePuzzleProgress,
} from './puzzleStore';

describe('Puzzle Engine — Built-in Puzzle Integrity', () => {
  it('validates every built-in puzzle (FEN, turn, legal moves, altLines, checkmate distance)', () => {
    for (const puzzle of BUILTIN_PUZZLES) {
      const res = validatePuzzle(puzzle);
      expect(res.valid, `${puzzle.id}: ${res.reason}`).toBe(true);
      expect(res.sanitizedMoves.length).toBeGreaterThanOrEqual(1);
      expect(res.isPartialSequence).toBe(false);

      const expectedMate = puzzle.themes.find((t) => /^mateIn(\d+)$/i.test(t));
      if (expectedMate) {
        const n = Number(expectedMate.replace(/mateIn/i, ''));
        expect(res.endsInCheckmate, `${puzzle.id} should end in checkmate`).toBe(true);
        expect(res.mateIn, `${puzzle.id} mate distance`).toBe(n);

        // Verify every alternative branch in a mate puzzle also actually checkmates!
        for (const alt of puzzle.altLines ?? []) {
          const b = new Chess(puzzle.fen);
          for (const uci of alt) {
            const mv = b.move({
              from: uci.slice(0, 2),
              to: uci.slice(2, 4),
              promotion: uci.length > 4 ? uci[4] : undefined,
            });
            expect(mv, `${puzzle.id} alt move ${uci}`).not.toBeNull();
          }
          expect(b.isCheckmate(), `${puzzle.id} altLine ${alt.join(' ')} must checkmate`).toBe(true);
        }
      }
    }
  });

  it('includes Mate in 1, Mate in 2, Mate in 3, Mate in 4, and multi-move tactics', () => {
    expect(BUILTIN_PUZZLES.some((p) => matchesLengthFilter(p, 'mate1'))).toBe(true);
    expect(BUILTIN_PUZZLES.some((p) => matchesLengthFilter(p, 'mate2'))).toBe(true);
    expect(BUILTIN_PUZZLES.some((p) => matchesLengthFilter(p, 'mate3'))).toBe(true);
    expect(BUILTIN_PUZZLES.some((p) => matchesLengthFilter(p, 'mate4+'))).toBe(true);
    expect(BUILTIN_PUZZLES.some((p) => matchesLengthFilter(p, 'multiMove') && getPuzzleMateDistance(p) === null)).toBe(true);
  });
});

describe('Puzzle Engine — Multi-move Solving & Forced Responses', () => {
  it('solves a Mate in 1 puzzle immediately', () => {
    const p = BUILTIN_PUZZLES.find((x) => x.id === 'pl-m1-backrank')!;
    const s0 = createPuzzleSession(p, 1000);
    expect(getRemainingPlayerMoves(s0)).toBe(1);

    const out = submitPlayerMove(s0, 'a1', 'a8', undefined, { now: 3500 });
    expect(out.result).toBe('solved');
    expect(isPuzzleComplete(out.state)).toBe(true);
    expect(out.state.elapsedMs).toBe(2500);
    expect(getRemainingPlayerMoves(out.state)).toBe(0);
    expect(out.state.playedMoves[0].isCheckmate).toBe(true);
  });

  it('plays through Mate in 2 with automatic forced opponent reply', () => {
    const p = BUILTIN_PUZZLES.find((x) => x.id === 'pl-m2-smothered')!;
    const s0 = createPuzzleSession(p, 0);
    expect(getRemainingPlayerMoves(s0)).toBe(2);

    const m1 = submitPlayerMove(s0, 'd5', 'g8', undefined, { now: 1000 });
    expect(m1.result).toBe('correct_continue');
    expect(m1.state.status).toBe('awaiting_opponent');
    expect(getRemainingPlayerMoves(m1.state)).toBe(1);

    if (m1.result !== 'correct_continue') return;
    expect(m1.opponentReply.uci).toBe('a8g8');

    const opp = applyOpponentResponse(m1.state);
    expect(opp.move?.uci).toBe('a8g8');
    expect(opp.state.status).toBe('playing');
    expect(getRemainingPlayerMoves(opp.state)).toBe(1);

    const m2 = submitPlayerMove(opp.state, 'h6', 'f7', undefined, { now: 4000 });
    expect(m2.result).toBe('solved');
    expect(m2.state.playedMoves.length).toBe(3);
    expect(m2.state.playedMoves[2].isCheckmate).toBe(true);
    expect(m2.state.elapsedMs).toBe(4000);
  });

  it('plays through Mate in 3 (Philidor Smothered Mate)', () => {
    const p = BUILTIN_PUZZLES.find((x) => x.id === 'pl-m3-philidor-smothered')!;
    let s = createPuzzleSession(p, 0);
    expect(getRemainingPlayerMoves(s)).toBe(3);

    // 1. Nh6+
    const r1 = submitPlayerMove(s, 'f7', 'h6');
    expect(r1.result).toBe('correct_continue');
    s = applyOpponentResponse(r1.state).state; // 1... Kh8
    expect(getRemainingPlayerMoves(s)).toBe(2);
    expect(s.lastMove).toEqual({ from: 'g8', to: 'h8' });

    // 2. Qg8+
    const r2 = submitPlayerMove(s, 'c4', 'g8');
    expect(r2.result).toBe('correct_continue');
    s = applyOpponentResponse(r2.state).state; // 2... Rxg8
    expect(getRemainingPlayerMoves(s)).toBe(1);

    // 3. Nf7#
    const r3 = submitPlayerMove(s, 'h6', 'f7');
    expect(r3.result).toBe('solved');
    expect(r3.state.playedMoves.map((m) => m.san)).toEqual(['Nh6+', 'Kh8', 'Qg8+', 'Rxg8', 'Nf7#']);
  });

  it('plays through Mate in 4 (7 plies, full forcing smothered sequence)', () => {
    const p = BUILTIN_PUZZLES.find((x) => x.id === 'pl-m4-philidor-white')!;
    let s = createPuzzleSession(p, 0);
    expect(getPuzzleLengthLabel(p)).toBe('Mate in 4');
    expect(getRemainingPlayerMoves(s)).toBe(4);

    // 1. Nf7+ Kg8
    let r = submitPlayerMove(s, 'e5', 'f7');
    expect(r.result).toBe('correct_continue');
    s = applyOpponentResponse(r.state).state;
    expect(getRemainingPlayerMoves(s)).toBe(3);

    // 2. Nh6+ Kh8
    r = submitPlayerMove(s, 'f7', 'h6');
    expect(r.result).toBe('correct_continue');
    s = applyOpponentResponse(r.state).state;
    expect(getRemainingPlayerMoves(s)).toBe(2);

    // 3. Qg8+ Rxg8
    r = submitPlayerMove(s, 'c4', 'g8');
    expect(r.result).toBe('correct_continue');
    s = applyOpponentResponse(r.state).state;
    expect(getRemainingPlayerMoves(s)).toBe(1);

    // 4. Nf7#
    r = submitPlayerMove(s, 'h6', 'f7');
    expect(r.result).toBe('solved');
    expect(r.state.playedMoves.length).toBe(7);
    expect(r.state.playedMoves[6].isCheckmate).toBe(true);
  });

  it('plays through non-mate multi-move tactical combinations', () => {
    const p = BUILTIN_PUZZLES.find((x) => x.id === 'pl-tac-5ply-fork')!;
    let s = createPuzzleSession(p, 0);
    expect(getPuzzleMateDistance(p)).toBeNull();
    expect(getRemainingPlayerMoves(s)).toBe(3);

    let r = submitPlayerMove(s, 'e4', 'f6');
    expect(r.result).toBe('correct_continue');
    s = applyOpponentResponse(r.state).state;

    r = submitPlayerMove(s, 'f6', 'd5');
    expect(r.result).toBe('correct_continue');
    s = applyOpponentResponse(r.state).state;

    r = submitPlayerMove(s, 'd5', 'c3');
    expect(r.result).toBe('solved');
    expect(r.state.playedMoves.length).toBe(5);
  });
});

describe('Puzzle Engine — Wrong Moves, Alternative Branches, Undo & Reset', () => {
  it('handles wrong moves without corrupting puzzle state or step index', () => {
    const p = BUILTIN_PUZZLES.find((x) => x.id === 'pl-m2-backrank-sac')!;
    const s0 = createPuzzleSession(p, 0);

    const wrong = submitPlayerMove(s0, 'g1', 'h1');
    expect(wrong.result).toBe('wrong');
    expect(wrong.state.mistakes).toBe(1);
    expect(wrong.state.currentFen).toBe(s0.currentFen);
    expect(wrong.state.stepIndex).toBe(0);
    expect(wrong.state.playedMoves.length).toBe(0);
    expect(wrong.state.status).toBe('playing');

    // Player can still complete the puzzle cleanly after a wrong attempt
    const r1 = submitPlayerMove(wrong.state, 'e2', 'e8');
    expect(r1.result).toBe('correct_continue');
    const s2 = applyOpponentResponse(r1.state).state;
    const r2 = submitPlayerMove(s2, 'e1', 'e8');
    expect(r2.result).toBe('solved');
    expect(r2.state.mistakes).toBe(1);
    expect(computePuzzleAccuracy(1, 0, 2)).toBeLessThan(100);
  });

  it('accepts explicit alternative branches without marking them as mistakes', () => {
    const p = BUILTIN_PUZZLES.find((x) => x.id === 'pl-m2-ladder-alt')!;
    const s0 = createPuzzleSession(p, 0);

    // Alternative branch: 1. Ra7 Kd8 2. Rb8#
    const r1 = submitPlayerMove(s0, 'a2', 'a7');
    expect(r1.result).toBe('correct_continue');
    if (r1.result !== 'correct_continue') return;
    expect(r1.isAlternative).toBe(true);
    expect(r1.state.mistakes).toBe(0);

    const s2 = applyOpponentResponse(r1.state).state;
    expect(s2.lastMove).toEqual({ from: 'e8', to: 'd8' });

    const r2 = submitPlayerMove(s2, 'b1', 'b8');
    expect(r2.result).toBe('solved');
    expect(r2.state.mistakes).toBe(0);
    expect(r2.state.acceptedAlternative).toBe(true);
  });

  it('accepts an unlisted alternative immediate checkmate without penalizing', () => {
    // Black king on h8, White queen on f7, White king on g6 — Qf8#, Qg7#, Qh7# are ALL mate!
    const custom: PuzzleItem = {
      id: 'alt-mate-test',
      fen: '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1',
      bestMove: 'f7g7',
      moves: ['f7g7'],
      turn: 'w',
      rating: 850,
      themes: ['mate', 'mateIn1', 'oneMove'],
      source: 'builtin',
    };
    const s0 = createPuzzleSession(custom, 0);
    const out = submitPlayerMove(s0, 'f7', 'e8');
    expect(out.result).toBe('solved');
    if (out.result !== 'solved') return;
    expect(out.isAlternative).toBe(true);
    expect(out.state.mistakes).toBe(0);
    expect(out.state.playedMoves[0].isCheckmate).toBe(true);
  });

  it('accepts an alternative forced Mate-in-2 discovered dynamically', () => {
    // Mainline is 1. Rb7 Kd8 2. Ra8# (no altLines given) — 1. Ra7 also forces Mate in 2!
    const p: PuzzleItem = {
      id: 'dynamic-alt-m2',
      fen: '4k3/8/8/8/8/8/R7/1R4K1 w - - 0 1',
      bestMove: 'b1b7',
      moves: ['b1b7', 'e8d8', 'a2a8'],
      turn: 'w',
      rating: 960,
      themes: ['mate', 'mateIn2', 'short'],
      source: 'builtin',
    };
    const s0 = createPuzzleSession(p, 0);
    const r1 = submitPlayerMove(s0, 'a2', 'a7');
    expect(r1.result).toBe('correct_continue');
    if (r1.result !== 'correct_continue') return;
    expect(r1.isAlternative).toBe(true);
    expect(r1.state.mistakes).toBe(0);

    const s2 = applyOpponentResponse(r1.state).state;
    const b = new Chess(s2.currentFen);
    // Find the mate-in-1 move from here
    const mateMove = b.moves({ verbose: true }).find((m) => {
      const copy = new Chess(s2.currentFen);
      copy.move(m);
      return copy.isCheckmate();
    });
    expect(mateMove).toBeDefined();
    const r2 = submitPlayerMove(s2, mateMove!.from, mateMove!.to, mateMove!.promotion);
    expect(r2.result).toBe('solved');
  });

  it('supports undo, hint escalation, solution reveal, and clean reset', () => {
    const p = BUILTIN_PUZZLES.find((x) => x.id === 'pl-m3-corridor-white')!;
    let s = createPuzzleSession(p, 0);

    // Hint level 1 then level 2
    const h1 = requestPuzzleHint(s);
    expect(h1.state.hintLevel).toBe(1);
    expect(h1.hintMove?.from).toBe('d1');
    const h2 = requestPuzzleHint(h1.state);
    expect(h2.state.hintLevel).toBe(2);
    expect(h2.state.hintsUsed).toBe(2);
    s = h2.state;

    // Play move 1 + forced reply
    const r1 = submitPlayerMove(s, 'd1', 'd8');
    expect(r1.result).toBe('correct_continue');
    s = applyOpponentResponse(r1.state).state;
    expect(s.stepIndex).toBe(2);
    expect(s.playedMoves.length).toBe(2);

    // Undo steps back to start without corrupting state
    const undone = undoPuzzleMove(s);
    expect(undone.stepIndex).toBe(0);
    expect(undone.currentFen).toBe(p.fen);
    expect(undone.playedMoves.length).toBe(0);
    expect(undone.status).toBe('playing');

    // Reveal solution & build review steps
    const rev = revealPuzzleSolution(undone);
    expect(rev.status).toBe('revealed');
    const reviewSteps = buildSolutionReview(p);
    expect(reviewSteps.length).toBe(5);
    expect(reviewSteps[4].isCheckmate).toBe(true);

    // Clean reset
    const reset = resetPuzzleSession(p, 5000);
    expect(reset.stepIndex).toBe(0);
    expect(reset.mistakes).toBe(0);
    expect(reset.hintsUsed).toBe(0);
    expect(reset.status).toBe('playing');
    expect(reset.currentFen).toBe(p.fen);
  });
});

describe('Lichess Puzzle CSV Import & Persistence', () => {
  it('parses valid Lichess CSV rows (applying Moves[0] setup move) and rejects corrupted rows', () => {
    // Official Lichess format: PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
    // Setup move: 0... Kf8 -> wait: white to move after black plays g8->h8? Let's craft exact legal setup!
    const csv = [
      'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags',
      // Black plays 1... d8e8? No: start from position where Black moves last: 6k1/5ppp/8/8/8/8/5PPP/R5K1 b -> Black plays Kh8?? no Rd8?
      // Valid Lichess row: Black has Rook on d8, moves Rd8-e8 leaving back rank undefended? No, Rook already on a8 -> White plays Ra8#
      'LIC01,r5k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1,a8a1 a1a1,1200,80,92,450,backRankMate short endgame,https://lichess.org/test1,Endgame',
      // Real valid Lichess Mate in 2: Black plays 1... Kh8?? (wait king f8-g8 -> Ra8#? Let's do: Black plays a7a6 leaving back rank!)
      'LIC02,3r2k1/p4ppp/8/8/8/8/4QPPP/4R1K1 b - - 0 1,a7a6 e2e8 d8e8 e1e8,1150,75,96,1200,mate mateIn2 backRankMate short sacrifice,https://lichess.org/test2,Middlegame',
      // Invalid FEN row
      'BAD01,not-a-fen,e2e4 e7e5,1000,70,80,100,fork short,,',
      // Illegal move row
      'BAD02,3r2k1/p4ppp/8/8/8/8/4QPPP/4R1K1 b - - 0 1,a7a6 e2h8,1200,70,80,100,fork,,',
      // Missing solution move (only setup move)
      'BAD03,3r2k1/p4ppp/8/8/8/8/4QPPP/4R1K1 b - - 0 1,a7a6,1200,70,80,100,short,,',
    ].join('\n');

    const res = parseAndValidateLichessCsv(csv, { mode: 'lichess-csv' });
    // LIC02 should succeed; LIC01 has illegal reply a1a1 (white cannot capture own piece / rook moved to a1); BAD01-03 fail
    expect(res.puzzles.length).toBe(1);
    const p = res.puzzles[0];
    expect(p.id).toBe('LIC02');
    expect(p.turn).toBe('w');
    expect(p.rating).toBe(1150);
    expect(p.ratingDeviation).toBe(75);
    expect(p.popularity).toBe(96);
    expect(p.nbPlays).toBe(1200);
    expect(p.themes).toContain('mateIn2');
    expect(p.moves).toEqual(['e2e8', 'd8e8', 'e1e8']);
    expect(p.bestMove).toBe('e2e8');
    expect(p.source).toBe('lichess-import');
    expect(res.rejectedCount).toBe(4);
    expect(res.errors.length).toBe(4);
  });

  it('stores imported puzzles and progress efficiently via IndexedDB/memory layer', async () => {
    __resetMemoryStoresForTests();
    const sample = BUILTIN_PUZZLES.slice(0, 3);
    await saveImportedPuzzles(sample);
    const loaded = await loadImportedPuzzles();
    expect(loaded.length).toBe(3);

    const prog = buildUpdatedProgressRecord(undefined, sample[0].id, {
      completed: true,
      mistakes: 0,
      hintsUsed: 1,
      elapsedMs: 4200,
      accuracy: 85,
      now: 123456,
    });
    await savePuzzleProgress(prog);
    const allProg = await loadAllPuzzleProgress();
    expect(allProg.get(sample[0].id)?.completed).toBe(true);
    expect(allProg.get(sample[0].id)?.bestTimeMs).toBe(4200);

    await clearImportedPuzzles();
    expect((await loadImportedPuzzles()).length).toBe(0);
  });

  it('classifies puzzle difficulty bands properly', () => {
    expect(getPuzzleDifficulty(900)).toBe('beginner');
    expect(getPuzzleDifficulty(1400)).toBe('intermediate');
    expect(getPuzzleDifficulty(1800)).toBe('advanced');
    expect(getPuzzleDifficulty(2200)).toBe('expert');
    expect(matchesDifficultyFilter(1450, 'intermediate')).toBe(true);
    expect(matchesDifficultyFilter(1450, 'advanced')).toBe(false);
  });
});

describe('Puzzle Engine — Special Moves, Mistake Explanations & Adaptive Recommender', () => {
  it('supports promotion, castling, and en passant inside puzzles', () => {
    // 1. Promotion puzzle
    const promoPuzzle: PuzzleItem = {
      id: 'spec-promo',
      fen: '4k3/3P4/8/8/8/8/8/4K3 w - - 0 1',
      bestMove: 'd7d8q',
      moves: ['d7d8q'],
      turn: 'w',
      rating: 900,
      themes: ['promotion', 'oneMove'],
      source: 'builtin',
    };
    expect(validatePuzzle(promoPuzzle).valid).toBe(true);
    const promoRes = submitPlayerMove(createPuzzleSession(promoPuzzle), 'd7', 'd8', 'q');
    expect(promoRes.result).toBe('solved');

    // 2. Castling puzzle
    const castlePuzzle: PuzzleItem = {
      id: 'spec-castle',
      fen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1',
      bestMove: 'e1g1',
      moves: ['e1g1'],
      turn: 'w',
      rating: 950,
      themes: ['oneMove'],
      source: 'builtin',
    };
    expect(validatePuzzle(castlePuzzle).valid).toBe(true);
    const castleRes = submitPlayerMove(createPuzzleSession(castlePuzzle), 'e1', 'g1');
    expect(castleRes.result).toBe('solved');
    if (castleRes.result === 'solved') expect(castleRes.move.san).toBe('O-O');

    // 3. En passant puzzle
    const epPuzzle: PuzzleItem = {
      id: 'spec-ep',
      fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2',
      bestMove: 'e5d6',
      moves: ['e5d6'],
      turn: 'w',
      rating: 1000,
      themes: ['enPassant', 'oneMove'],
      source: 'builtin',
    };
    expect(validatePuzzle(epPuzzle).valid).toBe(true);
    const epRes = submitPlayerMove(createPuzzleSession(epPuzzle), 'e5', 'd6');
    expect(epRes.result).toBe('solved');
    if (epRes.result === 'solved') expect(epRes.move.san).toBe('exd6');
  });

  it('explains why a wrong move fails (hanging mate or piece)', () => {
    const p = BUILTIN_PUZZLES.find((x) => x.id === 'pl-m1-backrank')!;
    const s = createPuzzleSession(p);
    const wrong = submitPlayerMove(s, 'g1', 'f1');
    expect(wrong.result).toBe('wrong');
    if (wrong.result !== 'wrong') return;
    expect(wrong.state.feedback.message).toContain('immediate checkmate');

    const exp = explainWrongPuzzleMove(p.fen, wrong.move, p.bestMove);
    expect(exp.reasons.length).toBeGreaterThanOrEqual(1);
  });

  it('recommends unsolved puzzles targeting weak motifs near player rating', () => {
    const prog = new Map<string, { completed: boolean; mistakes: number; hintsUsed: number; bestTimeMs?: number }>();
    // Mark mateIn1 backrank as already mastered cleanly
    prog.set('pl-m1-backrank', { completed: true, mistakes: 0, hintsUsed: 0, bestTimeMs: 2000 });
    // Mark smothered mate as missed previously
    prog.set('pl-m2-smothered', { completed: false, mistakes: 2, hintsUsed: 1 });

    const recs = recommendAdaptivePuzzles(BUILTIN_PUZZLES, prog, {
      targetRating: 1350,
      weakMotifs: ['Missed Mate'],
      puzzleStats: { solvedCount: 5, avgAccuracy: 72, avgTimeMs: 8000 },
      limit: 5,
    });
    expect(recs.length).toBe(5);
    expect(recs[0].puzzle.id).toBe('pl-m2-smothered');
    expect(recs.some((r) => r.puzzle.id === 'pl-m1-backrank')).toBe(false);
  });
});
