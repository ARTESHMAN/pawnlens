import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FlipVertical2,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Target,
  Undo2,
  X,
} from 'lucide-react';
import type {
  AppMode,
  CachedGameAnalysis,
  LoadedGame,
  MoveClassification,
  PlyAnalysis,
  PositionEvaluation,
  RightTab,
} from './types/chess';
import { CLASSIFICATION_META } from './types/chess';
import { StockfishWorkerEngine } from './engine/stockfishWorker';
import { disposeAciWorker } from './engine/aciEngine';
import { normalizeFenKey } from './engine/uci';
import { parseFenToGame, parsePgnToGame, uciToSan } from './analysis/pgn';
import { evalToCp, formatEval, winPercent, winPercentForSide } from './analysis/metrics';
import { analyzeGame, buildCacheKey, buildGameAnalysis } from './analysis/pipeline';
import {
  findLatestCachedAnalysisForGame,
  listCachedGameIds,
  loadCachedAnalysis,
  saveCachedAnalysis,
} from './analysis/storage';
import { SAMPLE_GAMES } from './analysis/samples';
import { materialBalance } from './analysis/tactics';
import { playChessSound, soundForSan } from './services/audio';
import { GameHeader } from './components/GameHeader';
import { EvalBar } from './components/EvalBar';
import { ChessBoardPane } from './components/ChessBoardPane';
import { EvalGraph } from './components/EvalGraph';
import { AccuracyCards } from './components/AccuracyCards';
import { MoveList } from './components/MoveList';
import { EngineLines } from './components/EngineLines';
import { CoachPanel } from './components/CoachPanel';
import { RetryMode, type RetrySideFilter } from './components/RetryMode';
import { ImportPanel } from './components/ImportPanel';
import { AciPanel } from './components/AciPanel';
import { TablebaseCard } from './components/TablebaseCard';
import { ReviewCoachBanner, type MistakeNavFilter } from './components/ReviewCoachBanner';
import { TrainingHub } from './features/training/TrainingHub';
import { BotMode } from './features/bot/BotMode';
import { AnalyticsDashboard } from './features/analytics/AnalyticsDashboard';
import { OnlineMode } from './features/online/OnlineMode';

const DEFAULT_DEPTH = 14;
const USERNAME_STORAGE_KEY = 'pawnlens:chesscom-username';

function readStoredUsername(): string {
  try {
    return window.localStorage.getItem(USERNAME_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function App() {
  const [game, setGame] = useState<LoadedGame>(() => parsePgnToGame(SAMPLE_GAMES[0].pgn));
  const [currentPly, setCurrentPly] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [mode, setMode] = useState<AppMode>('review');
  const [rightTab, setRightTab] = useState<RightTab>('review');
  const [depth, setDepth] = useState(DEFAULT_DEPTH);
  const [multiPv, setMultiPv] = useState(3);

  // Chess.com saved username & cached games indicator
  const [chesscomUsername, setChesscomUsername] = useState<string>(readStoredUsername);
  const [cachedGameIds, setCachedGameIds] = useState<Set<string>>(() => new Set());

  // Prominent "Best Move" button state (on-demand + toggle highlight for current position)
  const [bestMoveShown, setBestMoveShown] = useState(false);
  const [bestMoveResult, setBestMoveResult] = useState<{
    fen: string;
    uci: string;
    san: string;
    scoreText: string;
  } | null>(null);
  const [loadingBestMove, setLoadingBestMove] = useState(false);

  // Analysis state
  const [analysis, setAnalysis] = useState<CachedGameAnalysis | null>(null);
  const [positions, setPositions] = useState<Record<string, PositionEvaluation>>({});
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [progress, setProgress] = useState({ completed: 0, total: 0, currentDepth: 0 });

  // Preview state (PV line preview or Coach "show idea" preview)
  const [pvPreview, setPvPreview] = useState<{
    fen: string;
    arrow: { from: string; to: string; color: string };
  } | null>(null);
  const [activePreviewKey, setActivePreviewKey] = useState<string | null>(null);

  // Inline variation exploration inside Review mode (move pieces mid-analysis!)
  const [variationMoves, setVariationMoves] = useState<
    Array<{
      fenBefore: string;
      fenAfter: string;
      san: string;
      from: string;
      to: string;
    }>
  >([]);
  const [variationEval, setVariationEval] = useState<PositionEvaluation | null>(null);
  const [isVariationSearching, setIsVariationSearching] = useState(false);

  // Free analysis state
  const [freeFen, setFreeFen] = useState<string>(() => SAMPLE_GAMES[0] ? parsePgnToGame(SAMPLE_GAMES[0].pgn).initialFen : new Chess().fen());
  const [freeHistory, setFreeHistory] = useState<string[]>([]);
  const [liveEval, setLiveEval] = useState<PositionEvaluation | null>(null);
  const [isLiveSearching, setIsLiveSearching] = useState(false);

  // Retry mistakes state
  const [retrySide, setRetrySide] = useState<RetrySideFilter>('both');
  const [mistakeFilter, setMistakeFilter] = useState<MistakeNavFilter>('both');
  const [retryIndex, setRetryIndex] = useState(0);
  const [solvedPlies, setSolvedPlies] = useState<Set<number>>(() => new Set());
  const [retryShowHint, setRetryShowHint] = useState(false);
  const [retryFeedback, setRetryFeedback] = useState<{
    kind: 'idle' | 'correct' | 'wrong' | 'revealed';
    message: string;
  }>({ kind: 'idle', message: '' });
  const [retryTempFen, setRetryTempFen] = useState<string | null>(null);

  const engineRef = useRef<StockfishWorkerEngine | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const liveAbortRef = useRef<AbortController | null>(null);
  const autoStartRef = useRef(true);

  // Create/dispose Stockfish Web Worker safely across React StrictMode mounts
  useEffect(() => {
    const engine = new StockfishWorkerEngine();
    engineRef.current = engine;
    return () => {
      abortRef.current?.abort();
      liveAbortRef.current?.abort();
      engine.dispose();
      disposeAciWorker();
      engineRef.current = null;
    };
  }, []);

  const handleUsernameChange = useCallback((name: string) => {
    setChesscomUsername(name);
    try {
      window.localStorage.setItem(USERNAME_STORAGE_KEY, name);
    } catch {
      // ignore storage errors
    }
  }, []);

  const inVariation = mode === 'review' && variationMoves.length > 0;
  const variationFen = inVariation ? variationMoves[variationMoves.length - 1].fenAfter : null;

  const clearPreview = useCallback(() => {
    setPvPreview(null);
    setActivePreviewKey(null);
    setBestMoveShown(false);
    setBestMoveResult(null);
  }, []);

  const exitVariation = useCallback(() => {
    setVariationMoves([]);
    setVariationEval(null);
    setIsVariationSearching(false);
    setBestMoveShown(false);
    setBestMoveResult(null);
    setPvPreview(null);
    setActivePreviewKey(null);
  }, []);

  // Load cached game IDs for "Cached" badges inside My Games
  useEffect(() => {
    void listCachedGameIds().then(setCachedGameIds);
  }, []);

  const analysesByPly = useMemo(() => {
    const map = new Map<number, PlyAnalysis>();
    if (analysis) {
      for (const a of analysis.analyses) {
        map.set(a.ply, a);
      }
    }
    return map;
  }, [analysis]);

  const currentMove = currentPly > 0 ? game.moves[currentPly - 1] ?? null : null;
  const currentPlyAnalysis = currentPly > 0 ? analysesByPly.get(currentPly) ?? null : null;

  const mistakeItems = useMemo(() => {
    if (!analysis) return [];
    return analysis.analyses.filter((a) => {
      const bad = CLASSIFICATION_META[a.classification].isBad && Boolean(a.bestMoveUci);
      if (!bad) return false;
      if (retrySide === 'both') return true;
      return a.move.color === retrySide;
    });
  }, [analysis, retrySide]);

  const activeRetryItem = mode === 'retry' ? mistakeItems[retryIndex] ?? null : null;

  const cancelBatchAnalysis = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    engineRef.current?.stop();
    setIsAnalyzing(false);
  }, []);

  const startBatchAnalysis = useCallback(
    async (targetGame: LoadedGame, targetDepth: number, seedPositions: Record<string, PositionEvaluation>) => {
      const engine = engineRef.current;
      if (!engine) return;

      // Cancel any prior run
      abortRef.current?.abort();
      liveAbortRef.current?.abort();

      const cacheKey = buildCacheKey(targetGame.id, targetDepth);
      const cached = await loadCachedAnalysis(cacheKey);
      if (cached && cached.analyses.length === targetGame.moves.length) {
        setPositions(cached.positions);
        setAnalysis(cached);
        setProgress({
          completed: Object.keys(cached.positions).length,
          total: targetGame.moves.length + 1,
          currentDepth: targetDepth,
        });
        setEngineError(null);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setIsAnalyzing(true);
      setEngineError(null);
      setProgress({
        completed: Object.keys(seedPositions).length,
        total: targetGame.moves.length + 1,
        currentDepth: 0,
      });

      try {
        const result = await analyzeGame(targetGame, engine, targetDepth, {
          multiPv,
          existingPositions: seedPositions,
          signal: controller.signal,
          onProgress: (prog) => {
            setProgress({
              completed: prog.completed,
              total: prog.total,
              currentDepth: prog.currentDepth,
            });
            // Avoid redundant double buildGameAnalysis on intermediate depth ticks
            if (prog.partialAnalyses.length > 0) {
              setPositions(prog.positions);
              setAnalysis(buildGameAnalysis(targetGame, prog.positions, targetDepth));
            }
          },
        });
        setPositions(result.positions);
        setAnalysis(result);
        await saveCachedAnalysis(result);
        setCachedGameIds((prev) => new Set(prev).add(result.gameId));
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setEngineError(
            err instanceof Error ? err.message : 'Stockfish encountered an error.',
          );
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setIsAnalyzing(false);
        }
      }
    },
    [],
  );

  // Auto-load cached analysis or start initial analysis on first mount
  useEffect(() => {
    if (!autoStartRef.current) return;
    autoStartRef.current = false;
    void (async () => {
      const latest = await findLatestCachedAnalysisForGame(game.id);
      if (latest) {
        setPositions(latest.positions);
        setAnalysis(latest);
        setDepth(latest.depth);
      } else {
        void startBatchAnalysis(game, DEFAULT_DEPTH, {});
      }
    })();
  }, [game, startBatchAnalysis]);

  // Live streaming Stockfish eval for Free Analysis OR inline variations inside Review mode
  const liveTargetFen =
    mode === 'free' ? freeFen : mode === 'review' && inVariation && variationFen ? variationFen : null;

  useEffect(() => {
    if (!liveTargetFen) {
      liveAbortRef.current?.abort();
      setIsLiveSearching(false);
      setIsVariationSearching(false);
      return;
    }
    if (isAnalyzing) {
      cancelBatchAnalysis();
    }
    const engine = engineRef.current;
    if (!engine) return;

    liveAbortRef.current?.abort();
    const controller = new AbortController();
    liveAbortRef.current = controller;

    const setEvalTarget = mode === 'free' ? setLiveEval : setVariationEval;
    const setSearchFlag = mode === 'free' ? setIsLiveSearching : setIsVariationSearching;

    const existing = positions[normalizeFenKey(liveTargetFen)];
    if (existing && existing.depth >= depth) {
      setEvalTarget(existing);
      setSearchFlag(false);
      return;
    }

    setSearchFlag(true);
    void engine
      .evaluatePosition(
        liveTargetFen,
        depth,
        multiPv,
        (partial) => {
          if (!controller.signal.aborted) {
            setEvalTarget(partial);
          }
        },
        controller.signal,
      )
      .then((res) => {
        if (!controller.signal.aborted) {
          setEvalTarget(res);
          setPositions((prev) => ({
            ...prev,
            [normalizeFenKey(liveTargetFen)]: res,
          }));
          setSearchFlag(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSearchFlag(false);
        }
      });

    return () => {
      controller.abort();
    };
    // Note: intentionally omit `positions` so completing one live eval doesn't re-trigger immediately
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, liveTargetFen, depth, multiPv, isAnalyzing, cancelBatchAnalysis]);

  const navigateToPly = useCallback(
    (nextPly: number, withSound = true) => {
      const clamped = Math.max(0, Math.min(game.moves.length, nextPly));
      clearPreview();
      setVariationMoves([]);
      setVariationEval(null);
      setIsVariationSearching(false);
      if (clamped !== currentPly && withSound && clamped > 0) {
        const mv = game.moves[clamped - 1];
        playChessSound(soundForSan(mv.san, mv.captured), soundEnabled);
      }
      setCurrentPly(clamped);
    },
    [game.moves, currentPly, soundEnabled, clearPreview],
  );

  const jumpToMistake = useCallback(
    (direction: 'prev' | 'next', overrideFilter?: MistakeNavFilter) => {
      if (!analysis) return;
      const activeFilter = overrideFilter ?? mistakeFilter;
      const badPlies = analysis.analyses
        .filter(
          (a) =>
            CLASSIFICATION_META[a.classification].isBad &&
            (activeFilter === 'both' || a.move.color === activeFilter),
        )
        .map((a) => a.ply);
      if (badPlies.length === 0) return;
      if (direction === 'next') {
        const target = badPlies.find((p) => p > currentPly) ?? badPlies[0];
        navigateToPly(target);
      } else {
        const earlier = [...badPlies].reverse().find((p) => p < currentPly);
        navigateToPly(earlier ?? badPlies[badPlies.length - 1]);
      }
    },
    [analysis, mistakeFilter, currentPly, navigateToPly],
  );

  const handleBestMoveClick = useCallback(async () => {
    // In Retry Mistakes mode, Best Move reveals the puzzle solution
    if (mode === 'retry') {
      if (!activeRetryItem?.bestMoveUci) return;
      setRetryShowHint(false);
      setBestMoveShown(true);
      setRetryFeedback({
        kind: 'revealed',
        message: `Engine best move: ${activeRetryItem.bestMoveSan ?? activeRetryItem.bestMoveUci}.`,
      });
      return;
    }

    // Toggle off if already displaying best move for the current position
    const activeFen =
      mode === 'free'
        ? freeFen
        : inVariation && variationFen
          ? variationFen
          : currentMove
            ? currentMove.fenAfter
            : game.initialFen;
    if (bestMoveShown && bestMoveResult && bestMoveResult.fen === activeFen) {
      setBestMoveShown(false);
      setBestMoveResult(null);
      return;
    }

    // Check existing evaluation first (instant)
    const key = normalizeFenKey(activeFen);
    const known = mode === 'free' ? liveEval : inVariation ? variationEval : positions[key];
    const knownUci = known?.lines[0]?.pv[0];
    if (known && knownUci) {
      const san = uciToSan(activeFen, knownUci) ?? knownUci;
      setBestMoveResult({
        fen: activeFen,
        uci: knownUci,
        san,
        scoreText: formatEval(known.lines[0]?.score),
      });
      setBestMoveShown(true);
      setPvPreview(null);
      setActivePreviewKey(null);
      return;
    }

    // Otherwise run Stockfish immediately on-demand for this exact board position
    const engine = engineRef.current;
    if (!engine) return;
    if (isAnalyzing) {
      cancelBatchAnalysis();
    }
    setLoadingBestMove(true);
    setEngineError(null);
    try {
      const evalRes = await engine.evaluatePosition(activeFen, depth, 3);
      setPositions((prev) => ({ ...prev, [key]: evalRes }));
      const uci = evalRes.lines[0]?.pv[0];
      if (!uci) {
        setBestMoveResult(null);
        setBestMoveShown(false);
        return;
      }
      const san = uciToSan(activeFen, uci) ?? uci;
      if (mode === 'free') {
        setLiveEval(evalRes);
      } else if (inVariation) {
        setVariationEval(evalRes);
      }
      setBestMoveResult({
        fen: activeFen,
        uci,
        san,
        scoreText: formatEval(evalRes.lines[0]?.score),
      });
      setBestMoveShown(true);
      setPvPreview(null);
      setActivePreviewKey(null);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setEngineError(err instanceof Error ? err.message : 'Could not compute best move.');
      }
    } finally {
      setLoadingBestMove(false);
    }
  }, [
    mode,
    activeRetryItem,
    freeFen,
    inVariation,
    variationFen,
    variationEval,
    currentMove,
    game.initialFen,
    bestMoveShown,
    bestMoveResult,
    liveEval,
    positions,
    isAnalyzing,
    cancelBatchAnalysis,
    depth,
  ]);

  const handlePlayBestMove = useCallback(() => {
    if (!bestMoveResult) return;
    const { uci, fen } = bestMoveResult;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;

    if (mode === 'free') {
      const board = new Chess(freeFen);
      try {
        const mv = board.move({ from, to, promotion });
        if (!mv) return;
        playChessSound(soundForSan(mv.san, mv.captured), soundEnabled);
        setFreeHistory((prev) => [...prev, freeFen]);
        setFreeFen(board.fen());
        setBestMoveShown(false);
        setBestMoveResult(null);
      } catch {
        // ignore invalid move
      }
      return;
    }

    // In Review mode (including variations), actually play the best move into the variation line
    const sim = new Chess(fen);
    try {
      const mv = sim.move({ from, to, promotion });
      if (!mv) return;
      playChessSound(soundForSan(mv.san, mv.captured), soundEnabled);
      const uciPlayed = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
      const nextMainMove = !inVariation ? game.moves[currentPly] : null;
      if (nextMainMove && nextMainMove.uci === uciPlayed) {
        navigateToPly(currentPly + 1, false);
        return;
      }
      setVariationMoves((prev) => [
        ...prev,
        {
          fenBefore: fen,
          fenAfter: sim.fen(),
          san: mv.san,
          from: mv.from,
          to: mv.to,
        },
      ]);
      setVariationEval(null);
      setBestMoveShown(false);
      setBestMoveResult(null);
      setPvPreview(null);
      setActivePreviewKey(null);
    } catch {
      // ignore invalid move
    }
  }, [bestMoveResult, mode, freeFen, soundEnabled, inVariation, game.moves, currentPly, navigateToPly]);

  // Keyboard shortcuts: ← → Home End f b Esc
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (mode === 'puzzles' || mode === 'bot' || mode === 'analytics' || mode === 'online') return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key.toLowerCase() === 'f') {
        setFlipped((f) => !f);
        return;
      }
      if (e.key.toLowerCase() === 'b') {
        void handleBestMoveClick();
        return;
      }
      if (mode !== 'review') return;
      if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        jumpToMistake(e.shiftKey ? 'prev' : 'next');
        return;
      }
      if (e.key === 'Escape' && inVariation) {
        e.preventDefault();
        exitVariation();
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (inVariation) {
          setVariationMoves((prev) => prev.slice(0, -1));
          setVariationEval(null);
          clearPreview();
        } else {
          navigateToPly(currentPly - 1);
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (!inVariation) navigateToPly(currentPly + 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        navigateToPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        navigateToPly(game.moves.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, currentPly, game.moves.length, inVariation, exitVariation, clearPreview, navigateToPly, handleBestMoveClick, jumpToMistake]);

  const handleLoadPgn = async (pgn: string, autoAnalyze = true, playerColor?: 'w' | 'b') => {
    const loaded = parsePgnToGame(pgn);
    cancelBatchAnalysis();
    void engineRef.current?.newGame?.();
    exitVariation();
    setGame(loaded);
    setCurrentPly(0);
    setFlipped(playerColor === 'b');
    setPositions({});
    setAnalysis(null);
    setSolvedPlies(new Set());
    setRetryIndex(0);
    setRetryTempFen(null);
    setRetryFeedback({ kind: 'idle', message: '' });
    setMode('review');
    setRightTab('review');
    setFreeFen(loaded.initialFen);
    setFreeHistory([]);

    const cached = await loadCachedAnalysis(buildCacheKey(loaded.id, depth));
    if (cached) {
      setPositions(cached.positions);
      setAnalysis(cached);
      setProgress({
        completed: loaded.moves.length + 1,
        total: loaded.moves.length + 1,
        currentDepth: cached.depth,
      });
    } else if (autoAnalyze && loaded.moves.length > 0) {
      void startBatchAnalysis(loaded, depth, {});
    }
  };

  const handleLoadFen = (fen: string) => {
    const loaded = parseFenToGame(fen);
    cancelBatchAnalysis();
    clearPreview();
    setGame(loaded);
    setCurrentPly(0);
    setPositions({});
    setAnalysis(null);
    setFreeFen(loaded.initialFen);
    setFreeHistory([loaded.initialFen]);
    setLiveEval(null);
    setMode('free');
    setRightTab('review');
  };

  const handleChangeMode = (nextMode: AppMode) => {
    clearPreview();
    if (nextMode === 'free') {
      const baseFen = inVariation && variationFen
        ? variationFen
        : currentMove
          ? currentMove.fenAfter
          : game.initialFen;
      setFreeFen(baseFen);
      setFreeHistory([baseFen]);
      setLiveEval(null);
      setVariationMoves([]);
      setVariationEval(null);
    } else if (nextMode === 'retry' || nextMode === 'puzzles' || nextMode === 'bot' || nextMode === 'analytics' || nextMode === 'online') {
      setVariationMoves([]);
      setVariationEval(null);
      setRetryShowHint(false);
      setRetryTempFen(null);
      setRetryFeedback({ kind: 'idle', message: '' });
      setRetryIndex(0);
    }
    setMode(nextMode);
  };

  // Drag/click pieces directly inside Review mode to explore "what-if" variations with live Stockfish eval
  const handleReviewExploreMove = (from: string, to: string, promotion?: string): boolean => {
    const baseFen = pvPreview
      ? pvPreview.fen
      : inVariation && variationFen
        ? variationFen
        : currentMove
          ? currentMove.fenAfter
          : game.initialFen;
    const board = new Chess(baseFen);
    try {
      const mv = board.move({ from, to, promotion });
      if (!mv) return false;
      playChessSound(soundForSan(mv.san, mv.captured), soundEnabled);

      const uci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
      const nextMainMove = !inVariation && !pvPreview ? game.moves[currentPly] : null;

      // Playing the actual next move in the game smoothly advances the game!
      if (nextMainMove && nextMainMove.uci === uci) {
        navigateToPly(currentPly + 1, false);
        return true;
      }

      if (isAnalyzing) {
        cancelBatchAnalysis();
      }
      setPvPreview(null);
      setActivePreviewKey(null);
      setBestMoveShown(false);
      setBestMoveResult(null);
      setVariationEval(null);
      setVariationMoves((prev) => [
        ...(pvPreview ? [] : prev),
        {
          fenBefore: baseFen,
          fenAfter: board.fen(),
          san: mv.san,
          from: mv.from,
          to: mv.to,
        },
      ]);
      return true;
    } catch {
      return false;
    }
  };

  // Free analysis move handler
  const handleFreeMove = (from: string, to: string, promotion?: string): boolean => {
    const board = new Chess(freeFen);
    try {
      const mv = board.move({ from, to, promotion });
      if (!mv) return false;
      playChessSound(soundForSan(mv.san, mv.captured), soundEnabled);
      setFreeHistory((prev) => [...prev, freeFen]);
      setFreeFen(board.fen());
      clearPreview();
      return true;
    } catch {
      return false;
    }
  };

  // Retry mistakes move handler
  const handleRetryMove = (from: string, to: string, promotion?: string): boolean => {
    if (!activeRetryItem) return false;
    const fen = activeRetryItem.move.fenBefore;
    const board = new Chess(fen);
    try {
      const mv = board.move({ from, to, promotion });
      if (!mv) return false;
      const uci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
      const bestUci = activeRetryItem.bestMoveUci;

      // Accept exact engine best move OR any top-3 PV line within 1.5% win chance of best
      const bestLineScore = activeRetryItem.evalBefore.lines[0]?.score;
      const matchingLine = activeRetryItem.evalBefore.lines.find((l) => l.pv[0] === uci);
      const isEqualBest =
        bestLineScore && matchingLine
          ? winPercentForSide(bestLineScore, activeRetryItem.move.color) -
              winPercentForSide(matchingLine.score, activeRetryItem.move.color) <=
            1.5
          : false;

      if (uci === bestUci || isEqualBest) {
        playChessSound('correct', soundEnabled);
        setSolvedPlies((prev) => new Set(prev).add(activeRetryItem.ply));
        setRetryTempFen(board.fen());
        setRetryShowHint(false);
        setRetryFeedback({
          kind: 'correct',
          message: `Nice! ${mv.san} is the engine's best move!`,
        });
        return true;
      }

      if (uci === activeRetryItem.move.uci) {
        playChessSound('wrong', soundEnabled);
        setRetryFeedback({
          kind: 'wrong',
          message: `That's the move played in the game (${mv.san}). Try to find a stronger move!`,
        });
        return false;
      }

      playChessSound('wrong', soundEnabled);
      setRetryFeedback({
        kind: 'wrong',
        message: `${mv.san} isn't the best move here. Keep looking or click Hint!`,
      });
      return false;
    } catch {
      return false;
    }
  };

  // Jump helpers
  const jumpToClassification = (side: 'w' | 'b', cls: MoveClassification) => {
    if (!analysis) return;
    const matches = analysis.analyses.filter((a) => a.move.color === side && a.classification === cls);
    if (matches.length === 0) return;
    const next = matches.find((a) => a.ply > currentPly) ?? matches[0];
    navigateToPly(next.ply);
  };

  // Compute displayed FEN, eval, last move, arrows, and badge
  const displayFen = useMemo(() => {
    if (pvPreview) return pvPreview.fen;
    if (mode === 'free') return freeFen;
    if (mode === 'retry' && activeRetryItem) {
      return retryTempFen ?? activeRetryItem.move.fenBefore;
    }
    if (inVariation && variationFen) return variationFen;
    return currentMove ? currentMove.fenAfter : game.initialFen;
  }, [pvPreview, mode, freeFen, activeRetryItem, retryTempFen, inVariation, variationFen, currentMove, game.initialFen]);

  const currentBoardEval = useMemo<PositionEvaluation | null>(() => {
    if (mode === 'free') return liveEval;
    if (mode === 'retry' && activeRetryItem) {
      return retryTempFen ? activeRetryItem.evalAfter : null;
    }
    if (inVariation) {
      return variationEval ?? (variationFen ? positions[normalizeFenKey(variationFen)] ?? null : null);
    }
    const key = normalizeFenKey(currentMove ? currentMove.fenAfter : game.initialFen);
    return positions[key] ?? null;
  }, [mode, liveEval, activeRetryItem, retryTempFen, inVariation, variationEval, variationFen, currentMove, game.initialFen, positions]);

  const boardArrows = useMemo(() => {
    if (pvPreview) return [pvPreview.arrow];
    const activeBest =
      bestMoveShown && bestMoveResult && bestMoveResult.fen === displayFen
        ? bestMoveResult.uci
        : null;
    if (mode === 'free' || inVariation) {
      const sourceEval = mode === 'free' ? liveEval : variationEval;
      const arr: Array<{ from: string; to: string; color: string }> = [];
      const top = activeBest ?? sourceEval?.lines[0]?.pv[0];
      const second = sourceEval?.lines[1]?.pv[0];
      if (top && top.length >= 4) {
        arr.push({ from: top.slice(0, 2), to: top.slice(2, 4), color: '#22c55e' });
      }
      if (!activeBest && second && second.length >= 4 && second !== top) {
        arr.push({ from: second.slice(0, 2), to: second.slice(2, 4), color: 'rgba(245, 158, 11, 0.55)' });
      }
      return arr;
    }
    if (mode === 'retry' && activeRetryItem) {
      if ((retryFeedback.kind === 'revealed' || bestMoveShown) && activeRetryItem.bestMoveUci) {
        const u = activeRetryItem.bestMoveUci;
        return [{ from: u.slice(0, 2), to: u.slice(2, 4), color: '#22c55e' }];
      }
      return [];
    }
    // If user explicitly clicked Best Move in Review mode, prioritize a crisp green arrow for the current board position
    if (activeBest && activeBest.length >= 4) {
      return [{ from: activeBest.slice(0, 2), to: activeBest.slice(2, 4), color: '#22c55e' }];
    }
    // Review mode arrows: green for best move, red/orange/yellow for played bad move
    const arr: Array<{ from: string; to: string; color: string }> = [];
    if (currentPlyAnalysis && currentMove) {
      const meta = CLASSIFICATION_META[currentPlyAnalysis.classification];
      if (meta.isBad) {
        arr.push({ from: currentMove.from, to: currentMove.to, color: meta.color });
        if (currentPlyAnalysis.bestMoveUci && currentPlyAnalysis.bestMoveUci !== currentMove.uci) {
          const u = currentPlyAnalysis.bestMoveUci;
          arr.push({ from: u.slice(0, 2), to: u.slice(2, 4), color: '#22c55e' });
        }
      } else if (currentPlyAnalysis.classification === 'brilliant' || currentPlyAnalysis.classification === 'great') {
        arr.push({ from: currentMove.from, to: currentMove.to, color: meta.color });
      }
    }
    return arr;
  }, [
    pvPreview,
    bestMoveShown,
    bestMoveResult,
    displayFen,
    mode,
    inVariation,
    liveEval,
    variationEval,
    activeRetryItem,
    retryFeedback.kind,
    currentPlyAnalysis,
    currentMove,
  ]);

  const bestMoveSquares = useMemo(() => {
    if (pvPreview) return null;
    if (mode === 'retry' && activeRetryItem && (retryFeedback.kind === 'revealed' || bestMoveShown) && activeRetryItem.bestMoveUci) {
      const u = activeRetryItem.bestMoveUci;
      return { from: u.slice(0, 2), to: u.slice(2, 4) };
    }
    if (bestMoveShown && bestMoveResult && bestMoveResult.fen === displayFen && bestMoveResult.uci.length >= 4) {
      return {
        from: bestMoveResult.uci.slice(0, 2),
        to: bestMoveResult.uci.slice(2, 4),
      };
    }
    return null;
  }, [pvPreview, mode, activeRetryItem, retryFeedback.kind, bestMoveShown, bestMoveResult, displayFen]);

  const boardLastMove = useMemo(() => {
    if (pvPreview || mode === 'free' || mode === 'retry') return null;
    if (inVariation) {
      const last = variationMoves[variationMoves.length - 1];
      return { from: last.from, to: last.to };
    }
    return currentMove ? { from: currentMove.from, to: currentMove.to } : null;
  }, [pvPreview, mode, inVariation, variationMoves, currentMove]);

  const badgeClassification =
    !pvPreview && !inVariation && mode === 'review' && currentPlyAnalysis
      ? currentPlyAnalysis.classification
      : null;
  const badgeSquare = badgeClassification && currentMove ? currentMove.to : null;

  const startWhiteWin = useMemo(() => {
    const startEval = positions[normalizeFenKey(game.initialFen)];
    if (!startEval?.lines[0]) return 50;
    return winPercent(evalToCp(startEval.lines[0].score));
  }, [positions, game.initialFen]);

  const matBal = useMemo(() => {
    try {
      return materialBalance(new Chess(displayFen));
    } catch {
      return 0;
    }
  }, [displayFen]);

  const topIsWhite = flipped;
  const topName = topIsWhite ? game.metadata.white : game.metadata.black;
  const topElo = topIsWhite ? game.metadata.whiteElo : game.metadata.blackElo;
  const botName = topIsWhite ? game.metadata.black : game.metadata.white;
  const botElo = topIsWhite ? game.metadata.blackElo : game.metadata.whiteElo;
  const topMat = topIsWhite ? (matBal > 0 ? `+${matBal}` : '') : matBal < 0 ? `+${-matBal}` : '';
  const botMat = topIsWhite ? (matBal < 0 ? `+${-matBal}` : '') : matBal > 0 ? `+${matBal}` : '';

  const hasFullAnalysis = Boolean(analysis && analysis.analyses.length === game.moves.length);
  const hasPartialAnalysis = Boolean(analysis && analysis.analyses.length > 0 && !hasFullAnalysis);

  const hintSquare =
    mode === 'retry' && retryShowHint && activeRetryItem?.bestMoveUci
      ? activeRetryItem.bestMoveUci.slice(0, 2)
      : null;

  return (
    <div className="flex min-h-screen flex-col bg-[#0e1116] text-slate-100">
      <GameHeader
        mode={mode}
        opening={analysis?.opening}
        depth={depth}
        isAnalyzing={isAnalyzing}
        progress={progress}
        hasFullAnalysis={hasFullAnalysis}
        hasPartialAnalysis={hasPartialAnalysis}
        soundEnabled={soundEnabled}
        chesscomUsername={chesscomUsername}
        onChangeMode={handleChangeMode}
        onChangeDepth={(d) => {
          setDepth(d);
        }}
        onStartAnalyze={() => void startBatchAnalysis(game, depth, hasPartialAnalysis ? positions : {})}
        onCancelAnalyze={cancelBatchAnalysis}
        onToggleSound={() => setSoundEnabled((s) => !s)}
        onOpenMyGames={() => {
          clearPreview();
          setMode('review');
          setRightTab('import');
        }}
      />

      {engineError && (
        <div className="mx-auto mt-3 max-w-[1360px] px-4">
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
            Engine error: {engineError}
          </div>
        </div>
      )}

      {mode === 'puzzles' ? (
        <TrainingHub soundEnabled={soundEnabled} currentAnalysis={analysis} />
      ) : mode === 'bot' ? (
        <BotMode
          soundEnabled={soundEnabled}
          onAnalyzeFinishedGame={(pgn, color) => void handleLoadPgn(pgn, true, color)}
        />
      ) : mode === 'analytics' ? (
        <AnalyticsDashboard
          username={chesscomUsername}
          onLaunchTraining={() => handleChangeMode('puzzles')}
        />
      ) : mode === 'online' ? (
        <OnlineMode
          soundEnabled={soundEnabled}
          onAnalyzeFinishedGame={(pgn, color) => void handleLoadPgn(pgn, true, color)}
        />
      ) : (
      <main className="mx-auto grid w-full max-w-[1360px] flex-1 grid-cols-1 gap-5 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_420px]">
        {/* Left: Board + Eval Bar + Player Bars + Controls */}
        <section className="flex flex-col items-center justify-start gap-2.5">
          {/* Top player strip */}
          <div className="flex w-full max-w-[640px] items-center justify-between px-1">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`h-3.5 w-3.5 shrink-0 rounded-sm ${
                  topIsWhite ? 'bg-slate-100' : 'border border-slate-500 bg-slate-800'
                }`}
              />
              <span className="truncate text-sm font-semibold text-slate-100">{topName}</span>
              {topElo && <span className="font-mono text-xs text-slate-500">{topElo}</span>}
              {topMat && (
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-300">
                  {topMat}
                </span>
              )}
            </div>
            {inVariation && (
              <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                Exploring Variation (Live Engine)
              </span>
            )}
            {mode === 'free' && (
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                Free Analysis — drag pieces
              </span>
            )}
            {mode === 'retry' && activeRetryItem && (
              <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                Find the Best Move
              </span>
            )}
          </div>

          {/* EvalBar + Interactive Chessboard */}
          <div className="flex w-full max-w-[640px] items-stretch justify-center gap-2.5">
            <EvalBar
              score={currentBoardEval?.lines[0]?.score}
              flipped={flipped}
              isAnalyzing={isAnalyzing || isLiveSearching || isVariationSearching}
            />
            <ChessBoardPane
              fen={displayFen}
              flipped={flipped}
              lastMove={boardLastMove}
              classification={badgeClassification}
              classificationSquare={badgeSquare}
              arrows={boardArrows}
              interactive={mode === 'review' || mode === 'free' || (mode === 'retry' && Boolean(activeRetryItem))}
              hintSquare={hintSquare}
              bestMoveSquares={bestMoveSquares}
              onMoveAttempt={
                mode === 'free'
                  ? handleFreeMove
                  : mode === 'retry'
                    ? handleRetryMove
                    : handleReviewExploreMove
              }
            />
          </div>

          {/* Bottom player strip */}
          <div className="flex w-full max-w-[640px] items-center justify-between px-1">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`h-3.5 w-3.5 shrink-0 rounded-sm ${
                  !topIsWhite ? 'bg-slate-100' : 'border border-slate-500 bg-slate-800'
                }`}
              />
              <span className="truncate text-sm font-semibold text-slate-100">{botName}</span>
              {botElo && <span className="font-mono text-xs text-slate-500">{botElo}</span>}
              {botMat && (
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-300">
                  {botMat}
                </span>
              )}
            </div>
            <span className="font-mono text-xs text-slate-500">
              {game.metadata.result !== '*' ? `Result: ${game.metadata.result}` : ''}
            </span>
          </div>

          {/* Controls Bar */}
          <div className="flex w-full max-w-[640px] flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#12161f] px-3 py-2">
            {mode === 'free' ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={freeHistory.length === 0}
                  onClick={() => {
                    const prev = freeHistory[freeHistory.length - 1];
                    if (prev) {
                      setFreeHistory((h) => h.slice(0, -1));
                      setFreeFen(prev);
                      clearPreview();
                    }
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFreeFen(game.initialFen);
                    setFreeHistory([]);
                    clearPreview();
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Position
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => navigateToPly(0)}
                  disabled={currentPly === 0 || mode === 'retry'}
                  className="rounded-lg p-1.5 text-slate-300 transition hover:bg-slate-800 disabled:opacity-35"
                  title="First move (Home)"
                >
                  <ChevronsLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigateToPly(currentPly - 1)}
                  disabled={currentPly === 0 || mode === 'retry'}
                  className="rounded-lg p-1.5 text-slate-300 transition hover:bg-slate-800 disabled:opacity-35"
                  title="Previous move (←)"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-[66px] text-center font-mono text-xs text-slate-400">
                  {currentPly} / {game.moves.length}
                </span>
                <button
                  type="button"
                  onClick={() => navigateToPly(currentPly + 1)}
                  disabled={currentPly >= game.moves.length || mode === 'retry'}
                  className="rounded-lg p-1.5 text-slate-300 transition hover:bg-slate-800 disabled:opacity-35"
                  title="Next move (→)"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigateToPly(game.moves.length)}
                  disabled={currentPly >= game.moves.length || mode === 'retry'}
                  className="rounded-lg p-1.5 text-slate-300 transition hover:bg-slate-800 disabled:opacity-35"
                  title="Last move (End)"
                >
                  <ChevronsRight className="h-4 w-4" />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              {mode === 'review' && analysis && analysis.analyses.length > 0 && (
                <button
                  type="button"
                  onClick={() => jumpToMistake('next')}
                  className="flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1.5 text-xs font-bold text-amber-200 transition hover:bg-amber-500/25"
                  title="Jump to next mistake, miss, or blunder (M)"
                >
                  <Target className="h-3.5 w-3.5 text-amber-300" />
                  Next Mistake
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleBestMoveClick()}
                disabled={loadingBestMove}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition shadow-sm ${
                  bestMoveShown
                    ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    : 'border border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                } disabled:opacity-60`}
                title="Show Stockfish's best move for the current board position (B)"
              >
                {loadingBestMove ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Best Move
              </button>
              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
                title="Flip board (F)"
              >
                <FlipVertical2 className="h-3.5 w-3.5" />
                Flip
              </button>
            </div>
          </div>

          {/* Inline Best Move Result Callout */}
          {bestMoveShown && bestMoveResult && mode !== 'retry' && (
            <div className="flex w-full max-w-[640px] flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-400" />
                <span className="text-slate-300">Best move here:</span>
                <span className="rounded bg-emerald-500/25 px-2 py-0.5 font-mono text-sm font-bold text-emerald-200">
                  {bestMoveResult.san}
                </span>
                <span className="rounded bg-slate-900/70 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-200">
                  {bestMoveResult.scoreText}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handlePlayBestMove}
                  className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-emerald-500"
                >
                  <Play className="h-3 w-3" />
                  Play Move
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBestMoveShown(false);
                    setBestMoveResult(null);
                  }}
                  className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
                  title="Hide best move"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Active variation strip when exploring moves mid-analysis */}
          {inVariation && (
            <div className="flex w-full max-w-[640px] flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="shrink-0 font-semibold text-sky-300">Your line:</span>
                {variationMoves.map((vm, idx) => (
                  <span
                    key={`${vm.fenAfter}-${idx}`}
                    className="rounded bg-slate-900/70 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-100"
                  >
                    {vm.san}
                  </span>
                ))}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setVariationMoves((prev) => prev.slice(0, -1));
                    setVariationEval(null);
                    clearPreview();
                  }}
                  className="flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-200 transition hover:bg-slate-700"
                  title="Undo last variation move (←)"
                >
                  <Undo2 className="h-3 w-3" />
                  Undo
                </button>
                <button
                  type="button"
                  onClick={exitVariation}
                  className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-sky-500"
                  title="Return to main game (Esc)"
                >
                  Back to Game
                </button>
              </div>
            </div>
          )}

          <div className="hidden sm:block text-center font-mono text-[10px] text-slate-500">
            Drag pieces to explore • ← → moves • M next mistake • B best move • Esc back • F flip
          </div>
        </section>

        {/* Right: Tabbed Dashboard */}
        <aside className="flex flex-col gap-3">
          {mode === 'retry' ? (
            <RetryMode
              items={mistakeItems}
              currentIndex={retryIndex}
              sideFilter={retrySide}
              solvedPlies={solvedPlies}
              feedback={retryFeedback}
              showHint={retryShowHint}
              onChangeSideFilter={(f) => {
                setRetrySide(f);
                setRetryIndex(0);
                setRetryShowHint(false);
                setRetryTempFen(null);
                setRetryFeedback({ kind: 'idle', message: '' });
              }}
              onPrev={() => {
                setRetryIndex((i) => Math.max(0, i - 1));
                setRetryShowHint(false);
                setRetryTempFen(null);
                setRetryFeedback({ kind: 'idle', message: '' });
              }}
              onNext={() => {
                setRetryIndex((i) => Math.min(mistakeItems.length - 1, i + 1));
                setRetryShowHint(false);
                setRetryTempFen(null);
                setRetryFeedback({ kind: 'idle', message: '' });
              }}
              onHint={() => setRetryShowHint(true)}
              onReveal={() => {
                if (!activeRetryItem) return;
                setRetryShowHint(false);
                setRetryFeedback({
                  kind: 'revealed',
                  message: `Engine best move: ${activeRetryItem.bestMoveSan ?? activeRetryItem.bestMoveUci}.`,
                });
              }}
              onReset={() => {
                setSolvedPlies(new Set());
                setRetryIndex(0);
                setRetryShowHint(false);
                setRetryTempFen(null);
                setRetryFeedback({ kind: 'idle', message: '' });
              }}
            />
          ) : (
            <>
              {/* Right Panel Tabs */}
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-[#12161f] p-1">
                {(
                  [
                    { id: 'import', label: 'My Games' },
                    { id: 'review', label: 'Game Review' },
                    { id: 'coach', label: 'Coach' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setRightTab(t.id)}
                    className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                      rightTab === t.id
                        ? 'bg-slate-700/90 text-white shadow'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {rightTab === 'review' && (
                <div className="space-y-3">
                  {mode === 'review' && (
                    <ReviewCoachBanner
                      currentAnalysis={currentPlyAnalysis}
                      allAnalyses={analysis?.analyses ?? []}
                      mistakeFilter={mistakeFilter}
                      isAnalyzing={isAnalyzing}
                      onChangeMistakeFilter={setMistakeFilter}
                      onJumpPrevMistake={() => jumpToMistake('prev')}
                      onJumpNextMistake={() => jumpToMistake('next')}
                      onJumpToPly={(ply) => navigateToPly(ply)}
                      onShowBestMove={() => {
                        if (!currentPlyAnalysis?.bestMoveUci) return;
                        const u = currentPlyAnalysis.bestMoveUci;
                        setPvPreview({
                          fen: currentPlyAnalysis.move.fenBefore,
                          arrow: { from: u.slice(0, 2), to: u.slice(2, 4), color: '#22c55e' },
                        });
                        setActivePreviewKey('review-best-move');
                      }}
                      onRetryThisMove={() => {
                        if (!currentPlyAnalysis) return;
                        const targetPly = currentPlyAnalysis.ply;
                        const nextSide: RetrySideFilter =
                          mistakeFilter === 'both' ? 'both' : mistakeFilter;
                        setRetrySide(nextSide);
                        const idx = (analysis?.analyses ?? [])
                          .filter(
                            (a) =>
                              CLASSIFICATION_META[a.classification].isBad &&
                              Boolean(a.bestMoveUci) &&
                              (nextSide === 'both' || a.move.color === nextSide),
                          )
                          .findIndex((a) => a.ply === targetPly);
                        clearPreview();
                        setVariationMoves([]);
                        setVariationEval(null);
                        setRetryShowHint(false);
                        setRetryTempFen(null);
                        setRetryFeedback({ kind: 'idle', message: '' });
                        setRetryIndex(Math.max(0, idx));
                        setMode('retry');
                      }}
                    />
                  )}

                  {mode === 'review' && analysis && (
                    <AccuracyCards
                      white={analysis.whiteSummary}
                      black={analysis.blackSummary}
                      onJumpToClassification={jumpToClassification}
                    />
                  )}

                  {mode === 'review' && (
                    <EvalGraph
                      analyses={analysis?.analyses ?? []}
                      startWhiteWin={startWhiteWin}
                      currentPly={currentPly}
                      onSelectPly={(ply) => navigateToPly(ply)}
                    />
                  )}

                  <EngineLines
                    evaluation={currentBoardEval}
                    fen={
                      mode === 'free'
                        ? freeFen
                        : inVariation && variationFen
                          ? variationFen
                          : currentMove
                            ? currentMove.fenAfter
                            : game.initialFen
                    }
                    isLive={(mode === 'free' && isLiveSearching) || (inVariation && isVariationSearching)}
                    multiPv={multiPv}
                    onChangeMultiPv={setMultiPv}
                    onPreviewPosition={setPvPreview}
                    activePreviewKey={activePreviewKey}
                    onSelectPreviewKey={setActivePreviewKey}
                  />

                  <TablebaseCard
                    fen={
                      mode === 'free'
                        ? freeFen
                        : inVariation && variationFen
                          ? variationFen
                          : currentMove
                            ? currentMove.fenAfter
                            : game.initialFen
                    }
                    onPreviewPosition={setPvPreview}
                  />

                  <AciPanel
                    fen={
                      mode === 'free'
                        ? freeFen
                        : inVariation && variationFen
                          ? variationFen
                          : currentMove
                            ? currentMove.fenAfter
                            : game.initialFen
                    }
                    onPreviewPosition={setPvPreview}
                    activePreviewKey={activePreviewKey}
                    onSelectPreviewKey={setActivePreviewKey}
                  />

                  {mode === 'review' && (
                    <MoveList
                      moves={game.moves}
                      analysesByPly={analysesByPly}
                      currentPly={currentPly}
                      onSelectPly={(ply) => navigateToPly(ply)}
                    />
                  )}
                </div>
              )}

              {rightTab === 'coach' && (
                <CoachPanel
                  analysis={currentPlyAnalysis}
                  hasAnyAnalysis={Boolean(analysis && analysis.analyses.length > 0)}
                  onJumpPrevMistake={() => jumpToMistake('prev')}
                  onJumpNextMistake={() => jumpToMistake('next')}
                  onStartRetry={() => handleChangeMode('retry')}
                  onPreviewBeforePosition={() => {
                    if (!currentPlyAnalysis?.bestMoveUci) return;
                    const u = currentPlyAnalysis.bestMoveUci;
                    setPvPreview({
                      fen: currentPlyAnalysis.move.fenBefore,
                      arrow: { from: u.slice(0, 2), to: u.slice(2, 4), color: '#22c55e' },
                    });
                    setActivePreviewKey('coach-idea');
                  }}
                  onPreviewBestMove={() => {
                    if (!currentPlyAnalysis?.bestMoveUci) return;
                    const u = currentPlyAnalysis.bestMoveUci;
                    const sim = new Chess(currentPlyAnalysis.move.fenBefore);
                    try {
                      const mv = sim.move({
                        from: u.slice(0, 2),
                        to: u.slice(2, 4),
                        promotion: u.length > 4 ? u[4] : undefined,
                      });
                      if (!mv) return;
                      playChessSound(soundForSan(mv.san, mv.captured), soundEnabled);
                      setPvPreview({
                        fen: sim.fen(),
                        arrow: { from: mv.from, to: mv.to, color: '#22c55e' },
                      });
                      setActivePreviewKey('coach-best');
                    } catch {
                      // ignore invalid
                    }
                  }}
                />
              )}

              {rightTab === 'import' && (
                <ImportPanel
                  savedUsername={chesscomUsername}
                  onUsernameChange={handleUsernameChange}
                  cachedGameIds={cachedGameIds}
                  onLoadPgn={(pgn, autoAnalyze, playerColor) =>
                    void handleLoadPgn(pgn, autoAnalyze, playerColor)
                  }
                  onLoadFen={handleLoadFen}
                />
              )}
            </>
          )}
        </aside>
      </main>
      )}
    </div>
  );
}
export default App;
