import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, BarChart3, Lightbulb, TrendingUp } from 'lucide-react';
import type { CachedGameAnalysis } from '../../types/chess';
import { STORES, dbGetAll } from '../../persistence/db';
import { computePlayerAnalytics } from '../../analytics/playerAnalytics';
import { getAverageAccuracy, readPuzzleGlobalStats } from '../../training/puzzleStore';

interface AnalyticsDashboardProps {
  username?: string;
  onLaunchTraining: () => void;
}

export function AnalyticsDashboard({ username, onLaunchTraining }: AnalyticsDashboardProps) {
  const [analyses, setAnalyses] = useState<CachedGameAnalysis[]>([]);

  useEffect(() => {
    void dbGetAll<CachedGameAnalysis>(STORES.analyses).then(setAnalyses);
  }, []);

  const snapshot = useMemo(() => {
    const ps = readPuzzleGlobalStats();
    return computePlayerAnalytics(analyses, username, {
      solvedCount: ps.solvedCount,
      attemptedCount: ps.attemptedCount,
      avgAccuracy: getAverageAccuracy(ps),
    });
  }, [analyses, username]);

  return (
    <main className="mx-auto w-full max-w-[1200px] flex-1 space-y-4 px-4 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <BarChart3 className="h-5 w-5 text-emerald-400" />
          <div>
            <h2 className="text-base font-bold text-slate-100">Personal Chess Intelligence</h2>
            <p className="text-xs text-slate-400">
              Aggregated locally from {snapshot.gamesAnalyzed} analyzed game
              {snapshot.gamesAnalyzed === 1 ? '' : 's'}
              {username ? ` • Tracking: ${username}` : ''}.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onLaunchTraining}
          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
        >
          Open Training Hub
        </button>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Games Analyzed', value: String(snapshot.gamesAnalyzed), color: 'text-slate-100', sub: 'local cache' },
          { label: 'Overall Accuracy', value: `${snapshot.overallAccuracy}%`, color: 'text-emerald-300', sub: `W ${snapshot.whiteAccuracy}% / B ${snapshot.blackAccuracy}%` },
          { label: 'Avg CPL', value: snapshot.gamesAnalyzed > 0 ? `${snapshot.averageCpl}` : '—', color: 'text-sky-300', sub: 'centipawns / move' },
          { label: 'Blunder Rate', value: `${snapshot.blunderRate}%`, color: 'text-rose-300', sub: `mistakes ${snapshot.mistakeRate}%` },
          { label: 'Puzzles Solved', value: String(snapshot.puzzleSolvedCount), color: 'text-amber-300', sub: snapshot.puzzleSuccessRate !== null ? `${snapshot.puzzleSuccessRate}% success` : 'start solving' },
          { label: 'Est. Strength', value: snapshot.gamesAnalyzed > 0 ? snapshot.estimatedStrengthLabel.split(' ')[0] : '—', color: 'text-violet-300', sub: snapshot.gamesAnalyzed > 0 ? snapshot.estimatedStrengthLabel : 'separate from Elo' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-slate-800 bg-[#12161f] p-3"
          >
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {kpi.label}
            </div>
            <div className={`mt-1 font-mono text-xl font-bold ${kpi.color}`}>{kpi.value}</div>
            <div className="mt-0.5 truncate text-[10px] text-slate-500">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Phase Breakdown */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {(['opening', 'middlegame', 'endgame'] as const).map((phase) => {
          const st = snapshot.phases[phase];
          return (
            <div
              key={phase}
              className="rounded-xl border border-slate-800 bg-[#12161f] p-4 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                  {phase}
                </span>
                <span className="font-mono text-sm font-bold text-emerald-300">
                  {st.avgAccuracy}%
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${Math.min(100, st.avgAccuracy)}%` }}
                />
              </div>
              <div className="flex justify-between font-mono text-[10px] text-slate-400">
                <span>{st.moves} moves</span>
                <span>-{st.avgWinLoss}%/mv</span>
                <span>
                  {st.blunders}?? / {st.mistakes}? / {st.inaccuracies}?!
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Accuracy Trend Chart */}
      <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4">
        <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          <TrendingUp className="h-4 w-4 text-sky-400" />
          Historical Accuracy Trend
        </div>
        {snapshot.trend.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            Analyze games in Review mode to populate your accuracy timeline.
          </div>
        ) : (
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={snapshot.trend}>
                <defs>
                  <linearGradient id="accGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.6} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                <YAxis domain={[0, 100]} stroke="#64748b" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0e1116',
                    borderColor: '#334155',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="accuracy"
                  stroke="#10b981"
                  strokeWidth={2}
                  fill="url(#accGrad)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Weaknesses & Recommendations */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-300">
            <AlertTriangle className="h-4 w-4" />
            Detected Weaknesses
          </div>
          {snapshot.topWeaknesses.length === 0 ? (
            <p className="text-xs text-slate-500">No recurring mistake motifs detected yet.</p>
          ) : (
            <div className="space-y-1.5">
              {snapshot.topWeaknesses.map((w) => (
                <div
                  key={w.motif}
                  className="flex items-center justify-between rounded-lg bg-[#0c0f15] px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-slate-200">{w.motif}</span>
                  <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-300">
                    {w.count}×
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
            <Lightbulb className="h-4 w-4" />
            Training Recommendations
          </div>
          <ul className="space-y-2 text-xs leading-relaxed text-slate-300">
            {snapshot.recommendations.map((rec, i) => (
              <li key={i} className="rounded-lg bg-[#0c0f15] px-3 py-2">
                {rec}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </main>
  );
}
