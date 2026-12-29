import { useMemo } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  Lightbulb,
  RotateCcw,
  Sparkles,
  Target,
} from 'lucide-react';
import type { PlyAnalysis, Side } from '../types/chess';
import { CLASSIFICATION_META } from '../types/chess';
import { formatEval } from '../analysis/metrics';
import { computePlyCpl } from '../analytics/playerAnalytics';
import { useI18n } from '../i18n';
import { buildLocalizedCoachMessage } from '../coach/localizedCoach';
import { readLlmSettings } from '../coach/llmProviders';

export type MistakeNavFilter = 'both' | Side;

interface ReviewCoachBannerProps {
  currentAnalysis: PlyAnalysis | null;
  allAnalyses: PlyAnalysis[];
  mistakeFilter: MistakeNavFilter;
  isAnalyzing: boolean;
  onChangeMistakeFilter: (filter: MistakeNavFilter) => void;
  onJumpPrevMistake: () => void;
  onJumpNextMistake: () => void;
  onJumpToPly: (ply: number) => void;
  onShowBestMove: () => void;
  onRetryThisMove: () => void;
}

export function ReviewCoachBanner({
  currentAnalysis,
  allAnalyses,
  mistakeFilter,
  isAnalyzing,
  onChangeMistakeFilter,
  onJumpPrevMistake,
  onJumpNextMistake,
  onJumpToPly,
  onShowBestMove,
  onRetryThisMove,
}: ReviewCoachBannerProps) {
  const { lang, dir } = useI18n();
  const playerRating = useMemo(() => readLlmSettings().playerRating, []);

  const badMoves = useMemo(
    () =>
      allAnalyses.filter(
        (a) =>
          CLASSIFICATION_META[a.classification].isBad &&
          (mistakeFilter === 'both' || a.move.color === mistakeFilter),
      ),
    [allAnalyses, mistakeFilter],
  );

  const keyMoments = useMemo(
    () =>
      allAnalyses.filter((a) => {
        if (mistakeFilter !== 'both' && a.move.color !== mistakeFilter) return false;
        return (
          CLASSIFICATION_META[a.classification].isBad ||
          a.classification === 'brilliant' ||
          a.classification === 'great'
        );
      }),
    [allAnalyses, mistakeFilter],
  );

  const localized = useMemo(() => {
    if (!currentAnalysis) return null;
    return buildLocalizedCoachMessage(currentAnalysis, lang, playerRating);
  }, [currentAnalysis, lang, playerRating]);

  const currentBadIdx = currentAnalysis
    ? badMoves.findIndex((a) => a.ply === currentAnalysis.ply)
    : -1;

  if (allAnalyses.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#12161f] p-3.5 text-center">
        <div className="flex items-center justify-center gap-2 text-xs font-semibold text-slate-300">
          <Sparkles className="h-4 w-4 text-emerald-400" />
          {isAnalyzing ? 'Analyzing game with Stockfish...' : 'Click Analyze Game for Coach Review'}
        </div>
        <p className="mt-1 text-[11px] text-slate-500">
          Once ready, step straight through every blunder, miss, and key moment.
        </p>
      </div>
    );
  }

  const meta = currentAnalysis ? CLASSIFICATION_META[currentAnalysis.classification] : null;
  const isBad = meta ? meta.isBad : false;
  const cpl = currentAnalysis ? computePlyCpl(currentAnalysis) : 0;

  return (
    <div dir={dir} className="rounded-xl border border-slate-700/80 bg-[#141923] p-3.5 shadow-lg space-y-3">
      {/* Top: Chess.com-style Coach Speech Card */}
      {currentAnalysis && meta && localized ? (
        <div className="flex items-start gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-extrabold text-white shadow-md"
            style={{ backgroundColor: meta.color }}
            title={meta.label}
          >
            {meta.symbol === '📖' ? 'B' : meta.symbol}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-xs font-bold text-white">
                  {currentAnalysis.move.moveNumber}
                  {currentAnalysis.move.color === 'b' ? '...' : '.'} {currentAnalysis.move.san}
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                  style={{ backgroundColor: meta.color }}
                >
                  {meta.label}
                </span>
              </div>
              <div className="flex items-center gap-1.5 font-mono text-[10px]" dir="ltr">
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-200">
                  {formatEval(currentAnalysis.evalBefore.lines[0]?.score)} →{' '}
                  {formatEval(currentAnalysis.evalAfter.lines[0]?.score)}
                </span>
                {cpl > 0 && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      cpl >= 150
                        ? 'bg-rose-500/20 text-rose-300'
                        : cpl >= 60
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    -{cpl} cp
                  </span>
                )}
              </div>
            </div>

            <div className="text-xs font-bold leading-snug text-slate-100">
              {localized.headline}
            </div>
            <p className="text-[11px] leading-relaxed text-slate-300">{localized.summary}</p>

            {/* Quick Better Move & Retry row for mistakes/misses/blunders */}
            {isBad && currentAnalysis.bestMoveSan && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] text-amber-200">
                  {lang === 'fa' ? 'بهترین حرکت:' : 'Best was'}{' '}
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono font-bold text-emerald-300">
                    {currentAnalysis.bestMoveSan}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={onShowBestMove}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200 transition hover:bg-emerald-500/25"
                >
                  <Eye className="h-3 w-3" />
                  {lang === 'fa' ? 'نمایش' : 'Show Best'}
                </button>
                <button
                  type="button"
                  onClick={onRetryThisMove}
                  className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200 transition hover:bg-sky-500/25"
                >
                  <RotateCcw className="h-3 w-3" />
                  {lang === 'fa' ? 'تمرین مجدد' : 'Retry'}
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600/20 text-emerald-300 ring-1 ring-emerald-500/40">
            <Lightbulb className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-slate-100">
              {lang === 'fa'
                ? 'بررسی بازی آماده است'
                : 'Game Review Ready'}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-300">
              {badMoves.length === 0
                ? lang === 'fa'
                  ? 'هیچ اشتباه بزرگی پیدا نشد!'
                  : 'Remarkably clean game — no mistakes or blunders found!'
                : lang === 'fa'
                  ? `${badMoves.length} اشتباه/بلاندر/فرصت ازدست‌رفته پیدا شد. دکمه «اشتباه بعدی» را بزنید تا مستقیم روی آن‌ها بروید.`
                  : `${badMoves.length} ${badMoves.length === 1 ? 'mistake' : 'mistakes'} found. Press Next Mistake to jump straight through each turning point.`}
            </p>
          </div>
        </div>
      )}

      {/* Navigation Bar: Prev Mistake / Next Mistake + Side Filter */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/90 pt-2.5">
        <div className="flex rounded-lg border border-slate-700 bg-[#0d1118] p-0.5 text-[10px] font-bold">
          {(
            [
              { id: 'both', label: 'All' },
              { id: 'w', label: 'W' },
              { id: 'b', label: 'B' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeMistakeFilter(opt.id)}
              className={`rounded px-2 py-1 transition ${
                mistakeFilter === opt.id
                  ? 'bg-slate-700 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title={`Filter mistakes for ${opt.id === 'both' ? 'both sides' : opt.id === 'w' ? 'White' : 'Black'}`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={badMoves.length === 0}
          onClick={onJumpPrevMistake}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
          title="Jump to previous mistake (Shift+M)"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Prev
        </button>

        <button
          type="button"
          disabled={badMoves.length === 0}
          onClick={onJumpNextMistake}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow transition hover:bg-emerald-500 disabled:opacity-40"
          title="Jump to next mistake, miss, or blunder (M)"
        >
          <Target className="h-3.5 w-3.5" />
          {lang === 'fa' ? 'اشتباه بعدی' : 'Next Mistake'}
          {badMoves.length > 0 && (
            <span className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[10px]">
              {currentBadIdx >= 0 ? `${currentBadIdx + 1}/${badMoves.length}` : badMoves.length}
            </span>
          )}
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Key Moments Jump Strip (Blunders, Misses, Mistakes, Brilliant, Great) */}
      {keyMoments.length > 0 && (
        <div className="space-y-1">
          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
            Key Moments ({keyMoments.length})
          </div>
          <div className="flex max-h-16 flex-wrap gap-1 overflow-y-auto pr-0.5">
            {keyMoments.map((km) => {
              const kmMeta = CLASSIFICATION_META[km.classification];
              const active = currentAnalysis?.ply === km.ply;
              return (
                <button
                  key={km.ply}
                  type="button"
                  onClick={() => onJumpToPly(km.ply)}
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold transition ${
                    active
                      ? 'bg-slate-100 text-slate-950 ring-1 ring-white'
                      : 'bg-[#0d1118] text-slate-200 hover:bg-slate-800'
                  }`}
                  title={`${kmMeta.label}: ${km.move.san}`}
                >
                  <span
                    className="inline-flex h-3.5 min-w-[14px] items-center justify-center rounded-full px-0.5 text-[8px] font-extrabold text-white"
                    style={{ backgroundColor: kmMeta.color }}
                  >
                    {kmMeta.symbol === '📖' ? 'B' : kmMeta.symbol}
                  </span>
                  <span>
                    {km.move.moveNumber}
                    {km.move.color === 'b' ? '...' : '.'}
                    {km.move.san}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
