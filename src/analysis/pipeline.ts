import type {
  CachedGameAnalysis,
  ClassificationCounts,
  LoadedGame,
  MoveClassification,
  PlayerSummary,
  PlyAnalysis,
  PositionEvaluation,
  Side,
} from '../types/chess';
import type { PositionEvaluator } from '../engine/stockfishWorker';
import { getTerminalEvaluation } from '../engine/stockfishWorker';
import { normalizeFenKey } from '../engine/uci';
import { classifyMove, positionWhiteWin } from './classifier';
import { generateCoachInsight } from './coach';
import { detectGameOpening, lookupBookMove } from './ecoBook';
import { clamp, computePlayerAccuracy, moveAccuracy } from './metrics';
import { uciToSan } from './pgn';

export function emptyCounts(): ClassificationCounts {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    forced: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

export function buildCacheKey(gameId: string, depth: number): string {
  return `${gameId}:d${depth}`;
}

export interface AnalysisProgress {
  completed: number;
  total: number;
  currentFen: string;
  currentDepth: number;
  positions: Record<string, PositionEvaluation>;
  partialAnalyses: PlyAnalysis[];
}

/**
 * Pure post-processing step: given a `LoadedGame` and a map of evaluated FENs,
 * computes every move's win%, accuracy, classification, coach insight, and player summaries.
 */
export function buildGameAnalysis(
  game: LoadedGame,
  positions: Record<string, PositionEvaluation>,
  depth: number,
): CachedGameAnalysis {
  const analyses: PlyAnalysis[] = [];
  const sanHistory: string[] = [];
  let stillInBook = true;

  const allWhiteWins: number[] = [];
  const startEval = positions[normalizeFenKey(game.initialFen)];
  if (startEval) {
    allWhiteWins.push(positionWhiteWin(startEval));
  } else {
    allWhiteWins.push(50);
  }

  for (let i = 0; i < game.moves.length; i++) {
    const move = game.moves[i];
    sanHistory.push(move.san);

    const beforeKey = normalizeFenKey(move.fenBefore);
    const afterKey = normalizeFenKey(move.fenAfter);
    const evalBefore = positions[beforeKey] ?? getTerminalEvaluation(move.fenBefore);
    const evalAfter = positions[afterKey] ?? getTerminalEvaluation(move.fenAfter);

    if (!evalBefore || !evalAfter) {
      // Stop building sequential analyses where evaluation is missing (partial progress)
      break;
    }

    const whiteWinBefore = positionWhiteWin(evalBefore);
    const whiteWinAfter = positionWhiteWin(evalAfter);
    allWhiteWins.push(whiteWinAfter);

    const moverWinBefore = move.color === 'w' ? whiteWinBefore : 100 - whiteWinBefore;
    const moverWinAfter = move.color === 'w' ? whiteWinAfter : 100 - whiteWinAfter;
    const winLoss = clamp(moverWinBefore - moverWinAfter, 0, 100);
    const expectedPointsLost = winLoss / 100;
    const accuracy = moveAccuracy(winLoss);

    const bestMoveUci = evalBefore.lines[0]?.pv[0] ?? null;
    const bestMoveSan = uciToSan(move.fenBefore, bestMoveUci);

    const bookHit = stillInBook ? lookupBookMove(sanHistory, game.initialFen, move.fenAfter) : null;
    if (!bookHit) {
      stillInBook = false;
    }

    const prev = i > 0 ? analyses[i - 1] : undefined;
    const classification: MoveClassification = classifyMove({
      move,
      evalBefore,
      evalAfter,
      expectedPointsLost,
      moverWinBefore,
      moverWinAfter,
      isBookMove: bookHit !== null,
      prevClassification: prev?.classification,
      prevExpectedPointsLost: prev?.expectedPointsLost,
    });

    const coach = generateCoachInsight({
      move,
      classification,
      evalBefore,
      evalAfter,
      bestMoveUci,
      bestMoveSan,
      winLoss,
      opening: bookHit ?? undefined,
    });

    analyses.push({
      ply: move.ply,
      move,
      evalBefore,
      evalAfter,
      whiteWinBefore,
      whiteWinAfter,
      moverWinBefore,
      moverWinAfter,
      winLoss,
      expectedPointsLost,
      accuracy,
      bestMoveUci,
      bestMoveSan,
      opening: bookHit ?? undefined,
      classification,
      coach,
    });
  }

  const summarize = (side: Side): PlayerSummary => {
    const counts = emptyCounts();
    const sideMoves = analyses.filter((a) => a.move.color === side);
    for (const a of sideMoves) {
      counts[a.classification]++;
    }
    const accuracy = computePlayerAccuracy(
      sideMoves.map((a) => ({
        accuracy: a.accuracy,
        whiteWinBefore: a.whiteWinBefore,
        whiteWinAfter: a.whiteWinAfter,
        isForced: a.classification === 'forced',
        ply: a.ply,
      })),
      allWhiteWins,
    );
    const avgLoss =
      sideMoves.length > 0
        ? sideMoves.reduce((sum, a) => sum + a.winLoss, 0) / sideMoves.length
        : 0;

    return {
      name: side === 'w' ? game.metadata.white : game.metadata.black,
      rating: side === 'w' ? game.metadata.whiteElo : game.metadata.blackElo,
      accuracy: Math.round(accuracy * 10) / 10,
      counts,
      averageWinLoss: Math.round(avgLoss * 10) / 10,
    };
  };

  const detectedOpening = detectGameOpening(
    game.moves.map((m) => m.san),
    game.initialFen,
  );
  const opening =
    detectedOpening ??
    (game.metadata.eco && game.metadata.opening
      ? { eco: game.metadata.eco, name: game.metadata.opening }
      : undefined);

  return {
    cacheKey: buildCacheKey(game.id, depth),
    gameId: game.id,
    depth,
    timestamp: Date.now(),
    positions,
    analyses,
    whiteSummary: summarize('w'),
    blackSummary: summarize('b'),
    opening,
  };
}

/**
 * Evaluates all unique positions in `game` using `engine` (resuming smoothly from `existingPositions`).
 */
export async function analyzeGame(
  game: LoadedGame,
  engine: PositionEvaluator,
  depth: number,
  options: {
    multiPv?: number;
    existingPositions?: Record<string, PositionEvaluation>;
    signal?: AbortSignal;
    onProgress?: (progress: AnalysisProgress) => void;
  } = {},
): Promise<CachedGameAnalysis> {
  const multiPv = options.multiPv ?? 3;
  const positions: Record<string, PositionEvaluation> = { ...(options.existingPositions ?? {}) };

  // Collect unique FENs in chronological game order
  const uniqueFens: Array<{ key: string; fen: string }> = [];
  const seen = new Set<string>();
  const addFen = (fen: string) => {
    const key = normalizeFenKey(fen);
    if (!seen.has(key)) {
      seen.add(key);
      uniqueFens.push({ key, fen });
    }
  };
  addFen(game.initialFen);
  for (const m of game.moves) {
    addFen(m.fenAfter);
  }

  let completed = 0;
  for (const item of uniqueFens) {
    if (options.signal?.aborted) {
      throw new DOMException('Analysis aborted', 'AbortError');
    }

    const cached = positions[item.key];
    if (cached && (cached.isTerminal || cached.depth >= depth)) {
      completed++;
      continue;
    }

    const terminal = getTerminalEvaluation(item.fen);
    if (terminal) {
      positions[item.key] = terminal;
      completed++;
      options.onProgress?.({
        completed,
        total: uniqueFens.length,
        currentFen: item.fen,
        currentDepth: 0,
        positions: { ...positions },
        partialAnalyses: buildGameAnalysis(game, positions, depth).analyses,
      });
      continue;
    }

    const evalResult = await engine.evaluatePosition(
      item.fen,
      depth,
      multiPv,
      (partial) => {
        // Avoid expensive full-game buildGameAnalysis rebuilds on every intermediate depth tick
        options.onProgress?.({
          completed,
          total: uniqueFens.length,
          currentFen: item.fen,
          currentDepth: partial.depth,
          positions: { ...positions },
          partialAnalyses: [],
        });
      },
      options.signal,
    );

    positions[item.key] = evalResult;
    completed++;
    options.onProgress?.({
      completed,
      total: uniqueFens.length,
      currentFen: item.fen,
      currentDepth: evalResult.depth,
      positions: { ...positions },
      partialAnalyses: buildGameAnalysis(game, positions, depth).analyses,
    });
  }

  return buildGameAnalysis(game, positions, depth);
}
