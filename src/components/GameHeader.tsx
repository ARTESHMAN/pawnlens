import {
  Cpu,
  Pause,
  Play,
  Puzzle,
  RotateCcw,
  ShieldCheck,
  Sliders,
  UserCircle2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppMode } from '../types/chess';

interface GameHeaderProps {
  mode: AppMode;
  opening?: { eco: string; name: string };
  depth: number;
  isAnalyzing: boolean;
  progress: { completed: number; total: number; currentDepth: number };
  hasFullAnalysis: boolean;
  hasPartialAnalysis: boolean;
  soundEnabled: boolean;
  chesscomUsername?: string;
  onChangeMode: (mode: AppMode) => void;
  onChangeDepth: (depth: number) => void;
  onStartAnalyze: () => void;
  onCancelAnalyze: () => void;
  onToggleSound: () => void;
  onOpenMyGames: () => void;
}

export function GameHeader({
  mode,
  opening,
  depth,
  isAnalyzing,
  progress,
  hasFullAnalysis,
  hasPartialAnalysis,
  soundEnabled,
  chesscomUsername,
  onChangeMode,
  onChangeDepth,
  onStartAnalyze,
  onCancelAnalyze,
  onToggleSound,
  onOpenMyGames,
}: GameHeaderProps) {
  const pct = progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0;

  return (
    <header className="border-b border-slate-800/90 bg-[#12161f]/90 backdrop-blur">
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        {/* Brand + Opening */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-lg font-black text-white shadow-lg shadow-emerald-950/60">
            ♞
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-extrabold tracking-tight text-white">PawnLens</h1>
              <span
                className="hidden sm:inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300"
                title="Offline post-game study tool only — not for live online games"
              >
                <ShieldCheck className="h-3 w-3" />
                Post-Game Study
              </span>
            </div>
            <p className="truncate text-[11px] text-slate-400">
              {opening ? `${opening.eco}: ${opening.name}` : 'Local Stockfish 19 WASM Game Review'}
            </p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-[#0b0e14] p-1">
          {(
            [
              { id: 'review', label: 'Review', icon: Cpu },
              { id: 'free', label: 'Free Analysis', icon: Sliders },
              { id: 'retry', label: 'Retry Mistakes', icon: RotateCcw },
              { id: 'puzzles', label: 'Puzzles', icon: Puzzle },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeMode(id)}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                mode === id
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Depth Slider + My Games + Analyze Button + Sound */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenMyGames}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0b0e14] px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-emerald-500/50 hover:text-white"
            title="Fetch your Chess.com games by username"
          >
            <UserCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            <span className="max-w-[96px] truncate">
              {chesscomUsername ? chesscomUsername : 'My Games'}
            </span>
          </button>

          <div className="hidden md:flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0b0e14] px-2.5 py-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Depth
            </span>
            <input
              type="range"
              min={10}
              max={20}
              value={depth}
              onChange={(e) => onChangeDepth(Number(e.target.value))}
              className="h-1.5 w-20 accent-emerald-500"
              aria-label="Engine depth"
            />
            <span className="w-5 text-right font-mono text-xs font-bold text-emerald-300">
              {depth}
            </span>
          </div>

          {isAnalyzing ? (
            <button
              type="button"
              onClick={onCancelAnalyze}
              className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
            >
              <Pause className="h-3.5 w-3.5" />
              Cancel ({pct}%)
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartAnalyze}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
            >
              <Play className="h-3.5 w-3.5" />
              {hasPartialAnalysis && !hasFullAnalysis
                ? 'Resume'
                : hasFullAnalysis
                  ? 'Re-analyze'
                  : 'Analyze Game'}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleSound}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-[#0b0e14] text-slate-300 transition hover:border-slate-600 hover:text-white"
            title={soundEnabled ? 'Mute sounds' : 'Enable sounds'}
            aria-label={soundEnabled ? 'Mute sounds' : 'Enable sounds'}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Analysis progress bar */}
      {isAnalyzing && (
        <div className="relative h-1.5 w-full overflow-hidden bg-slate-900">
          <div
            className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-sky-400 transition-all duration-200"
            style={{ width: `${Math.max(4, pct)}%` }}
          />
          <div className="sr-only">
            Analyzed {progress.completed} of {progress.total} positions (depth {progress.currentDepth})
          </div>
        </div>
      )}
    </header>
  );
}
