import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  HelpCircle,
  RotateCcw,
  Target,
  XCircle,
} from 'lucide-react';
import type { PlyAnalysis, Side } from '../types/chess';
import { CLASSIFICATION_META } from '../types/chess';

export type RetrySideFilter = 'both' | Side;

interface RetryModeProps {
  items: PlyAnalysis[];
  currentIndex: number;
  sideFilter: RetrySideFilter;
  solvedPlies: Set<number>;
  feedback: { kind: 'idle' | 'correct' | 'wrong' | 'revealed'; message: string };
  showHint: boolean;
  onChangeSideFilter: (filter: RetrySideFilter) => void;
  onPrev: () => void;
  onNext: () => void;
  onHint: () => void;
  onReveal: () => void;
  onReset: () => void;
}

export function RetryMode({
  items,
  currentIndex,
  sideFilter,
  solvedPlies,
  feedback,
  showHint,
  onChangeSideFilter,
  onPrev,
  onNext,
  onHint,
  onReveal,
  onReset,
}: RetryModeProps) {
  const current = items[currentIndex];
  const solvedCount = items.filter((item) => solvedPlies.has(item.ply)).length;

  return (
    <div className="space-y-3">
      {/* Filter & Score Header */}
      <div className="rounded-xl border border-slate-800 bg-[#12161f] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-bold text-slate-100">Retry Mistakes</h3>
          </div>
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
            {solvedCount} / {items.length} solved
          </span>
        </div>

        <div className="mt-2.5 flex gap-1.5">
          {(
            [
              { id: 'both', label: 'Both Sides' },
              { id: 'w', label: 'White' },
              { id: 'b', label: 'Black' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeSideFilter(opt.id)}
              className={`flex-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                sideFilter === opt.id
                  ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/50'
                  : 'bg-slate-800/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#12161f] p-6 text-center">
          <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-400" />
          <div className="text-sm font-semibold text-slate-100">No mistakes to retry!</div>
          <p className="mt-1 text-xs text-slate-400">
            {sideFilter === 'both'
              ? 'Run analysis first, or enjoy this remarkably clean game.'
              : `No inaccuracies, mistakes, misses, or blunders found for ${
                  sideFilter === 'w' ? 'White' : 'Black'
                }.`}
          </p>
        </div>
      ) : (
        current && (
          <div className="space-y-3">
            {/* Active Puzzle Card */}
            <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-slate-400">
                  Puzzle {currentIndex + 1} of {items.length}
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                  style={{ backgroundColor: CLASSIFICATION_META[current.classification].color }}
                >
                  {CLASSIFICATION_META[current.classification].label}
                </span>
              </div>

              <h4 className="mt-2 text-sm font-bold text-slate-100">
                {current.move.color === 'w' ? 'White' : 'Black'} to move (Move{' '}
                {current.move.moveNumber})
              </h4>
              <p className="mt-1 text-xs text-slate-400">
                In the game,{' '}
                <span className="font-mono font-semibold text-slate-200">{current.move.san}</span>{' '}
                was played ({CLASSIFICATION_META[current.classification].label.toLowerCase()}, -
                {current.winLoss.toFixed(1)}% win chance). Find a stronger move on the board!
              </p>

              {/* Feedback Banner */}
              {feedback.kind !== 'idle' && (
                <div
                  className={`mt-3 flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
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

              {/* Actions */}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onHint}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition ${
                    showHint
                      ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                      : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  {showHint ? 'Hint Shown' : 'Hint'}
                </button>
                <button
                  type="button"
                  onClick={onReveal}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Show Solution
                </button>
              </div>

              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={onPrev}
                  disabled={currentIndex === 0}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                  Previous
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  disabled={currentIndex >= items.length - 1}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Mistake queue pills */}
            <div className="rounded-xl border border-slate-800 bg-[#12161f] p-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Progress
                </span>
                <button
                  type="button"
                  onClick={onReset}
                  className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-slate-200"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {items.map((item, idx) => {
                  const solved = solvedPlies.has(item.ply);
                  const active = idx === currentIndex;
                  return (
                    <span
                      key={item.ply}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        solved
                          ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                          : active
                            ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/50'
                            : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {item.move.moveNumber}
                      {item.move.color === 'b' ? '...' : '.'}
                      {item.move.san}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
}
