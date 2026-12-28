import { useEffect, useMemo, useRef } from 'react';
import type { GameMove, PlyAnalysis } from '../types/chess';
import { CLASSIFICATION_META } from '../types/chess';

interface MoveListProps {
  moves: GameMove[];
  analysesByPly: Map<number, PlyAnalysis>;
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

interface MoveRow {
  moveNumber: number;
  white?: GameMove;
  black?: GameMove;
}

export function MoveList({ moves, analysesByPly, currentPly, onSelectPly }: MoveListProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  const rows = useMemo<MoveRow[]>(() => {
    const out: MoveRow[] = [];
    for (const m of moves) {
      let last = out[out.length - 1];
      if (!last || last.moveNumber !== m.moveNumber || (m.color === 'w' && last.white)) {
        last = { moveNumber: m.moveNumber };
        out.push(last);
      }
      if (m.color === 'w') last.white = m;
      else last.black = m;
    }
    return out;
  }, [moves]);

  useEffect(() => {
    const container = containerRef.current;
    const btn = activeRef.current;
    if (!container || !btn) return;
    const top = btn.offsetTop;
    const bottom = top + btn.offsetHeight;
    if (top < container.scrollTop) {
      container.scrollTop = Math.max(0, top - 8);
    } else if (bottom > container.scrollTop + container.clientHeight) {
      container.scrollTop = bottom - container.clientHeight + 8;
    }
  }, [currentPly]);

  if (moves.length === 0) {
    return (
      <div className="flex h-28 items-center justify-center rounded-xl border border-slate-800 bg-[#12161f] text-xs text-slate-500">
        No moves yet. Make a move on the board or import a PGN.
      </div>
    );
  }

  const renderMoveBtn = (move?: GameMove) => {
    if (!move) return <div />;
    const isActive = move.ply === currentPly;
    const analysis = analysesByPly.get(move.ply);
    const meta = analysis ? CLASSIFICATION_META[analysis.classification] : null;

    return (
      <button
        key={move.ply}
        ref={isActive ? activeRef : null}
        type="button"
        onClick={() => onSelectPly(move.ply)}
        className={`flex w-full items-center justify-between gap-1.5 rounded-md px-2 py-1 text-left font-mono text-xs transition ${
          isActive
            ? 'bg-emerald-500/20 text-white ring-1 ring-emerald-400/50'
            : 'text-slate-200 hover:bg-slate-800/80'
        }`}
      >
        <span className="flex items-center gap-1.5 truncate">
          {meta && (
            <span
              className="inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full px-0.5 text-[9px] font-bold text-white"
              style={{ backgroundColor: meta.color }}
              title={`${meta.label} (${analysis ? `-${analysis.winLoss.toFixed(1)}%` : ''})`}
            >
              {meta.symbol === '📖' ? 'B' : meta.symbol}
            </span>
          )}
          <span className="truncate font-semibold">{move.san}</span>
          {move.comment && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400"
              title={move.comment}
              aria-label={`Comment: ${move.comment}`}
            />
          )}
        </span>
        {move.clock && (
          <span className="shrink-0 text-[10px] text-slate-500">{move.clock}</span>
        )}
      </button>
    );
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-[#12161f] p-2">
      <div ref={containerRef} className="relative max-h-56 overflow-y-auto pr-1">
        <div className="space-y-0.5">
          {rows.map((row) => (
            <div
              key={`${row.moveNumber}-${row.white?.ply ?? row.black?.ply}`}
              className="grid grid-cols-[32px_1fr_1fr] items-center gap-1"
            >
              <span className="text-right font-mono text-[11px] text-slate-500 pr-1">
                {row.moveNumber}.
              </span>
              {renderMoveBtn(row.white)}
              {renderMoveBtn(row.black)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
