import { useCallback, useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Crown,
  Puzzle,
  RefreshCw,
  Target,
  XCircle,
} from 'lucide-react';
import type { CachedGameAnalysis, PuzzleItem } from '../../types/chess';
import { PuzzleMode } from '../../components/PuzzleMode';
import { ChessBoardPane } from '../../components/ChessBoardPane';
import { playChessSound, soundForSan } from '../../services/audio';
import {
  STORES,
  dbGetAll,
  dbPut,
  type TrainingItemRecord,
} from '../../persistence/db';
import {
  applySm2Review,
  createTrainingItemFromMistake,
  selectDailyPuzzles,
  type SrsGrade,
} from '../../training/srs';
import {
  ENDGAME_DRILLS,
  OPENING_DRILLS,
  buildOpeningDrillFen,
} from '../../training/drills';

interface TrainingHubProps {
  soundEnabled: boolean;
  currentAnalysis: CachedGameAnalysis | null;
}

type TrainingSubTab = 'puzzles' | 'srs' | 'openings' | 'endgames' | 'daily';

export function TrainingHub({ soundEnabled, currentAnalysis }: TrainingHubProps) {
  const [tab, setTab] = useState<TrainingSubTab>('puzzles');
  const [srsItems, setSrsItems] = useState<TrainingItemRecord[]>([]);
  const [srsIdx, setSrsIdx] = useState(0);
  const [srsFeedback, setSrsFeedback] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [srsSolvedFen, setSrsSolvedFen] = useState<string | null>(null);

  // Opening trainer state
  const [selectedOpeningId, setSelectedOpeningId] = useState(OPENING_DRILLS[0].id);
  const [openingPly, setOpeningPly] = useState(0);
  const [openingMsg, setOpeningMsg] = useState('');

  // Endgame trainer state
  const [selectedEndgameId, setSelectedEndgameId] = useState(ENDGAME_DRILLS[0].id);
  const [endgameMsg, setEndgameMsg] = useState('');
  const [endgameSolved, setEndgameSolved] = useState(false);
  const [endgameHint, setEndgameHint] = useState(false);

  // Daily challenge state
  const [dailyPuzzles, setDailyPuzzles] = useState<PuzzleItem[]>([]);
  const [dailyIdx, setDailyIdx] = useState(0);
  const [dailySolvedIds, setDailySolvedIds] = useState<Set<string>>(() => new Set());
  const [dailyMsg, setDailyMsg] = useState('');
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const loadSrs = useCallback(async () => {
    const rows = await dbGetAll<TrainingItemRecord>(STORES.trainingItems);
    rows.sort((a, b) => a.dueAt - b.dueAt);
    setSrsItems(rows);
  }, []);

  useEffect(() => {
    void loadSrs();
  }, [loadSrs]);

  useEffect(() => {
    fetch('/puzzles/puzzles_sample.json')
      .then((r) => r.json() as Promise<PuzzleItem[]>)
      .then((all) => setDailyPuzzles(selectDailyPuzzles(all, todayStr, 3)))
      .catch(() => {});
  }, [todayStr]);

  const enrollCurrentGameMistakes = async () => {
    if (!currentAnalysis) return;
    let added = 0;
    for (const a of currentAnalysis.analyses) {
      if (!['inaccuracy', 'mistake', 'miss', 'blunder'].includes(a.classification)) continue;
      const item = createTrainingItemFromMistake(currentAnalysis.gameId, a);
      if (item) {
        await dbPut(STORES.trainingItems, item as unknown as Record<string, unknown>, 'id');
        added++;
      }
    }
    if (added > 0) await loadSrs();
  };

  const dueSrs = useMemo(() => {
    const now = Date.now();
    return srsItems.filter((i) => i.dueAt <= now);
  }, [srsItems]);
  const activeSrs = dueSrs[srsIdx] ?? srsItems[srsIdx] ?? null;

  const handleSrsMove = (from: string, to: string, promotion?: string): boolean => {
    if (!activeSrs) return false;
    const b = new Chess(activeSrs.fen);
    try {
      const mv = b.move({ from, to, promotion });
      if (!mv) return false;
      const uci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
      if (uci === activeSrs.bestMove.toLowerCase()) {
        playChessSound('correct', soundEnabled);
        setSrsFeedback('correct');
        setSrsSolvedFen(b.fen());
        return true;
      }
      playChessSound('wrong', soundEnabled);
      setSrsFeedback('wrong');
      return false;
    } catch {
      return false;
    }
  };

  const gradeActiveSrs = async (grade: SrsGrade) => {
    if (!activeSrs) return;
    const updated = applySm2Review(activeSrs, grade);
    await dbPut(STORES.trainingItems, updated as unknown as Record<string, unknown>, 'id');
    setSrsFeedback('idle');
    setSrsSolvedFen(null);
    setSrsIdx(0);
    await loadSrs();
  };

  // Opening drill handlers
  const activeOpening =
    OPENING_DRILLS.find((d) => d.id === selectedOpeningId) ?? OPENING_DRILLS[0];
  const openingFen = buildOpeningDrillFen(activeOpening, openingPly);
  const expectedOpeningSan = activeOpening.moves[openingPly] ?? null;

  // Auto-play opponent's book replies in Opening Trainer
  useEffect(() => {
    if (tab !== 'openings' || !expectedOpeningSan) return;
    const board = new Chess(openingFen);
    if (board.turn() !== activeOpening.side) {
      const timer = window.setTimeout(() => {
        setOpeningPly((p) => Math.min(activeOpening.moves.length, p + 1));
      }, 320);
      return () => window.clearTimeout(timer);
    }
  }, [tab, openingFen, expectedOpeningSan, activeOpening]);

  const handleOpeningMove = (from: string, to: string, promotion?: string): boolean => {
    if (!expectedOpeningSan) return false;
    const board = new Chess(openingFen);
    try {
      const mv = board.move({ from, to, promotion });
      if (!mv) return false;
      if (mv.san === expectedOpeningSan) {
        playChessSound(soundForSan(mv.san, mv.captured), soundEnabled);
        const nextPly = openingPly + 1;
        setOpeningPly(nextPly);
        setOpeningMsg(
          nextPly >= activeOpening.moves.length
            ? `Line completed! ${activeOpening.eco}: ${activeOpening.name}`
            : `Great! ${mv.san} follows theory.`,
        );
        return true;
      }
      playChessSound('wrong', soundEnabled);
      setOpeningMsg(`Expected theory move: ${expectedOpeningSan} (you played ${mv.san}).`);
      return false;
    } catch {
      return false;
    }
  };

  // Endgame drill handlers
  const activeEndgame =
    ENDGAME_DRILLS.find((e) => e.id === selectedEndgameId) ?? ENDGAME_DRILLS[0];
  const handleEndgameMove = (from: string, to: string, promotion?: string): boolean => {
    if (endgameSolved) return false;
    const board = new Chess(activeEndgame.fen);
    try {
      const mv = board.move({ from, to, promotion });
      if (!mv) return false;
      const uci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
      if (uci === activeEndgame.bestMoveUci) {
        playChessSound('correct', soundEnabled);
        setEndgameSolved(true);
        setEndgameMsg(`Solved! ${mv.san} is the key endgame technique.`);
        return true;
      }
      playChessSound('wrong', soundEnabled);
      setEndgameMsg(`${mv.san} isn't the strongest endgame move here. Try again or use Hint!`);
      return false;
    } catch {
      return false;
    }
  };

  // Daily challenge handlers
  const activeDaily = dailyPuzzles[dailyIdx] ?? null;
  const handleDailyMove = (from: string, to: string, promotion?: string): boolean => {
    if (!activeDaily) return false;
    const board = new Chess(activeDaily.fen);
    try {
      const mv = board.move({ from, to, promotion });
      if (!mv) return false;
      const uci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
      if (uci === activeDaily.bestMove.toLowerCase()) {
        playChessSound('correct', soundEnabled);
        setDailySolvedIds((prev) => new Set(prev).add(activeDaily.id));
        setDailyMsg(`Daily puzzle solved with ${mv.san}!`);
        return true;
      }
      playChessSound('wrong', soundEnabled);
      setDailyMsg(`${mv.san} isn't correct — keep looking!`);
      return false;
    } catch {
      return false;
    }
  };

  return (
    <div className="flex flex-1 flex-col">
      {/* Sub-navigation bar */}
      <div className="border-b border-slate-800/80 bg-[#10141c] px-4 py-2">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-1.5" role="tablist">
          {(
            [
              { id: 'puzzles', label: 'Tactical Puzzles', icon: Puzzle },
              { id: 'srs', label: `Spaced Repetition (${dueSrs.length})`, icon: RefreshCw },
              { id: 'openings', label: 'Opening Trainer', icon: BookOpen },
              { id: 'endgames', label: 'Endgame Trainer', icon: Crown },
              { id: 'daily', label: 'Daily Challenge', icon: Calendar },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === id
                  ? 'bg-emerald-600/90 text-white'
                  : 'bg-slate-800/60 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'puzzles' && <PuzzleMode soundEnabled={soundEnabled} />}

      {tab === 'srs' && (
        <main className="mx-auto grid w-full max-w-[1360px] flex-1 grid-cols-1 gap-5 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_420px]">
          <section className="flex flex-col items-center gap-2.5">
            {activeSrs ? (
              <ChessBoardPane
                fen={srsSolvedFen ?? activeSrs.fen}
                flipped={activeSrs.turn === 'b'}
                interactive={srsFeedback !== 'correct'}
                onMoveAttempt={handleSrsMove}
              />
            ) : (
              <div className="flex h-80 w-full max-w-[600px] items-center justify-center rounded-xl border border-slate-800 bg-[#12161f] p-6 text-center text-sm text-slate-400">
                No spaced-repetition items enrolled yet. Analyze a game and click &ldquo;Enroll Game Mistakes&rdquo;.
              </div>
            )}
          </section>
          <aside className="space-y-3">
            <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-100">SM-2 Mistake Queue</h3>
                <span className="font-mono text-xs text-emerald-300">{dueSrs.length} due</span>
              </div>
              <button
                type="button"
                disabled={!currentAnalysis}
                onClick={() => void enrollCurrentGameMistakes()}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
              >
                <Target className="h-3.5 w-3.5" />
                Enroll Current Game Mistakes
              </button>
              {activeSrs && (
                <div className="space-y-2 border-t border-slate-800 pt-3">
                  <div className="text-xs font-semibold text-slate-200">{activeSrs.label}</div>
                  <div className="flex flex-wrap gap-1">
                    {activeSrs.themes.map((th) => (
                      <span
                        key={th}
                        className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300"
                      >
                        {th}
                      </span>
                    ))}
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">
                    Reps: {activeSrs.repetitions} • Ease: {activeSrs.easeFactor} • Interval:{' '}
                    {activeSrs.intervalDays}d
                  </div>

                  {srsFeedback === 'correct' && (
                    <div className="flex items-center gap-1.5 rounded-lg bg-emerald-500/15 p-2 text-xs text-emerald-200">
                      <CheckCircle2 className="h-4 w-4" /> Correct! Rate your recall:
                    </div>
                  )}
                  {srsFeedback === 'wrong' && (
                    <div className="flex items-center gap-1.5 rounded-lg bg-rose-500/15 p-2 text-xs text-rose-200">
                      <XCircle className="h-4 w-4" /> Not quite — try again or grade Again.
                    </div>
                  )}

                  <div className="grid grid-cols-4 gap-1.5 pt-1">
                    {(['again', 'hard', 'good', 'easy'] as SrsGrade[]).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => void gradeActiveSrs(g)}
                        className={`rounded-lg py-1.5 text-[11px] font-bold capitalize transition ${
                          g === 'again'
                            ? 'bg-rose-600/80 text-white hover:bg-rose-500'
                            : g === 'hard'
                              ? 'bg-amber-600/80 text-white hover:bg-amber-500'
                              : g === 'good'
                                ? 'bg-emerald-600/80 text-white hover:bg-emerald-500'
                                : 'bg-sky-600/80 text-white hover:bg-sky-500'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </main>
      )}

      {tab === 'openings' && (
        <main className="mx-auto grid w-full max-w-[1360px] flex-1 grid-cols-1 gap-5 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_420px]">
          <section className="flex flex-col items-center gap-2.5">
            <ChessBoardPane
              fen={openingFen}
              flipped={activeOpening.side === 'b'}
              interactive={Boolean(expectedOpeningSan)}
              onMoveAttempt={handleOpeningMove}
            />
          </section>
          <aside className="space-y-3">
            <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-100">Opening Repertoire Drills</h3>
              <div className="space-y-1.5">
                {OPENING_DRILLS.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedOpeningId(d.id);
                      setOpeningPly(0);
                      setOpeningMsg('');
                    }}
                    className={`block w-full rounded-lg border px-3 py-2 text-left transition ${
                      selectedOpeningId === d.id
                        ? 'border-emerald-500/50 bg-emerald-500/15'
                        : 'border-slate-800 bg-[#0c0f15] hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-bold text-slate-100">
                      <span>
                        {d.eco}: {d.name}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {d.side === 'w' ? 'White' : 'Black'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">{d.description}</div>
                  </button>
                ))}
              </div>
              <div className="rounded-lg bg-[#0c0f15] p-2.5 text-xs text-slate-300">
                <div>
                  Progress: {openingPly} / {activeOpening.moves.length} plies
                </div>
                {openingMsg && <div className="mt-1 font-medium text-emerald-300">{openingMsg}</div>}
                <button
                  type="button"
                  onClick={() => {
                    setOpeningPly(0);
                    setOpeningMsg('');
                  }}
                  className="mt-2 rounded bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                >
                  Restart Line
                </button>
              </div>
            </div>
          </aside>
        </main>
      )}

      {tab === 'endgames' && (
        <main className="mx-auto grid w-full max-w-[1360px] flex-1 grid-cols-1 gap-5 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_420px]">
          <section className="flex flex-col items-center gap-2.5">
            <ChessBoardPane
              fen={activeEndgame.fen}
              flipped={activeEndgame.turn === 'b'}
              interactive={!endgameSolved}
              hintSquare={endgameHint ? activeEndgame.bestMoveUci.slice(0, 2) : null}
              arrows={
                endgameSolved
                  ? [
                      {
                        from: activeEndgame.bestMoveUci.slice(0, 2),
                        to: activeEndgame.bestMoveUci.slice(2, 4),
                        color: '#22c55e',
                      },
                    ]
                  : []
              }
              onMoveAttempt={handleEndgameMove}
            />
          </section>
          <aside className="space-y-3">
            <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-100">Endgame Drills</h3>
              <div className="space-y-1.5">
                {ENDGAME_DRILLS.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => {
                      setSelectedEndgameId(e.id);
                      setEndgameSolved(false);
                      setEndgameHint(false);
                      setEndgameMsg('');
                    }}
                    className={`block w-full rounded-lg border px-3 py-2 text-left transition ${
                      selectedEndgameId === e.id
                        ? 'border-amber-500/50 bg-amber-500/15'
                        : 'border-slate-800 bg-[#0c0f15] hover:border-slate-600'
                    }`}
                  >
                    <div className="flex justify-between text-xs font-bold text-slate-100">
                      <span>{e.title}</span>
                      <span className="capitalize text-[10px] text-amber-300">{e.difficulty}</span>
                    </div>
                  </button>
                ))}
              </div>
              <div className="rounded-lg bg-[#0c0f15] p-3 text-xs text-slate-300 space-y-2">
                <p>{activeEndgame.goal}</p>
                {endgameHint && <p className="text-sky-300">Hint: {activeEndgame.hint}</p>}
                {endgameMsg && (
                  <p className={endgameSolved ? 'text-emerald-300 font-semibold' : 'text-rose-300'}>
                    {endgameMsg}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEndgameHint(true)}
                    className="rounded bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                  >
                    Show Hint
                  </button>
                </div>
              </div>
            </div>
          </aside>
        </main>
      )}

      {tab === 'daily' && (
        <main className="mx-auto grid w-full max-w-[1360px] flex-1 grid-cols-1 gap-5 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_420px]">
          <section className="flex flex-col items-center gap-2.5">
            {activeDaily && (
              <ChessBoardPane
                fen={activeDaily.fen}
                flipped={activeDaily.turn === 'b'}
                interactive={!dailySolvedIds.has(activeDaily.id)}
                arrows={
                  dailySolvedIds.has(activeDaily.id)
                    ? [
                        {
                          from: activeDaily.bestMove.slice(0, 2),
                          to: activeDaily.bestMove.slice(2, 4),
                          color: '#22c55e',
                        },
                      ]
                    : []
                }
                onMoveAttempt={handleDailyMove}
              />
            )}
          </section>
          <aside className="space-y-3">
            <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-100">Daily Challenge</h3>
                <span className="font-mono text-xs text-amber-300">{todayStr}</span>
              </div>
              <div className="flex gap-1.5">
                {dailyPuzzles.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setDailyIdx(idx);
                      setDailyMsg('');
                    }}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-bold transition ${
                      dailySolvedIds.has(p.id)
                        ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-500/40'
                        : dailyIdx === idx
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    #{idx + 1} ({p.rating})
                  </button>
                ))}
              </div>
              {dailyMsg && <p className="text-xs text-emerald-300 font-semibold">{dailyMsg}</p>}
              <p className="text-xs text-slate-400">
                Complete all 3 deterministic puzzles for today ({dailySolvedIds.size} /{' '}
                {dailyPuzzles.length} solved).
              </p>
            </div>
          </aside>
        </main>
      )}
    </div>
  );
}
