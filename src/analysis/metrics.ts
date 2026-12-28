import type { EvalScore, Side } from '../types/chess';

export const CP_CAP = 1000;
export const MATE_BASE_CP = 1200;
export const MATE_MAX_CP = 2000;

export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Converts an EvalScore (from White's perspective) to a finite centipawn number
 * suitable for win% calculations.
 *
 * Non-mate centipawn scores are capped to [-1000, 1000].
 * Mate scores map strictly beyond CP_CAP into [1200..2000] (or [-2000..-1200]):
 *   - Mate in 1  -> +1960
 *   - Mate in 5  -> +1800
 *   - Mate in 20 -> +1200
 */
export function evalToCp(score: EvalScore): number {
  if (score.type === 'cp') {
    return clamp(score.value, -CP_CAP, CP_CAP);
  }
  const sign = score.value >= 0 ? 1 : -1;
  const dist = Math.abs(score.value);
  if (dist === 0) {
    return sign * MATE_MAX_CP;
  }
  const clampedDist = clamp(dist, 1, 20);
  const magnitude = Math.max(MATE_BASE_CP, MATE_MAX_CP - clampedDist * 40);
  return sign * magnitude;
}

/**
 * Formats an EvalScore for UI display (White's perspective, e.g., "+1.45", "-0.30", "M3", "-M2").
 */
export function formatEval(score: EvalScore | null | undefined): string {
  if (!score) return '—';
  if (score.type === 'mate') {
    if (score.value === 0) return '#';
    return score.value > 0 ? `M${score.value}` : `-M${Math.abs(score.value)}`;
  }
  const pawns = score.value / 100;
  if (Math.abs(pawns) < 0.005) return '0.00';
  return pawns > 0 ? `+${pawns.toFixed(2)}` : pawns.toFixed(2);
}

/**
 * Open-source Lichess winning chances formula (0..100%).
 * Returns White's expected win% from White-perspective centipawns.
 */
export function winPercent(cp: number): number {
  const clamped = clamp(cp, -MATE_MAX_CP, MATE_MAX_CP);
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

/**
 * Returns win% (0..100) from the specified player's perspective.
 */
export function winPercentForSide(score: EvalScore, side: Side): number {
  const whiteWin = winPercent(evalToCp(score));
  return side === 'w' ? whiteWin : 100 - whiteWin;
}

/**
 * Open-source Lichess per-move accuracy formula (0..100%).
 * `winLoss` is expected win% dropped by the mover (clamped >= 0).
 */
export function moveAccuracy(winLoss: number): number {
  const d = Math.max(0, winLoss);
  return clamp(103.1668 * Math.exp(-0.04354 * d) - 3.1669, 0, 100);
}

/**
 * Returns true if two EvalScores represent an equally good mate distance/eval within epsilon.
 */
export function isEqualOrBetterForSide(
  candidate: EvalScore,
  best: EvalScore,
  side: Side,
): boolean {
  const dir = side === 'w' ? 1 : -1;
  const cMate = candidate.type === 'mate' ? dir * candidate.value : null;
  const bMate = best.type === 'mate' ? dir * best.value : null;

  if (bMate !== null && bMate > 0) {
    // Best is a forced win for mover: candidate must also be a forced win as fast or faster
    return cMate !== null && cMate > 0 && cMate <= bMate;
  }
  if (cMate !== null && cMate > 0) return true;
  if (bMate !== null && bMate < 0) {
    // Best is getting mated: losing slower (larger |mate|) or escaping mate is as good/better
    if (cMate === null) return true;
    return cMate > 0 || Math.abs(cMate) >= Math.abs(bMate);
  }
  if (cMate !== null && cMate < 0) return false;
  return dir * (candidate as { type: 'cp'; value: number }).value >=
    dir * (best as { type: 'cp'; value: number }).value - 1;
}

export interface PlayerMoveMetric {
  accuracy: number;
  whiteWinBefore: number;
  whiteWinAfter: number;
  isForced?: boolean;
  /** Optional 1-based ply index matching allWhiteWins[ply] directly */
  ply?: number;
}

function stdDev(values: number[]): number {
  if (values.length <= 1) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Computes overall player accuracy (0..100) by blending:
 *   1. A volatility-weighted mean (positions where win% fluctuates sharply matter more)
 *   2. A harmonic mean (a huge blunder meaningfully pulls the score down)
 *
 * `allWhiteWins` is the full game sequence of White's win% [start, afterPly1, afterPly2, ...].
 * Forced moves (only 1 legal move) are excluded when other moves exist.
 */
export function computePlayerAccuracy(
  playerMoves: PlayerMoveMetric[],
  allWhiteWins?: number[],
): number {
  const nonForced = playerMoves.filter((m) => !m.isForced);
  const sample = nonForced.length > 0 ? nonForced : playerMoves;
  if (sample.length === 0) return 100;

  // Build weights from volatility around each move
  const windowSize = 4;
  const winSeries =
    allWhiteWins && allWhiteWins.length >= 2
      ? allWhiteWins
      : sample.flatMap((m) => [m.whiteWinBefore, m.whiteWinAfter]);

  let weightedSum = 0;
  let totalWeight = 0;
  let harmonicDenom = 0;

  for (let i = 0; i < sample.length; i++) {
    const m = sample[i];
    // Compute local volatility window from game series or move delta fallback
    let volatility = Math.abs(m.whiteWinAfter - m.whiteWinBefore);
    if (allWhiteWins && allWhiteWins.length >= 3) {
      const approxIdx =
        m.ply !== undefined
          ? clamp(m.ply, 0, winSeries.length - 1)
          : Math.min(
              winSeries.length - 1,
              Math.round((i / Math.max(1, sample.length - 1)) * (winSeries.length - 1)),
            );
      const start = Math.max(0, approxIdx - Math.floor(windowSize / 2));
      const end = Math.min(winSeries.length, start + windowSize + 1);
      volatility = Math.max(volatility, stdDev(winSeries.slice(start, end)));
    }
    const weight = clamp(volatility, 0.5, 12);
    const acc = clamp(m.accuracy, 0, 100);

    weightedSum += acc * weight;
    totalWeight += weight;

    // Guard against division by zero while still harshly penalizing 0% blunders
    harmonicDenom += 1 / Math.max(acc, 1);
  }

  const volatilityWeightedMean = totalWeight > 0 ? weightedSum / totalWeight : 100;
  const harmonicMean = sample.length / harmonicDenom;
  return clamp((volatilityWeightedMean + harmonicMean) / 2, 0, 100);
}

/**
 * Returns the vertical bar height percentage (0..100) for White.
 * Uses win% so the bar smoothly reflects practical advantage.
 */
export function evalBarWhiteHeight(score: EvalScore | null | undefined): number {
  if (!score) return 50;
  return clamp(winPercent(evalToCp(score)), 3, 97);
}
