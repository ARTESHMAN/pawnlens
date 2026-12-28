import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  Bot,
  Clock,
  Flag,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Undo2,
} from 'lucide-react';
import type { Side } from '../../types/chess';
import { StockfishWorkerEngine } from '../../engine/stockfishWorker';
import { playChessSound, soundForSan } from '../../services/audio';
import { STORES, dbPut, type StoredGameRecord } from '../../persistence/db';
import { ChessBoardPane } from '../../components/ChessBoardPane';
import {
  BOT_STYLES,
  TIME_CONTROLS,
  chooseStyledBotMove,
  eloToMoveTimeMs,
  eloToSearchDepth,
  eloToSkillLevel,
  formatClockMs,
  type BotStyle,
} from '../../bot/botEngine';

interface BotModeProps {
  soundEnabled: boolean;
  onAnalyzeFinishedGame: (pgn: string, userColor: Side) => void;
}

type BotPhase = 'setup' | 'playing' | 'ended';

export function BotMode({ soundEnabled, onAnalyzeFinishedGame }: BotModeProps) {
  const [elo, setElo] = useState(1200);
  const [style, setStyle] = useState<BotStyle>('balanced');
  const [timeControlId, setTimeControlId] = useState('10+0');
  const [colorChoice, setColorChoice] = useState<'w' | 'b' | 'random'>('w');

  const [phase, setPhase] = useState<BotPhase>('setup');
  const [userColor, setUserColor] = useState<Side>('w');
  const [fen, setFen] = useState(() => new Chess().fen());
  const [sanMoves, setSanMoves] = useState<string[]>([]);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [botThinking, setBotThinking] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [resultCode, setResultCode] = useState('*');
  const [finalPgn, setFinalPgn] = useState('');

  // Clocks (ms)
  const [whiteMs, setWhiteMs] = useState(600_000);
  const [blackMs, setBlackMs] = useState(600_000);
  const tickRef = useRef<number | null>(null);
  const engineRef = useRef<StockfishWorkerEngine | null>(null);
  const chessRef = useRef<Chess>(new Chess());

  const tc = TIME_CONTROLS.find((t) => t.id === timeControlId) ?? TIME_CONTROLS[3];

  useEffect(() => {
    const engine = new StockfishWorkerEngine();
    engineRef.current = engine;
    return () => {
      if (tickRef.current) window.clearInterval(tickRef.current);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const persistGame = useCallback(
    async (pgn: string, res: string, myColor: Side) => {
      const record: StoredGameRecord = {
        id: `bot_${Date.now().toString(36)}`,
        source: 'bot',
        pgn,
        white: myColor === 'w' ? 'You' : `PawnLens Bot (${elo})`,
        black: myColor === 'b' ? 'You' : `PawnLens Bot (${elo})`,
        whiteElo: myColor === 'w' ? undefined : elo,
        blackElo: myColor === 'b' ? undefined : elo,
        userColor: myColor,
        result: res,
        timeControl: tc.id,
        date: new Date().toISOString().slice(0, 10),
        timestamp: Date.now(),
        botStyle: style,
        botElo: elo,
      };
      await dbPut(STORES.gameHistory, record as unknown as Record<string, unknown>, 'id');
    },
    [elo, style, tc.id],
  );

  const finishGame = useCallback(
    (res: string, message: string, myColor: Side) => {
      if (tickRef.current) {
        window.clearInterval(tickRef.current);
        tickRef.current = null;
      }
      engineRef.current?.stop();
      setBotThinking(false);
      setResultCode(res);
      setStatusText(message);
      setPhase('ended');
      const board = chessRef.current;
      board.setHeader('Event', `PawnLens Bot (${style}, ${elo})`);
      board.setHeader('White', myColor === 'w' ? 'You' : `PawnLens Bot (${elo})`);
      board.setHeader('Black', myColor === 'b' ? 'You' : `PawnLens Bot (${elo})`);
      board.setHeader('Result', res);
      board.setHeader('TimeControl', tc.id);
      const pgn = board.pgn();
      setFinalPgn(pgn);
      playChessSound('end', soundEnabled);
      void persistGame(pgn, res, myColor);
    },
    [elo, persistGame, soundEnabled, style, tc.id],
  );

  const checkTerminal = useCallback(
    (board: Chess, myColor: Side): boolean => {
      if (board.isCheckmate()) {
        const winner = board.turn() === 'w' ? 'b' : 'w';
        const res = winner === 'w' ? '1-0' : '0-1';
        finishGame(
          res,
          winner === myColor ? 'Checkmate — You win!' : 'Checkmate — Bot wins.',
          myColor,
        );
        return true;
      }
      if (board.isStalemate()) {
        finishGame('1/2-1/2', 'Draw by stalemate.', myColor);
        return true;
      }
      if (board.isInsufficientMaterial()) {
        finishGame('1/2-1/2', 'Draw by insufficient material.', myColor);
        return true;
      }
      if (board.isThreefoldRepetition()) {
        finishGame('1/2-1/2', 'Draw by threefold repetition.', myColor);
        return true;
      }
      if (board.isDraw()) {
        finishGame('1/2-1/2', 'Draw.', myColor);
        return true;
      }
      return false;
    },
    [finishGame],
  );

  const requestBotMove = useCallback(
    async (myColor: Side) => {
      const board = chessRef.current;
      const engine = engineRef.current;
      if (!engine || board.turn() === myColor || board.isGameOver()) return;

      setBotThinking(true);
      try {
        const evalRes = engine.searchBestMove
          ? await engine.searchBestMove(board.fen(), {
              depth: eloToSearchDepth(elo),
              movetimeMs: eloToMoveTimeMs(elo),
              multiPv: style === 'balanced' && elo >= 2100 ? 1 : 4,
            })
          : await engine.evaluatePosition(board.fen(), eloToSearchDepth(elo), 4);

        const chosenUci = chooseStyledBotMove(board.fen(), evalRes.lines, style, elo);
        if (!chosenUci) return;
        const mv = board.move({
          from: chosenUci.slice(0, 2),
          to: chosenUci.slice(2, 4),
          promotion: chosenUci.length > 4 ? chosenUci[4] : undefined,
        });
        if (!mv) return;
        playChessSound(soundForSan(mv.san, mv.captured), soundEnabled);
        if (tc.baseMs > 0 && tc.incrementMs > 0) {
          if (mv.color === 'w') setWhiteMs((v) => v + tc.incrementMs);
          else setBlackMs((v) => v + tc.incrementMs);
        }
        setFen(board.fen());
        setSanMoves((prev) => [...prev, mv.san]);
        setLastMove({ from: mv.from, to: mv.to });
        checkTerminal(board, myColor);
      } finally {
        setBotThinking(false);
      }
    },
    [checkTerminal, elo, soundEnabled, style, tc.baseMs, tc.incrementMs],
  );

  // Clock ticker when time control is finite
  useEffect(() => {
    if (phase !== 'playing' || tc.baseMs === 0) return;
    const id = window.setInterval(() => {
      const turn = chessRef.current.turn();
      if (turn === 'w') {
        setWhiteMs((prev) => {
          const next = Math.max(0, prev - 100);
          if (next === 0) {
            finishGame('0-1', 'White flagged — Black wins on time!', userColor);
          }
          return next;
        });
      } else {
        setBlackMs((prev) => {
          const next = Math.max(0, prev - 100);
          if (next === 0) {
            finishGame('1-0', 'Black flagged — White wins on time!', userColor);
          }
          return next;
        });
      }
    }, 100);
    tickRef.current = id;
    return () => {
      window.clearInterval(id);
      tickRef.current = null;
    };
  }, [phase, tc.baseMs, finishGame, userColor]);

  const startGame = async () => {
    const resolvedColor: Side =
      colorChoice === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : colorChoice;
    const board = new Chess();
    chessRef.current = board;
    setUserColor(resolvedColor);
    setFen(board.fen());
    setSanMoves([]);
    setLastMove(null);
    setStatusText('');
    setResultCode('*');
    setFinalPgn('');
    setWhiteMs(tc.baseMs);
    setBlackMs(tc.baseMs);
    setPhase('playing');

    const engine = engineRef.current;
    if (engine) {
      await engine.newGame?.();
      await engine.setOptions?.({
        skillLevel: eloToSkillLevel(elo),
        limitStrength: elo >= 1320,
        elo: Math.max(1320, elo),
      });
    }

    if (resolvedColor === 'b') {
      void requestBotMove('b');
    }
  };

  const handleUserMove = (from: string, to: string, promotion?: string): boolean => {
    if (phase !== 'playing' || botThinking) return false;
    const board = chessRef.current;
    if (board.turn() !== userColor) return false;
    try {
      const mv = board.move({ from, to, promotion });
      if (!mv) return false;
      playChessSound(soundForSan(mv.san, mv.captured), soundEnabled);
      if (tc.baseMs > 0 && tc.incrementMs > 0) {
        if (mv.color === 'w') setWhiteMs((v) => v + tc.incrementMs);
        else setBlackMs((v) => v + tc.incrementMs);
      }
      setFen(board.fen());
      setSanMoves((prev) => [...prev, mv.san]);
      setLastMove({ from: mv.from, to: mv.to });
      if (!checkTerminal(board, userColor)) {
        void requestBotMove(userColor);
      }
      return true;
    } catch {
      return false;
    }
  };

  const handleUndo = () => {
    if (phase !== 'playing' || botThinking || sanMoves.length < 2) return;
    const board = chessRef.current;
    board.undo();
    board.undo();
    setFen(board.fen());
    setSanMoves((prev) => prev.slice(0, -2));
    setLastMove(null);
  };

  const flipped = userColor === 'b';
  const topIsWhite = flipped;
  const topClock = topIsWhite ? whiteMs : blackMs;
  const botClock = topIsWhite ? blackMs : whiteMs;

  return (
    <main className="mx-auto grid w-full max-w-[1360px] flex-1 grid-cols-1 gap-5 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_420px]">
      {/* Left: Board & Clocks */}
      <section className="flex flex-col items-center justify-start gap-2.5">
        <div className="flex w-full max-w-[600px] items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-emerald-400" />
            <span className="text-sm font-bold text-slate-100">
              PawnLens Bot ({elo}) • {style}
            </span>
            {botThinking && <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />}
          </div>
          {tc.baseMs > 0 && (
            <span className="flex items-center gap-1 rounded-lg border border-slate-700 bg-[#12161f] px-2.5 py-1 font-mono text-sm font-bold text-slate-100">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              {formatClockMs(topClock)}
            </span>
          )}
        </div>

        <ChessBoardPane
          fen={fen}
          flipped={flipped}
          lastMove={lastMove}
          interactive={phase === 'playing' && !botThinking && chessRef.current.turn() === userColor}
          onMoveAttempt={handleUserMove}
        />

        <div className="flex w-full max-w-[600px] items-center justify-between px-1">
          <span className="text-sm font-bold text-slate-100">
            You ({userColor === 'w' ? 'White' : 'Black'})
          </span>
          {tc.baseMs > 0 && (
            <span className="flex items-center gap-1 rounded-lg border border-slate-700 bg-[#12161f] px-2.5 py-1 font-mono text-sm font-bold text-slate-100">
              <Clock className="h-3.5 w-3.5 text-emerald-400" />
              {formatClockMs(botClock)}
            </span>
          )}
        </div>

        {phase === 'playing' && (
          <div className="flex w-full max-w-[600px] items-center justify-between rounded-xl border border-slate-800 bg-[#12161f] px-3 py-2">
            <button
              type="button"
              disabled={sanMoves.length < 2 || botThinking}
              onClick={handleUndo}
              className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Takeback
            </button>
            <button
              type="button"
              onClick={() =>
                finishGame(
                  userColor === 'w' ? '0-1' : '1-0',
                  'You resigned.',
                  userColor,
                )
              }
              className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
            >
              <Flag className="h-3.5 w-3.5" />
              Resign
            </button>
          </div>
        )}
      </section>

      {/* Right: Setup / Live Move Log / Post-Game */}
      <aside className="flex flex-col gap-3">
        {phase === 'setup' && (
          <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4 space-y-4">
            <div className="flex items-center gap-2">
              <Bot className="h-5 w-5 text-emerald-400" />
              <h2 className="text-sm font-bold text-slate-100">Play vs Stockfish Bot</h2>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="font-semibold text-slate-300">Difficulty</span>
                <span className="font-mono font-bold text-emerald-300">{elo} Elo</span>
              </div>
              <input
                type="range"
                min={600}
                max={2600}
                step={50}
                value={elo}
                onChange={(e) => setElo(Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>

            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-300">Playing Style</div>
              <div className="space-y-1.5">
                {BOT_STYLES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStyle(s.id)}
                    className={`block w-full rounded-lg border px-3 py-2 text-left transition ${
                      style === s.id
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
                        : 'border-slate-800 bg-[#0c0f15] text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="text-xs font-bold">{s.label}</div>
                    <div className="text-[10px] text-slate-400">{s.description}</div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-300">Time Control</div>
              <div className="grid grid-cols-3 gap-1.5">
                {TIME_CONTROLS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTimeControlId(opt.id)}
                    className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                      timeControlId === opt.id
                        ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/50'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-300">Play As</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'w', label: 'White' },
                    { id: 'random', label: 'Random' },
                    { id: 'b', label: 'Black' },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setColorChoice(c.id)}
                    className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                      colorChoice === c.id
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void startGame()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-500"
            >
              <Play className="h-4 w-4" />
              Start Game
            </button>
          </div>
        )}

        {phase !== 'setup' && (
          <div className="space-y-3">
            {phase === 'ended' && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-3">
                <div>
                  <div className="text-xs font-mono text-emerald-300">Result: {resultCode}</div>
                  <h3 className="text-base font-bold text-slate-100">{statusText}</h3>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onAnalyzeFinishedGame(finalPgn, userColor)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Analyze Game
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhase('setup')}
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    New Game
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-slate-800 bg-[#12161f] p-3">
              <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                Moves ({sanMoves.length})
              </div>
              <div className="flex max-h-72 flex-wrap gap-1.5 overflow-y-auto font-mono text-xs">
                {sanMoves.length === 0 ? (
                  <span className="text-slate-500">Make your opening move on the board!</span>
                ) : (
                  sanMoves.map((san, idx) => (
                    <span key={idx} className="rounded bg-[#0c0f15] px-1.5 py-0.5 text-slate-200">
                      {idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ` : ''}
                      {san}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </aside>
    </main>
  );
}
