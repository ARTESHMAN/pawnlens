import type { PositionEvaluation, PvLine } from '../types/chess';
import { formatEval } from '../analysis/metrics';
import { simulateUciLine, uciPvToSan } from '../analysis/pgn';

interface EngineLinesProps {
  evaluation: PositionEvaluation | null | undefined;
  fen: string;
  isLive?: boolean;
  multiPv?: number;
  onChangeMultiPv?: (value: number) => void;
  onPreviewPosition?: (preview: { fen: string; arrow: { from: string; to: string; color: string } } | null) => void;
  activePreviewKey?: string | null;
  onSelectPreviewKey?: (key: string | null) => void;
}

export function EngineLines({
  evaluation,
  fen,
  isLive,
  multiPv = 3,
  onChangeMultiPv,
  onPreviewPosition,
  activePreviewKey,
  onSelectPreviewKey,
}: EngineLinesProps) {
  const lines: PvLine[] = evaluation?.lines ?? [];

  const handleStepClick = (line: PvLine, stepIndex: number) => {
    if (!onPreviewPosition) return;
    const key = `${line.multipv}:${stepIndex}`;
    if (activePreviewKey === key) {
      onPreviewPosition(null);
      onSelectPreviewKey?.(null);
      return;
    }
    const sim = simulateUciLine(fen, line.pv, stepIndex);
    if (sim) {
      onPreviewPosition({
        fen: sim.fen,
        arrow: { from: sim.from, to: sim.to, color: '#38bdf8' },
      });
      onSelectPreviewKey?.(key);
    }
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-[#12161f] p-2.5">
      <div className="mb-1.5 flex items-center justify-between px-0.5">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Top Engine Lines
          </span>
          {evaluation && (
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
              d{evaluation.depth}
            </span>
          )}
          {isLive && (
            <span className="flex items-center gap-1 text-[10px] text-emerald-400">
              <span className="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-400" />
              live
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {onChangeMultiPv && (
            <select
              value={multiPv}
              onChange={(e) => onChangeMultiPv(Number(e.target.value))}
              aria-label="MultiPV lines"
              className="rounded border border-slate-700 bg-[#0e121a] px-1.5 py-0.5 font-mono text-[10px] text-slate-300 focus:border-emerald-500 focus:outline-none"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'line' : 'lines'}
                </option>
              ))}
            </select>
          )}
          {activePreviewKey && (
            <button
              type="button"
              onClick={() => {
                onPreviewPosition?.(null);
                onSelectPreviewKey?.(null);
              }}
              className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 hover:bg-sky-500/30"
            >
              Exit Preview
            </button>
          )}
        </div>
      </div>

      {lines.length === 0 ? (
        <div className="py-2 text-center text-xs text-slate-500">
          {evaluation?.isTerminal ? 'Game over — terminal position.' : 'Waiting for Stockfish evaluation...'}
        </div>
      ) : (
        <div className="space-y-1">
          {lines.slice(0, multiPv).map((line) => {
            const sans = uciPvToSan(fen, line.pv, 7);
            const scoreStr = formatEval(line.score);
            const isPositive = line.score.value >= 0;
            return (
              <div
                key={line.multipv}
                className="flex items-start gap-2 rounded-lg bg-[#0e121a] px-2 py-1.5 text-xs"
              >
                <span
                  className={`mt-0.5 min-w-[46px] shrink-0 rounded px-1.5 py-0.5 text-center font-mono text-[11px] font-bold ${
                    isPositive ? 'bg-slate-100 text-slate-900' : 'bg-slate-700 text-slate-100'
                  }`}
                >
                  {scoreStr}
                </span>
                <div className="flex flex-wrap gap-x-1 gap-y-0.5 font-mono text-[11px] leading-5">
                  {sans.length === 0 ? (
                    <span className="text-slate-500">(no moves)</span>
                  ) : (
                    sans.map((san, idx) => {
                      const key = `${line.multipv}:${idx}`;
                      const active = activePreviewKey === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleStepClick(line, idx)}
                          className={`rounded px-1 transition ${
                            active
                              ? 'bg-sky-500/30 text-sky-200 ring-1 ring-sky-400/50'
                              : idx === 0
                                ? 'font-semibold text-slate-100 hover:bg-slate-800'
                                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                          }`}
                          title="Click to preview this position on the board"
                        >
                          {san}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
