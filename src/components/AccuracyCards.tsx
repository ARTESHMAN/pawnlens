import type { MoveClassification, PlayerSummary } from '../types/chess';
import { CLASSIFICATION_META } from '../types/chess';

interface AccuracyCardsProps {
  white: PlayerSummary;
  black: PlayerSummary;
  onJumpToClassification?: (side: 'w' | 'b', cls: MoveClassification) => void;
}

const DISPLAY_ORDER: MoveClassification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

function accuracyColorClass(acc: number): string {
  if (acc >= 85) return 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10';
  if (acc >= 70) return 'text-lime-300 border-lime-500/40 bg-lime-500/10';
  if (acc >= 55) return 'text-amber-300 border-amber-500/40 bg-amber-500/10';
  return 'text-rose-300 border-rose-500/40 bg-rose-500/10';
}

export function AccuracyCards({ white, black, onJumpToClassification }: AccuracyCardsProps) {
  return (
    <div className="space-y-2.5">
      {/* Side-by-side accuracy scores */}
      <div className="grid grid-cols-2 gap-2.5">
        {(
          [
            { side: 'w' as const, player: white, badge: 'bg-slate-100 text-slate-900' },
            { side: 'b' as const, player: black, badge: 'bg-slate-800 text-slate-100 border border-slate-600' },
          ]
        ).map(({ side, player, badge }) => (
          <div
            key={side}
            className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#12161f] p-3"
          >
            <div className="flex items-center gap-2 truncate">
              <span className={`inline-block h-3 w-3 shrink-0 rounded-sm ${badge}`} />
              <span className="truncate text-xs font-semibold text-slate-200">{player.name}</span>
              {player.rating && (
                <span className="font-mono text-[10px] text-slate-500">({player.rating})</span>
              )}
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <div
                className={`inline-flex items-baseline rounded-lg border px-2 py-0.5 font-mono text-xl font-bold ${accuracyColorClass(
                  player.accuracy,
                )}`}
              >
                {player.accuracy.toFixed(1)}
                <span className="ml-0.5 text-xs opacity-75">%</span>
              </div>
              <span className="text-[10px] text-slate-500" title="Average expected win% lost per move">
                -{player.averageWinLoss.toFixed(1)}% / mv
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Classification Breakdown Matrix */}
      <div className="rounded-xl border border-slate-800 bg-[#12161f] px-3 py-2">
        <div className="grid grid-cols-2 gap-x-4 gap-y-0.5">
          {DISPLAY_ORDER.map((cls) => {
            const meta = CLASSIFICATION_META[cls];
            const wc = white.counts[cls];
            const bc = black.counts[cls];
            return (
              <div key={cls} className="flex items-center justify-between py-0.5 text-[11px]">
                <button
                  type="button"
                  disabled={wc === 0}
                  onClick={() => onJumpToClassification?.('w', cls)}
                  className={`min-w-[20px] rounded px-1 text-center font-mono font-semibold transition ${
                    wc > 0
                      ? 'text-slate-100 hover:bg-slate-700/70'
                      : 'text-slate-600 cursor-default'
                  }`}
                >
                  {wc}
                </button>
                <div className="flex items-center gap-1.5 text-slate-400">
                  <span
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold text-white"
                    style={{ backgroundColor: meta.color }}
                  >
                    {meta.symbol === '📖' ? 'B' : meta.symbol}
                  </span>
                  <span className="text-[11px]">{meta.label}</span>
                </div>
                <button
                  type="button"
                  disabled={bc === 0}
                  onClick={() => onJumpToClassification?.('b', cls)}
                  className={`min-w-[20px] rounded px-1 text-center font-mono font-semibold transition ${
                    bc > 0
                      ? 'text-slate-100 hover:bg-slate-700/70'
                      : 'text-slate-600 cursor-default'
                  }`}
                >
                  {bc}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
