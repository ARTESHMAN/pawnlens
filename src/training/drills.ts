import { Chess } from 'chess.js';
import type { Side } from '../types/chess';

export interface OpeningDrill {
  id: string;
  eco: string;
  name: string;
  side: Side;
  description: string;
  /** Space-separated SAN moves for the full drill line */
  moves: string[];
}

export interface EndgameDrill {
  id: string;
  title: string;
  category: 'king-pawn' | 'rook' | 'queen' | 'minor';
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  fen: string;
  turn: Side;
  bestMoveUci: string;
  goal: string;
  hint: string;
}

export const OPENING_DRILLS: OpeningDrill[] = [
  {
    id: 'italian-giuoco',
    eco: 'C53',
    name: 'Italian Game: Giuoco Piano',
    side: 'w',
    description: 'Develop rapidly toward the center and prepare castling.',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3'],
  },
  {
    id: 'ruy-lopez-morphy',
    eco: 'C78',
    name: 'Ruy López: Morphy Defense',
    side: 'w',
    description: 'Classic Spanish pressure against Black’s e5 pawn.',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O'],
  },
  {
    id: 'sicilian-najdorf',
    eco: 'B90',
    name: 'Sicilian Defense: Najdorf',
    side: 'b',
    description: 'Dynamic counterattack fighting for central squares.',
    moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'],
  },
  {
    id: 'london-system',
    eco: 'D02',
    name: 'London System',
    side: 'w',
    description: 'Solid pyramid structure controlling e5.',
    moves: ['d4', 'd5', 'Nf3', 'Nf6', 'Bf4', 'e6', 'e3'],
  },
  {
    id: 'caro-kann-classical',
    eco: 'B18',
    name: 'Caro-Kann: Classical Variation',
    side: 'b',
    description: 'Develop the light-squared bishop cleanly before playing e6.',
    moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5'],
  },
  {
    id: 'qgd-main',
    eco: 'D37',
    name: 'Queen’s Gambit Declined',
    side: 'b',
    description: 'Maintain a rock-solid central foothold on d5.',
    moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Nf3'],
  },
];

export const ENDGAME_DRILLS: EndgameDrill[] = [
  {
    id: 'eg-kp-opposition',
    title: 'Key Square Opposition',
    category: 'king-pawn',
    difficulty: 'beginner',
    fen: '4k3/8/8/4P3/4K3/8/8/8 w - - 0 1',
    turn: 'w',
    bestMoveUci: 'e4d5',
    goal: 'Activate your king in front of the pawn (or take opposition) to promote.',
    hint: 'Lead with your king toward d5 or f5.',
  },
  {
    id: 'eg-lucena-bridge',
    title: 'Lucena Position — Winning Rook Move',
    category: 'rook',
    difficulty: 'advanced',
    fen: '1K1k4/1P6/8/8/8/8/r7/3R4 w - - 0 1',
    turn: 'w',
    bestMoveUci: 'd1d4',
    goal: 'Prepare the bridge maneuver so your king can step out from in front of the pawn.',
    hint: 'Cut off checks by preparing a rook shield on the 4th rank.',
  },
  {
    id: 'eg-philidor-draw',
    title: 'Back-Rank Draw — King Safety',
    category: 'rook',
    difficulty: 'intermediate',
    fen: '4k3/8/8/8/4PK2/8/8/r7 b - - 0 1',
    turn: 'b',
    bestMoveUci: 'a1a5',
    goal: 'Cut off White’s king and prepare to defend passively along the 6th/5th rank.',
    hint: 'Prevent the pawn advance with a rook cut-off along the 5th rank.',
  },
  {
    id: 'eg-kq-mate',
    title: 'Queen Mate in 1',
    category: 'queen',
    difficulty: 'beginner',
    fen: '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1',
    turn: 'w',
    bestMoveUci: 'f7g7',
    goal: 'Deliver immediate checkmate with the Queen supported by your King.',
    hint: 'Look at the square right next to the Black king.',
  },
  {
    id: 'eg-kr-mate',
    title: 'Rook Box Mate in 1',
    category: 'rook',
    difficulty: 'beginner',
    fen: '6k1/8/6K1/8/8/8/8/R7 w - - 0 1',
    turn: 'w',
    bestMoveUci: 'a1a8',
    goal: 'Deliver back-rank checkmate with the Rook.',
    hint: 'Send your rook straight to the 8th rank.',
  },
  {
    id: 'eg-minor-promotion',
    title: 'Bishop & Pawn Race',
    category: 'minor',
    difficulty: 'intermediate',
    fen: '8/3P1k2/8/2B5/8/8/8/6K1 w - - 0 1',
    turn: 'w',
    bestMoveUci: 'd7d8q',
    goal: 'Promote cleanly to clinch the win.',
    hint: 'Push the passed pawn to the 8th rank.',
  },
];

/**
 * Helper validating that a SAN move sequence matches a legal game from startpos.
 */
export function buildOpeningDrillFen(drill: OpeningDrill, plyIndex: number): string {
  const board = new Chess();
  for (let i = 0; i < Math.min(plyIndex, drill.moves.length); i++) {
    board.move(drill.moves[i]);
  }
  return board.fen();
}
