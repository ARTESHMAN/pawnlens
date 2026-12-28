import { Chess, type Square } from 'chess.js';
import type {
  CoachInsight,
  GameMove,
  MoveClassification,
  PositionEvaluation,
} from '../types/chess';
import { formatEval } from './metrics';
import { uciPvToSan } from './pgn';
import {
  PIECE_NAMES,
  detectsFork,
  findHangingPieces,
  materialForPerspective,
  oppositeSide,
} from './tactics';

export interface CoachInput {
  move: GameMove;
  classification: MoveClassification;
  evalBefore: PositionEvaluation;
  evalAfter: PositionEvaluation;
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  winLoss: number;
  opening?: { eco: string; name: string };
}

/**
 * Generates plain-English, rule-based coaching commentary comparing the played move
 * against the engine's best move and detecting concrete tactical motifs.
 * Requires zero external LLM API keys.
 */
export function generateCoachInsight(input: CoachInput): CoachInsight {
  const {
    move,
    classification,
    evalBefore,
    evalAfter,
    bestMoveUci,
    bestMoveSan,
    winLoss,
    opening,
  } = input;

  const tags: string[] = [];
  const chessBefore = new Chess(move.fenBefore);
  const chessAfter = new Chess(move.fenAfter);
  const opp = oppositeSide(move.color);
  const sideLabel = move.color === 'w' ? 'White' : 'Black';
  const oppLabel = opp === 'w' ? 'White' : 'Black';

  const bestScore = evalBefore.lines[0]?.score;
  const afterScore = evalAfter.lines[0]?.score;

  const playedIsMateForMover =
    afterScore?.type === 'mate' && (move.color === 'w' ? afterScore.value > 0 : afterScore.value < 0);
  const bestIsMateForMover =
    bestScore?.type === 'mate' && (move.color === 'w' ? bestScore.value > 0 : bestScore.value < 0);
  const allowedMateForOpp =
    afterScore?.type === 'mate' && (move.color === 'w' ? afterScore.value < 0 : afterScore.value > 0);
  const wasAlreadyMated =
    bestScore?.type === 'mate' && (move.color === 'w' ? bestScore.value < 0 : bestScore.value > 0);

  if (chessAfter.isCheckmate()) tags.push('Checkmate');
  else if (chessAfter.isCheck()) tags.push('Check');

  if (move.captured) tags.push('Capture');
  if (move.promotion) tags.push('Promotion');

  // Fork detection on played move
  const forkTargets = detectsFork(chessAfter, move.to as Square, move.color);
  if (forkTargets.length >= 2) {
    tags.push('Fork');
  }

  // Hanging pieces created by played move
  const hangingBeforeSquares = new Set(
    findHangingPieces(chessBefore, move.color).map((h) => h.square),
  );
  const hangingAfter = findHangingPieces(chessAfter, move.color);
  const newlyHanging = hangingAfter.filter(
    (h) => h.value >= 3 && (!hangingBeforeSquares.has(h.square) || h.square === move.to),
  );

  // Material delta: compare material along best PV (first 3 plies) vs played PV (first 3 plies)
  const currentMat = materialForPerspective(move.fenAfter, move.color);
  const beforeMat = materialForPerspective(move.fenBefore, move.color);
  const materialDelta = currentMat - beforeMat;

  // Opponent threat from evalAfter PV1
  const oppReplyUcis = evalAfter.lines[0]?.pv ?? [];
  const oppReplySans = uciPvToSan(move.fenAfter, oppReplyUcis, 4);
  let threat: string | undefined;

  if (oppReplySans.length > 0 && ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(classification)) {
    const firstReply = oppReplyUcis[0];
    if (allowedMateForOpp && afterScore?.type === 'mate') {
      threat = `${oppLabel} now has a forced checkmate in ${Math.abs(afterScore.value)} starting with ${oppReplySans[0]}.`;
    } else if (firstReply && firstReply.length >= 4) {
      const targetPiece = chessAfter.get(firstReply.slice(2, 4) as Square);
      if (targetPiece && targetPiece.color === move.color) {
        threat = `${oppLabel} can play ${oppReplySans[0]} to win your ${PIECE_NAMES[targetPiece.type]} on ${firstReply.slice(2, 4)}.`;
      } else {
        threat = `${oppLabel} punishes this with ${oppReplySans.slice(0, 3).join(' ')}.`;
      }
    }
  }

  // Best move explanation
  let bestMoveReason: string | undefined;
  if (bestMoveUci && bestMoveSan && bestMoveUci !== move.uci) {
    const bestBoard = new Chess(move.fenBefore);
    try {
      const bm = bestBoard.move({
        from: bestMoveUci.slice(0, 2),
        to: bestMoveUci.slice(2, 4),
        promotion: bestMoveUci.length > 4 ? bestMoveUci[4] : undefined,
      });
      if (bm) {
        const bestPvSans = uciPvToSan(move.fenBefore, evalBefore.lines[0]?.pv ?? [], 4);
        const bestFork = detectsFork(bestBoard, bm.to as Square, move.color);
        if (bestIsMateForMover && bestScore?.type === 'mate') {
          bestMoveReason = `${bestMoveSan} led to a forced checkmate in ${Math.abs(bestScore.value)} (${bestPvSans.join(' ')}).`;
        } else if (bestBoard.isCheckmate()) {
          bestMoveReason = `${bestMoveSan} was immediate checkmate!`;
        } else if (bestFork.length >= 2) {
          bestMoveReason = `${bestMoveSan} forks the ${bestFork.join(' and ')}.`;
        } else if (bm.captured) {
          const capName = PIECE_NAMES[bm.captured];
          bestMoveReason = `${bestMoveSan} wins material by capturing the ${capName} on ${bm.to} (line: ${bestPvSans.join(' ')}).`;
        } else if (bestBoard.isCheck()) {
          bestMoveReason = `${bestMoveSan} keeps the initiative with check (line: ${bestPvSans.join(' ')}).`;
        } else {
          bestMoveReason = `${bestMoveSan} was stronger, keeping the eval at ${formatEval(bestScore)} (line: ${bestPvSans.join(' ')}).`;
        }
      }
    } catch {
      bestMoveReason = `${bestMoveSan} was the engine's top choice (${formatEval(bestScore)}).`;
    }
  }

  // Populate specific tactical tags & craft headline/summary
  if (classification === 'brilliant') {
    tags.unshift('Sacrifice');
    return {
      headline: `${move.san} is Brilliant!`,
      summary: `A bold piece sacrifice that stays completely sound! Even though material looks offered, ${sideLabel} keeps full compensation (${formatEval(afterScore)}).`,
      tags: Array.from(new Set(tags)),
      materialDelta,
    };
  }

  if (classification === 'great') {
    tags.unshift('Only Move');
    const secondScore = evalBefore.lines[1]?.score;
    const altNote = secondScore
      ? ` Alternatives dropped sharply to ${formatEval(secondScore)}.`
      : '';
    return {
      headline: `${move.san} is a Great Move!`,
      summary: `Critical moment found! ${move.san} was virtually the only move holding the position (${formatEval(afterScore)}).${altNote}`,
      tags: Array.from(new Set(tags)),
      materialDelta,
    };
  }

  if (classification === 'forced') {
    return {
      headline: `${move.san} was forced`,
      summary: `This was the only legal move available for ${sideLabel}.`,
      tags: Array.from(new Set(tags)),
      materialDelta,
    };
  }

  if (classification === 'book') {
    return {
      headline: opening ? `${opening.eco}: ${opening.name}` : `Book move: ${move.san}`,
      summary: `${move.san} follows established opening theory.`,
      tags: ['Opening Theory'],
      materialDelta,
    };
  }

  if (classification === 'best') {
    if (chessAfter.isCheckmate()) {
      return {
        headline: `Checkmate! ${move.san}`,
        summary: `${sideLabel} finishes the game cleanly with checkmate.`,
        tags: Array.from(new Set(tags)),
        materialDelta,
      };
    }
    if (playedIsMateForMover && afterScore?.type === 'mate') {
      tags.push('Forced Mate');
      return {
        headline: `${move.san} finds mate in ${Math.abs(afterScore.value)}!`,
        summary: `Precision play — ${sideLabel} keeps a forced checkmating attack.`,
        tags: Array.from(new Set(tags)),
        materialDelta,
      };
    }
    return {
      headline: `${move.san} is the best move`,
      summary:
        forkTargets.length >= 2
          ? `Strong tactic! ${move.san} forks the ${forkTargets.join(' and ')}.`
          : `Top engine choice, maintaining the evaluation at ${formatEval(afterScore)}.`,
      tags: Array.from(new Set(tags)),
      materialDelta,
    };
  }

  if (classification === 'excellent' || classification === 'good') {
    return {
      headline: `${move.san} is ${classification === 'excellent' ? 'excellent' : 'a good move'}`,
      summary: `Solid play losing only ${winLoss.toFixed(1)}% winning chances (${formatEval(afterScore)}).${
        bestMoveSan && bestMoveSan !== move.san ? ` The engine slightly preferred ${bestMoveSan}.` : ''
      }`,
      tags: Array.from(new Set(tags)),
      bestMoveReason: classification === 'good' ? bestMoveReason : undefined,
      materialDelta,
    };
  }

  // Bad moves: inaccuracy, mistake, miss, blunder
  if (bestIsMateForMover && !playedIsMateForMover) {
    tags.unshift('Missed Mate');
  }
  if (allowedMateForOpp && !wasAlreadyMated) {
    tags.unshift('Allows Mate');
  }
  if (newlyHanging.length > 0 && !allowedMateForOpp) {
    tags.unshift('Hanging Piece');
  }
  if (classification === 'miss') {
    tags.unshift('Missed Tactic');
  }

  const labelPhrase =
    classification === 'blunder'
      ? 'is a blunder'
      : classification === 'miss'
        ? 'misses a big chance'
        : classification === 'mistake'
          ? 'is a mistake'
          : 'is an inaccuracy';

  const parts: string[] = [];
  if (allowedMateForOpp && !wasAlreadyMated && afterScore?.type === 'mate') {
    parts.push(`This walks into a forced mate in ${Math.abs(afterScore.value)}.`);
  } else if (bestIsMateForMover && !playedIsMateForMover && bestScore?.type === 'mate') {
    parts.push(`You had a forced checkmate in ${Math.abs(bestScore.value)} available.`);
  } else if (newlyHanging.length > 0) {
    const piece = newlyHanging[0];
    parts.push(
      `This leaves the ${PIECE_NAMES[piece.type]} on ${piece.square} ${
        piece.isDefended ? 'under-defended' : 'hanging'
      }.`,
    );
  } else if (classification === 'miss') {
    parts.push(
      `After ${oppLabel}'s mistake, ${sideLabel} gave away a clear advantage (eval dropped to ${formatEval(afterScore)}).`,
    );
  } else {
    parts.push(
      `This drops ${winLoss.toFixed(1)}% winning chances (${formatEval(bestScore)} → ${formatEval(afterScore)}).`,
    );
  }

  if (bestMoveSan && bestMoveSan !== move.san) {
    parts.push(`Better was ${bestMoveSan}.`);
  }

  return {
    headline: `${move.san} ${labelPhrase}`,
    summary: parts.join(' '),
    tags: Array.from(new Set(tags)),
    bestMoveReason,
    threat,
    materialDelta,
  };
}
