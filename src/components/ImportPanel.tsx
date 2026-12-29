import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  FileUp,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import type { ChessComGameItem } from '../types/chess';
import {
  ChessComImportError,
  fetchLatestNonEmptyGames,
  fetchMonthlyGames,
  fetchPlayerArchives,
  formatTimeControl,
  normalizeChessComUsername,
  type MonthlyArchiveOption,
} from '../services/chesscom';
import { SAMPLE_GAMES } from '../analysis/samples';
import { parsePgnToGame, splitMultiPgn } from '../analysis/pgn';

interface ImportPanelProps {
  savedUsername: string;
  onUsernameChange: (username: string) => void;
  cachedGameIds: Set<string>;
  onLoadPgn: (pgn: string, autoAnalyze?: boolean, playerColor?: 'w' | 'b') => void;
  onLoadFen: (fen: string) => void;
}

type TimeClassFilter = 'all' | 'rapid' | 'blitz' | 'bullet' | 'daily';

function getOutcomeForUser(
  game: ChessComGameItem,
  username: string,
): { outcome: 'win' | 'loss' | 'draw' | 'other'; userColor: 'w' | 'b' } {
  const lower = username.trim().toLowerCase();
  const isWhite = game.white.username.toLowerCase() === lower;
  const userColor: 'w' | 'b' = isWhite ? 'w' : 'b';
  const myResult = isWhite ? game.white.result : game.black.result;
  const oppResult = isWhite ? game.black.result : game.white.result;

  if (myResult === 'win') return { outcome: 'win', userColor };
  if (oppResult === 'win') return { outcome: 'loss', userColor };
  if (
    ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'].includes(
      myResult,
    )
  ) {
    return { outcome: 'draw', userColor };
  }
  return { outcome: 'other', userColor };
}

export function ImportPanel({
  savedUsername,
  onUsernameChange,
  cachedGameIds,
  onLoadPgn,
  onLoadFen,
}: ImportPanelProps) {
  const [username, setUsername] = useState(savedUsername);
  const [archives, setArchives] = useState<MonthlyArchiveOption[]>([]);
  const [selectedArchivePath, setSelectedArchivePath] = useState('');
  const [games, setGames] = useState<ChessComGameItem[]>([]);
  const [timeFilter, setTimeFilter] = useState<TimeClassFilter>('all');
  const [loadingArchives, setLoadingArchives] = useState(false);
  const [loadingGames, setLoadingGames] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [activeUsername, setActiveUsername] = useState(savedUsername);

  const [pgnText, setPgnText] = useState('');
  const [multiPgnChoices, setMultiPgnChoices] = useState<string[]>([]);
  const [pgnError, setPgnError] = useState<string | null>(null);

  const [fenText, setFenText] = useState('');
  const [fenError, setFenError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const didAutoFetchRef = useRef(false);

  const loadUserArchives = useCallback(
    async (targetUser: string, forceRefresh = false) => {
      const clean = normalizeChessComUsername(targetUser);
      if (!clean) {
        setApiError('Please enter a valid Chess.com username.');
        return;
      }
      setUsername(clean);
      setApiError(null);
      setArchives([]);
      setGames([]);
      setLoadingArchives(true);
      try {
        const list = await fetchPlayerArchives(clean, forceRefresh);
        if (list.length === 0) {
          setApiError(`No public game archives found for "${clean}" on Chess.com.`);
          return;
        }
        setActiveUsername(clean);
        onUsernameChange(clean);
        setArchives(list);
        setLoadingGames(true);
        try {
          const latest = await fetchLatestNonEmptyGames(list, forceRefresh, 4);
          if (latest) {
            setSelectedArchivePath(latest.archive.path);
            setGames(latest.games);
            if (latest.games.length === 0) {
              setApiError(`No standard chess games with PGN found in the most recent months for "${clean}".`);
            }
          }
        } finally {
          setLoadingGames(false);
        }
      } catch (err) {
        setApiError(
          err instanceof ChessComImportError ? err.message : 'Failed to load Chess.com games.',
        );
      } finally {
        setLoadingArchives(false);
      }
    },
    [onUsernameChange],
  );

  // If the user previously saved a Chess.com ID, auto-load their latest games once on open
  useEffect(() => {
    if (didAutoFetchRef.current) return;
    didAutoFetchRef.current = true;
    if (savedUsername.trim()) {
      void loadUserArchives(savedUsername);
    }
  }, [savedUsername, loadUserArchives]);

  const handleFetchArchives = async (e: React.FormEvent) => {
    e.preventDefault();
    await loadUserArchives(username, true);
  };

  const handleSelectArchive = async (path: string) => {
    setSelectedArchivePath(path);
    const chosen = archives.find((a) => a.path === path);
    if (!chosen) return;
    setApiError(null);
    setLoadingGames(true);
    try {
      const g = await fetchMonthlyGames(chosen);
      setGames(g);
    } catch (err) {
      setApiError(
        err instanceof ChessComImportError ? err.message : 'Failed to load archive games.',
      );
    } finally {
      setLoadingGames(false);
    }
  };

  const filteredGames = useMemo(() => {
    if (timeFilter === 'all') return games;
    return games.filter((g) => (g.time_class || '').toLowerCase() === timeFilter);
  }, [games, timeFilter]);

  const cachedUrlSet = useMemo(() => {
    const set = new Set<string>();
    if (cachedGameIds.size === 0) return set;
    for (const g of filteredGames.slice(0, 60)) {
      if (!g.pgn) continue;
      try {
        if (cachedGameIds.has(parsePgnToGame(g.pgn).id)) {
          set.add(g.url);
        }
      } catch {
        // ignore unparseable game
      }
    }
    return set;
  }, [filteredGames, cachedGameIds]);

  const handleGameClick = (g: ChessComGameItem) => {
    if (!g.pgn) return;
    try {
      const { userColor } = getOutcomeForUser(g, activeUsername || username);
      onLoadPgn(g.pgn, true, userColor);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to load game PGN.');
    }
  };

  const handlePgnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPgnError(null);
    setMultiPgnChoices([]);
    try {
      const parts = splitMultiPgn(pgnText);
      if (parts.length === 0) {
        setPgnError('Please paste a valid PGN.');
        return;
      }
      if (parts.length > 1) {
        setMultiPgnChoices(parts);
      } else {
        onLoadPgn(parts[0], true);
      }
    } catch (err) {
      setPgnError(err instanceof Error ? err.message : 'Invalid PGN.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPgnError(null);
    const text = await file.text();
    setPgnText(text);
    const parts = splitMultiPgn(text);
    if (parts.length > 1) {
      setMultiPgnChoices(parts);
    } else if (parts.length === 1) {
      try {
        onLoadPgn(parts[0], true);
      } catch (err) {
        setPgnError(err instanceof Error ? err.message : 'Could not parse uploaded PGN.');
      }
    }
    e.target.value = '';
  };

  const handleFenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFenError(null);
    try {
      onLoadFen(fenText);
    } catch (err) {
      setFenError(err instanceof Error ? err.message : 'Invalid FEN string.');
    }
  };

  return (
    <div className="space-y-3">
      {/* Chess.com Public API Importer */}
      <section className="rounded-xl border border-emerald-500/30 bg-[#12161f] p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-emerald-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-100">
              My Chess.com Games
            </h3>
          </div>
          {activeUsername && (
            <span className="font-mono text-[10px] text-emerald-300">Saved</span>
          )}
        </div>
        <p className="mb-2 text-[11px] text-slate-400">
          Enter your Chess.com username to list your past games. Click any game to open and analyze it.
        </p>

        <form onSubmit={handleFetchArchives} className="flex gap-2">
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Your Chess.com username"
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0c0f15] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loadingArchives || !username.trim()}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
          >
            {loadingArchives ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
            Load Games
          </button>
        </form>

        {apiError && (
          <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{apiError}</span>
          </div>
        )}

        {archives.length > 0 && (
          <div className="mt-2.5 space-y-2">
            <div className="flex items-center gap-2">
              <select
                value={selectedArchivePath}
                onChange={(e) => handleSelectArchive(e.target.value)}
                className="flex-1 rounded-lg border border-slate-700 bg-[#0c0f15] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                {archives.slice(0, 36).map((a) => (
                  <option key={a.path} value={a.path}>
                    {a.label}
                  </option>
                ))}
              </select>
              <span className="shrink-0 font-mono text-[10px] text-slate-400">
                {filteredGames.length} games
              </span>
              <button
                type="button"
                disabled={loadingGames || loadingArchives}
                onClick={() => void loadUserArchives(activeUsername || username, true)}
                className="rounded-lg border border-slate-700 bg-[#0c0f15] p-1.5 text-slate-300 transition hover:border-emerald-500/50 hover:text-white disabled:opacity-40"
                title="Refresh games from Chess.com"
                aria-label="Refresh games"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingGames ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {/* Time class filter pills */}
            <div className="flex flex-wrap gap-1">
              {(['all', 'rapid', 'blitz', 'bullet', 'daily'] as const).map((tc) => (
                <button
                  key={tc}
                  type="button"
                  onClick={() => setTimeFilter(tc)}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold capitalize transition ${
                    timeFilter === tc
                      ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40'
                      : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tc}
                </button>
              ))}
            </div>

            {loadingGames ? (
              <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading monthly games...
              </div>
            ) : (
              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {filteredGames.length === 0 ? (
                  <div className="py-4 text-center text-xs text-slate-500">
                    No {timeFilter === 'all' ? '' : `${timeFilter} `}games found in this month.
                  </div>
                ) : (
                  filteredGames.slice(0, 60).map((g) => {
                    const { outcome, userColor } = getOutcomeForUser(g, activeUsername || username);
                    const opp = userColor === 'w' ? g.black : g.white;
                    const me = userColor === 'w' ? g.white : g.black;
                    const dateStr = g.end_time
                      ? new Date(g.end_time * 1000).toLocaleDateString()
                      : '';
                    const isCached = cachedUrlSet.has(g.url);

                    const badgeStyle =
                      outcome === 'win'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : outcome === 'loss'
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : 'bg-slate-700/70 text-slate-300 border-slate-600/50';
                    const badgeLabel =
                      outcome === 'win' ? 'W' : outcome === 'loss' ? 'L' : outcome === 'draw' ? 'D' : '•';

                    return (
                      <button
                        key={g.url}
                        type="button"
                        onClick={() => handleGameClick(g)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0c0f15] px-2.5 py-2 text-left transition hover:border-emerald-500/50 hover:bg-slate-800/70"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-[11px] font-bold ${badgeStyle}`}
                          >
                            {badgeLabel}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 truncate text-[11px] font-semibold text-slate-100">
                              <span
                                className={`inline-block h-2.5 w-2.5 shrink-0 rounded-sm ${
                                  userColor === 'w'
                                    ? 'bg-slate-100'
                                    : 'border border-slate-500 bg-slate-800'
                                }`}
                                title={`You played ${userColor === 'w' ? 'White' : 'Black'}`}
                              />
                              <span className="truncate">vs {opp.username}</span>
                              <span className="font-mono text-[10px] text-slate-400">
                                ({opp.rating})
                              </span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-500">
                              <span className="capitalize">{g.time_class || 'chess'}</span>
                              <span>{formatTimeControl(g.time_control)}</span>
                              <span>• {me.rating}</span>
                              <span>• {dateStr}</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-0.5">
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            Analyze
                          </span>
                          {isCached && (
                            <span className="flex items-center gap-0.5 text-[9px] text-sky-300">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              Cached
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Paste PGN / Upload .pgn */}
      <section className="rounded-xl border border-slate-800 bg-[#12161f] p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-sky-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Paste or Upload PGN
            </h3>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-700"
          >
            <FileUp className="h-3 w-3" />
            Upload .pgn
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pgn,text/plain"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
        <form onSubmit={handlePgnSubmit} className="space-y-2">
          <textarea
            value={pgnText}
            onChange={(e) => setPgnText(e.target.value)}
            rows={3}
            placeholder={`[Event "Live Chess"]\n1. e4 e5 2. Nf3 Nc6 3. Bc4 ...`}
            className="w-full resize-none rounded-lg border border-slate-700 bg-[#0c0f15] p-2 font-mono text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
          {pgnError && <div className="text-[11px] text-rose-300">{pgnError}</div>}
          <button
            type="submit"
            disabled={!pgnText.trim()}
            className="w-full rounded-lg bg-sky-600 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50"
          >
            Load & Analyze PGN
          </button>
        </form>

        {multiPgnChoices.length > 1 && (
          <div className="mt-2 space-y-1">
            <div className="text-[10px] font-semibold text-slate-400">
              Found {multiPgnChoices.length} games — pick one:
            </div>
            <div className="max-h-32 space-y-1 overflow-y-auto">
              {multiPgnChoices.map((gPgn, idx) => {
                const w = gPgn.match(/\[White\s+"([^"]+)"\]/)?.[1] || 'White';
                const b = gPgn.match(/\[Black\s+"([^"]+)"\]/)?.[1] || 'Black';
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      onLoadPgn(gPgn, true);
                      setMultiPgnChoices([]);
                    }}
                    className="block w-full truncate rounded-md bg-slate-800 px-2 py-1 text-left text-[11px] text-slate-200 hover:bg-slate-700"
                  >
                    #{idx + 1}: {w} vs {b}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* FEN Free Analysis */}
      <section className="rounded-xl border border-slate-800 bg-[#12161f] p-3">
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-200">
          Analyze FEN Position
        </h3>
        <form onSubmit={handleFenSubmit} className="flex gap-2">
          <input
            type="text"
            value={fenText}
            onChange={(e) => setFenText(e.target.value)}
            placeholder="rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0c0f15] px-2.5 py-1.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!fenText.trim()}
            className="shrink-0 rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-600 disabled:opacity-50"
          >
            Load
          </button>
        </form>
        {fenError && <div className="mt-1.5 text-[11px] text-rose-300">{fenError}</div>}
      </section>

      {/* Sample Games */}
      <section className="rounded-xl border border-slate-800 bg-[#12161f] p-3">
        <div className="mb-2 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            Sample Games
          </h3>
        </div>
        <div className="space-y-1.5">
          {SAMPLE_GAMES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => onLoadPgn(sample.pgn, true)}
              className="block w-full rounded-lg border border-slate-800 bg-[#0c0f15] px-3 py-2 text-left transition hover:border-amber-500/40 hover:bg-slate-800/70"
            >
              <div className="text-xs font-semibold text-slate-100">{sample.title}</div>
              <div className="mt-0.5 text-[10px] text-slate-400">{sample.subtitle}</div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
