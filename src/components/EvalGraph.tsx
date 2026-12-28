import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { PlyAnalysis } from '../types/chess';
import { CLASSIFICATION_META } from '../types/chess';
import { formatEval } from '../analysis/metrics';

interface EvalGraphProps {
  analyses: PlyAnalysis[];
  startWhiteWin: number;
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

interface GraphPoint {
  ply: number;
  label: string;
  whiteWin: number;
  evalText: string;
  san?: string;
  classification?: string;
  dotColor?: string;
}

export function EvalGraph({ analyses, startWhiteWin, currentPly, onSelectPly }: EvalGraphProps) {
  const data = useMemo<GraphPoint[]>(() => {
    const pts: GraphPoint[] = [
      {
        ply: 0,
        label: 'Start',
        whiteWin: Math.round(startWhiteWin * 10) / 10,
        evalText: '0.00',
      },
    ];
    for (const a of analyses) {
      const meta = CLASSIFICATION_META[a.classification];
      pts.push({
        ply: a.ply,
        label: `${a.move.moveNumber}${a.move.color === 'w' ? '.' : '...'} ${a.move.san}`,
        whiteWin: Math.round(a.whiteWinAfter * 10) / 10,
        evalText: formatEval(a.evalAfter.lines[0]?.score),
        san: a.move.san,
        classification: meta.label,
        dotColor:
          a.classification === 'blunder' ||
          a.classification === 'mistake' ||
          a.classification === 'miss' ||
          a.classification === 'brilliant' ||
          a.classification === 'great'
            ? meta.color
            : undefined,
      });
    }
    return pts;
  }, [analyses, startWhiteWin]);

  if (data.length <= 1) {
    return (
      <div className="flex h-28 items-center justify-center rounded-xl border border-slate-800 bg-[#12161f] text-xs text-slate-500">
        Run analysis to display the win% evaluation graph.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-800 bg-[#12161f] p-2.5">
      <div className="mb-1 flex items-center justify-between px-1">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Win% Graph
        </span>
        <span className="font-mono text-[10px] text-slate-500">Click to jump</span>
      </div>
      <div className="h-28 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data}
            margin={{ top: 4, right: 6, left: 6, bottom: 0 }}
            onClick={(state) => {
              const idx = typeof state?.activeTooltipIndex === 'number' ? state.activeTooltipIndex : -1;
              if (idx >= 0 && idx < data.length) {
                onSelectPly(data[idx].ply);
              }
            }}
          >
            <defs>
              <linearGradient id="whiteWinFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#e2e8f0" stopOpacity={0.7} />
                <stop offset="95%" stopColor="#e2e8f0" stopOpacity={0.18} />
              </linearGradient>
            </defs>
            <XAxis dataKey="ply" hide />
            <YAxis domain={[0, 100]} hide />
            <ReferenceLine y={50} stroke="#475569" strokeDasharray="3 3" />
            <ReferenceLine x={currentPly} stroke="#10b981" strokeWidth={2} />
            <Tooltip
              cursor={{ stroke: '#64748b', strokeWidth: 1 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const pt = payload[0].payload as GraphPoint;
                return (
                  <div className="rounded-lg border border-slate-700 bg-[#0e1116]/95 px-2.5 py-1.5 text-xs shadow-xl">
                    <div className="font-semibold text-slate-100">{pt.label}</div>
                    <div className="flex items-center gap-2 font-mono text-[11px] text-slate-300">
                      <span>{pt.evalText}</span>
                      <span className="text-slate-500">•</span>
                      <span>W {pt.whiteWin.toFixed(0)}%</span>
                    </div>
                    {pt.classification && (
                      <div className="mt-0.5 text-[10px] text-slate-400">{pt.classification}</div>
                    )}
                  </div>
                );
              }}
            />
            <Area
              type="monotone"
              dataKey="whiteWin"
              stroke="#e2e8f0"
              strokeWidth={1.75}
              fill="url(#whiteWinFill)"
              isAnimationActive={false}
              dot={(props: { cx?: number; cy?: number; payload?: GraphPoint }) => {
                const { cx, cy, payload } = props;
                if (!payload?.dotColor || cx === undefined || cy === undefined) return <g key={`empty-${payload?.ply}`} />;
                return (
                  <circle
                    key={`dot-${payload.ply}`}
                    cx={cx}
                    cy={cy}
                    r={3.2}
                    fill={payload.dotColor}
                    stroke="#0e1116"
                    strokeWidth={1}
                  />
                );
              }}
              activeDot={{ r: 4.5, fill: '#10b981', stroke: '#0e1116', strokeWidth: 1.5 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
