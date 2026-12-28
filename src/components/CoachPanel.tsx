import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Eye,
  Lightbulb,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { PlyAnalysis } from '../types/chess';
import { CLASSIFICATION_META } from '../types/chess';
import { formatEval } from '../analysis/metrics';

interface CoachPanelProps {
  analysis: PlyAnalysis | null;
  hasAnyAnalysis: boolean;
  onJumpPrevMistake: () => void;
  onJumpNextMistake: () => void;
  onStartRetry: () => void;
  onPreviewBestMove: () => void;
  onPreviewBeforePosition: () => void;
}

export function CoachPanel({
  analysis,
  hasAnyAnalysis,
  onJumpPrevMistake,
  onJumpNextMistake,
  onStartRetry,
  onPreviewBestMove,
  onPreviewBeforePosition,
}: CoachPanelProps) {
  if (!hasAnyAnalysis) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#12161f] px-5 py-10 text-center">
        <Lightbulb className="mb-3 h-8 w-8 text-amber-400/70" />
        <h3 className="text-sm font-semibold text-slate-200">Coach Needs Analysis</h3>
        <p className="mt-1 max-w-xs text-xs text-slate-400">
          Run Stockfish analysis on the game to unlock plain-English coaching explanations, threat
          detection, and tactical motif tags.
        </p>
      </div>
    );
  }

  if (!analysis) {
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4">
          <div className="flex items-center gap-2 text-emerald-400">
            <Sparkles className="h-4 w-4" />
            <h3 className="text-sm font-semibold text-slate-100">Ready to Review</h3>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            Step through moves with the arrow keys (<kbd className="rounded bg-slate-800 px-1">←</kbd>{' '}
            <kbd className="rounded bg-slate-800 px-1">→</kbd>) or click any move to see Coach
            feedback comparing the played move against Stockfish’s best idea.
          </p>
        </div>
        <button
          type="button"
          onClick={onJumpNextMistake}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
        >
          Jump to First Key Mistake
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const meta = CLASSIFICATION_META[analysis.classification];
  const { coach, move } = analysis;
  const showBetterBox = Boolean(
    analysis.bestMoveUci &&
      analysis.bestMoveSan &&
      analysis.bestMoveUci !== move.uci &&
      coach.bestMoveReason,
  );

  return (
    <div className="space-y-3">
      {/* Main Coach Card */}
      <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4">
        <div className="flex items-start gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-extrabold text-white shadow-lg"
            style={{ backgroundColor: meta.color }}
          >
            {meta.symbol === '📖' ? 'B' : meta.symbol}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Move {move.moveNumber}
                {move.color === 'b' ? '...' : '.'} {move.san}
              </span>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.bgClass} ${meta.textClass} ${meta.ringClass}`}
              >
                {meta.label}
              </span>
            </div>
            <h3 className="mt-1 text-base font-bold leading-snug text-slate-100">
              {coach.headline}
            </h3>
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-300">{coach.summary}</p>

        {/* Motif tags */}
        {coach.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {coach.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[10px] font-medium text-slate-300"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {/* Numeric metrics strip */}
        <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-800/90 pt-3">
          <div>
            <div className="text-[10px] text-slate-500">Eval Shift</div>
            <div className="font-mono text-xs font-semibold text-slate-200">
              {formatEval(analysis.evalBefore.lines[0]?.score)} →{' '}
              {formatEval(analysis.evalAfter.lines[0]?.score)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">Win% Loss</div>
            <div
              className={`font-mono text-xs font-semibold ${
                analysis.winLoss >= 10
                  ? 'text-rose-300'
                  : analysis.winLoss >= 5
                    ? 'text-amber-300'
                    : 'text-emerald-300'
              }`}
            >
              -{analysis.winLoss.toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">Move Accuracy</div>
            <div className="font-mono text-xs font-semibold text-slate-200">
              {analysis.accuracy.toFixed(1)}%
            </div>
          </div>
        </div>
      </div>

      {/* Threat Alert */}
      {coach.threat && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-rose-300">
            <AlertTriangle className="h-3.5 w-3.5" />
            Opponent Threat
          </div>
          <p className="mt-1 text-xs leading-relaxed text-rose-100/90">{coach.threat}</p>
        </div>
      )}

      {/* Better Move Box */}
      {showBetterBox && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
              <Lightbulb className="h-3.5 w-3.5" />
              Better Alternative: {analysis.bestMoveSan}
            </div>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-emerald-100/90">{coach.bestMoveReason}</p>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              onClick={onPreviewBeforePosition}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
            >
              <Eye className="h-3.5 w-3.5" />
              Show Idea Arrow
            </button>
            <button
              type="button"
              onClick={onPreviewBestMove}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-emerald-500"
            >
              Play {analysis.bestMoveSan}
            </button>
          </div>
        </div>
      )}

      {/* Navigation between mistakes */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onJumpPrevMistake}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Prev Mistake
        </button>
        <button
          type="button"
          onClick={onJumpNextMistake}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
        >
          Next Mistake
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={onStartRetry}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/25"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        Practice Mistakes in Retry Mode
      </button>
    </div>
  );
}
