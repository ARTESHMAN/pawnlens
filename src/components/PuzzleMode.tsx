import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  AlertCircle,
  ArrowRight,
  Brain,
  CheckCircle2,
  Eye,
  Flame,
  FlipVertical2,
  HelpCircle,
  Loader2,
  Puzzle,
  RotateCcw,
  Shuffle,
  Trophy,
  XCircle,
} from 'lucide-react';
import type { AciAnalysisResult, PuzzleItem } from '../types/chess';
import { analyzeWithACI, formatAciEval } from '../engine/aciEngine';
import { playChessSound, soundForSan } from '../services/audio';
import { ChessBoardPane } from './ChessBoardPane';

interface PuzzleModeProps {
  soundEnabled: boolean;
}

const STATS_STORAGE_KEY = 'pawnlens:puzzle-stats';

interface PuzzleStats {
  solvedCount: number;
  streak: number;
  bestStreak: number;
}

type RatingBand = 'all' | '800-1200' | '1200-1600' | '1600-2000' | '2000+';

function readPuzzleStats(): PuzzleStats {
  try {
    const raw = window.localStorage.getItem(STATS_STORAGE_KEY);
    if (!raw) return { solvedCount: 0, streak: 0, bestStreak: 0 };
    const parsed = JSON.parse(raw) as Partial<PuzzleStats>;
    return {
      solvedCount: Number(parsed.solvedCount) || 0,
      streak: Number(parsed.streak) || 0,
      bestStreak: Number(parsed.bestStreak) || 0,
    };
  } catch {
    return { solvedCount: 0, streak: 0, bestStreak: 0 };
  }
}

function writePuzzleStats(stats: PuzzleStats): void {
  try {
    window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
}

function matchesRatingBand(rating: number, band: RatingBand): boolean {
  switch (band) {
    case '800-1200':
      return rating >= 800 && rating < 1200;
    case '1200-1600':
      return rating >= 1200 && rating < 1600;
    case '1600-2000':
      return rating >= 1600 && rating < 2000;
    case '2000+':
      return rating >= 2000;
    default:
      return true;
  }
}

export function PuzzleMode({ soundEnabled }: PuzzleModeProps) {
  const [allPuzzles, setAllPuzzles] = useState<PuzzleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [ratingBand, setRatingBand] = useState<RatingBand>('all');
  const [themeFilter, setThemeFilter] = useState<string>('all');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [manualFlip, setManualFlip] = useState(false);

  const [stats, setStats] = useState<PuzzleStats>(readPuzzleStats);
  const [solvedCurrent, setSolvedCurrent] = useState(false);
  const [revealedCurrent, setRevealedCurrent] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [playedFen, setPlayedFen] = useState<string | null>(null);
  const [attemptedWrong, setAttemptedWrong] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'idle' | 'correct' | 'wrong' | 'revealed';
    message: string;
  }>({ kind: 'idle', message: '' });

  // Ask ACI state with stale-response cancellation guard
  const [aciLoading, setAciLoading] = useState(false);
  const [aciError, setAciError] = useState<string | null>(null);
  const [aciResult, setAciResult] = useState<AciAnalysisResult | null>(null);
  const aciAbortRef = useRef<AbortController | null>(null);

  // Fetch puzzles JSON once
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    fetch('/puzzles/puzzles_sample.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading puzzles`);
        return res.json() as Promise<PuzzleItem[]>;
      })
      .then((data) => {
        if (!cancelled) {
          setAllPuzzles(Array.isArray(data) ? data : []);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load puzzles.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const availableThemes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of allPuzzles) {
      for (const t of p.themes ?? []) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([theme, count]) => ({ theme, count }));
  }, [allPuzzles]);

  const filteredPuzzles = useMemo(() => {
    return allPuzzles.filter((p) => {
      if (!matchesRatingBand(p.rating, ratingBand)) return false;
      if (themeFilter !== 'all' && !(p.themes ?? []).includes(themeFilter)) return false;
      return true;
    });
  }, [allPuzzles, ratingBand, themeFilter]);

  const puzzle = filteredPuzzles[currentIndex] ?? null;

  const resetPuzzleUi = useCallback(() => {
    aciAbortRef.current?.abort();
    aciAbortRef.current = null;
    setSolvedCurrent(false);
    setRevealedCurrent(false);
    setShowHint(false);
    setPlayedFen(null);
    setAttemptedWrong(false);
    setManualFlip(false);
    setFeedback({ kind: 'idle', message: '' });
    setAciResult(null);
    setAciError(null);
    setAciLoading(false);
  }, []);

  const goToIndex = useCallback(
    (idx: number) => {
      if (filteredPuzzles.length === 0) return;
      const wrapped = ((idx % filteredPuzzles.length) + filteredPuzzles.length) % filteredPuzzles.length;
      setCurrentIndex(wrapped);
      resetPuzzleUi();
    },
    [filteredPuzzles.length, resetPuzzleUi],
  );

  const handleNextPuzzle = useCallback(() => {
    goToIndex(currentIndex + 1);
  }, [currentIndex, goToIndex]);

  const handleShuffle = () => {
    if (filteredPuzzles.length <= 1) return;
    let next = Math.floor(Math.random() * filteredPuzzles.length);
    if (next === currentIndex) next = (next + 1) % filteredPuzzles.length;
    goToIndex(next);
  };

  const bestMoveSan = useMemo(() => {
    if (!puzzle) return null;
    try {
      const board = new Chess(puzzle.fen);
      const uci = puzzle.bestMove.trim().toLowerCase();
      const mv = board.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      return mv ? mv.san : puzzle.bestMove;
    } catch {
      return puzzle.bestMove;
    }
  }, [puzzle]);

  const handleMoveAttempt = (from: string, to: string, promotion?: string): boolean => {
    if (!puzzle || solvedCurrent || revealedCurrent) return false;
    const board = new Chess(puzzle.fen);
    try {
      const mv = board.move({ from, to, promotion });
      if (!mv) return false;
      const playedUci = `${mv.from}${mv.to}${mv.promotion ?? ''}`.toLowerCase();
      const expectedUci = puzzle.bestMove.trim().toLowerCase();

      if (playedUci === expectedUci) {
        playChessSound(
          mv.san.includes('#') ? 'end' : 'correct',
          soundEnabled,
        );
        setPlayedFen(board.fen());
        setSolvedCurrent(true);
        setShowHint(false);
        setFeedback({
          kind: 'correct',
          message: attemptedWrong
            ? `Correct! ${mv.san} is the winning tactic.`
            : `Nailed it! ${mv.san} is the best move!`,
        });

        setStats((prev) => {
          const nextStreak = attemptedWrong ? prev.streak : prev.streak + 1;
          const updated: PuzzleStats = {
            solvedCount: prev.solvedCount + 1,
            streak: nextStreak,
            bestStreak: Math.max(prev.bestStreak, nextStreak),
          };
          writePuzzleStats(updated);
          return updated;
        });
        return true;
      }

      playChessSound('wrong', soundEnabled);
      if (!attemptedWrong) {
        setAttemptedWrong(true);
        setStats((prev) => {
          const updated: PuzzleStats = { ...prev, streak: 0 };
          writePuzzleStats(updated);
          return updated;
        });
      }
      setFeedback({
        kind: 'wrong',
        message: `${mv.san} isn't the tactic here. Try again, click Hint, or reveal the solution.`,
      });
      return false;
    } catch {
      return false;
    }
  };

  const handleRevealSolution = () => {
    if (!puzzle) return;
    setRevealedCurrent(true);
    setShowHint(false);
    setFeedback({
      kind: 'revealed',
      message: `Solution: ${bestMoveSan ?? puzzle.bestMove} (${puzzle.bestMove})`,
    });
    if (!solvedCurrent) {
      setStats((prev) => {
        const updated: PuzzleStats = { ...prev, streak: 0 };
        writePuzzleStats(updated);
        return updated;
      });
    }
    try {
      const board = new Chess(puzzle.fen);
      const uci = puzzle.bestMove.trim().toLowerCase();
      const mv = board.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      if (mv) {
        playChessSound(soundForSan(mv.san, mv.captured), soundEnabled);
      }
    } catch {
      // ignore sound error
    }
  };

  const handleAskAci = async () => {
    if (!puzzle) return;
    aciAbortRef.current?.abort();
    const controller = new AbortController();
    aciAbortRef.current = controller;
    setAciLoading(true);
    setAciError(null);
    try {
      const res = await analyzeWithACI(puzzle.fen, 3, { signal: controller.signal });
      if (!controller.signal.aborted) {
        setAciResult(res);
      }
    } catch (err) {
      if (!controller.signal.aborted && (err as Error)?.name !== 'AbortError') {
        setAciError(err instanceof Error ? err.message : 'Failed to run ACI v3 inference.');
      }
    } finally {
      if (aciAbortRef.current === controller) {
        aciAbortRef.current = null;
        setAciLoading(false);
      }
    }
  };

  // Keyboard shortcuts inside Puzzle Mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key.toLowerCase() === 'f') {
        setManualFlip((f) => !f);
      } else if (e.key.toLowerCase() === 'h' && puzzle && !solvedCurrent && !revealedCurrent) {
        setShowHint(true);
      } else if ((e.key.toLowerCase() === 'n' || e.key === 'ArrowRight') && (solvedCurrent || revealedCurrent)) {
        handleNextPuzzle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [puzzle, solvedCurrent, revealedCurrent, handleNextPuzzle]);

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center py-20 text-sm text-slate-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-emerald-400" />
        Loading 1,000 tactical puzzles...
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto mt-10 max-w-md rounded-xl border border-rose-500/40 bg-rose-500/10 p-5 text-center text-sm text-rose-200">
        <AlertCircle className="mx-auto mb-2 h-7 w-7 text-rose-400" />
        <div className="font-semibold">Could not load puzzles</div>
        <p className="mt-1 text-xs text-rose-200/80">{loadError}</p>
      </div>
    );
  }

  const flipped = puzzle ? (puzzle.turn === 'b' ? !manualFlip : manualFlip) : false;
  const bestUci = puzzle?.bestMove.trim().toLowerCase() ?? '';
  const hintSquare = showHint && bestUci.length >= 2 ? bestUci.slice(0, 2) : null;

  const arrows =
    (revealedCurrent || solvedCurrent) && bestUci.length >= 4
      ? [{ from: bestUci.slice(0, 2), to: bestUci.slice(2, 4), color: '#22c55e' }]
      : [];
  const bestMoveSquares =
    (revealedCurrent || solvedCurrent) && bestUci.length >= 4
      ? { from: bestUci.slice(0, 2), to: bestUci.slice(2, 4) }
      : null;

  return (
    <main className="mx-auto grid w-full max-w-[1360px] flex-1 grid-cols-1 gap-5 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_420px]">
      {/* Left: Interactive Puzzle Board */}
      <section className="flex flex-col items-center justify-start gap-2.5">
        <div className="flex w-full max-w-[600px] items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <span
              className={`h-3.5 w-3.5 rounded-sm ${
                puzzle?.turn === 'w' ? 'bg-slate-100' : 'border border-slate-500 bg-slate-800'
              }`}
            />
            <span className="text-sm font-bold text-slate-100">
              {puzzle ? `${puzzle.turn === 'w' ? 'White' : 'Black'} to move` : 'No matching puzzles'}
            </span>
          </div>
          {puzzle && (
            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-mono text-xs font-bold text-amber-300">
              Rating {puzzle.rating}
            </span>
          )}
        </div>

        <ChessBoardPane
          fen={playedFen ?? puzzle?.fen ?? new Chess().fen()}
          flipped={flipped}
          arrows={arrows}
          interactive={Boolean(puzzle && !solvedCurrent && !revealedCurrent)}
          hintSquare={hintSquare}
          bestMoveSquares={bestMoveSquares}
          onMoveAttempt={handleMoveAttempt}
        />

        {/* Board Controls Strip */}
        <div className="flex w-full max-w-[600px] flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#12161f] px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!puzzle || solvedCurrent || revealedCurrent}
              onClick={() => setShowHint(true)}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
              title="Highlight the piece to move (H)"
            >
              <HelpCircle className="h-3.5 w-3.5 text-sky-400" />
              Hint
            </button>
            <button
              type="button"
              disabled={!puzzle || revealedCurrent}
              onClick={handleRevealSolution}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
            >
              <Eye className="h-3.5 w-3.5 text-amber-400" />
              Solution
            </button>
            <button
              type="button"
              disabled={!puzzle || aciLoading}
              onClick={() => void handleAskAci()}
              className="flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2.5 py-1.5 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-40"
            >
              {aciLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Brain className="h-3.5 w-3.5" />
              )}
              Ask ACI
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setManualFlip((f) => !f)}
              className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
              title="Flip board (F)"
            >
              <FlipVertical2 className="h-3.5 w-3.5" />
              Flip
            </button>
            <button
              type="button"
              disabled={filteredPuzzles.length <= 1}
              onClick={handleNextPuzzle}
              className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:opacity-40"
            >
              Next
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="hidden sm:block text-center font-mono text-[10px] text-slate-500">
          Shortcuts: H hint • N / → next puzzle after solving • F flip
        </div>
      </section>

      {/* Right: Stats, Filters, Puzzle Details, ACI Output */}
      <aside className="flex flex-col gap-3">
        {/* Stats Card */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-slate-800 bg-[#12161f] p-3 text-center">
            <div className="flex items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              Solved
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-100">
              {stats.solvedCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#12161f] p-3 text-center">
            <div className="flex items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <Flame className="h-3.5 w-3.5 text-orange-400" />
              Streak
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-orange-300">{stats.streak}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#12161f] p-3 text-center">
            <div className="flex items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <Trophy className="h-3.5 w-3.5 text-amber-400" />
              Best
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-amber-300">
              {stats.bestStreak}
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="rounded-xl border border-slate-800 bg-[#12161f] p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Puzzle className="h-4 w-4 text-emerald-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                Puzzle Filters
              </h3>
            </div>
            <span className="font-mono text-[10px] text-slate-400">
              {filteredPuzzles.length} / {allPuzzles.length}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[10px] font-semibold text-slate-400">
                Rating Range
              </label>
              <select
                value={ratingBand}
                onChange={(e) => {
                  setRatingBand(e.target.value as RatingBand);
                  setCurrentIndex(0);
                  resetPuzzleUi();
                }}
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f15] px-2 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">All Ratings</option>
                <option value="800-1200">800–1200</option>
                <option value="1200-1600">1200–1600</option>
                <option value="1600-2000">1600–2000</option>
                <option value="2000+">2000+</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-semibold text-slate-400">Theme</label>
              <select
                value={themeFilter}
                onChange={(e) => {
                  setThemeFilter(e.target.value);
                  setCurrentIndex(0);
                  resetPuzzleUi();
                }}
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f15] px-2 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">All Themes</option>
                {availableThemes.slice(0, 30).map(({ theme, count }) => (
                  <option key={theme} value={theme}>
                    {theme} ({count})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={filteredPuzzles.length <= 1}
              onClick={handleShuffle}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Random Puzzle
            </button>
            <button
              type="button"
              onClick={() => {
                const reset: PuzzleStats = { solvedCount: 0, streak: 0, bestStreak: 0 };
                setStats(reset);
                writePuzzleStats(reset);
              }}
              className="flex items-center justify-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
              title="Reset solved count and streak"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>
        </div>

        {/* Active Puzzle Card */}
        {puzzle ? (
          <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] text-slate-400">
                Puzzle #{currentIndex + 1} • ID {puzzle.id}
              </span>
              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-300">
                {puzzle.turn === 'w' ? 'White' : 'Black'}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(puzzle.themes ?? []).map((t) => (
                <span
                  key={t}
                  className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[10px] font-medium text-slate-300"
                >
                  {t}
                </span>
              ))}
            </div>

            {feedback.kind === 'idle' && (
              <p className="text-xs text-slate-400">
                Find the strongest tactical move for{' '}
                <span className="font-semibold text-slate-200">
                  {puzzle.turn === 'w' ? 'White' : 'Black'}
                </span>
                .
                {showHint && bestUci.length >= 2 && (
                  <span className="ml-1 font-mono font-semibold text-sky-300">
                    Hint: move the piece on {bestUci.slice(0, 2)}.
                  </span>
                )}
              </p>
            )}

            {feedback.kind !== 'idle' && (
              <div
                className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
                  feedback.kind === 'correct'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                    : feedback.kind === 'revealed'
                      ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                      : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                }`}
              >
                {feedback.kind === 'correct' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                ) : feedback.kind === 'wrong' ? (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                ) : (
                  <Eye className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                )}
                <span>{feedback.message}</span>
              </div>
            )}

            {(solvedCurrent || revealedCurrent) && (
              <button
                type="button"
                onClick={handleNextPuzzle}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-500"
              >
                Next Puzzle
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-slate-800 bg-[#12161f] p-6 text-center text-xs text-slate-400">
            No puzzles match the selected rating and theme filters. Try broadening your filter.
          </div>
        )}

        {/* Ask ACI Result Card */}
        {(aciLoading || aciError || aciResult) && (
          <div className="rounded-xl border border-violet-500/30 bg-[#12161f] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Brain className="h-4 w-4 text-violet-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-violet-200">
                  ACI v3 Suggestion
                </span>
              </div>
              {aciResult && (
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                  {formatAciEval(aciResult.evalCp)}
                </span>
              )}
            </div>

            {aciLoading && (
              <div className="flex items-center gap-2 py-2 text-xs text-violet-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Running ACI v3 ONNX inference...
              </div>
            )}

            {aciError && !aciLoading && (
              <div className="text-xs text-rose-300">{aciError}</div>
            )}

            {aciResult && !aciLoading && (
              <div className="space-y-1">
                {aciResult.topMoves.map((m, idx) => (
                  <div
                    key={m.uci}
                    className="flex items-center gap-2 rounded-lg bg-[#0e121a] px-2 py-1 text-xs"
                  >
                    <span className="w-3 font-mono text-[10px] text-slate-500">{idx + 1}</span>
                    <span className="w-12 font-mono font-bold text-slate-100">{m.san}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-violet-400/80"
                        style={{ width: `${Math.max(2, m.prob * 100)}%` }}
                      />
                    </div>
                    <span className="w-11 text-right font-mono text-[10px] font-semibold text-violet-200">
                      {(m.prob * 100).toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>
    </main>
  );
}
