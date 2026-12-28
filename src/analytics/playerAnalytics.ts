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

export interface AnalyticsSnapshot {
  gamesAnalyzed: number;
  overallAccuracy: number;
  whiteAccuracy: number;
  blackAccuracy: number;
  phases: Record<GamePhase, PhaseStats>;
  topWeaknesses: Array<{ motif: string; count: number; recommendation: string }>;
  trend: Array<{ label: string; date: string; accuracy: number; opening?: string }>;
  recommendations: string[];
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
): AnalyticsSnapshot {
  if (analyses.length === 0) {
    return {
      gamesAnalyzed: 0,
      overallAccuracy: 0,
      whiteAccuracy: 0,
      blackAccuracy: 0,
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

    trend.push({
      label: `#${idx + 1}`,
      date: new Date(g.timestamp).toLocaleDateString(),
      accuracy: Math.round(gameAcc * 10) / 10,
      opening: g.opening?.name,
    });

    for (const ply of g.analyses) {
      if (trackedSide !== 'both' && ply.move.color !== trackedSide) continue;
      const phase = classifyPlyPhase(ply);
      phases[phase].moves++;
      phaseAccSums[phase] += ply.accuracy;
      phaseLossSums[phase] += ply.winLoss;
      if (ply.classification === 'blunder') phases[phase].blunders++;
      else if (ply.classification === 'mistake') phases[phase].mistakes++;
      else if (ply.classification === 'inaccuracy') phases[phase].inaccuracies++;

      if (['inaccuracy', 'mistake', 'miss', 'blunder'].includes(ply.classification)) {
        for (const tag of ply.coach.tags) {
          motifCounts.set(tag, (motifCounts.get(tag) ?? 0) + 1);
        }
      }
    }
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
    phases,
    topWeaknesses,
    trend,
    recommendations,
  };
}
