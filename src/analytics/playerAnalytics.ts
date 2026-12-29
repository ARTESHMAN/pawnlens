import type { CachedGameAnalysis, PlyAnalysis, Side } from '../types/chess';
import { materialForSide } from '../analysis/tactics';
import { Chess } from 'chess.js';

export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export interface PhaseStats {
  moves: number;
  avgAccuracy: number;
  avgWinLoss: number;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
}

import { evalToCp } from '../analysis/metrics';

export interface AnalyticsSnapshot {
  gamesAnalyzed: number;
  overallAccuracy: number;
  whiteAccuracy: number;
  blackAccuracy: number;
  /** Average Centipawn Loss across tracked moves */
  averageCpl: number;
  /** Percentage of moves that were blunders (0..100) */
  blunderRate: number;
  /** Percentage of moves that were mistakes (0..100) */
  mistakeRate: number;
  /** Estimated practical skill tier based on ACPL — explicitly separate from official Elo */
  estimatedStrengthLabel: string;
  /** Optional puzzle stats merged from local puzzle store */
  puzzleSuccessRate: number | null;
  puzzleSolvedCount: number;
  phases: Record<GamePhase, PhaseStats>;
  topWeaknesses: Array<{ motif: string; count: number; recommendation: string }>;
  trend: Array<{ label: string; date: string; accuracy: number; acpl?: number; opening?: string }>;
  recommendations: string[];
}

export function estimateStrengthFromAcpl(acpl: number): string {
  if (acpl <= 20) return 'Master-level precision (est. 2100+)';
  if (acpl <= 38) return 'Advanced club (est. 1700–2050)';
  if (acpl <= 62) return 'Intermediate (est. 1300–1699)';
  if (acpl <= 95) return 'Developing player (est. 900–1299)';
  return 'Beginner tier (est. <900)';
}

export interface PlayerPuzzleMetrics {
  solvedCount: number;
  attemptedCount: number;
  avgAccuracy: number | null;
}

export function computePlyCpl(ply: PlyAnalysis): number {
  const before = ply.evalBefore.lines[0]?.score;
  const after = ply.evalAfter.lines[0]?.score;
  if (!before || !after) return 0;
  const dir = ply.move.color === 'w' ? 1 : -1;
  const diff = dir * (evalToCp(before) - evalToCp(after));
  return Math.max(0, Math.min(1000, Math.round(diff)));
}

export function classifyPlyPhase(ply: PlyAnalysis): GamePhase {
  if (ply.classification === 'book' || ply.move.moveNumber <= 10) {
    return 'opening';
  }
  try {
    const board = new Chess(ply.move.fenBefore);
    const totalNonKing = materialForSide(board, 'w') + materialForSide(board, 'b');
    // Fewer than ~26 points total material (e.g. queens off + a couple minor/rooks) -> endgame
    if (totalNonKing <= 26 || ply.move.moveNumber >= 35) {
      return 'endgame';
    }
  } catch {
    if (ply.move.moveNumber >= 35) return 'endgame';
  }
  return 'middlegame';
}

function emptyPhase(): PhaseStats {
  return { moves: 0, avgAccuracy: 0, avgWinLoss: 0, blunders: 0, mistakes: 0, inaccuracies: 0 };
}

function recommendationForMotif(motif: string): string {
  switch (motif) {
    case 'Hanging Piece':
      return 'Practice blunder-check puzzles (beginner/intermediate tactics) and scan undefended pieces before every move.';
    case 'Missed Mate':
    case 'Allows Mate':
      return 'Drill Mate-in-1 and Mate-in-2 puzzles in the Training Hub to sharpen forcing calculation.';
    case 'Fork':
      return 'Focus on knight and queen fork puzzles in Tactical Puzzles.';
    case 'Missed Tactic':
      return 'Review your Mistake Repetition queue and solve 5 daily tactical puzzles.';
    default:
      return `Review positions tagged "${motif}" inside Retry Mistakes.`;
  }
}

/**
 * Computes comprehensive player performance analytics across all cached analyzed games.
 */
export function computePlayerAnalytics(
  analyses: CachedGameAnalysis[],
  targetUsername?: string,
  puzzleMetrics?: PlayerPuzzleMetrics,
): AnalyticsSnapshot {
  const puzzleSuccessRate =
    puzzleMetrics && puzzleMetrics.attemptedCount > 0
      ? Math.round((puzzleMetrics.solvedCount / puzzleMetrics.attemptedCount) * 1000) / 10
      : null;

  if (analyses.length === 0) {
    return {
      gamesAnalyzed: 0,
      overallAccuracy: 0,
      whiteAccuracy: 0,
      blackAccuracy: 0,
      averageCpl: 0,
      blunderRate: 0,
      mistakeRate: 0,
      estimatedStrengthLabel: 'Insufficient data',
      puzzleSuccessRate,
      puzzleSolvedCount: puzzleMetrics?.solvedCount ?? 0,
      phases: { opening: emptyPhase(), middlegame: emptyPhase(), endgame: emptyPhase() },
      topWeaknesses: [],
      trend: [],
      recommendations: ['Analyze one or more of your games to unlock personalized analytics and weakness detection.'],
    };
  }

  const lowerUser = targetUsername?.trim().toLowerCase() ?? '';
  const phaseAccSums: Record<GamePhase, number> = { opening: 0, middlegame: 0, endgame: 0 };
  const phaseLossSums: Record<GamePhase, number> = { opening: 0, middlegame: 0, endgame: 0 };
  const phases: Record<GamePhase, PhaseStats> = {
    opening: emptyPhase(),
    middlegame: emptyPhase(),
    endgame: emptyPhase(),
  };
  const motifCounts = new Map<string, number>();

  let whiteSum = 0;
  let whiteCount = 0;
  let blackSum = 0;
  let blackCount = 0;
  let totalTrackedMoves = 0;
  let totalCplSum = 0;
  let totalBlunders = 0;
  let totalMistakes = 0;

  const sorted = [...analyses].sort((a, b) => a.timestamp - b.timestamp);
  const trend: AnalyticsSnapshot['trend'] = [];

  for (let idx = 0; idx < sorted.length; idx++) {
    const g = sorted[idx];
    let trackedSide: Side | 'both' = 'both';
    if (lowerUser) {
      if (g.whiteSummary.name.toLowerCase() === lowerUser) trackedSide = 'w';
      else if (g.blackSummary.name.toLowerCase() === lowerUser) trackedSide = 'b';
    }

    if (trackedSide === 'w' || trackedSide === 'both') {
      whiteSum += g.whiteSummary.accuracy;
      whiteCount++;
    }
    if (trackedSide === 'b' || trackedSide === 'both') {
      blackSum += g.blackSummary.accuracy;
      blackCount++;
    }

    const gameAcc =
      trackedSide === 'w'
        ? g.whiteSummary.accuracy
        : trackedSide === 'b'
          ? g.blackSummary.accuracy
          : (g.whiteSummary.accuracy + g.blackSummary.accuracy) / 2;

    let gameCplSum = 0;
    let gameTrackedMoves = 0;

    for (const ply of g.analyses) {
      if (trackedSide !== 'both' && ply.move.color !== trackedSide) continue;
      const cpl = computePlyCpl(ply);
      gameCplSum += cpl;
      gameTrackedMoves++;
      totalCplSum += cpl;
      totalTrackedMoves++;

      const phase = classifyPlyPhase(ply);
      phases[phase].moves++;
      phaseAccSums[phase] += ply.accuracy;
      phaseLossSums[phase] += ply.winLoss;
      if (ply.classification === 'blunder') {
        phases[phase].blunders++;
        totalBlunders++;
      } else if (ply.classification === 'mistake') {
        phases[phase].mistakes++;
        totalMistakes++;
      } else if (ply.classification === 'inaccuracy') {
        phases[phase].inaccuracies++;
      }

      if (['inaccuracy', 'mistake', 'miss', 'blunder'].includes(ply.classification)) {
        for (const tag of ply.coach.tags) {
          motifCounts.set(tag, (motifCounts.get(tag) ?? 0) + 1);
        }
      }
    }

    trend.push({
      label: `#${idx + 1}`,
      date: new Date(g.timestamp).toLocaleDateString(),
      accuracy: Math.round(gameAcc * 10) / 10,
      acpl: gameTrackedMoves > 0 ? Math.round(gameCplSum / gameTrackedMoves) : 0,
      opening: g.opening?.name,
    });
  }

  for (const ph of ['opening', 'middlegame', 'endgame'] as GamePhase[]) {
    const cnt = phases[ph].moves;
    if (cnt > 0) {
      phases[ph].avgAccuracy = Math.round((phaseAccSums[ph] / cnt) * 10) / 10;
      phases[ph].avgWinLoss = Math.round((phaseLossSums[ph] / cnt) * 10) / 10;
    }
  }

  const whiteAccuracy = whiteCount > 0 ? Math.round((whiteSum / whiteCount) * 10) / 10 : 0;
  const blackAccuracy = blackCount > 0 ? Math.round((blackSum / blackCount) * 10) / 10 : 0;
  const overallAccuracy =
    whiteCount + blackCount > 0
      ? Math.round(((whiteSum + blackSum) / (whiteCount + blackCount)) * 10) / 10
      : 0;
  const averageCpl = totalTrackedMoves > 0 ? Math.round(totalCplSum / totalTrackedMoves) : 0;
  const blunderRate =
    totalTrackedMoves > 0 ? Math.round((totalBlunders / totalTrackedMoves) * 1000) / 10 : 0;
  const mistakeRate =
    totalTrackedMoves > 0 ? Math.round((totalMistakes / totalTrackedMoves) * 1000) / 10 : 0;
  const estimatedStrengthLabel =
    totalTrackedMoves > 0 ? estimateStrengthFromAcpl(averageCpl) : 'Insufficient data';

  const topWeaknesses = Array.from(motifCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([motif, count]) => ({
      motif,
      count,
      recommendation: recommendationForMotif(motif),
    }));

  const recommendations: string[] = [];
  const phaseList: Array<{ name: string; stats: PhaseStats }> = [
    { name: 'Opening', stats: phases.opening },
    { name: 'Middlegame', stats: phases.middlegame },
    { name: 'Endgame', stats: phases.endgame },
  ].filter((p) => p.stats.moves > 0);
  phaseList.sort((a, b) => a.stats.avgAccuracy - b.stats.avgAccuracy);

  if (phaseList.length > 0) {
    const weakest = phaseList[0];
    if (weakest.name === 'Endgame') {
      recommendations.push(
        `Your endgame accuracy (${weakest.stats.avgAccuracy}%) trails other phases — practice Endgame Drills in the Training Hub.`,
      );
    } else if (weakest.name === 'Opening') {
      recommendations.push(
        `Your opening accuracy (${weakest.stats.avgAccuracy}%) is your lowest phase — drill core lines in Opening Training.`,
      );
    } else {
      recommendations.push(
        `Most rating leaks happen in the middlegame (${weakest.stats.avgAccuracy}% accuracy) — solve daily tactical puzzles.`,
      );
    }
  }

  if (topWeaknesses.length > 0) {
    recommendations.push(topWeaknesses[0].recommendation);
  }
  if (Math.abs(whiteAccuracy - blackAccuracy) >= 8 && whiteCount > 0 && blackCount > 0) {
    const weakerColor = whiteAccuracy < blackAccuracy ? 'White' : 'Black';
    recommendations.push(
      `Your accuracy as ${weakerColor} is noticeably lower — filter Retry Mistakes & Opening Training for ${weakerColor}.`,
    );
  }

  return {
    gamesAnalyzed: sorted.length,
    overallAccuracy,
    whiteAccuracy,
    blackAccuracy,
    averageCpl,
    blunderRate,
    mistakeRate,
    estimatedStrengthLabel,
    puzzleSuccessRate,
    puzzleSolvedCount: puzzleMetrics?.solvedCount ?? 0,
    phases,
    topWeaknesses,
    trend,
    recommendations,
  };
}
