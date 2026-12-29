import { Chess } from 'chess.js';
import type {
  PuzzleDifficulty,
  PuzzleItem,
  PuzzleLengthFilter,
  Side,
} from '../types/chess';

export interface ParsedMove {
  uci: string;
  san: string;
  from: string;
  to: string;
  promotion?: string;
  color: Side;
  captured?: string;
  fenBefore: string;
  fenAfter: string;
  isCheck: boolean;
  isCheckmate: boolean;
}

export interface PuzzleValidationResult {
  valid: boolean;
  reason?: string;
  sanitizedMoves: string[];
  sanMoves: string[];
  mateIn: number | null;
  playerMovesCount: number;
  isMultiMove: boolean;
  isPartialSequence: boolean;
  endsInCheckmate: boolean;
}

export interface PuzzleSessionState {
  puzzle: PuzzleItem;
  initialFen: string;
  currentFen: string;
  /** Mainline UCI sequence starting at `initialFen` */
  solutionMoves: string[];
  /** All valid UCI lines (mainline + altLines) */
  allLines: string[][];
  /** Candidate lines still consistent with the player's moves so far */
  activeLineCandidates: string[][];
  /** Next index to play in `solutionMoves` / candidate line (even = player, odd = opponent) */
  stepIndex: number;
  /** Total player moves expected along the active candidate line */
  totalPlayerMoves: number;
  /** Moves played on the board so far (both player and opponent) */
  playedMoves: ParsedMove[];
  status: 'playing' | 'awaiting_opponent' | 'solved' | 'revealed';
  mistakes: number;
  hintsUsed: number;
  /** 0 = no hint, 1 = origin square, 2 = origin + target square */
  hintLevel: 0 | 1 | 2;
  startedAt: number;
  elapsedMs: number;
  lastMove: { from: string; to: string } | null;
  wrongMove: { from: string; to: string; san: string } | null;
  acceptedAlternative: boolean;
  feedback: {
    kind: 'idle' | 'correct' | 'continue' | 'wrong' | 'revealed' | 'opponent' | 'alternative';
    message: string;
  };
}

export type SubmitMoveOutcome =
  | {
      result: 'solved';
      state: PuzzleSessionState;
      move: ParsedMove;
      isAlternative: boolean;
    }
  | {
      result: 'correct_continue';
      state: PuzzleSessionState;
      move: ParsedMove;
      opponentReply: {
        uci: string;
        from: string;
        to: string;
        promotion?: string;
      };
      isAlternative: boolean;
    }
  | {
      result: 'wrong';
      state: PuzzleSessionState;
      move: ParsedMove;
    }
  | {
      result: 'illegal' | 'ignored';
      state: PuzzleSessionState;
    };

export interface LichessCsvImportResult {
  puzzles: PuzzleItem[];
  totalRows: number;
  rejectedCount: number;
  errors: Array<{ row: number; id?: string; reason: string }>;
}

export interface SolutionReviewStep {
  ply: number; // 1-based
  label: string;
  color: Side;
  isPlayerMove: boolean;
  uci: string;
  san: string;
  from: string;
  to: string;
  promotion?: string;
  fenBefore: string;
  fenAfter: string;
  isCheck: boolean;
  isCheckmate: boolean;
}

const UCI_RE = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/i;

export function parseUci(uci: string): { from: string; to: string; promotion?: string } | null {
  const clean = uci.trim().toLowerCase();
  const match = UCI_RE.exec(clean);
  if (!match) return null;
  return {
    from: match[1],
    to: match[2],
    promotion: match[3] || undefined,
  };
}

export function normalizeUci(uci: string): string {
  return uci.trim().toLowerCase();
}

export function getSolutionMoves(puzzle: PuzzleItem): string[] {
  if (Array.isArray(puzzle.moves) && puzzle.moves.length > 0) {
    return puzzle.moves.map(normalizeUci).filter(Boolean);
  }
  return puzzle.bestMove ? [normalizeUci(puzzle.bestMove)] : [];
}

export function getAllPuzzleLines(puzzle: PuzzleItem): string[][] {
  const main = getSolutionMoves(puzzle);
  const lines: string[][] = [];
  if (main.length > 0) lines.push(main);
  if (Array.isArray(puzzle.altLines)) {
    const seen = new Set<string>(lines.map((l) => l.join(' ')));
    for (const alt of puzzle.altLines) {
      if (!Array.isArray(alt) || alt.length === 0) continue;
      const norm = alt.map(normalizeUci).filter(Boolean);
      const key = norm.join(' ');
      if (norm.length > 0 && !seen.has(key)) {
        seen.add(key);
        lines.push(norm);
      }
    }
  }
  return lines;
}

/**
 * Extracts forced mate distance in player moves (e.g. Mate in 1 -> 1, Mate in 2 -> 2)
 * from explicit themes first, or by checking if the solution sequence ends in checkmate.
 */
export function getPuzzleMateDistance(puzzle: PuzzleItem): number | null {
  for (const theme of puzzle.themes ?? []) {
    const m = /^mateIn(\d+)$/i.exec(theme.trim());
    if (m) {
      const n = Number(m[1]);
      if (Number.isInteger(n) && n >= 1) return n;
    }
  }
  const moves = getSolutionMoves(puzzle);
  if (moves.length === 0) return null;
  try {
    const board = new Chess(puzzle.fen);
    for (let i = 0; i < moves.length; i++) {
      const parsed = parseUci(moves[i]);
      if (!parsed) return null;
      const mv = board.move(parsed);
      if (!mv) return null;
      if (board.isCheckmate()) {
        return Math.ceil((i + 1) / 2);
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function isPartialSamplePuzzle(puzzle: PuzzleItem): boolean {
  if (puzzle.isPartialSequence === true) return true;
  // Explicit full moves array with >1 move or verified builtin/import is complete
  if (puzzle.source === 'builtin' || puzzle.source === 'lichess-import') return false;
  if (Array.isArray(puzzle.moves) && puzzle.moves.length > 1) return false;
  const themes = puzzle.themes ?? [];
  if (themes.includes('mateIn1') || themes.includes('oneMove')) return false;
  if (
    themes.some((t) =>
      /^(mateIn[2-9]|mateIn\d{2,}|short|long|veryLong)$/i.test(t),
    )
  ) {
    return true;
  }
  return false;
}

export function getPuzzleDifficulty(rating: number): PuzzleDifficulty {
  if (rating < 1200) return 'beginner';
  if (rating < 1600) return 'intermediate';
  if (rating < 2000) return 'advanced';
  return 'expert';
}

export function getPuzzleDifficultyLabel(rating: number): string {
  const diff = getPuzzleDifficulty(rating);
  switch (diff) {
    case 'beginner':
      return 'Beginner';
    case 'intermediate':
      return 'Intermediate';
    case 'advanced':
      return 'Advanced';
    case 'expert':
      return 'Expert';
  }
}

export function getExpectedPlayerMovesCount(puzzle: PuzzleItem): number {
  const moves = getSolutionMoves(puzzle);
  return Math.max(1, Math.ceil(moves.length / 2));
}

export function getPuzzleLengthLabel(puzzle: PuzzleItem): string {
  const mateIn = getPuzzleMateDistance(puzzle);
  if (mateIn !== null) {
    return `Mate in ${mateIn}`;
  }
  const moves = getSolutionMoves(puzzle);
  if (moves.length <= 1) {
    if (isPartialSamplePuzzle(puzzle)) {
      if (puzzle.themes.includes('veryLong')) return '1st move (very long)';
      if (puzzle.themes.includes('long')) return '1st move (long)';
      return '1st move (sample)';
    }
    return '1-move tactic';
  }
  const playerMoves = Math.ceil(moves.length / 2);
  return `${playerMoves}-move tactic`;
}

export function matchesDifficultyFilter(
  rating: number,
  difficulty: 'all' | PuzzleDifficulty,
): boolean {
  if (difficulty === 'all') return true;
  return getPuzzleDifficulty(rating) === difficulty;
}

export function matchesLengthFilter(
  puzzle: PuzzleItem,
  filter: PuzzleLengthFilter,
): boolean {
  if (filter === 'all') return true;
  const mateIn = getPuzzleMateDistance(puzzle);
  const movesLen = getSolutionMoves(puzzle).length;
  switch (filter) {
    case 'mate1':
      return mateIn === 1;
    case 'mate2':
      return mateIn === 2;
    case 'mate3':
      return mateIn === 3;
    case 'mate4+':
      return mateIn !== null && mateIn >= 4;
    case 'oneMove':
      return movesLen === 1 && !isPartialSamplePuzzle(puzzle);
    case 'multiMove':
      return movesLen >= 3;
    default:
      return true;
  }
}

/**
 * Validates that a puzzle's FEN is legal, side-to-move matches `turn`,
 * position is not already terminal, and every move in the mainline and altLines is legal.
 */
export function validatePuzzle(puzzle: PuzzleItem): PuzzleValidationResult {
  const invalid = (reason: string): PuzzleValidationResult => ({
    valid: false,
    reason,
    sanitizedMoves: [],
    sanMoves: [],
    mateIn: null,
    playerMovesCount: 0,
    isMultiMove: false,
    isPartialSequence: false,
    endsInCheckmate: false,
  });

  if (!puzzle || !puzzle.id || !puzzle.fen) {
    return invalid('Missing puzzle id or FEN.');
  }

  let board: Chess;
  try {
    board = new Chess(puzzle.fen);
  } catch (err) {
    return invalid(`Invalid FEN: ${err instanceof Error ? err.message : 'parse error'}`);
  }

  if (board.isCheckmate()) return invalid('Starting position is already checkmate.');
  if (board.isStalemate()) return invalid('Starting position is already stalemate.');
  if (board.isDraw()) return invalid('Starting position is already a draw.');

  if (puzzle.turn && board.turn() !== puzzle.turn) {
    return invalid(`Turn mismatch: FEN has '${board.turn()}' but puzzle specifies '${puzzle.turn}'.`);
  }

  const moves = getSolutionMoves(puzzle);
  if (moves.length === 0) {
    return invalid('Puzzle has no solution moves.');
  }

  const sanMoves: string[] = [];
  const sanitizedMoves: string[] = [];
  let endsInCheckmate = false;
  let mateIn: number | null = null;

  for (let i = 0; i < moves.length; i++) {
    const parsed = parseUci(moves[i]);
    if (!parsed) return invalid(`Invalid UCI syntax at move ${i + 1}: "${moves[i]}".`);
    try {
      const mv = board.move(parsed);
      if (!mv) return invalid(`Illegal move at index ${i}: "${moves[i]}".`);
      const uci = `${mv.from}${mv.to}${mv.promotion ?? ''}`.toLowerCase();
      sanitizedMoves.push(uci);
      sanMoves.push(mv.san);
      if (board.isCheckmate()) {
        endsInCheckmate = true;
        mateIn = Math.ceil((i + 1) / 2);
        // Stop accepting trailing moves after checkmate
        break;
      }
    } catch {
      return invalid(`Illegal move at index ${i}: "${moves[i]}".`);
    }
  }

  // Validate alternative branches if provided
  if (Array.isArray(puzzle.altLines)) {
    for (let bIdx = 0; bIdx < puzzle.altLines.length; bIdx++) {
      const branch = puzzle.altLines[bIdx];
      if (!Array.isArray(branch) || branch.length === 0) {
        return invalid(`Alternative branch ${bIdx + 1} is empty.`);
      }
      const bBoard = new Chess(puzzle.fen);
      for (let i = 0; i < branch.length; i++) {
        const parsed = parseUci(branch[i]);
        if (!parsed) {
          return invalid(`Invalid UCI in altLines[${bIdx}][${i}]: "${branch[i]}".`);
        }
        try {
          const mv = bBoard.move(parsed);
          if (!mv) {
            return invalid(`Illegal move in altLines[${bIdx}][${i}]: "${branch[i]}".`);
          }
          if (bBoard.isCheckmate()) break;
        } catch {
          return invalid(`Illegal move in altLines[${bIdx}][${i}]: "${branch[i]}".`);
        }
      }
    }
  }

  const partial = isPartialSamplePuzzle(puzzle);
  // If puzzle claims mateIn1, verify it actually ends in checkmate on move 1
  if (mateIn === null && (puzzle.themes ?? []).includes('mateIn1')) {
    return invalid('Puzzle tagged mateIn1 does not deliver checkmate on the solution move.');
  }

  return {
    valid: true,
    sanitizedMoves,
    sanMoves,
    mateIn,
    playerMovesCount: Math.ceil(sanitizedMoves.length / 2),
    isMultiMove: sanitizedMoves.length >= 3,
    isPartialSequence: partial,
    endsInCheckmate,
  };
}

/**
 * Checks if the position after a player's move forces checkmate in 1 more player move
 * (i.e. EVERY legal opponent reply allows an immediate checkmate on the following move).
 * Used strictly on mate-in-2 positions to avoid falsely penalizing valid alternative mates!
 */
export function isForcedMateInOneAfterOpponentReply(fenAfterPlayerMove: string): boolean {
  try {
    const board = new Chess(fenAfterPlayerMove);
    if (board.isCheckmate()) return true;
    const replies = board.moves({ verbose: true });
    if (replies.length === 0) return false; // stalemate
    // Guard against combinatorial blowup in huge positions
    if (replies.length > 60) return false;

    for (const reply of replies) {
      board.move(reply);
      const counterMoves = board.moves({ verbose: true });
      let hasMate = false;
      for (const cm of counterMoves) {
        board.move(cm);
        if (board.isCheckmate()) {
          hasMate = true;
          board.undo();
          break;
        }
        board.undo();
      }
      board.undo();
      if (!hasMate) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Builds a dynamic forced Mate-in-2 line if the player discovered an alternative Mate-in-2
 * not listed in `altLines`.
 */
function findAlternativeMateInOneReply(fenAfterPlayerMove: string): {
  oppUci: string;
  mateUci: string;
} | null {
  try {
    const board = new Chess(fenAfterPlayerMove);
    const replies = board.moves({ verbose: true });
    if (replies.length === 0 || replies.length > 60) return null;
    for (const reply of replies) {
      board.move(reply);
      const counterMoves = board.moves({ verbose: true });
      let mateMove: string | null = null;
      for (const cm of counterMoves) {
        board.move(cm);
        if (board.isCheckmate()) {
          mateMove = `${cm.from}${cm.to}${cm.promotion ?? ''}`.toLowerCase();
          board.undo();
          break;
        }
        board.undo();
      }
      board.undo();
      if (!mateMove) return null;
    }
    // Pick the first legal reply (preferring checks or captures for natural defense)
    const preferred =
      replies.find((r) => r.san.includes('+')) ??
      replies.find((r) => Boolean(r.captured)) ??
      replies[0];
    board.move(preferred);
    const counterMoves = board.moves({ verbose: true });
    for (const cm of counterMoves) {
      board.move(cm);
      if (board.isCheckmate()) {
        const mateUci = `${cm.from}${cm.to}${cm.promotion ?? ''}`.toLowerCase();
        const oppUci = `${preferred.from}${preferred.to}${preferred.promotion ?? ''}`.toLowerCase();
        board.undo();
        board.undo();
        return { oppUci, mateUci };
      }
      board.undo();
    }
    return null;
  } catch {
    return null;
  }
}

export function createPuzzleSession(
  puzzle: PuzzleItem,
  now = Date.now(),
): PuzzleSessionState {
  const allLines = getAllPuzzleLines(puzzle);
  const solutionMoves = allLines[0] ?? [];
  const totalPlayerMoves = Math.max(1, Math.ceil(solutionMoves.length / 2));

  return {
    puzzle,
    initialFen: puzzle.fen,
    currentFen: puzzle.fen,
    solutionMoves,
    allLines,
    activeLineCandidates: allLines.map((l) => [...l]),
    stepIndex: 0,
    totalPlayerMoves,
    playedMoves: [],
    status: 'playing',
    mistakes: 0,
    hintsUsed: 0,
    hintLevel: 0,
    startedAt: now,
    elapsedMs: 0,
    lastMove: null,
    wrongMove: null,
    acceptedAlternative: false,
    feedback: { kind: 'idle', message: '' },
  };
}

export function getRemainingPlayerMoves(state: PuzzleSessionState): number {
  if (state.status === 'solved' || state.status === 'revealed') return 0;
  const line = state.activeLineCandidates[0] ?? state.solutionMoves;
  const remainingPlies = Math.max(0, line.length - state.stepIndex);
  if (state.status === 'awaiting_opponent') {
    return Math.floor(remainingPlies / 2);
  }
  return Math.ceil(remainingPlies / 2);
}

export function isPuzzleComplete(state: PuzzleSessionState): boolean {
  return state.status === 'solved';
}

export function computePuzzleAccuracy(
  mistakes: number,
  hintsUsed: number,
  totalPlayerMoves: number,
  revealed = false,
): number {
  if (revealed) return 0;
  const total = Math.max(1, totalPlayerMoves);
  const penalty = mistakes * 0.35 + hintsUsed * 0.15;
  const raw = Math.max(0, Math.min(1, 1 - penalty / Math.max(1, total * 0.75 + 0.5)));
  return Math.round(raw * 100);
}

export function formatElapsedTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs.toString().padStart(2, '0')}s`;
}

export interface WrongMoveExplanation {
  summary: string;
  reasons: string[];
}

export interface AdaptiveRecommendationOptions {
  targetRating?: number;
  weakMotifs?: string[];
  puzzleStats?: {
    solvedCount: number;
    avgAccuracy: number | null;
    avgTimeMs: number | null;
  };
  limit?: number;
}

export interface RecommendedPuzzle {
  puzzle: PuzzleItem;
  score: number;
  reasons: string[];
}

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const PIECE_LABELS: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

/**
 * Generates an accurate, chess.js-verified explanation of WHY a player's move failed
 * (never invents illegal moves or fake engine numbers).
 */
export function explainWrongPuzzleMove(
  fenBefore: string,
  wrongMove: ParsedMove,
  expectedUci?: string,
): WrongMoveExplanation {
  const reasons: string[] = [];

  try {
    const afterBoard = new Chess(wrongMove.fenAfter);
    const opponentMoves = afterBoard.moves({ verbose: true });

    // 1. Check if the wrong move immediately hangs checkmate in 1
    const mateReply = opponentMoves.find((om) => {
      const test = new Chess(wrongMove.fenAfter);
      test.move(om);
      return test.isCheckmate();
    });
    if (mateReply) {
      reasons.push(`It allows immediate checkmate with ${mateReply.san}.`);
    }

    // 2. Check if the wrong move drops a piece en prise (higher value captured cheaply)
    if (!mateReply) {
      const capturesOnTarget = opponentMoves.filter(
        (om) => om.to === wrongMove.to && Boolean(om.captured),
      );
      if (capturesOnTarget.length > 0) {
        const movedPiece = afterBoard.get(wrongMove.to as import('chess.js').Square);
        const movedVal = movedPiece ? PIECE_VALUES[movedPiece.type] ?? 0 : 0;
        const cheapest = capturesOnTarget.sort(
          (a, b) => (PIECE_VALUES[a.piece] ?? 9) - (PIECE_VALUES[b.piece] ?? 9),
        )[0];
        const attackerVal = PIECE_VALUES[cheapest.piece] ?? 0;
        const capturedVal = wrongMove.captured ? PIECE_VALUES[wrongMove.captured] ?? 0 : 0;

        if (movedVal > capturedVal + 1 || (attackerVal < movedVal && capturedVal < movedVal)) {
          const pieceName = movedPiece ? PIECE_LABELS[movedPiece.type] : 'piece';
          reasons.push(
            `Your ${pieceName} on ${wrongMove.to} can be captured by ${cheapest.san}${
              capturedVal > 0 ? ' for a losing trade' : ''
            }.`,
          );
        }
      }
    }

    // 3. Check if the wrong move missed an immediate checkmate available on the board
    if (expectedUci) {
      const expParsed = parseUci(expectedUci);
      if (expParsed) {
        const beforeBoard = new Chess(fenBefore);
        const expMv = beforeBoard.move(expParsed);
        if (expMv) {
          if (beforeBoard.isCheckmate()) {
            reasons.push('There is an immediate checkmate available in this position.');
          } else if (beforeBoard.inCheck() && !wrongMove.isCheck) {
            reasons.push('The winning continuation keeps up forcing pressure with check.');
          } else if (expMv.captured && !wrongMove.captured) {
            reasons.push('Look for a forcing capture rather than a quiet move.');
          }
        }
      }
    }

    // 4. Check if opponent gains a check
    if (!mateReply && opponentMoves.some((om) => om.san.includes('+'))) {
      reasons.push('It gives the opponent a counter-check to seize the initiative.');
    }
  } catch {
    // Graceful fallback if FEN parsing fails
  }

  if (reasons.length === 0) {
    reasons.push('It lets the opponent escape or fails to create a decisive threat.');
  }

  return {
    summary: `${wrongMove.san} isn't the tactic here. ${reasons[0]}`,
    reasons,
  };
}

/**
 * Recommends puzzles tailored to the player's estimated rating, success rate,
 * solving history, weak puzzle themes, and recurring game-analysis mistake motifs.
 */
export function recommendAdaptivePuzzles(
  puzzles: PuzzleItem[],
  progressByPuzzleId: Map<
    string,
    { completed: boolean; mistakes: number; hintsUsed: number; bestTimeMs?: number }
  >,
  options: AdaptiveRecommendationOptions = {},
): RecommendedPuzzle[] {
  const limit = options.limit ?? 10;
  const targetRating = options.targetRating ?? 1300;
  const weakThemes = new Set<string>();

  // Map game-analysis motifs to corresponding Lichess puzzle themes
  const motifMap: Record<string, string[]> = {
    'Hanging Piece': ['hangingPiece', 'fork', 'discoveredAttack'],
    'Missed Mate': ['mate', 'mateIn1', 'mateIn2', 'mateIn3', 'backRankMate'],
    'Allows Mate': ['mate', 'mateIn2', 'defensiveMove', 'backRankMate'],
    Fork: ['fork'],
    Pin: ['pin', 'skewer'],
    'Back Rank': ['backRankMate'],
    'Missed Tactic': ['short', 'long', 'crushing', 'sacrifice'],
  };

  for (const motif of options.weakMotifs ?? []) {
    for (const mapped of motifMap[motif] ?? [motif.toLowerCase()]) {
      weakThemes.add(mapped);
    }
  }

  // Learn weak themes directly from puzzle mistakes/hints history
  const themeErrors = new Map<string, number>();
  for (const p of puzzles) {
    const prog = progressByPuzzleId.get(p.id);
    if (!prog) continue;
    const struggles = prog.mistakes + prog.hintsUsed;
    if (struggles > 0) {
      for (const th of p.themes ?? []) {
        themeErrors.set(th, (themeErrors.get(th) ?? 0) + struggles);
      }
    }
  }
  for (const [th, errCount] of themeErrors.entries()) {
    if (errCount >= 1) weakThemes.add(th);
  }

  // Gently dial difficulty down when accuracy is low, up when crushing it
  const acc = options.puzzleStats?.avgAccuracy;
  const adjustedTarget =
    acc !== null && acc !== undefined
      ? acc >= 88
        ? targetRating + 150
        : acc < 55
          ? Math.max(800, targetRating - 180)
          : targetRating
      : targetRating;

  const scored: RecommendedPuzzle[] = [];

  for (const p of puzzles) {
    if (isPartialSamplePuzzle(p)) continue;
    const prog = progressByPuzzleId.get(p.id);
    const reasons: string[] = [];
    let score = 100;

    // 1. Strongly prefer unsolved puzzles or ones with prior mistakes
    if (!prog) {
      score += 35;
    } else if (!prog.completed) {
      score += 55;
      reasons.push('Previously missed — retry');
    } else if (prog.mistakes > 0) {
      score += 18;
      reasons.push('Review weak spot');
    } else {
      score -= 45;
    }

    // 2. Rating proximity to adjusted target
    const ratingGap = Math.abs(p.rating - adjustedTarget);
    if (ratingGap <= 150) {
      score += 30;
      reasons.push('Matches your level');
    } else if (ratingGap <= 350) {
      score += 15;
    } else {
      score -= Math.min(35, Math.floor(ratingGap / 40));
    }

    // 3. Boost puzzles matching weak tactical themes / game motifs
    const matchedThemes = (p.themes ?? []).filter((t) => weakThemes.has(t));
    if (matchedThemes.length > 0) {
      score += Math.min(40, matchedThemes.length * 16);
      reasons.push(`Targets ${matchedThemes[0]}`);
    }

    // 4. Encourage multi-move calculation growth
    const movesLen = getSolutionMoves(p).length;
    if (movesLen >= 3) {
      score += 12;
      reasons.push('Multi-move calculation');
    }

    // 5. Small popularity boost if present
    if (typeof p.popularity === 'number' && p.popularity >= 90) {
      score += 6;
    }

    if (reasons.length === 0) reasons.push('Balanced training pick');
    scored.push({ puzzle: p, score, reasons });
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * Validates and applies a player's move attempt inside a multi-move puzzle session.
 * Never mutates the passed `state` object.
 */
export function submitPlayerMove(
  state: PuzzleSessionState,
  from: string,
  to: string,
  promotion?: string,
  options?: {
    now?: number;
    isAlternativeWinningMove?: (fenAfter: string, uci: string) => boolean;
  },
): SubmitMoveOutcome {
  if (state.status !== 'playing') {
    return { result: 'ignored', state };
  }

  const now = options?.now ?? Date.now();
  let board: Chess;
  try {
    board = new Chess(state.currentFen);
  } catch {
    return { result: 'illegal', state };
  }

  const fenBefore = board.fen();
  let mv;
  try {
    mv = board.move({ from, to, promotion });
  } catch {
    return { result: 'illegal', state };
  }
  if (!mv) {
    return { result: 'illegal', state };
  }

  const playedUci = `${mv.from}${mv.to}${mv.promotion ?? ''}`.toLowerCase();
  const parsedMove: ParsedMove = {
    uci: playedUci,
    san: mv.san,
    from: mv.from,
    to: mv.to,
    promotion: mv.promotion || undefined,
    color: mv.color,
    captured: mv.captured || undefined,
    fenBefore,
    fenAfter: board.fen(),
    isCheck: board.inCheck(),
    isCheckmate: board.isCheckmate(),
  };

  // 1. Check against all currently active candidate lines (supports multi-branch puzzles)
  const matchingLines = state.activeLineCandidates.filter(
    (line) => line[state.stepIndex] === playedUci,
  );

  if (matchingLines.length > 0) {
    const isAltBranch = matchingLines[0].join(' ') !== state.solutionMoves.join(' ');
    const nextStepIndex = state.stepIndex + 1;
    const primaryLine = matchingLines[0];
    const nextPlayed = [...state.playedMoves, parsedMove];
    const isComplete = parsedMove.isCheckmate || nextStepIndex >= primaryLine.length;

    if (isComplete) {
      const elapsedMs = Math.max(0, now - state.startedAt);
      const accuracy = computePuzzleAccuracy(
        state.mistakes,
        state.hintsUsed,
        state.totalPlayerMoves,
        false,
      );
      const solvedState: PuzzleSessionState = {
        ...state,
        currentFen: parsedMove.fenAfter,
        activeLineCandidates: matchingLines,
        stepIndex: nextStepIndex,
        playedMoves: nextPlayed,
        status: 'solved',
        hintLevel: 0,
        elapsedMs,
        lastMove: { from: mv.from, to: mv.to },
        wrongMove: null,
        acceptedAlternative: state.acceptedAlternative || isAltBranch,
        feedback: {
          kind: 'correct',
          message: parsedMove.isCheckmate
            ? `Checkmate! ${mv.san} solves the puzzle (${accuracy}% accuracy, ${formatElapsedTime(elapsedMs)}).`
            : isAltBranch
              ? `Solved via valid alternative line! ${mv.san} completes the tactic (${accuracy}% accuracy).`
              : state.mistakes === 0
                ? `Nailed it! ${mv.san} completes the solution (${accuracy}% accuracy, ${formatElapsedTime(elapsedMs)}).`
                : `Solved! ${mv.san} finishes the puzzle (${accuracy}% accuracy, ${formatElapsedTime(elapsedMs)}).`,
        },
      };
      return {
        result: 'solved',
        state: solvedState,
        move: parsedMove,
        isAlternative: isAltBranch,
      };
    }

    const oppUci = primaryLine[nextStepIndex];
    const oppParsed = parseUci(oppUci);
    if (!oppParsed) {
      // Defensive fallback if line ends unexpectedly
      const elapsedMs = Math.max(0, now - state.startedAt);
      return {
        result: 'solved',
        state: {
          ...state,
          currentFen: parsedMove.fenAfter,
          activeLineCandidates: matchingLines,
          stepIndex: nextStepIndex,
          playedMoves: nextPlayed,
          status: 'solved',
          hintLevel: 0,
          elapsedMs,
          lastMove: { from: mv.from, to: mv.to },
          wrongMove: null,
          feedback: { kind: 'correct', message: `Puzzle complete with ${mv.san}!` },
        },
        move: parsedMove,
        isAlternative: isAltBranch,
      };
    }

    const remaining = Math.floor((primaryLine.length - nextStepIndex) / 2);
    const continueState: PuzzleSessionState = {
      ...state,
      currentFen: parsedMove.fenAfter,
      activeLineCandidates: matchingLines,
      stepIndex: nextStepIndex,
      totalPlayerMoves: Math.ceil(primaryLine.length / 2),
      playedMoves: nextPlayed,
      status: 'awaiting_opponent',
      hintLevel: 0,
      lastMove: { from: mv.from, to: mv.to },
      wrongMove: null,
      acceptedAlternative: state.acceptedAlternative || isAltBranch,
      feedback: {
        kind: 'continue',
        message: `Great move! ${mv.san} is right — ${remaining} more ${remaining === 1 ? 'move' : 'moves'} to go...`,
      },
    };
    return {
      result: 'correct_continue',
      state: continueState,
      move: parsedMove,
      opponentReply: { uci: oppUci, ...oppParsed },
      isAlternative: isAltBranch,
    };
  }

  // 2. Alternative immediate checkmate is ALWAYS accepted (never a mistake!)
  if (parsedMove.isCheckmate) {
    const elapsedMs = Math.max(0, now - state.startedAt);
    const accuracy = computePuzzleAccuracy(
      state.mistakes,
      state.hintsUsed,
      state.totalPlayerMoves,
      false,
    );
    const solvedAltState: PuzzleSessionState = {
      ...state,
      currentFen: parsedMove.fenAfter,
      stepIndex: state.stepIndex + 1,
      playedMoves: [...state.playedMoves, parsedMove],
      status: 'solved',
      hintLevel: 0,
      elapsedMs,
      lastMove: { from: mv.from, to: mv.to },
      wrongMove: null,
      acceptedAlternative: true,
      feedback: {
        kind: 'alternative',
        message: `Brilliant! ${mv.san} is an alternative checkmate (${accuracy}% accuracy, ${formatElapsedTime(elapsedMs)})!`,
      },
    };
    return {
      result: 'solved',
      state: solvedAltState,
      move: parsedMove,
      isAlternative: true,
    };
  }

  // 3. For Mate-in-2 (or remaining mate distance 2), accept any forced alternative Mate-in-2!
  const remainingPlies = Math.max(
    0,
    (state.activeLineCandidates[0]?.length ?? state.solutionMoves.length) - state.stepIndex,
  );
  const mateDist = getPuzzleMateDistance(state.puzzle);
  if (mateDist !== null && remainingPlies === 3) {
    const altMate = findAlternativeMateInOneReply(parsedMove.fenAfter);
    if (altMate) {
      const oppParsed = parseUci(altMate.oppUci)!;
      const prefix = state.playedMoves.map((m) => m.uci);
      const dynamicLine = [...prefix, playedUci, altMate.oppUci, altMate.mateUci];
      const continueAltState: PuzzleSessionState = {
        ...state,
        currentFen: parsedMove.fenAfter,
        activeLineCandidates: [dynamicLine],
        stepIndex: state.stepIndex + 1,
        totalPlayerMoves: Math.ceil(dynamicLine.length / 2),
        playedMoves: [...state.playedMoves, parsedMove],
        status: 'awaiting_opponent',
        hintLevel: 0,
        lastMove: { from: mv.from, to: mv.to },
        wrongMove: null,
        acceptedAlternative: true,
        feedback: {
          kind: 'alternative',
          message: `Nice alternative! ${mv.san} also forces checkmate — finish the mate!`,
        },
      };
      return {
        result: 'correct_continue',
        state: continueAltState,
        move: parsedMove,
        opponentReply: { uci: altMate.oppUci, ...oppParsed },
        isAlternative: true,
      };
    }
  }

  // 4. Optional external alternative winning move evaluator hook (e.g., Stockfish-verified)
  if (options?.isAlternativeWinningMove?.(parsedMove.fenAfter, playedUci)) {
    const elapsedMs = Math.max(0, now - state.startedAt);
    const accuracy = computePuzzleAccuracy(
      state.mistakes,
      state.hintsUsed,
      state.totalPlayerMoves,
      false,
    );
    const solvedAltState: PuzzleSessionState = {
      ...state,
      currentFen: parsedMove.fenAfter,
      stepIndex: state.stepIndex + 1,
      playedMoves: [...state.playedMoves, parsedMove],
      status: 'solved',
      hintLevel: 0,
      elapsedMs,
      lastMove: { from: mv.from, to: mv.to },
      wrongMove: null,
      acceptedAlternative: true,
      feedback: {
        kind: 'alternative',
        message: `Accepted! ${mv.san} is an alternative winning move (${accuracy}% accuracy).`,
      },
    };
    return {
      result: 'solved',
      state: solvedAltState,
      move: parsedMove,
      isAlternative: true,
    };
  }

  // 5. Wrong move — explain WHY it fails and keep currentFen & stepIndex intact so puzzle state is never corrupted
  const expectedUci = state.activeLineCandidates[0]?.[state.stepIndex];
  const explanation = explainWrongPuzzleMove(fenBefore, parsedMove, expectedUci);
  const wrongState: PuzzleSessionState = {
    ...state,
    mistakes: state.mistakes + 1,
    wrongMove: { from: mv.from, to: mv.to, san: mv.san },
    feedback: {
      kind: 'wrong',
      message: explanation.summary,
    },
  };
  return {
    result: 'wrong',
    state: wrongState,
    move: parsedMove,
  };
}

/**
 * Executes the forced opponent reply after a correct non-final player move.
 */
export function applyOpponentResponse(
  state: PuzzleSessionState,
): { state: PuzzleSessionState; move: ParsedMove | null } {
  if (state.status !== 'awaiting_opponent') {
    return { state, move: null };
  }

  const line = state.activeLineCandidates[0] ?? state.solutionMoves;
  const oppUci = line[state.stepIndex];
  const parsed = oppUci ? parseUci(oppUci) : null;
  if (!parsed) {
    return {
      state: { ...state, status: 'playing' },
      move: null,
    };
  }

  const board = new Chess(state.currentFen);
  const fenBefore = board.fen();
  const mv = board.move(parsed);
  if (!mv) {
    return {
      state: { ...state, status: 'playing' },
      move: null,
    };
  }

  const oppMove: ParsedMove = {
    uci: `${mv.from}${mv.to}${mv.promotion ?? ''}`.toLowerCase(),
    san: mv.san,
    from: mv.from,
    to: mv.to,
    promotion: mv.promotion || undefined,
    color: mv.color,
    captured: mv.captured || undefined,
    fenBefore,
    fenAfter: board.fen(),
    isCheck: board.inCheck(),
    isCheckmate: board.isCheckmate(),
  };

  const nextStepIndex = state.stepIndex + 1;
  const remainingPlayerMoves = Math.ceil(Math.max(0, line.length - nextStepIndex) / 2);

  if (nextStepIndex >= line.length) {
    return {
      state: {
        ...state,
        currentFen: oppMove.fenAfter,
        stepIndex: nextStepIndex,
        playedMoves: [...state.playedMoves, oppMove],
        status: 'solved',
        lastMove: { from: mv.from, to: mv.to },
        wrongMove: null,
        feedback: {
          kind: 'correct',
          message: `Opponent played ${mv.san} — sequence complete!`,
        },
      },
      move: oppMove,
    };
  }

  return {
    state: {
      ...state,
      currentFen: oppMove.fenAfter,
      stepIndex: nextStepIndex,
      playedMoves: [...state.playedMoves, oppMove],
      status: 'playing',
      lastMove: { from: mv.from, to: mv.to },
      wrongMove: null,
      feedback: {
        kind: 'opponent',
        message: `Opponent replied ${mv.san}. Find your next move (${remainingPlayerMoves} left)!`,
      },
    },
    move: oppMove,
  };
}

/**
 * Safely undoes back to the previous player decision point without corrupting puzzle state.
 */
export function undoPuzzleMove(state: PuzzleSessionState): PuzzleSessionState {
  if (state.status === 'revealed') return state;
  // First clear any wrong move marker
  if (state.wrongMove && state.playedMoves.length === 0) {
    return {
      ...state,
      wrongMove: null,
      feedback: { kind: 'idle', message: '' },
    };
  }
  if (state.playedMoves.length === 0) return state;

  // Step back 1 move if awaiting opponent, else step back 2 moves (opponent reply + player move)
  const stepsBack =
    state.status === 'awaiting_opponent'
      ? 1
      : state.playedMoves.length >= 2 && state.playedMoves.length % 2 === 0
        ? 2
        : 1;

  const nextPlayed = state.playedMoves.slice(0, Math.max(0, state.playedMoves.length - stepsBack));
  const nextStepIndex = nextPlayed.length;
  const nextFen =
    nextPlayed.length > 0 ? nextPlayed[nextPlayed.length - 1].fenAfter : state.initialFen;
  const prevMove = nextPlayed.length > 0 ? nextPlayed[nextPlayed.length - 1] : null;

  // Recompute active candidate lines matching the rewound prefix
  const matched = state.allLines.filter((line) =>
    nextPlayed.every((pm, idx) => line[idx] === pm.uci),
  );
  const activeLineCandidates = matched.length > 0 ? matched : state.allLines;

  return {
    ...state,
    currentFen: nextFen,
    activeLineCandidates,
    stepIndex: nextStepIndex,
    totalPlayerMoves: Math.max(1, Math.ceil((activeLineCandidates[0]?.length ?? 1) / 2)),
    playedMoves: nextPlayed,
    status: 'playing',
    hintLevel: 0,
    lastMove: prevMove ? { from: prevMove.from, to: prevMove.to } : null,
    wrongMove: null,
    feedback: {
      kind: 'idle',
      message:
        nextStepIndex === 0
          ? 'Returned to the start of the puzzle.'
          : 'Stepped back one move. Try continuing from here!',
    },
  };
}

/**
 * Escalates hint level: 1 = piece square, 2 = full arrow (from -> to).
 */
export function requestPuzzleHint(state: PuzzleSessionState): {
  state: PuzzleSessionState;
  hintMove: { uci: string; from: string; to: string; san: string } | null;
} {
  if (state.status !== 'playing') {
    return { state, hintMove: null };
  }
  const line = state.activeLineCandidates[0] ?? state.solutionMoves;
  const expectedUci = line[state.stepIndex];
  const parsed = expectedUci ? parseUci(expectedUci) : null;
  if (!parsed) return { state, hintMove: null };

  let san = expectedUci;
  try {
    const b = new Chess(state.currentFen);
    const mv = b.move(parsed);
    if (mv) san = mv.san;
  } catch {
    // ignore
  }

  const nextLevel: 1 | 2 = state.hintLevel >= 1 ? 2 : 1;
  const hintsUsed = nextLevel > state.hintLevel ? state.hintsUsed + 1 : state.hintsUsed;

  return {
    state: {
      ...state,
      hintLevel: nextLevel,
      hintsUsed,
      wrongMove: null,
      feedback: {
        kind: 'idle',
        message:
          nextLevel === 1
            ? `Hint: Look at the piece on ${parsed.from}.`
            : `Hint: Move ${parsed.from} → ${parsed.to} (${san}).`,
      },
    },
    hintMove: { uci: expectedUci, from: parsed.from, to: parsed.to, san },
  };
}

export function revealPuzzleSolution(state: PuzzleSessionState): PuzzleSessionState {
  const line = state.activeLineCandidates[0] ?? state.solutionMoves;
  const sanMoves = buildSolutionReview(state.puzzle, line).map((s) => s.san);
  return {
    ...state,
    status: 'revealed',
    hintLevel: 0,
    wrongMove: null,
    feedback: {
      kind: 'revealed',
      message: `Solution: ${sanMoves.join(' ')}`,
    },
  };
}

export function resetPuzzleSession(
  puzzle: PuzzleItem,
  now = Date.now(),
): PuzzleSessionState {
  return createPuzzleSession(puzzle, now);
}

/**
 * Generates step-by-step metadata for interactive Solution Review Mode.
 */
export function buildSolutionReview(
  puzzle: PuzzleItem,
  overrideLine?: string[],
): SolutionReviewStep[] {
  const moves = overrideLine ?? getSolutionMoves(puzzle);
  const steps: SolutionReviewStep[] = [];
  let board: Chess;
  try {
    board = new Chess(puzzle.fen);
  } catch {
    return steps;
  }

  for (let i = 0; i < moves.length; i++) {
    const parsed = parseUci(moves[i]);
    if (!parsed) break;
    const fenBefore = board.fen();
    try {
      const mv = board.move(parsed);
      if (!mv) break;
      const moveNo = Math.floor(i / 2) + 1;
      steps.push({
        ply: i + 1,
        label: i % 2 === 0 ? `${moveNo}. ${mv.san}` : `${moveNo}... ${mv.san}`,
        color: mv.color,
        isPlayerMove: i % 2 === 0,
        uci: `${mv.from}${mv.to}${mv.promotion ?? ''}`.toLowerCase(),
        san: mv.san,
        from: mv.from,
        to: mv.to,
        promotion: mv.promotion || undefined,
        fenBefore,
        fenAfter: board.fen(),
        isCheck: board.inCheck(),
        isCheckmate: board.isCheckmate(),
      });
      if (board.isCheckmate()) break;
    } catch {
      break;
    }
  }
  return steps;
}

/**
 * Simple RFC-4180-compatible CSV line parser handling quoted commas and escaped quotes.
 */
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

/**
 * Parses and validates Lichess Puzzle Database CSV text.
 *
 * Official Lichess CSV columns:
 * PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
 *
 * IMPORTANT: In Lichess CSV format, `Moves[0]` is the opponent's last blunder move
 * executed from `FEN` to reach the puzzle starting position. The player's solution
 * starts at `Moves[1]`, followed by forced opponent replies (`Moves[2]`), etc.
 *
 * Set `mode: 'direct'` if importing a CSV where `FEN` is already the player-to-move position.
 */
export function parseAndValidateLichessCsv(
  csvText: string,
  options?: {
    mode?: 'lichess-csv' | 'direct';
    maxPuzzles?: number;
  },
): LichessCsvImportResult {
  const mode = options?.mode ?? 'lichess-csv';
  const maxPuzzles = options?.maxPuzzles ?? 5000;

  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const puzzles: PuzzleItem[] = [];
  const errors: Array<{ row: number; id?: string; reason: string }> = [];
  const seenIds = new Set<string>();
  let rejectedCount = 0;

  for (let i = 0; i < lines.length; i++) {
    if (puzzles.length >= maxPuzzles) break;
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 4) {
      // Skip header/empty rows gracefully
      if (i === 0 && /puzzle/i.test(lines[i])) continue;
      rejectedCount++;
      errors.push({ row: i + 1, reason: `Expected at least 4 CSV columns, got ${cols.length}.` });
      continue;
    }

    // Skip standard header row
    if (i === 0 && cols[0].trim().toLowerCase() === 'puzzleid') {
      continue;
    }

    const id = cols[0].trim();
    const rawFen = cols[1].trim();
    const rawMoves = cols[2].trim().split(/\s+/).filter(Boolean).map(normalizeUci);
    const rating = Number(cols[3].trim());
    const ratingDeviation = cols[4] !== undefined && cols[4].trim() !== '' ? Number(cols[4].trim()) : undefined;
    const popularity = cols[5] !== undefined && cols[5].trim() !== '' ? Number(cols[5].trim()) : undefined;
    const nbPlays = cols[6] !== undefined && cols[6].trim() !== '' ? Number(cols[6].trim()) : undefined;
    const themes = cols[7] ? cols[7].trim().split(/\s+/).filter(Boolean) : [];
    const gameUrl = cols[8] ? cols[8].trim() || undefined : undefined;
    const openingTags = cols[9] ? cols[9].trim().split(/\s+/).filter(Boolean) : undefined;

    if (!id) {
      rejectedCount++;
      errors.push({ row: i + 1, reason: 'Empty PuzzleId.' });
      continue;
    }
    if (seenIds.has(id)) {
      continue;
    }
    if (!Number.isFinite(rating) || rating < 100 || rating > 4000) {
      rejectedCount++;
      errors.push({ row: i + 1, id, reason: `Invalid rating: "${cols[3]}".` });
      continue;
    }

    let board: Chess;
    try {
      board = new Chess(rawFen);
    } catch {
      rejectedCount++;
      errors.push({ row: i + 1, id, reason: 'Invalid FEN string.' });
      continue;
    }

    let puzzleFen = board.fen();
    let solutionMoves = rawMoves;

    if (mode === 'lichess-csv') {
      if (rawMoves.length < 2) {
        rejectedCount++;
        errors.push({
          row: i + 1,
          id,
          reason: 'Lichess CSV puzzle must include setup move + at least 1 solution move.',
        });
        continue;
      }
      const setupParsed = parseUci(rawMoves[0]);
      if (!setupParsed) {
        rejectedCount++;
        errors.push({ row: i + 1, id, reason: `Invalid setup move UCI: "${rawMoves[0]}".` });
        continue;
      }
      try {
        const setupMv = board.move(setupParsed);
        if (!setupMv) {
          rejectedCount++;
          errors.push({ row: i + 1, id, reason: `Illegal setup move: "${rawMoves[0]}".` });
          continue;
        }
      } catch {
        rejectedCount++;
        errors.push({ row: i + 1, id, reason: `Illegal setup move: "${rawMoves[0]}".` });
        continue;
      }
      puzzleFen = board.fen();
      solutionMoves = rawMoves.slice(1);
    }

    const candidate: PuzzleItem = {
      id,
      fen: puzzleFen,
      bestMove: solutionMoves[0],
      moves: solutionMoves,
      turn: board.turn(),
      rating: Math.round(rating),
      ratingDeviation: Number.isFinite(ratingDeviation) ? ratingDeviation : undefined,
      popularity: Number.isFinite(popularity) ? popularity : undefined,
      nbPlays: Number.isFinite(nbPlays) ? nbPlays : undefined,
      themes,
      gameUrl,
      openingTags: openingTags && openingTags.length > 0 ? openingTags : undefined,
      source: 'lichess-import',
      isPartialSequence: false,
    };

    const validation = validatePuzzle(candidate);
    if (!validation.valid) {
      rejectedCount++;
      errors.push({ row: i + 1, id, reason: validation.reason ?? 'Failed integrity validation.' });
      continue;
    }

    candidate.moves = validation.sanitizedMoves;
    candidate.bestMove = validation.sanitizedMoves[0];
    seenIds.add(id);
    puzzles.push(candidate);
  }

  return {
    puzzles,
    totalRows: lines.length,
    rejectedCount,
    errors,
  };
}
