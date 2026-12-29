import type {
  GameMove,
  MoveClassification,
  PositionEvaluation,
  Side,
} from '../types/chess';
import {
  evalToCp,
  isEqualOrBetterForSide,
  winPercent,
  winPercentForSide,
} from './metrics';
import { isNonPawnPieceSacrifice } from './tactics';

export interface ClassificationThresholds {
  bookMaxEpl: number;
  openingSacMaxEpl: number;
  brilliantMaxEpl: number;
  greatGapWinPct: number;
  excellentMaxEpl: number;
  goodMaxEpl: number;
  inaccuracyMaxEpl: number;
  mistakeMaxEpl: number;
}

export const DEFAULT_CLASSIFICATION_THRESHOLDS: ClassificationThresholds = {
  bookMaxEpl: 0.08,
  openingSacMaxEpl: 0.02,
  brilliantMaxEpl: 0.02,
  greatGapWinPct: 15,
  excellentMaxEpl: 0.02,
  goodMaxEpl: 0.05,
  inaccuracyMaxEpl: 0.1,
  mistakeMaxEpl: 0.2,
};

export interface ClassificationContext {
  move: GameMove;
  evalBefore: PositionEvaluation;
  evalAfter: PositionEvaluation;
  /** Expected points lost (0..1) from mover's perspective */
  expectedPointsLost: number;
  /** Mover win% before the move (0..100) */
  moverWinBefore: number;
  /** Mover win% after the move (0..100) */
  moverWinAfter: number;
  /** Whether the move sequence up to this ply matches the bundled ECO book */
  isBookMove: boolean;
  /** Classification of the immediately preceding opponent move, if any */
  prevClassification?: MoveClassification;
  /** Expected points lost by the opponent on the preceding move */
  prevExpectedPointsLost?: number;
  /** Optional override hook for testing pure logic without board parsing */
  isSacrificeOverride?: boolean;
  /** Optional configurable thresholds (defaults to DEFAULT_CLASSIFICATION_THRESHOLDS) */
  thresholds?: Partial<ClassificationThresholds>;
}

function getBestScore(evalPos: PositionEvaluation) {
  return evalPos.lines[0]?.score ?? null;
}

function getLineWinForSide(evalPos: PositionEvaluation, lineIndex: number, side: Side): number | null {
  const line = evalPos.lines[lineIndex];
  if (!line) return null;
  return winPercentForSide(line.score, side);
}

/**
 * Classifies a single move using Chess.com Classification V2 inspired thresholds
 * on top of the open-source Expected Points (Lichess Win%) model.
 */
export function classifyMove(ctx: ClassificationContext): MoveClassification {
  const {
    move,
    evalBefore,
    evalAfter,
    expectedPointsLost,
    moverWinBefore,
    moverWinAfter,
    isBookMove,
    prevClassification,
    prevExpectedPointsLost,
  } = ctx;

  // 1. Forced: only one legal move available
  if (move.legalMoveCount === 1) {
    return 'forced';
  }

  const bestLine = evalBefore.lines[0];
  const bestUci = bestLine?.pv[0] ?? null;
  const bestScore = getBestScore(evalBefore);
  const afterScore = getBestScore(evalAfter);
  const isTopMove = bestUci !== null && move.uci === bestUci;
  const isTiedOrBetter =
    bestScore !== null && afterScore !== null
      ? isEqualOrBetterForSide(afterScore, bestScore, move.color)
      : false;

  const t: ClassificationThresholds = {
    ...DEFAULT_CLASSIFICATION_THRESHOLDS,
    ...(ctx.thresholds ?? {}),
  };

  // 2. Book opening move (skip if somehow dropping massive expected points)
  if (isBookMove && expectedPointsLost <= t.bookMaxEpl) {
    // Allow iconic near-best opening piece sacrifices (like Fried Liver Nxf7) to qualify as Brilliant
    const isOpeningSac =
      expectedPointsLost <= t.openingSacMaxEpl &&
      moverWinBefore < 95 &&
      moverWinAfter >= 45 &&
      (ctx.isSacrificeOverride ?? isNonPawnPieceSacrifice(move));
    if (!isOpeningSac) {
      return 'book';
    }
  }

  // 3. Brilliant (!!): sound non-pawn piece sacrifice, near-best, not already crushing
  const nearBest = isTopMove || isTiedOrBetter || expectedPointsLost <= t.brilliantMaxEpl;
  if (nearBest && moverWinBefore < 95 && moverWinAfter >= 42) {
    const isSac = ctx.isSacrificeOverride ?? isNonPawnPieceSacrifice(move);
    if (isSac) {
      return 'brilliant';
    }
  }

  // 4. Great (!): critical turning-point move — virtually the only good option
  const pv1Win = getLineWinForSide(evalBefore, 0, move.color);
  const pv2Win = getLineWinForSide(evalBefore, 1, move.color);
  if (
    (isTopMove || isTiedOrBetter || expectedPointsLost <= 0.015) &&
    pv1Win !== null &&
    pv2Win !== null
  ) {
    const gap = pv1Win - pv2Win;
    // Only award Great when PV2 is clearly worse (not already winning with tons of moves)
    if (gap >= t.greatGapWinPct && pv2Win < 82 && pv1Win >= 35) {
      return 'great';
    }
  }

  // 5. Exact Best (★)
  if (isTopMove || isTiedOrBetter || expectedPointsLost <= 0.0005) {
    return 'best';
  }

  // 6. Miss (✗): opponent just made a Mistake/Blunder leaving a clear winning opportunity,
  // and mover failed to capitalize (falling back to roughly equal/slightly worse, or throwing away a forced mate)
  const opponentErred =
    prevClassification === 'mistake' ||
    prevClassification === 'blunder' ||
    (prevExpectedPointsLost !== undefined && prevExpectedPointsLost >= t.inaccuracyMaxEpl);

  const moverHadForcedMate =
    bestScore !== null &&
    bestScore.type === 'mate' &&
    (move.color === 'w' ? bestScore.value > 0 : bestScore.value < 0);

  const moverStillHasForcedMate =
    afterScore !== null &&
    afterScore.type === 'mate' &&
    (move.color === 'w' ? afterScore.value > 0 : afterScore.value < 0);

  if (opponentErred && expectedPointsLost >= t.inaccuracyMaxEpl) {
    const droppedClearWinToEqualOrSlightlyWorse =
      moverWinBefore >= 65 && moverWinAfter <= 62 && moverWinAfter >= 28;
    const missedMateToNonMate =
      moverHadForcedMate && !moverStillHasForcedMate && moverWinAfter >= 28 && moverWinAfter <= 75;

    if (droppedClearWinToEqualOrSlightlyWorse || missedMateToNonMate) {
      return 'miss';
    }
  }

  // 7. Standard Expected Points Lost thresholds (Classification V2)
  if (expectedPointsLost <= t.excellentMaxEpl) return 'excellent';
  if (expectedPointsLost <= t.goodMaxEpl) return 'good';
  if (expectedPointsLost <= t.inaccuracyMaxEpl) return 'inaccuracy';
  if (expectedPointsLost <= t.mistakeMaxEpl) return 'mistake';
  return 'blunder';
}

/**
 * Computes White win% (0..100) from a PositionEvaluation.
 */
export function positionWhiteWin(evalPos: PositionEvaluation): number {
  const best = evalPos.lines[0]?.score;
  if (!best) return 50;
  return winPercent(evalToCp(best));
}
