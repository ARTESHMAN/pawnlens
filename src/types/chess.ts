export type Side = 'w' | 'b';

export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'forced'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

/**
 * Engine score always normalized to WHITE's perspective.
 * Exactly one of `cp` or `mate` is used conceptually, though `cp` is always populated
 * with a mapped numerical value for math convenience? Better: explicit discriminated union.
 */
export type EvalScore =
  | { type: 'cp'; value: number } // centipawns from White's perspective (+ = White better)
  | { type: 'mate'; value: number }; // plies/moves to mate from White's perspective (+ = White mates, - = Black mates)

export interface PvLine {
  multipv: number; // 1, 2, 3
  depth: number;
  score: EvalScore;
  /** Space-separated or array of UCI moves from the evaluated position */
  pv: string[];
  nodes?: number;
  nps?: number;
}

export interface PositionEvaluation {
  fen: string;
  depth: number;
  lines: PvLine[]; // sorted by multipv ascending (index 0 = best)
  isTerminal?: boolean; // checkmate or draw with no legal moves
}

export interface GameMove {
  /** 1-based ply index (half-move number) */
  ply: number;
  /** 1-based full move number */
  moveNumber: number;
  color: Side;
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: string;
  captured?: string;
  fenBefore: string;
  fenAfter: string;
  clock?: string;
  comment?: string;
  legalMoveCount: number;
}

export interface CoachInsight {
  headline: string;
  summary: string;
  tags: string[]; // e.g., ['Hanging Piece', 'Missed Mate', 'Check', 'Fork', 'Sacrifice']
  bestMoveReason?: string;
  threat?: string;
  materialDelta: number; // material change for mover after best vs played
}

export interface PlyAnalysis {
  ply: number;
  move: GameMove;
  evalBefore: PositionEvaluation;
  evalAfter: PositionEvaluation;
  /** White's win% before and after the move (0..100) */
  whiteWinBefore: number;
  whiteWinAfter: number;
  /** Mover's win% before and after the move (0..100) */
  moverWinBefore: number;
  moverWinAfter: number;
  /** Loss in mover's win% (0..100) */
  winLoss: number;
  /** Expected points lost (0..1) */
  expectedPointsLost: number;
  /** Per-move accuracy (0..100) */
  accuracy: number;
  /** Best move UCI from evalBefore (if available) */
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  /** Opening name if Book */
  opening?: { eco: string; name: string };
  classification: MoveClassification;
  coach: CoachInsight;
}

export interface ClassificationCounts {
  brilliant: number;
  great: number;
  best: number;
  excellent: number;
  good: number;
  book: number;
  forced: number;
  inaccuracy: number;
  mistake: number;
  miss: number;
  blunder: number;
}

export interface PlayerSummary {
  name: string;
  rating?: number;
  accuracy: number;
  counts: ClassificationCounts;
  averageWinLoss: number;
}

export interface GameMetadata {
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  result: string; // '1-0' | '0-1' | '1/2-1/2' | '*'
  date?: string;
  event?: string;
  site?: string;
  timeControl?: string;
  eco?: string;
  opening?: string;
  url?: string;
  startingFen?: string;
}

export interface LoadedGame {
  id: string;
  pgn: string;
  initialFen: string;
  metadata: GameMetadata;
  moves: GameMove[];
}

export interface CachedGameAnalysis {
  cacheKey: string;
  gameId: string;
  depth: number;
  timestamp: number;
  positions: Record<string, PositionEvaluation>; // keyed by normalized FEN
  analyses: PlyAnalysis[];
  whiteSummary: PlayerSummary;
  blackSummary: PlayerSummary;
  opening?: { eco: string; name: string };
}

export interface ClassificationStyle {
  label: string;
  symbol: string;
  color: string; // hex
  bgClass: string;
  textClass: string;
  ringClass: string;
  isBad: boolean;
  description: string;
}

export const CLASSIFICATION_META: Record<MoveClassification, ClassificationStyle> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    color: '#26c2a3',
    bgClass: 'bg-teal-500/20',
    textClass: 'text-teal-300',
    ringClass: 'border-teal-400/50',
    isBad: false,
    description: 'A sound piece sacrifice that maintains or improves the position.',
  },
  great: {
    label: 'Great',
    symbol: '!',
    color: '#5c8bb0',
    bgClass: 'bg-sky-500/20',
    textClass: 'text-sky-300',
    ringClass: 'border-sky-400/50',
    isBad: false,
    description: 'A critical turning-point move — virtually the only good option.',
  },
  best: {
    label: 'Best',
    symbol: '★',
    color: '#81b64c',
    bgClass: 'bg-lime-500/20',
    textClass: 'text-lime-300',
    ringClass: 'border-lime-400/50',
    isBad: false,
    description: 'The engine’s top choice (or tied for the best evaluation).',
  },
  excellent: {
    label: 'Excellent',
    symbol: '✓',
    color: '#96bc4b',
    bgClass: 'bg-emerald-500/15',
    textClass: 'text-emerald-300',
    ringClass: 'border-emerald-400/40',
    isBad: false,
    description: 'Nearly as good as the best move with minimal win-chance loss.',
  },
  good: {
    label: 'Good',
    symbol: '○',
    color: '#95af8a',
    bgClass: 'bg-slate-500/20',
    textClass: 'text-emerald-200/90',
    ringClass: 'border-slate-400/30',
    isBad: false,
    description: 'A solid move with only a small loss in winning chances.',
  },
  book: {
    label: 'Book',
    symbol: '📖',
    color: '#d5a47d',
    bgClass: 'bg-amber-700/25',
    textClass: 'text-amber-300',
    ringClass: 'border-amber-500/40',
    isBad: false,
    description: 'An established opening theory move.',
  },
  forced: {
    label: 'Forced',
    symbol: '□',
    color: '#9ca3af',
    bgClass: 'bg-slate-500/20',
    textClass: 'text-slate-300',
    ringClass: 'border-slate-400/40',
    isBad: false,
    description: 'The only legal move available in this position.',
  },
  inaccuracy: {
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#f7c631',
    bgClass: 'bg-yellow-500/20',
    textClass: 'text-yellow-300',
    ringClass: 'border-yellow-400/50',
    isBad: true,
    description: 'A slight slip that drops 5–10% winning chances.',
  },
  mistake: {
    label: 'Mistake',
    symbol: '?',
    color: '#e6912c',
    bgClass: 'bg-orange-500/20',
    textClass: 'text-orange-300',
    ringClass: 'border-orange-400/50',
    isBad: true,
    description: 'A serious error that drops 10–20% winning chances.',
  },
  miss: {
    label: 'Miss',
    symbol: '✗',
    color: '#ee6b6e',
    bgClass: 'bg-rose-500/20',
    textClass: 'text-rose-300',
    ringClass: 'border-rose-400/50',
    isBad: true,
    description: 'Missed a clear winning opportunity after the opponent erred.',
  },
  blunder: {
    label: 'Blunder',
    symbol: '??',
    color: '#ca3431',
    bgClass: 'bg-red-600/25',
    textClass: 'text-red-300',
    ringClass: 'border-red-500/60',
    isBad: true,
    description: 'A critical blunder dropping 20%+ winning chances.',
  },
};

export interface ChessComGameItem {
  url: string;
  pgn?: string;
  time_control?: string;
  end_time: number;
  rated?: boolean;
  time_class?: string;
  rules?: string;
  white: { username: string; rating: number; result: string };
  black: { username: string; rating: number; result: string };
}

export type AppMode = 'review' | 'free' | 'retry' | 'puzzles' | 'bot' | 'analytics' | 'online';
export type RightTab = 'review' | 'coach' | 'import';

export type PuzzleDifficulty = 'beginner' | 'intermediate' | 'advanced' | 'expert';
export type PuzzleLengthFilter =
  | 'all'
  | 'mate1'
  | 'mate2'
  | 'mate3'
  | 'mate4+'
  | 'oneMove'
  | 'multiMove';

export interface PuzzleItem {
  id: string;
  fen: string;
  /** First player move in UCI (kept for backwards compatibility) */
  bestMove: string;
  /** Complete UCI solution sequence starting from `fen`: [player1, opp1, player2, opp2, ...] */
  moves?: string[];
  /** Optional alternative winning branches (each is a full UCI move sequence from `fen`) */
  altLines?: string[][];
  turn: Side;
  rating: number;
  ratingDeviation?: number;
  popularity?: number;
  nbPlays?: number;
  themes: string[];
  gameUrl?: string;
  openingTags?: string[];
  source?: 'builtin' | 'sample' | 'lichess-import';
  /** True for legacy sample puzzles that only contain the first move of a multi-move line */
  isPartialSequence?: boolean;
}

export interface AciMoveSuggestion {
  uci: string;
  san: string;
  prob: number;
}

export interface AciAnalysisResult {
  evalCp: number;
  rawValue: number;
  topMoves: AciMoveSuggestion[];
}
