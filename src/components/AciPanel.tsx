import { useEffect, useState } from 'react';
import { Chess } from 'chess.js';
import { AlertCircle, Brain, Loader2 } from 'lucide-react';
import type { AciAnalysisResult } from '../types/chess';
import { analyzeWithACI, formatAciEval } from '../engine/aciEngine';

interface AciPanelProps {
  fen: string;
  onPreviewPosition?: (
    preview: { fen: string; arrow: { from: string; to: string; color: string } } | null,
  ) => void;
  activePreviewKey?: string | null;
  onSelectPreviewKey?: (key: string | null) => void;
}

export function AciPanel({
  fen,
  onPreviewPosition,
  activePreviewKey,
  onSelectPreviewKey,
}: AciPanelProps) {
  const [enabled, setEnabled] = useState(false);
  const [result, setResult] = useState<AciAnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    void analyzeWithACI(fen, 5)
      .then((res) => {
        if (!cancelled) {
          setResult(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to run ACI v3 model.');
          setResult(null);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, fen]);

  const handleMoveClick = (uci: string) => {
    if (!onPreviewPosition) return;
    const key = `aci:${uci}`;
    if (activePreviewKey === key) {
      onPreviewPosition(null);
      onSelectPreviewKey?.(null);
      return;
    }
    try {
      const sim = new Chess(fen);
      const mv = sim.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      if (!mv) return;
      onPreviewPosition({
        fen: sim.fen(),
        arrow: { from: mv.from, to: mv.to, color: '#a78bfa' },
      });
      onSelectPreviewKey?.(key);
    } catch {
      // ignore invalid move
    }
  };

  const valuePct = result ? Math.max(2, Math.min(98, ((result.rawValue + 1) / 2) * 100)) : 50;

  return (
    <div className="rounded-xl border border-slate-800 bg-[#12161f] p-2.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <Brain className="h-3.5 w-3.5 text-violet-400" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
            ACI v3 ResNet
          </span>
          <span className="rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-violet-300">
            INT8 ONNX
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setEnabled((prev) => !prev);
            setError(null);
          }}
          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
            enabled
              ? 'bg-violet-600 text-white hover:bg-violet-500'
              : 'border border-violet-500/40 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20'
          }`}
        >
          {enabled ? 'ON' : 'Run ACI'}
        </button>
      </div>

      {!enabled && (
        <p className="mt-1.5 px-0.5 text-[11px] text-slate-500">
          Toggle on to compare Stockfish with your local ACI v3 neural policy &amp; value head
          (loads ~18 MB model on first run).
        </p>
      )}

      {enabled && loading && (
        <div className="mt-2 flex items-center justify-center gap-2 py-2.5 text-xs text-violet-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Running ACI v3 inference...
        </div>
      )}

      {enabled && error && !loading && (
        <div className="mt-2 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-[11px] text-rose-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {enabled && result && !loading && (
        <div className="mt-2 space-y-2">
          {/* Approximate centipawn eval + balance bar */}
          <div className="flex items-center gap-2 rounded-lg bg-[#0e121a] px-2.5 py-1.5">
            <span
              className={`min-w-[54px] shrink-0 rounded px-1.5 py-0.5 text-center font-mono text-[11px] font-bold ${
                result.evalCp >= 0 ? 'bg-slate-100 text-slate-900' : 'bg-slate-700 text-slate-100'
              }`}
              title={`Raw value head output: ${result.rawValue.toFixed(4)} (White's perspective)`}
            >
              {formatAciEval(result.evalCp)}
            </span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-700">
              <div
                className="h-full bg-slate-100 transition-all duration-300"
                style={{ width: `${valuePct}%` }}
              />
            </div>
            <span className="shrink-0 font-mono text-[10px] text-slate-400">
              {result.evalCp >= 0 ? '+' : ''}
              {result.evalCp} cp
            </span>
          </div>

          {/* Top 5 policy moves */}
          <div className="space-y-1">
            {result.topMoves.length === 0 ? (
              <div className="py-1 text-center text-xs text-slate-500">No legal moves.</div>
            ) : (
              result.topMoves.map((m, idx) => {
                const pct = Math.max(0, Math.min(100, m.prob * 100));
                const active = activePreviewKey === `aci:${m.uci}`;
                return (
                  <button
                    key={m.uci}
                    type="button"
                    onClick={() => handleMoveClick(m.uci)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left transition ${
                      active
                        ? 'bg-violet-500/25 ring-1 ring-violet-400/50'
                        : 'bg-[#0e121a] hover:bg-slate-800/80'
                    }`}
                    title="Click to preview this move on the board"
                  >
                    <span className="w-3 font-mono text-[10px] text-slate-500">{idx + 1}</span>
                    <span className="w-12 font-mono text-xs font-bold text-slate-100">{m.san}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-violet-400/80 transition-all duration-300"
                        style={{ width: `${Math.max(2, pct)}%` }}
                      />
                    </div>
                    <span className="w-11 text-right font-mono text-[10px] font-semibold text-violet-200">
                      {pct.toFixed(1)}%
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
