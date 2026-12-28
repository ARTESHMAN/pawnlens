import type { EvalScore } from '../types/chess';
import { evalBarWhiteHeight, formatEval } from '../analysis/metrics';

interface EvalBarProps {
  score: EvalScore | null | undefined;
  flipped: boolean;
  isAnalyzing?: boolean;
}

export function EvalBar({ score, flipped, isAnalyzing }: EvalBarProps) {
  const whitePct = evalBarWhiteHeight(score);
  const label = formatEval(score);
  const whiteWinning = score
    ? score.type === 'mate'
      ? score.value >= 0
      : score.value >= 0
    : true;

  // When not flipped, Black is at top and White is at bottom.
  // When flipped, White is at top and Black is at bottom.
  const topHeight = flipped ? whitePct : 100 - whitePct;
  const topBg = flipped ? 'bg-[#e8ebf0]' : 'bg-[#262b36]';
  const bottomBg = flipped ? 'bg-[#262b36]' : 'bg-[#e8ebf0]';

  const labelAtBottom = flipped ? !whiteWinning : whiteWinning;

  return (
    <div
      className="relative flex w-7 sm:w-8 shrink-0 flex-col overflow-hidden rounded-lg border border-slate-700/70 bg-[#262b36] shadow-inner select-none"
      aria-label={`Evaluation ${label}`}
      title={`Engine evaluation (White's perspective): ${label}`}
    >
      <div
        className={`w-full transition-all duration-300 ease-out ${topBg}`}
        style={{ height: `${topHeight}%` }}
      />
      <div
        className={`w-full flex-1 transition-all duration-300 ease-out ${bottomBg}`}
      />
      {/* Midline tick */}
      <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-slate-500/40" />

      {/* Crisp numeric score label positioned in the winning side's half */}
      <div
        className={`pointer-events-none absolute inset-x-0 flex justify-center px-0.5 font-mono text-[9px] sm:text-[10px] font-bold tracking-tight ${
          labelAtBottom ? 'bottom-1.5' : 'top-1.5'
        } ${whiteWinning ? 'text-slate-900' : 'text-slate-100'}`}
      >
        {label}
      </div>

      {isAnalyzing && (
        <div className="pointer-events-none absolute inset-0 animate-pulse bg-emerald-400/5" />
      )}
    </div>
  );
}
