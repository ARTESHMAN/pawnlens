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
  category: 'king-pawn' | 'rook' | 'queen' | 'minor' | 'checkmate';
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  fen: string;
  turn: Side;
  bestMoveUci: string;
  /** Optional multi-move UCI sequence (overrides single bestMoveUci when present) */
  moves?: string[];
  goal: string;
  hint: string;
  explanation?: string;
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
    explanation: 'Bringing the king in front of the pawn secures the key squares ahead of it.',
  },
  {
    id: 'eg-kp-triangulation',
    title: 'King Triangulation & Zugzwang',
    category: 'king-pawn',
    difficulty: 'intermediate',
    fen: '8/8/1p1k4/pP6/P2K4/8/8/8 w - - 0 1',
    turn: 'w',
    bestMoveUci: 'd4c4',
    goal: 'Win the pawn endgame by preserving control of the critical squares and putting Black in zugzwang.',
    hint: 'Keep your king flexible around c4/d4 instead of retreating passively.',
    explanation: 'Subtle king maneuvering forces the defending king off the key square guarding the pawn.',
  },
  {
    id: 'eg-kp-zugzwang',
    title: 'Direct Opposition Zugzwang',
    category: 'king-pawn',
    difficulty: 'intermediate',
    fen: '8/8/4k3/4p3/4K3/8/8/8 w - - 0 1',
    turn: 'w',
    bestMoveUci: 'e4e3',
    goal: 'Wait with a vertical opposition move? Maintain safe draw/opposition without yielding entry.',
    hint: 'Step back on the e-file to retain opposition on the next turn.',
    explanation: 'Stepping back vertically lets you answer Kd6/Kf6 while blocking the pawn.',
  },
  {
    id: 'eg-lucena-bridge',
    title: 'Lucena Position — Building the Bridge',
    category: 'rook',
    difficulty: 'advanced',
    fen: '1K1k4/1P6/8/8/8/8/r7/3R4 w - - 0 1',
    turn: 'w',
    bestMoveUci: 'd1d4',
    goal: 'Prepare the bridge maneuver so your king can step out from in front of the pawn.',
    hint: 'Cut off checks by preparing a rook shield on the 4th rank.',
    explanation: 'Rd4 prepares the famous Lucena rook shield on the 4th rank after the king steps out.',
  },
  {
    id: 'eg-philidor-draw',
    title: 'Philidor / Cut-Off Defense',
    category: 'rook',
    difficulty: 'intermediate',
    fen: '4k3/8/8/8/4PK2/8/8/r7 b - - 0 1',
    turn: 'b',
    bestMoveUci: 'a1a5',
    goal: 'Cut off White’s king and prevent the pawn advance along the 5th rank.',
    hint: 'Prevent the king/pawn duo with a rook cut-off along the 5th rank.',
    explanation: 'Cutting off the opponent king and holding the rank prevents their pawn from advancing with support.',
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
    explanation: 'With the king supporting on g6, Qg7# takes away every escape square.',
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
    explanation: 'Your king controls f7/g7/h7, so Ra8# finishes the game instantly.',
  },
  {
    id: 'eg-ladder-mate-2',
    title: 'Two-Rook Ladder Mate in 2',
    category: 'checkmate',
    difficulty: 'beginner',
    fen: '4k3/8/8/8/8/8/R7/1R4K1 w - - 0 1',
    turn: 'w',
    bestMoveUci: 'b1b7',
    moves: ['b1b7', 'e8d8', 'a2a8'],
    goal: 'Use both rooks together to force checkmate in 2 moves.',
    hint: 'Cut off the king on the 7th rank first, then deliver mate on the 8th.',
    explanation: 'The rook on the 7th rank traps the king on the back rank so the second rook mates on the 8th.',
  },
  {
    id: 'eg-minor-promotion',
    title: 'Bishop & Pawn Promotion',
    category: 'minor',
    difficulty: 'intermediate',
    fen: '8/3P1k2/8/2B5/8/8/8/6K1 w - - 0 1',
    turn: 'w',
    bestMoveUci: 'd7d8q',
    goal: 'Promote cleanly to clinch the win.',
    hint: 'Push the passed pawn to the 8th rank.',
    explanation: 'Undermining or advancing the passed pawn forces promotion into a decisive queen endgame.',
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

/**
 * Exports an opening repertoire drill line as standard PGN text.
 */
export function exportOpeningDrillPgn(drill: OpeningDrill): string {
  const headers = [
    `[Event "${drill.name}"]`,
    `[ECO "${drill.eco}"]`,
    `[Result "*"]`,
  ];
  const movetext: string[] = [];
  for (let i = 0; i < drill.moves.length; i++) {
    if (i % 2 === 0) {
      movetext.push(`${Math.floor(i / 2) + 1}. ${drill.moves[i]}`);
    } else {
      movetext.push(drill.moves[i]);
    }
  }
  return `${headers.join('\n')}\n\n${movetext.join(' ')} *`;
}
