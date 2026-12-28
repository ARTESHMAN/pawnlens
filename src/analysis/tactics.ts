import { Chess, type PieceSymbol, type Square } from 'chess.js';
import type { GameMove, Side } from '../types/chess';

export const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export function oppositeSide(side: Side): Side {
  return side === 'w' ? 'b' : 'w';
}

/**
 * Total non-king material value for a side (in pawns).
 */
export function materialForSide(chess: Chess, side: Side): number {
  let total = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq && sq.color === side) {
        total += PIECE_VALUES[sq.type];
      }
    }
  }
  return total;
}

/**
 * Material balance (positive = White ahead, negative = Black ahead).
 */
export function materialBalance(chess: Chess): number {
  return materialForSide(chess, 'w') - materialForSide(chess, 'b');
}

/**
 * Returns material balance from `side`'s perspective.
 */
export function materialForPerspective(fen: string, side: Side): number {
  const chess = new Chess(fen);
  const bal = materialBalance(chess);
  return side === 'w' ? bal : -bal;
}

export interface HangingPiece {
  square: Square;
  type: PieceSymbol;
  value: number;
  lowestAttackerValue: number;
  isDefended: boolean;
}

/**
 * Simple static exchange helper: checks how much material the opponent can
 * gain immediately by capturing on `square` (returns positive if opponent wins material).
 */
export function opponentCaptureGain(chessAfterMove: Chess, square: Square): number {
  const piece = chessAfterMove.get(square);
  if (!piece || piece.type === 'k') return 0;

  const opponent = oppositeSide(piece.color);
  // Make sure it's opponent's turn to inspect legal captures on `square`
  if (chessAfterMove.turn() !== opponent) return 0;

  const captures = chessAfterMove
    .moves({ verbose: true })
    .filter(
      (m) =>
        m.to === square &&
        (m.captured !== undefined || m.flags.includes('c') || m.flags.includes('e')),
    );

  if (captures.length === 0) return 0;

  // Choose lowest-value capturer
  captures.sort((a, b) => PIECE_VALUES[a.piece] - PIECE_VALUES[b.piece]);
  const bestCap = captures[0];
  const sim = new Chess(chessAfterMove.fen());
  const applied = sim.move({ from: bestCap.from, to: bestCap.to, promotion: bestCap.promotion });
  if (!applied) return 0;

  // Check if mover can recapture on `square`
  const recaptures = sim
    .moves({ verbose: true })
    .filter((m) => m.to === square && (m.captured !== undefined || m.flags.includes('c')));

  const victimValue = PIECE_VALUES[piece.type];
  if (recaptures.length === 0) {
    return victimValue;
  }

  recaptures.sort((a, b) => PIECE_VALUES[a.piece] - PIECE_VALUES[b.piece]);
  const recaptureLoss = PIECE_VALUES[bestCap.piece];
  const gain = victimValue - recaptureLoss;

  // Deeper check: if opponent can re-recapture after our lowest recapture
  const sim2 = new Chess(sim.fen());
  const rec = recaptures[0];
  const recApplied = sim2.move({ from: rec.from, to: rec.to, promotion: rec.promotion });
  if (recApplied) {
    const oppGainAfter = opponentCaptureGain(sim2, square);
    return Math.max(gain, gain + oppGainAfter);
  }
  return gain;
}

/**
 * Finds all pieces belonging to `side` that are currently hanging (undefended and attacked,
 * or attacked by a strictly lower-value piece).
 */
export function findHangingPieces(chess: Chess, side: Side): HangingPiece[] {
  const hanging: HangingPiece[] = [];
  const opp = oppositeSide(side);

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== side || cell.type === 'k') continue;
      const attackers = chess.attackers(cell.square, opp);
      if (attackers.length === 0) continue;

      const defenders = chess.attackers(cell.square, side);
      const lowestAttackerValue = Math.min(
        ...attackers.map((sq) => {
          const p = chess.get(sq);
          return p ? PIECE_VALUES[p.type] : 99;
        }),
      );
      const value = PIECE_VALUES[cell.type];
      if (defenders.length === 0 || lowestAttackerValue < value) {
        hanging.push({
          square: cell.square,
          type: cell.type,
          value,
          lowestAttackerValue,
          isDefended: defenders.length > 0,
        });
      }
    }
  }

  return hanging.sort((a, b) => b.value - a.value);
}

/**
 * Detects whether `move` creates a fork (the moved piece attacks 2+ valuable or undefended enemy pieces,
 * or gives check while attacking an undefended/high-value piece).
 */
export function detectsFork(chessAfter: Chess, movedSquare: Square, mover: Side): string[] {
  const opp = oppositeSide(mover);
  const movedPiece = chessAfter.get(movedSquare);
  if (!movedPiece || movedPiece.color !== mover) return [];

  const attackedTargets: Array<{ square: Square; type: PieceSymbol }> = [];
  for (const row of chessAfter.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== opp) continue;
      if (cell.type === 'p') continue;
      const attackers = chessAfter.attackers(cell.square, mover);
      if (!attackers.includes(movedSquare)) continue;

      const isKing = cell.type === 'k';
      const defenders = chessAfter.attackers(cell.square, opp);
      const worthTarget =
        isKing ||
        defenders.length === 0 ||
        PIECE_VALUES[cell.type] > PIECE_VALUES[movedPiece.type];

      if (worthTarget) {
        attackedTargets.push({ square: cell.square, type: cell.type });
      }
    }
  }

  if (attackedTargets.length >= 2) {
    return attackedTargets.map((t) => `${PIECE_NAMES[t.type]} on ${t.square}`);
  }
  return [];
}

/**
 * Heuristic detector for a sound non-pawn piece sacrifice (used for Brilliant `!!`).
 * Returns true if the move leaves a non-pawn piece (N, B, R, Q) offered for capture
 * where the opponent wins immediate material (static exchange gain >= 1) —
 * either on the destination square OR by leaving another non-pawn piece hanging.
 */
export function isNonPawnPieceSacrifice(move: GameMove): boolean {
  const chessBefore = new Chess(move.fenBefore);
  const chessAfter = new Chess(move.fenAfter);
  const mover = move.color;
  const opp = oppositeSide(mover);
  const movedPiece = chessBefore.get(move.from as Square);
  if (!movedPiece) return false;

  // Immediate material gained by the capture itself (e.g., capturing a Queen with a Knight is NOT a sacrifice)
  const capturedValue = move.captured ? PIECE_VALUES[move.captured as PieceSymbol] ?? 0 : 0;

  // Case 1: The moved piece is a non-pawn piece offered on `move.to` for a net material loss
  if (movedPiece.type !== 'p' && movedPiece.type !== 'k') {
    const oppGain = opponentCaptureGain(chessAfter, move.to as Square);
    // Net immediate sacrifice after considering what we captured (e.g., Bxe6 fxe6? net 2+ pawns lost)
    const netLoss = oppGain - capturedValue;
    if (netLoss >= 2) {
      return true;
    }
    // Or queen/rook/minor sacrifice capturing only a pawn where opponent takes it cleanly
    if (oppGain >= 3 && netLoss >= 1 && PIECE_VALUES[movedPiece.type] >= 3) {
      return true;
    }
  }

  // Case 2: Mover intentionally left ANOTHER non-pawn piece hanging (counter-sacrifice / desperado)
  const hangingBefore = new Set(
    findHangingPieces(chessBefore, mover)
      .filter((p) => p.type !== 'p')
      .map((p) => p.square),
  );

  for (const hp of findHangingPieces(chessAfter, mover)) {
    if (hp.type === 'p' || hp.type === 'k') continue;
    // Newly left hanging or still deliberately ignored when opponent can capture profitably
    const oppGain = opponentCaptureGain(chessAfter, hp.square);
    const netLoss = oppGain - capturedValue;
    if (netLoss >= 2 && (hangingBefore.has(hp.square) || hp.square !== move.to)) {
      // Ensure it wasn't just a pawn move attacking something? Confirm opponent legally captures it
      const oppHasLegalCapture = chessAfter
        .moves({ verbose: true })
        .some((m) => m.to === hp.square && m.color === opp);
      if (oppHasLegalCapture) {
        return true;
      }
    }
  }

  return false;
}

export interface PinInfo {
  pinnedSquare: Square;
  pinnedType: PieceSymbol;
  pinnerSquare: Square;
  pinnerType: PieceSymbol;
  behindSquare: Square;
  behindType: PieceSymbol;
}

/**
 * Detects absolute and queen pins against `side` along ranks, files, and diagonals.
 */
export function detectPins(chess: Chess, side: Side): PinInfo[] {
  const opp = oppositeSide(side);
  const pins: PinInfo[] = [];
  const board = chess.board();
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];

  const squareAt = (r: number, c: number) => {
    if (r < 0 || r > 7 || c < 0 || c > 7) return null;
    return board[r][c];
  };

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const target = squareAt(r, c);
      if (!target || target.color !== side || (target.type !== 'k' && target.type !== 'q')) {
        continue;
      }
      for (const [dr, dc] of dirs) {
        const isDiag = dr !== 0 && dc !== 0;
        let firstFriendly: typeof target | null = null;
        for (let step = 1; step < 8; step++) {
          const cell = squareAt(r + dr * step, c + dc * step);
          if (!cell) continue;
          if (cell.color === side) {
            if (firstFriendly) break;
            firstFriendly = cell;
          } else {
            const validSlider =
              cell.type === 'q' || (isDiag ? cell.type === 'b' : cell.type === 'r');
            if (firstFriendly && validSlider && firstFriendly.type !== 'k') {
              pins.push({
                pinnedSquare: firstFriendly.square,
                pinnedType: firstFriendly.type,
                pinnerSquare: cell.square,
                pinnerType: cell.type,
                behindSquare: target.square,
                behindType: target.type,
              });
            }
            break;
          }
        }
      }
    }
  }

  // Deduplicate by pinnedSquare + pinnerSquare
  const seen = new Set<string>();
  return pins.filter((p) => {
    const k = `${p.pinnedSquare}:${p.pinnerSquare}:${opp}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Checks whether `side`'s king is vulnerable to a back-rank mate (on rank 1/8 with no luft).
 */
export function detectBackRankWeakness(chess: Chess, side: Side): boolean {
  const rankRow = side === 'w' ? 7 : 0;
  const pawnRow = side === 'w' ? 6 : 1;
  const board = chess.board();
  let kingCol = -1;
  for (let c = 0; c < 8; c++) {
    const sq = board[rankRow][c];
    if (sq && sq.color === side && sq.type === 'k') {
      kingCol = c;
      break;
    }
  }
  if (kingCol === -1) return false;
  // Require at least 2 adjacent pawns directly blocking escape
  let blockedCount = 0;
  for (let dc = -1; dc <= 1; dc++) {
    const c = kingCol + dc;
    if (c < 0 || c > 7) continue;
    const ahead = board[pawnRow][c];
    if (ahead && ahead.color === side && ahead.type === 'p') {
      blockedCount++;
    }
  }
  return blockedCount >= 2;
}

export interface ThreatSummary {
  hangingPieces: HangingPiece[];
  pins: PinInfo[];
  backRankWeakness: boolean;
  mateInOneThreat: string | null;
}

/**
 * Summarizes concrete tactical threats facing the side currently NOT to move
 * (or facing `side` if checked explicitly).
 */
export function detectThreats(fen: string): ThreatSummary {
  const chess = new Chess(fen);
  const attacker = chess.turn();
  const defender = oppositeSide(attacker);

  let mateInOneThreat: string | null = null;
  for (const mv of chess.moves({ verbose: true })) {
    const sim = new Chess(fen);
    sim.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
    if (sim.isCheckmate()) {
      mateInOneThreat = mv.san;
      break;
    }
  }

  return {
    hangingPieces: findHangingPieces(chess, defender),
    pins: detectPins(chess, defender),
    backRankWeakness: detectBackRankWeakness(chess, defender),
    mateInOneThreat,
  };
}
