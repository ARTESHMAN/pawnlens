import { useEffect, useState } from 'react';
import { Database, Loader2 } from 'lucide-react';
import {
  countPiecesInFen,
  formatTablebaseCategory,
  queryEndgameTablebase,
  type TablebaseResult,
} from '../analysis/tablebase';
import { simulateUciLine } from '../analysis/pgn';

interface TablebaseCardProps {
  fen: string;
  onPreviewPosition?: (
    preview: { fen: string; arrow: { from: string; to: string; color: string } } | null,
  ) => void;
}

export function TablebaseCard({ fen, onPreviewPosition }: TablebaseCardProps) {
  const pieceCount = countPiecesInFen(fen);
  const [result, setResult] = useState<TablebaseResult | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (pieceCount === 0 || pieceCount > 7) {
      setResult(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    void queryEndgameTablebase(fen, controller.signal).then((res) => {
      if (!controller.signal.aborted) {
        setResult(res);
        setLoading(false);
      }
    });
    return () => controller.abort();
  }, [fen, pieceCount]);

  if (pieceCount === 0 || pieceCount > 7) return null;

  return (
    <div className="rounded-xl border border-amber-500/30 bg-[#12161f] p-2.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-1.5">
          <Database className="h-3.5 w-3.5 text-amber-400" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-200">
            Syzygy Tablebase ({pieceCount} pcs)
          </span>
        </div>
        {result && (
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
            {formatTablebaseCategory(result.category)}
          </span>
        )}
      </div>

      {loading && (
        <div className="mt-1.5 flex items-center gap-1.5 px-0.5 text-[11px] text-slate-400">
          <Loader2 className="h-3 w-3 animate-spin" />
          Querying Lichess Syzygy tablebase...
        </div>
      )}

      {!loading && !result && (
        <div className="mt-1.5 px-0.5 text-[11px] text-slate-500">
          Tablebase unavailable offline — Stockfish evaluation remains active.
        </div>
      )}

      {!loading && result && result.moves.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {result.moves.slice(0, 6).map((m) => (
            <button
              key={m.uci}
              type="button"
              onClick={() => {
                const sim = simulateUciLine(fen, [m.uci]);
                if (sim && onPreviewPosition) {
                  onPreviewPosition({
                    fen: sim.fen,
                    arrow: { from: sim.from, to: sim.to, color: '#f59e0b' },
                  });
                }
              }}
              className="flex items-center gap-1 rounded-md border border-slate-700 bg-[#0e121a] px-2 py-0.5 font-mono text-[11px] text-slate-200 transition hover:border-amber-400/50 hover:bg-slate-800"
              title={`${formatTablebaseCategory(m.category)}${m.dtz !== null ? ` • DTZ ${m.dtz}` : ''}`}
            >
              <span className="font-bold">{m.san}</span>
              <span className="text-[9px] text-amber-300">
                {m.dtm !== null ? `M${Math.abs(m.dtm)}` : m.dtz !== null ? `DTZ ${m.dtz}` : m.category}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
