import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  AlertCircle,
  ArrowRight,
  Brain,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Database,
  Eye,
  Flame,
  FlipVertical2,
  HelpCircle,
  Loader2,
  Pause,
  Play,
  Puzzle,
  RotateCcw,
  Shuffle,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  Undo2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AciAnalysisResult,
  CachedGameAnalysis,
  PuzzleDifficulty,
  PuzzleItem,
  PuzzleLengthFilter,
} from '../types/chess';
import { STORES, dbGetAll, type PuzzleProgressRecord } from '../persistence/db';
import { computePlayerAnalytics } from '../analytics/playerAnalytics';
import { analyzeWithACI, formatAciEval } from '../engine/aciEngine';
import { playChessSound, soundForSan } from '../services/audio';
import { ChessBoardPane } from './ChessBoardPane';
import { BUILTIN_PUZZLES } from '../training/builtinPuzzles';
import {
  applyOpponentResponse,
  buildSolutionReview,
  computePuzzleAccuracy,
  createPuzzleSession,
  formatElapsedTime,
  getPuzzleDifficultyLabel,
  getPuzzleLengthLabel,
  getPuzzleMateDistance,
  getRemainingPlayerMoves,
  getSolutionMoves,
  isPartialSamplePuzzle,
  matchesDifficultyFilter,
  matchesLengthFilter,
  parseAndValidateLichessCsv,
  recommendAdaptivePuzzles,
  requestPuzzleHint,
  resetPuzzleSession,
  revealPuzzleSolution,
  submitPlayerMove,
  undoPuzzleMove,
  validatePuzzle,
  type PuzzleSessionState,
} from '../training/puzzleEngine';
import {
  buildUpdatedProgressRecord,
  clearAllPuzzleProgress,
  clearImportedPuzzles,
  clearSeenPuzzleIds,
  defaultPuzzleStats,
  getAverageAccuracy,
  getAverageSolveTimeMs,
  loadAllPuzzleProgress,
  loadImportedPuzzles,
  markPuzzleSeen,
  readPuzzleGlobalStats,
  readSeenPuzzleIds,
  saveImportedPuzzles,
  savePuzzleProgress,
  shuffleArray,
  writePuzzleGlobalStats,
  type PuzzleGlobalStats,
} from '../training/puzzleStore';

interface PuzzleModeProps {
  soundEnabled: boolean;
}

type StatusFilter = 'all' | 'unsolved' | 'solved';

const VALID_SAMPLE_LICHESS_CSV = [
  'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags',
  'licM2a,3r2k1/p4ppp/8/8/8/8/4QPPP/4R1K1 b - - 0 1,a7a6 e2e8 d8e8 e1e8,1090,72,96,3400,mate mateIn2 backRankMate short sacrifice,https://lichess.org/sample1,Endgame',
  'licM3b,2rr2k1/p4ppp/8/8/8/4Q3/5PPP/3RR1K1 b - - 0 1,a7a6 d1d8 c8d8 e3e8 d8e8 e1e8,1360,75,95,4100,mate mateIn3 backRankMate long sacrifice,https://lichess.org/sample3,Middlegame',
  'licM2b,r5rk/p5pp/7N/3Q4/8/8/6PP/6K1 b - - 0 1,a7a6 d5g8 a8g8 h6f7,1390,76,99,9800,mate mateIn2 smotheredMate short sacrifice,https://lichess.org/sample5,Middlegame',
  'licM2c,4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 b k - 0 1,h7h6 b3b8 d7b8 d1d8,1330,74,100,12400,mate mateIn2 operaMate sacrifice pin short,https://lichess.org/sample6,Philidor_Defense',
].join('\n');

export function PuzzleMode({ soundEnabled }: PuzzleModeProps) {
  const [samplePuzzles, setSamplePuzzles] = useState<PuzzleItem[]>([]);
  const [importedPuzzles, setImportedPuzzles] = useState<PuzzleItem[]>([]);
  const [progressMap, setProgressMap] = useState<Map<string, PuzzleProgressRecord>>(() => new Map());
  const [weakMotifs, setWeakMotifs] = useState<string[]>([]);
  const [adaptiveMode, setAdaptiveMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters — default to FULL 1,026+ shuffled pool so puzzles never repeat!
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | PuzzleDifficulty>('all');
  const [lengthFilter, setLengthFilter] = useState<PuzzleLengthFilter>('all');
  const [themeFilter, setThemeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [includePartialSamples, setIncludePartialSamples] = useState(true);
  const [shuffleNonce, setShuffleNonce] = useState(0);
  const [seenIds, setSeenIds] = useState<string[]>(() => readSeenPuzzleIds());

  const [currentIndex, setCurrentIndex] = useState(0);
  const [manualFlip, setManualFlip] = useState(false);
  const [stats, setStats] = useState<PuzzleGlobalStats>(readPuzzleGlobalStats);

  // Interactive multi-move session state
  const [session, setSession] = useState<PuzzleSessionState | null>(null);
  const [liveSeconds, setLiveSeconds] = useState(0);
  const opponentTimerRef = useRef<number | null>(null);

  // Solution Review Mode state
  const [reviewMode, setReviewMode] = useState(false);
  const [reviewPly, setReviewPly] = useState(0);
  const [reviewAutoPlaying, setReviewAutoPlaying] = useState(false);

  // Lichess CSV Import Drawer state
  const [showImporter, setShowImporter] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvMode, setCsvMode] = useState<'lichess-csv' | 'direct'>('lichess-csv');
  const [importStatus, setImportStatus] = useState<{
    kind: 'idle' | 'ok' | 'error';
    message: string;
    details?: string[];
  }>({ kind: 'idle', message: '' });

  // Ask ACI state
  const [aciLoading, setAciLoading] = useState(false);
  const [aciError, setAciError] = useState<string | null>(null);
  const [aciResult, setAciResult] = useState<AciAnalysisResult | null>(null);
  const aciAbortRef = useRef<AbortController | null>(null);

  // Load built-in + validated sample JSON + IndexedDB imported puzzles & progress
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    Promise.all([
      fetch('/puzzles/puzzles_sample.json')
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status} loading puzzles`);
          return res.json() as Promise<PuzzleItem[]>;
        })
        .catch(() => [] as PuzzleItem[]),
      loadImportedPuzzles().catch(() => [] as PuzzleItem[]),
      loadAllPuzzleProgress().catch(() => new Map<string, PuzzleProgressRecord>()),
      dbGetAll<CachedGameAnalysis>(STORES.analyses).catch(() => [] as CachedGameAnalysis[]),
    ])
      .then(([rawSamples, imported, prog, analyses]) => {
        if (cancelled) return;
        const analytics = computePlayerAnalytics(analyses);
        setWeakMotifs(analytics.topWeaknesses.map((w) => w.motif));
        const validSamples: PuzzleItem[] = [];
        for (const p of Array.isArray(rawSamples) ? rawSamples : []) {
          const check = validatePuzzle({ ...p, source: 'sample' });
          if (!check.valid) continue;
          validSamples.push({
            ...p,
            moves: check.sanitizedMoves,
            bestMove: check.sanitizedMoves[0],
            source: 'sample',
            isPartialSequence: check.isPartialSequence,
          });
        }
        setSamplePuzzles(validSamples);
        setImportedPuzzles(imported);
        setProgressMap(prog);
        setLoading(false);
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

  // Combined, deduplicated puzzle catalog (imported + builtin + validated samples)
  const allPuzzles = useMemo(() => {
    const byId = new Map<string, PuzzleItem>();
    for (const p of importedPuzzles) byId.set(p.id, p);
    for (const p of BUILTIN_PUZZLES) {
      if (!byId.has(p.id)) byId.set(p.id, p);
    }
    for (const p of samplePuzzles) {
      if (!byId.has(p.id)) byId.set(p.id, p);
    }
    return Array.from(byId.values());
  }, [importedPuzzles, samplePuzzles]);

  const partialCount = useMemo(
    () => allPuzzles.filter((p) => isPartialSamplePuzzle(p)).length,
    [allPuzzles],
  );

  const availableThemes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of allPuzzles) {
      if (!includePartialSamples && isPartialSamplePuzzle(p)) continue;
      for (const t of p.themes ?? []) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([theme, count]) => ({ theme, count }));
  }, [allPuzzles, includePartialSamples]);

  const adaptiveRecommendations = useMemo(() => {
    const avgAcc = getAverageAccuracy(stats);
    const estRating =
      avgAcc !== null
        ? avgAcc >= 85
          ? 1650
          : avgAcc >= 65
            ? 1350
            : 1050
        : 1250;
    return recommendAdaptivePuzzles(allPuzzles, progressMap, {
      targetRating: estRating,
      weakMotifs,
      puzzleStats: {
        solvedCount: stats.solvedCount,
        avgAccuracy: avgAcc,
        avgTimeMs: getAverageSolveTimeMs(stats),
      },
      limit: 30,
    });
  }, [allPuzzles, progressMap, stats, weakMotifs]);

  const filteredPuzzles = useMemo(() => {
    void shuffleNonce;
    const base = adaptiveMode
      ? adaptiveRecommendations.map((r) => r.puzzle)
      : allPuzzles.filter((p) => {
          if (!includePartialSamples && isPartialSamplePuzzle(p)) return false;
          if (!matchesDifficultyFilter(p.rating, difficultyFilter)) return false;
          if (!matchesLengthFilter(p, lengthFilter)) return false;
          if (themeFilter !== 'all' && !(p.themes ?? []).includes(themeFilter)) return false;
          if (statusFilter === 'solved' && !progressMap.get(p.id)?.completed) return false;
          if (statusFilter === 'unsolved' && progressMap.get(p.id)?.completed) return false;
          return true;
        });

    if (adaptiveMode) return base;

    // Shuffle deterministically per deck nonce, always placing UNSEEN & UNSOLVED puzzles first!
    const seenSet = new Set(seenIds);
    const unseenUnsolved: PuzzleItem[] = [];
    const seenUnsolved: PuzzleItem[] = [];
    const solved: PuzzleItem[] = [];
    for (const p of base) {
      if (progressMap.get(p.id)?.completed) {
        solved.push(p);
      } else if (seenSet.has(p.id)) {
        seenUnsolved.push(p);
      } else {
        unseenUnsolved.push(p);
      }
    }
    return [
      ...shuffleArray(unseenUnsolved),
      ...shuffleArray(seenUnsolved),
      ...shuffleArray(solved),
    ];
  }, [adaptiveMode, adaptiveRecommendations, allPuzzles, includePartialSamples, difficultyFilter, lengthFilter, themeFilter, statusFilter, progressMap, shuffleNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const safeIndex = filteredPuzzles.length > 0 ? Math.min(currentIndex, filteredPuzzles.length - 1) : 0;
  const puzzle = filteredPuzzles[safeIndex] ?? null;

  const clearOpponentTimer = useCallback(() => {
    if (opponentTimerRef.current !== null) {
      window.clearTimeout(opponentTimerRef.current);
      opponentTimerRef.current = null;
    }
  }, []);

  // Initialize / reset session whenever active puzzle changes
  useEffect(() => {
    clearOpponentTimer();
    aciAbortRef.current?.abort();
    aciAbortRef.current = null;
    setAciResult(null);
    setAciError(null);
    setAciLoading(false);
    setReviewMode(false);
    setReviewPly(0);
    setReviewAutoPlaying(false);
    setManualFlip(false);
    setLiveSeconds(0);
    if (puzzle) {
      setSession(createPuzzleSession(puzzle));
      // Remember seen puzzles persistently so the deck never repeats the same puzzles!
      setSeenIds((prev) => {
        if (prev[prev.length - 1] === puzzle.id) return prev;
        return markPuzzleSeen(puzzle.id);
      });
    } else {
      setSession(null);
    }
  }, [puzzle?.id, clearOpponentTimer]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live solve timer tick while playing
  useEffect(() => {
    if (!session || (session.status !== 'playing' && session.status !== 'awaiting_opponent') || reviewMode) {
      return;
    }
    const id = window.setInterval(() => {
      setLiveSeconds(Math.floor((Date.now() - session.startedAt) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [session?.startedAt, session?.status, reviewMode]);

  // Cleanup timer on unmount
  useEffect(() => () => clearOpponentTimer(), [clearOpponentTimer]);

  // Precompute Solution Review steps
  const reviewSteps = useMemo(() => {
    if (!puzzle) return [];
    const preferredLine =
      session && session.activeLineCandidates.length > 0
        ? session.activeLineCandidates[0]
        : getSolutionMoves(puzzle);
    return buildSolutionReview(puzzle, preferredLine);
  }, [puzzle, session?.activeLineCandidates]); // eslint-disable-line react-hooks/exhaustive-deps

  // Autoplay stepping inside Solution Review Mode
  useEffect(() => {
    if (!reviewMode || !reviewAutoPlaying) return;
    if (reviewPly >= reviewSteps.length) {
      setReviewAutoPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      const nextStep = reviewSteps[reviewPly];
      if (nextStep) {
        playChessSound(soundForSan(nextStep.san, undefined), soundEnabled);
      }
      setReviewPly((p) => Math.min(reviewSteps.length, p + 1));
    }, 850);
    return () => window.clearTimeout(timer);
  }, [reviewMode, reviewAutoPlaying, reviewPly, reviewSteps, soundEnabled]);

  const recordCompletion = useCallback(
    async (finished: PuzzleSessionState, revealed = false) => {
      const accuracy = computePuzzleAccuracy(
        finished.mistakes,
        finished.hintsUsed,
        finished.totalPlayerMoves,
        revealed,
      );
      const prevProg = progressMap.get(finished.puzzle.id);
      const nextProg = buildUpdatedProgressRecord(prevProg, finished.puzzle.id, {
        completed: !revealed,
        revealed,
        mistakes: finished.mistakes,
        hintsUsed: finished.hintsUsed,
        elapsedMs: finished.elapsedMs,
        accuracy,
      });
      setProgressMap((prev) => {
        const copy = new Map(prev);
        copy.set(nextProg.puzzleId, nextProg);
        return copy;
      });
      await savePuzzleProgress(nextProg);

      setStats((prev) => {
        const cleanSolve = !revealed && finished.mistakes === 0;
        const nextStreak = cleanSolve ? prev.streak + 1 : revealed ? 0 : prev.streak;
        const updated: PuzzleGlobalStats = {
          solvedCount: prev.solvedCount + (revealed ? 0 : 1),
          attemptedCount: prev.attemptedCount + 1,
          streak: nextStreak,
          bestStreak: Math.max(prev.bestStreak, nextStreak),
          totalAccuracySum: prev.totalAccuracySum + accuracy,
          accuracySamples: prev.accuracySamples + 1,
          totalTimeMs: prev.totalTimeMs + (revealed ? 0 : finished.elapsedMs),
        };
        writePuzzleGlobalStats(updated);
        return updated;
      });
    },
    [progressMap],
  );

  const handleMoveAttempt = (from: string, to: string, promotion?: string): boolean => {
    if (!session || reviewMode || session.status !== 'playing') return false;

    const outcome = submitPlayerMove(session, from, to, promotion);
    if (outcome.result === 'illegal' || outcome.result === 'ignored') {
      return false;
    }

    if (outcome.result === 'wrong') {
      playChessSound('wrong', soundEnabled);
      setSession(outcome.state);
      if (outcome.state.mistakes === 1) {
        setStats((prev) => {
          const updated = { ...prev, streak: 0 };
          writePuzzleGlobalStats(updated);
          return updated;
        });
      }
      return false;
    }

    if (outcome.result === 'solved') {
      playChessSound(outcome.move.isCheckmate ? 'end' : 'correct', soundEnabled);
      setSession(outcome.state);
      setLiveSeconds(Math.floor(outcome.state.elapsedMs / 1000));
      void recordCompletion(outcome.state, false);
      return true;
    }

    if (outcome.result !== 'correct_continue') return false;

    // Correct non-final move: show player's move and auto-play forced opponent reply!
    playChessSound(soundForSan(outcome.move.san, outcome.move.captured), soundEnabled);
    setSession(outcome.state);

    clearOpponentTimer();
    opponentTimerRef.current = window.setTimeout(() => {
      opponentTimerRef.current = null;
      setSession((curr) => {
        if (!curr || curr.status !== 'awaiting_opponent') return curr;
        const { state: afterOpp, move: oppMv } = applyOpponentResponse(curr);
        if (oppMv) {
          playChessSound(soundForSan(oppMv.san, oppMv.captured), soundEnabled);
        }
        return afterOpp;
      });
    }, 420);

    return true;
  };

  const handleUndo = useCallback(() => {
    clearOpponentTimer();
    setReviewMode(false);
    setReviewAutoPlaying(false);
    setSession((curr) => (curr ? undoPuzzleMove(curr) : curr));
  }, [clearOpponentTimer]);

  const handleRetry = useCallback(() => {
    if (!puzzle) return;
    clearOpponentTimer();
    setReviewMode(false);
    setReviewPly(0);
    setReviewAutoPlaying(false);
    setLiveSeconds(0);
    setSession(resetPuzzleSession(puzzle));
  }, [puzzle, clearOpponentTimer]);

  const handleHint = useCallback(() => {
    if (!session || session.status !== 'playing' || reviewMode) return;
    const { state: hinted } = requestPuzzleHint(session);
    setSession(hinted);
  }, [session, reviewMode]);

  const handleRevealAndReview = useCallback(() => {
    if (!puzzle || !session) return;
    clearOpponentTimer();
    if (session.status !== 'solved' && session.status !== 'revealed') {
      const revealed = revealPuzzleSolution(session);
      setSession(revealed);
      void recordCompletion(revealed, true);
    }
    setReviewMode(true);
    setReviewPly(0);
    setReviewAutoPlaying(false);
  }, [puzzle, session, clearOpponentTimer, recordCompletion]);

  const goToIndex = useCallback(
    (idx: number) => {
      if (filteredPuzzles.length === 0) return;
      const wrapped = ((idx % filteredPuzzles.length) + filteredPuzzles.length) % filteredPuzzles.length;
      setCurrentIndex(wrapped);
    },
    [filteredPuzzles.length],
  );

  const handleNextPuzzle = useCallback(() => {
    goToIndex(safeIndex + 1);
  }, [goToIndex, safeIndex]);

  const handleShuffle = () => {
    if (filteredPuzzles.length <= 1) return;
    setShuffleNonce((n) => n + 1);
    setCurrentIndex(0);
  };

  const handleAskAci = async () => {
    if (!puzzle || !session) return;
    const targetFen =
      reviewMode && reviewPly > 0
        ? reviewSteps[reviewPly - 1]?.fenAfter ?? puzzle.fen
        : session.currentFen;
    aciAbortRef.current?.abort();
    const controller = new AbortController();
    aciAbortRef.current = controller;
    setAciLoading(true);
    setAciError(null);
    try {
      const res = await analyzeWithACI(targetFen, 3, { signal: controller.signal });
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

  const handleImportCsvText = async (raw: string) => {
    if (!raw.trim()) {
      setImportStatus({ kind: 'error', message: 'Please paste CSV content or choose a .csv file.' });
      return;
    }
    const res = parseAndValidateLichessCsv(raw, { mode: csvMode, maxPuzzles: 5000 });
    if (res.puzzles.length === 0) {
      setImportStatus({
        kind: 'error',
        message: `No valid puzzles found (${res.rejectedCount} rejected). Check CSV format (PuzzleId,FEN,Moves,Rating,...).`,
        details: res.errors.slice(0, 5).map((e) => `Row ${e.row}${e.id ? ` (${e.id})` : ''}: ${e.reason}`),
      });
      return;
    }
    await saveImportedPuzzles(res.puzzles);
    const updated = await loadImportedPuzzles();
    setImportedPuzzles(updated);
    setCurrentIndex(0);
    setImportStatus({
      kind: 'ok',
      message: `Imported ${res.puzzles.length} valid puzzles (${res.rejectedCount} rejected). Total imported in IndexedDB: ${updated.length}.`,
      details: res.errors.slice(0, 4).map((e) => `Skipped row ${e.row}: ${e.reason}`),
    });
  };

  const handleCsvFileUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setCsvText(content.slice(0, 4000));
      void handleImportCsvText(content);
    };
    reader.onerror = () => {
      setImportStatus({ kind: 'error', message: 'Could not read the selected file.' });
    };
    reader.readAsText(file);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      const k = e.key.toLowerCase();
      if (k === 'f') {
        setManualFlip((f) => !f);
      } else if (reviewMode) {
        if (e.key === 'ArrowRight') {
          setReviewAutoPlaying(false);
          setReviewPly((p) => Math.min(reviewSteps.length, p + 1));
        } else if (e.key === 'ArrowLeft') {
          setReviewAutoPlaying(false);
          setReviewPly((p) => Math.max(0, p - 1));
        } else if (k === ' ') {
          e.preventDefault();
          setReviewAutoPlaying((a) => !a);
        }
      } else if (k === 'h' && session?.status === 'playing') {
        handleHint();
      } else if (k === 'u' && session && session.playedMoves.length > 0 && session.status !== 'revealed') {
        handleUndo();
      } else if (k === 'r' && puzzle) {
        handleRetry();
      } else if ((k === 'n' || e.key === 'ArrowRight') && (session?.status === 'solved' || session?.status === 'revealed')) {
        handleNextPuzzle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reviewMode, reviewSteps.length, session, puzzle, handleHint, handleUndo, handleRetry, handleNextPuzzle]);

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center py-20 text-sm text-slate-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-emerald-400" />
        Loading & validating tactical puzzles...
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

  // Determine board position, highlights & arrows based on active mode (solving vs review)
  const activeReviewStep = reviewMode && reviewPly > 0 ? reviewSteps[reviewPly - 1] : null;
  const nextReviewStep = reviewMode && reviewPly < reviewSteps.length ? reviewSteps[reviewPly] : null;

  const displayFen = reviewMode
    ? activeReviewStep?.fenAfter ?? puzzle?.fen ?? new Chess().fen()
    : session?.currentFen ?? puzzle?.fen ?? new Chess().fen();

  const boardLastMove = reviewMode
    ? activeReviewStep
      ? { from: activeReviewStep.from, to: activeReviewStep.to }
      : null
    : session?.lastMove ?? null;

  const expectedLine = session?.activeLineCandidates[0] ?? session?.solutionMoves ?? [];
  const nextExpectedUci =
    session && session.status === 'playing' ? expectedLine[session.stepIndex] ?? '' : '';

  const hintSquare =
    !reviewMode && session && session.hintLevel >= 1 && nextExpectedUci.length >= 2
      ? nextExpectedUci.slice(0, 2)
      : null;

  const boardArrows = reviewMode
    ? activeReviewStep
      ? [{ from: activeReviewStep.from, to: activeReviewStep.to, color: activeReviewStep.isPlayerMove ? '#22c55e' : '#f59e0b' }]
      : nextReviewStep
        ? [{ from: nextReviewStep.from, to: nextReviewStep.to, color: '#38bdf8' }]
        : []
    : session && session.hintLevel === 2 && nextExpectedUci.length >= 4
      ? [{ from: nextExpectedUci.slice(0, 2), to: nextExpectedUci.slice(2, 4), color: '#38bdf8' }]
      : session?.status === 'solved' && session.lastMove
        ? [{ from: session.lastMove.from, to: session.lastMove.to, color: '#22c55e' }]
        : [];

  const bestMoveSquares =
    !reviewMode && session && session.hintLevel === 2 && nextExpectedUci.length >= 4
      ? { from: nextExpectedUci.slice(0, 2), to: nextExpectedUci.slice(2, 4) }
      : null;

  const remainingMoves = session ? getRemainingPlayerMoves(session) : 0;
  const mateDistance = puzzle ? getPuzzleMateDistance(puzzle) : null;
  const puzzleProgress = puzzle ? progressMap.get(puzzle.id) : undefined;
  const avgAccuracy = getAverageAccuracy(stats);
  const avgTimeMs = getAverageSolveTimeMs(stats);
  const solvedTotalCount = Array.from(progressMap.values()).filter((r) => r.completed).length;

  return (
    <main className="mx-auto grid w-full max-w-[1360px] flex-1 grid-cols-1 gap-5 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_440px]">
      {/* Left: Interactive Multi-Move Puzzle Board */}
      <section className="flex flex-col items-center justify-start gap-2.5">
        <div className="flex w-full max-w-[600px] flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <span
              className={`h-3.5 w-3.5 rounded-sm ${
                puzzle?.turn === 'w' ? 'bg-slate-100' : 'border border-slate-500 bg-slate-800'
              }`}
            />
            <span className="text-sm font-bold text-slate-100">
              {puzzle
                ? reviewMode
                  ? `Solution Review (${reviewPly}/${reviewSteps.length})`
                  : session?.status === 'solved'
                    ? 'Puzzle Solved!'
                    : session?.status === 'awaiting_opponent'
                      ? 'Opponent responding...'
                      : `${puzzle.turn === 'w' ? 'White' : 'Black'} to move`
                : 'No matching puzzles'}
            </span>
            {puzzle && !reviewMode && session && session.status !== 'solved' && session.status !== 'revealed' && (
              <span
                className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold ${
                  mateDistance !== null
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                    : 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                }`}
              >
                {getPuzzleLengthLabel(puzzle)}
                {!isPartialSamplePuzzle(puzzle) && session.totalPlayerMoves > 1
                  ? ` • ${remainingMoves} left`
                  : ''}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {puzzle && !reviewMode && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-300">
                <Clock className="h-3 w-3 text-emerald-400" />
                {formatElapsedTime(
                  session?.status === 'solved' ? session.elapsedMs : liveSeconds * 1000,
                )}
              </span>
            )}
            {puzzle && (
              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-mono text-xs font-bold text-amber-300">
                {puzzle.rating} • {getPuzzleDifficultyLabel(puzzle.rating)}
              </span>
            )}
          </div>
        </div>

        <ChessBoardPane
          fen={displayFen}
          flipped={flipped}
          lastMove={boardLastMove}
          arrows={boardArrows}
          interactive={Boolean(puzzle && !reviewMode && session?.status === 'playing')}
          hintSquare={hintSquare}
          bestMoveSquares={bestMoveSquares}
          onMoveAttempt={handleMoveAttempt}
        />

        {/* Board Controls Strip */}
        <div className="flex w-full max-w-[600px] flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#12161f] px-3 py-2">
          {!reviewMode ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={!puzzle || session?.status !== 'playing'}
                onClick={handleHint}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
                title="Highlight piece or move arrow (H)"
              >
                <HelpCircle className="h-3.5 w-3.5 text-sky-400" />
                {session && session.hintLevel === 1 ? 'Hint 2' : 'Hint'}
              </button>
              <button
                type="button"
                disabled={!session || (session.playedMoves.length === 0 && !session.wrongMove) || session.status === 'revealed'}
                onClick={handleUndo}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
                title="Undo last turn (U)"
              >
                <Undo2 className="h-3.5 w-3.5 text-emerald-400" />
                Undo
              </button>
              <button
                type="button"
                disabled={!puzzle}
                onClick={handleRetry}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
                title="Retry puzzle from start (R)"
              >
                <RotateCcw className="h-3.5 w-3.5 text-slate-300" />
                Retry
              </button>
              <button
                type="button"
                disabled={!puzzle}
                onClick={handleRevealAndReview}
                className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-40"
              >
                <Eye className="h-3.5 w-3.5" />
                {session?.status === 'solved' ? 'Review' : 'Solution'}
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
                ACI
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setReviewAutoPlaying(false);
                  setReviewPly(0);
                }}
                disabled={reviewPly === 0}
                className="rounded-lg bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                title="Start"
              >
                <ChevronsLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setReviewAutoPlaying(false);
                  setReviewPly((p) => Math.max(0, p - 1));
                }}
                disabled={reviewPly === 0}
                className="rounded-lg bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                title="Previous move (←)"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (reviewPly >= reviewSteps.length) setReviewPly(0);
                  setReviewAutoPlaying((a) => !a);
                }}
                className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
                title="Play / Pause solution (Space)"
              >
                {reviewAutoPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {reviewAutoPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setReviewAutoPlaying(false);
                  setReviewPly((p) => Math.min(reviewSteps.length, p + 1));
                }}
                disabled={reviewPly >= reviewSteps.length}
                className="rounded-lg bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                title="Next move (→)"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setReviewAutoPlaying(false);
                  setReviewPly(reviewSteps.length);
                }}
                disabled={reviewPly >= reviewSteps.length}
                className="rounded-lg bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                title="End"
              >
                <ChevronsRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setReviewMode(false);
                  setReviewAutoPlaying(false);
                }}
                className="ml-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                Exit Review
              </button>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setManualFlip((f) => !f)}
              className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
              title="Flip board (F)"
            >
              <FlipVertical2 className="h-3.5 w-3.5" />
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
          Shortcuts: H hint • U undo • R retry • F flip • N next after solving • ←/→/Space in review
        </div>
      </section>

      {/* Right: Stats, Filters, Active Puzzle, Solution Review, Lichess Import */}
      <aside className="flex flex-col gap-3">
        {/* Stats Card */}
        <div className="grid grid-cols-4 gap-2">
          <div className="rounded-xl border border-slate-800 bg-[#12161f] p-2.5 text-center">
            <div className="flex items-center justify-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              <CheckCircle2 className="h-3 w-3 text-emerald-400" />
              Solved
            </div>
            <div className="mt-0.5 font-mono text-lg font-bold text-slate-100">
              {stats.solvedCount}
            </div>
            <div className="font-mono text-[9px] text-slate-500">{solvedTotalCount} unique</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#12161f] p-2.5 text-center">
            <div className="flex items-center justify-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              <Flame className="h-3 w-3 text-orange-400" />
              Streak
            </div>
            <div className="mt-0.5 font-mono text-lg font-bold text-orange-300">{stats.streak}</div>
            <div className="font-mono text-[9px] text-slate-500">best {stats.bestStreak}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#12161f] p-2.5 text-center">
            <div className="flex items-center justify-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              <Target className="h-3 w-3 text-sky-400" />
              Acc.
            </div>
            <div className="mt-0.5 font-mono text-lg font-bold text-sky-300">
              {avgAccuracy !== null ? `${avgAccuracy}%` : '—'}
            </div>
            <div className="font-mono text-[9px] text-slate-500">{stats.accuracySamples} runs</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#12161f] p-2.5 text-center">
            <div className="flex items-center justify-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              <Trophy className="h-3 w-3 text-amber-400" />
              Avg
            </div>
            <div className="mt-0.5 font-mono text-lg font-bold text-amber-300">
              {avgTimeMs !== null ? formatElapsedTime(avgTimeMs) : '—'}
            </div>
            <div className="font-mono text-[9px] text-slate-500">per solve</div>
          </div>
        </div>

        {/* Active Puzzle Card */}
        {puzzle && session ? (
          <div className="rounded-xl border border-slate-800 bg-[#12161f] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate font-mono text-[11px] text-slate-400">
                  #{safeIndex + 1}/{filteredPuzzles.length} • {puzzle.id}
                </span>
                {puzzle.source === 'lichess-import' && (
                  <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-sky-300">
                    Lichess
                  </span>
                )}
                {puzzle.source === 'builtin' && (
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-300">
                    Verified
                  </span>
                )}
                {isPartialSamplePuzzle(puzzle) && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-300">
                    1st Move Only
                  </span>
                )}
              </div>
              {puzzleProgress?.completed && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  {puzzleProgress.bestAccuracy}%
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1">
              <span className="rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-200">
                {getPuzzleLengthLabel(puzzle)}
              </span>
              {puzzle.popularity !== undefined && (
                <span className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                  ★ {puzzle.popularity}
                </span>
              )}
              {(puzzle.themes ?? []).slice(0, 6).map((t) => (
                <span
                  key={t}
                  className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[10px] font-medium text-slate-300"
                >
                  {t}
                </span>
              ))}
            </div>

            {/* Live Move Progress Trail */}
            {!reviewMode && session.playedMoves.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#0c0f15] px-2.5 py-1.5">
                <span className="mr-1 text-[10px] font-semibold uppercase text-slate-500">Played:</span>
                {session.playedMoves.map((m, i) => (
                  <span
                    key={`${m.uci}-${i}`}
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      i % 2 === 0
                        ? 'bg-emerald-500/20 text-emerald-200'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ''}
                    {m.san}
                  </span>
                ))}
              </div>
            )}

            {/* Solution Review Interactive Move Sequence */}
            {reviewMode && reviewSteps.length > 0 && (
              <div className="space-y-2 rounded-lg border border-amber-500/30 bg-[#0c0f15] p-2.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                    <Sparkles className="h-3 w-3" />
                    Solution Sequence
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    Step {reviewPly} / {reviewSteps.length}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {reviewSteps.map((step) => {
                    const active = reviewPly === step.ply;
                    return (
                      <button
                        key={step.ply}
                        type="button"
                        onClick={() => {
                          setReviewAutoPlaying(false);
                          setReviewPly(step.ply);
                          playChessSound(soundForSan(step.san, undefined), soundEnabled);
                        }}
                        className={`rounded px-2 py-1 font-mono text-[11px] font-bold transition ${
                          active
                            ? 'bg-emerald-600 text-white ring-1 ring-emerald-300'
                            : step.isPlayerMove
                              ? 'bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/30'
                              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {step.label}
                      </button>
                    );
                  })}
                </div>
                {puzzle.altLines && puzzle.altLines.length > 0 && (
                  <div className="text-[10px] text-sky-300">
                    +{puzzle.altLines.length} alternative winning{' '}
                    {puzzle.altLines.length === 1 ? 'branch' : 'branches'} accepted
                  </div>
                )}
              </div>
            )}

            {/* Feedback Banner */}
            {!reviewMode && session.feedback.kind === 'idle' && (
              <p className="text-xs text-slate-400">
                {session.feedback.message ? (
                  <span className="font-medium text-sky-300">{session.feedback.message}</span>
                ) : (
                  <>
                    Find the strongest{' '}
                    {session.totalPlayerMoves > 1
                      ? `${session.totalPlayerMoves}-move sequence`
                      : 'tactical move'}{' '}
                    for{' '}
                    <span className="font-semibold text-slate-200">
                      {puzzle.turn === 'w' ? 'White' : 'Black'}
                    </span>
                    .
                  </>
                )}
              </p>
            )}

            {!reviewMode && session.feedback.kind !== 'idle' && (
              <div
                className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
                  session.feedback.kind === 'correct' || session.feedback.kind === 'alternative'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                    : session.feedback.kind === 'continue' || session.feedback.kind === 'opponent'
                      ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                      : session.feedback.kind === 'revealed'
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                        : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                }`}
              >
                {session.feedback.kind === 'correct' || session.feedback.kind === 'alternative' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                ) : session.feedback.kind === 'wrong' ? (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                ) : session.feedback.kind === 'revealed' ? (
                  <Eye className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                ) : (
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                )}
                <span>{session.feedback.message}</span>
              </div>
            )}

            {(session.status === 'solved' || session.status === 'revealed') && (
              <div className="flex gap-2">
                {!reviewMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setReviewMode(true);
                      setReviewPly(0);
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-500/25"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Review
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRetry}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 transition hover:bg-slate-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry
                </button>
                <button
                  type="button"
                  onClick={handleNextPuzzle}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-500"
                >
                  Next Puzzle
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-slate-800 bg-[#12161f] p-6 text-center text-xs text-slate-400">
            No puzzles match your current filters. Broaden difficulty, length, or theme filters.
          </div>
        )}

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
              {filteredPuzzles.length} total •{' '}
              {filteredPuzzles.filter((p) => !seenIds.includes(p.id) && !progressMap.get(p.id)?.completed).length}{' '}
              unseen
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[10px] font-semibold text-slate-400">
                Difficulty
              </label>
              <select
                value={difficultyFilter}
                onChange={(e) => {
                  setDifficultyFilter(e.target.value as 'all' | PuzzleDifficulty);
                  setCurrentIndex(0);
                }}
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f15] px-2 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">All Levels</option>
                <option value="beginner">Beginner (&lt;1200)</option>
                <option value="intermediate">Intermediate (1200–1599)</option>
                <option value="advanced">Advanced (1600–1999)</option>
                <option value="expert">Expert (2000+)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-semibold text-slate-400">
                Puzzle Length
              </label>
              <select
                value={lengthFilter}
                onChange={(e) => {
                  setLengthFilter(e.target.value as PuzzleLengthFilter);
                  setCurrentIndex(0);
                }}
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f15] px-2 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">All Lengths</option>
                <option value="mate1">Mate in 1</option>
                <option value="mate2">Mate in 2</option>
                <option value="mate3">Mate in 3</option>
                <option value="mate4+">Mate in 4+</option>
                <option value="multiMove">Multi-move (2+ moves)</option>
                <option value="oneMove">1-Move Complete</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-semibold text-slate-400">Theme</label>
              <select
                value={themeFilter}
                onChange={(e) => {
                  setThemeFilter(e.target.value);
                  setCurrentIndex(0);
                }}
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f15] px-2 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">All Themes</option>
                {availableThemes.slice(0, 40).map(({ theme, count }) => (
                  <option key={theme} value={theme}>
                    {theme} ({count})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-semibold text-slate-400">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as StatusFilter);
                  setCurrentIndex(0);
                }}
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f15] px-2 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">All</option>
                <option value="unsolved">Unsolved Only</option>
                <option value="solved">Solved Only</option>
              </select>
            </div>
          </div>

          {partialCount > 0 && (
            <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-[#0c0f15] px-2.5 py-1.5 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={includePartialSamples}
                onChange={(e) => {
                  setIncludePartialSamples(e.target.checked);
                  setCurrentIndex(0);
                }}
                className="accent-emerald-500"
              />
              Include {partialCount} legacy 1st-move-only sample puzzles
            </label>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setAdaptiveMode((v) => !v);
                setCurrentIndex(0);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                adaptiveMode
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
              title="Adaptive recommendations targeting your rating and recurring mistakes"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              {adaptiveMode ? 'For You: ON' : 'For You'}
            </button>
            <button
              type="button"
              disabled={filteredPuzzles.length <= 1}
              onClick={handleShuffle}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Random
            </button>
            <button
              type="button"
              onClick={() => setShowImporter((v) => !v)}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                showImporter
                  ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                  : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
              title="Import Lichess Puzzle Database CSV"
            >
              <Database className="h-3.5 w-3.5 text-sky-400" />
              Import CSV
              {importedPuzzles.length > 0 && (
                <span className="rounded bg-sky-500/30 px-1 font-mono text-[9px] text-sky-100">
                  {importedPuzzles.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                const reset = defaultPuzzleStats();
                setStats(reset);
                writePuzzleGlobalStats(reset);
                clearSeenPuzzleIds();
                setSeenIds([]);
                setShuffleNonce((n) => n + 1);
                void clearAllPuzzleProgress().then(() => setProgressMap(new Map()));
              }}
              className="flex items-center justify-center gap-1 rounded-lg border border-slate-700 px-2 py-1.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
              title="Reset all stats, seen history, and solved progress"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Lichess Puzzle Database CSV Importer */}
        {showImporter && (
          <div className="rounded-xl border border-sky-500/30 bg-[#12161f] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Upload className="h-4 w-4 text-sky-400" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-sky-200">
                  Lichess Puzzle CSV Import
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setShowImporter(false)}
                className="text-slate-500 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-[11px] text-slate-400">
              Supports the official Lichess CSV format (
              <code className="text-slate-300">PuzzleId,FEN,Moves,Rating,RD,Popularity,NbPlays,Themes</code>
              ). Every puzzle is validated with <code className="text-slate-300">chess.js</code> and
              saved locally in IndexedDB.
            </p>

            <div className="flex gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setCsvMode('lichess-csv')}
                className={`flex-1 rounded-lg py-1 font-semibold ${
                  csvMode === 'lichess-csv'
                    ? 'bg-sky-600/80 text-white'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                Official Lichess (with setup move)
              </button>
              <button
                type="button"
                onClick={() => setCsvMode('direct')}
                className={`flex-1 rounded-lg py-1 font-semibold ${
                  csvMode === 'direct'
                    ? 'bg-sky-600/80 text-white'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                Direct FEN
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <label className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-sky-500/50 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/20">
                <Upload className="h-3.5 w-3.5" />
                Upload .csv file
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="sr-only"
                  onChange={(e) => handleCsvFileUpload(e.target.files?.[0])}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setCsvMode('lichess-csv');
                  setCsvText(VALID_SAMPLE_LICHESS_CSV);
                  void handleImportCsvText(VALID_SAMPLE_LICHESS_CSV);
                }}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
              >
                Load Sample
              </button>
            </div>

            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={3}
              placeholder="Paste Lichess CSV lines here..."
              className="w-full rounded-lg border border-slate-700 bg-[#0c0f15] p-2 font-mono text-[10px] text-slate-200 focus:border-sky-500 focus:outline-none"
            />

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleImportCsvText(csvText)}
                className="flex-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-500"
              >
                Validate & Import
              </button>
              {importedPuzzles.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    void clearImportedPuzzles().then(() => {
                      setImportedPuzzles([]);
                      setImportStatus({ kind: 'idle', message: 'Cleared imported puzzles.' });
                    });
                  }}
                  className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              )}
            </div>

            {importStatus.message && (
              <div
                className={`rounded-lg border p-2 text-[11px] ${
                  importStatus.kind === 'ok'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                    : importStatus.kind === 'error'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                      : 'border-slate-700 bg-slate-800/70 text-slate-300'
                }`}
              >
                <div className="font-semibold">{importStatus.message}</div>
                {importStatus.details && importStatus.details.length > 0 && (
                  <ul className="mt-1 list-disc pl-4 text-[10px] opacity-85">
                    {importStatus.details.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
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
