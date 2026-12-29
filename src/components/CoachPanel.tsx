import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Eye,
  Lightbulb,
  Loader2,
  RotateCcw,
  Settings,
  Sparkles,
} from 'lucide-react';
import type { PlyAnalysis } from '../types/chess';
import { CLASSIFICATION_META } from '../types/chess';
import { formatEval } from '../analysis/metrics';
import { detectThreats } from '../analysis/tactics';
import { computePlyCpl } from '../analytics/playerAnalytics';
import { useI18n } from '../i18n';
import {
  PROVIDER_DEFAULTS,
  askLlmCoach,
  readLlmSettings,
  saveLlmSettings,
} from '../coach/llmProviders';
import { buildLocalizedCoachMessage } from '../coach/localizedCoach';
import { getRatingTier, type LlmProviderId, type LlmSettings } from '../coach/types';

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
  const { lang, dir, t } = useI18n();
  const [settings, setSettings] = useState<LlmSettings>(readLlmSettings);
  const [showSettings, setShowSettings] = useState(false);
  const [llmText, setLlmText] = useState<string | null>(null);
  const [llmError, setLlmError] = useState<string | null>(null);
  const [llmLoading, setLlmLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const lastPlyRef = useRef<number | null>(null);

  if (analysis && analysis.ply !== lastPlyRef.current) {
    lastPlyRef.current = analysis.ply;
    if (llmText || llmError) {
      setLlmText(null);
      setLlmError(null);
    }
  }

  const threats = useMemo(() => {
    if (!analysis) return null;
    try {
      return detectThreats(analysis.move.fenAfter);
    } catch {
      return null;
    }
  }, [analysis]);

  const localized = useMemo(() => {
    if (!analysis) return null;
    return buildLocalizedCoachMessage(analysis, lang, settings.playerRating);
  }, [analysis, lang, settings.playerRating]);

  const updateSettings = (patch: Partial<LlmSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveLlmSettings(next);
  };

  const handleAskLlm = async () => {
    if (!analysis) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLlmLoading(true);
    setLlmError(null);
    try {
      const reply = await askLlmCoach(
        {
          analysis,
          lang,
          playerRating: settings.playerRating,
          threats: threats ?? undefined,
        },
        settings,
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setLlmText(reply);
      }
    } catch (err) {
      if (!controller.signal.aborted && (err as Error)?.name !== 'AbortError') {
        setLlmError(err instanceof Error ? err.message : 'AI request failed.');
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLlmLoading(false);
      }
    }
  };

  if (!hasAnyAnalysis) {
    return (
      <div
        dir={dir}
        className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#12161f] px-5 py-10 text-center"
      >
        <Lightbulb className="mb-3 h-8 w-8 text-amber-400/70" />
        <h3 className="text-sm font-semibold text-slate-200">{t.coach.needsAnalysis}</h3>
        <p className="mt-1 max-w-xs text-xs text-slate-400">
          Run Stockfish analysis on the game to unlock position-aware coaching explanations, threat
          detection, and tactical motif tags.
        </p>
      </div>
    );
  }

  if (!analysis || !localized) {
    return (
      <div dir={dir} className="space-y-3">
        <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4">
          <div className="flex items-center gap-2 text-emerald-400">
            <Sparkles className="h-4 w-4" />
            <h3 className="text-sm font-semibold text-slate-100">{t.coach.readyTitle}</h3>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            {lang === 'fa'
              ? 'با کلیدهای جهت‌نما یا کلیک روی هر حرکت، توضیحات مربی و مقایسه با بهترین حرکت را ببینید.'
              : 'Step through moves with arrow keys or click any move to view rating-aware Coach feedback.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onJumpNextMistake}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
        >
          {t.coach.nextMistake}
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const meta = CLASSIFICATION_META[analysis.classification];
  const { coach, move } = analysis;
  const tier = getRatingTier(settings.playerRating);
  const showBetterBox = Boolean(
    analysis.bestMoveUci &&
      analysis.bestMoveSan &&
      analysis.bestMoveUci !== move.uci &&
      localized.betterAlternative,
  );

  return (
    <div dir={dir} className="space-y-3">
      {/* Main Coach Card */}
      <div className="rounded-xl border border-slate-800 bg-[#12161f] p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-base font-extrabold text-white shadow-lg"
              style={{ backgroundColor: meta.color }}
            >
              {meta.symbol === '📖' ? 'B' : meta.symbol}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {move.moveNumber}
                  {move.color === 'b' ? '...' : '.'} {move.san}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.bgClass} ${meta.textClass} ${meta.ringClass}`}
                >
                  {meta.label}
                </span>
              </div>
              <h3 className="mt-1 text-base font-bold leading-snug text-slate-100">
                {localized.headline}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowSettings((s) => !s)}
            className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 transition hover:bg-slate-700"
            title={t.coach.llmSettings}
            aria-label={t.coach.llmSettings}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-200">{localized.summary}</p>
        <p className="mt-2 rounded-lg border border-slate-800 bg-[#0d1118] px-2.5 py-1.5 text-[11px] text-slate-400">
          {localized.ratingTip}
        </p>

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
            <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300">
              {tier === 'beginner'
                ? t.coach.beginner
                : tier === 'intermediate'
                  ? t.coach.intermediate
                  : t.coach.advanced}
            </span>
          </div>
        )}

        {/* Numeric metrics strip */}
        <div className="mt-4 grid grid-cols-4 gap-2 border-t border-slate-800/90 pt-3">
          <div>
            <div className="text-[10px] text-slate-500">Eval Shift</div>
            <div className="font-mono text-xs font-semibold text-slate-200" dir="ltr">
              {formatEval(analysis.evalBefore.lines[0]?.score)} →{' '}
              {formatEval(analysis.evalAfter.lines[0]?.score)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">CPL</div>
            <div
              className={`font-mono text-xs font-semibold ${
                computePlyCpl(analysis) >= 150
                  ? 'text-rose-300'
                  : computePlyCpl(analysis) >= 60
                    ? 'text-amber-300'
                    : 'text-emerald-300'
              }`}
              dir="ltr"
            >
              {computePlyCpl(analysis)} cp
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
              dir="ltr"
            >
              -{analysis.winLoss.toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">Accuracy</div>
            <div className="font-mono text-xs font-semibold text-slate-200" dir="ltr">
              {analysis.accuracy.toFixed(1)}%
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible LLM Settings */}
      {showSettings && (
        <div className="rounded-xl border border-violet-500/30 bg-[#12161f] p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-violet-200">{t.coach.llmSettings}</span>
            <span className="text-[10px] text-slate-500">Stored locally only</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">{t.coach.ratingTier}</label>
              <input
                type="number"
                min={400}
                max={3000}
                step={50}
                value={settings.playerRating}
                onChange={(e) => updateSettings({ playerRating: Number(e.target.value) || 1200 })}
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f15] px-2 py-1 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">Provider</label>
              <select
                value={settings.provider}
                onChange={(e) => {
                  const p = e.target.value as LlmProviderId;
                  updateSettings({
                    provider: p,
                    baseUrl: PROVIDER_DEFAULTS[p].baseUrl,
                    model: PROVIDER_DEFAULTS[p].model,
                  });
                }}
                className="w-full rounded-lg border border-slate-700 bg-[#0c0f15] px-2 py-1 text-xs text-slate-100"
              >
                {Object.entries(PROVIDER_DEFAULTS).map(([id, meta]) => (
                  <option key={id} value={id}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {settings.provider !== 'none' && (
            <div className="space-y-1.5">
              {PROVIDER_DEFAULTS[settings.provider].requiresKey && (
                <input
                  type="password"
                  value={settings.apiKey}
                  onChange={(e) => updateSettings({ apiKey: e.target.value })}
                  placeholder="Enter your API key (never hardcoded)"
                  className="w-full rounded-lg border border-slate-700 bg-[#0c0f15] px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
                />
              )}
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={settings.baseUrl}
                  onChange={(e) => updateSettings({ baseUrl: e.target.value })}
                  placeholder="Base URL"
                  className="rounded-lg border border-slate-700 bg-[#0c0f15] px-2 py-1 font-mono text-[10px] text-slate-100"
                />
                <input
                  type="text"
                  value={settings.model}
                  onChange={(e) => updateSettings({ model: e.target.value })}
                  placeholder="Model name"
                  className="rounded-lg border border-slate-700 bg-[#0c0f15] px-2 py-1 font-mono text-[10px] text-slate-100"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Ask AI Coach Button & Reply */}
      {settings.provider !== 'none' && (
        <div className="space-y-2">
          <button
            type="button"
            disabled={llmLoading}
            onClick={() => void handleAskLlm()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-violet-500/40 bg-violet-500/15 px-3 py-2 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-50"
          >
            {llmLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {t.coach.askLlm} ({settings.model || settings.provider})
          </button>
          {llmError && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-[11px] text-rose-200">
              {llmError}
            </div>
          )}
          {llmText && (
            <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-3 text-xs leading-relaxed text-violet-100">
              {llmText}
            </div>
          )}
        </div>
      )}

      {/* Threat Alert + Structural Board Threats */}
      {(localized.threat || threats?.mateInOneThreat || threats?.pins.length || threats?.backRankWeakness) && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-rose-300">
            <AlertTriangle className="h-3.5 w-3.5" />
            {t.coach.opponentThreat}
          </div>
          {localized.threat && (
            <p className="text-xs leading-relaxed text-rose-100/90">{localized.threat}</p>
          )}
          {threats?.mateInOneThreat && (
            <p className="text-[11px] font-mono text-rose-200">
              Mate-in-1 threat: {threats.mateInOneThreat}
            </p>
          )}
          {threats?.pins.map((p) => (
            <p key={`${p.pinnedSquare}-${p.pinnerSquare}`} className="text-[11px] text-rose-200">
              Pin detected: {p.pinnedType.toUpperCase()} on {p.pinnedSquare} pinned by{' '}
              {p.pinnerType.toUpperCase()} on {p.pinnerSquare}
            </p>
          ))}
          {threats?.backRankWeakness && (
            <p className="text-[11px] text-rose-200">Back-rank weakness (limited king escape).</p>
          )}
        </div>
      )}

      {/* Better Move Box */}
      {showBetterBox && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
            <Lightbulb className="h-3.5 w-3.5" />
            {t.coach.betterAlternative}: {analysis.bestMoveSan}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-emerald-100/90">
            {localized.betterAlternative}
          </p>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              onClick={onPreviewBeforePosition}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
            >
              <Eye className="h-3.5 w-3.5" />
              {t.coach.showIdeaArrow}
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
          {t.coach.prevMistake}
        </button>
        <button
          type="button"
          onClick={onJumpNextMistake}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
        >
          {t.coach.nextMistake}
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={onStartRetry}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/25"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        {t.coach.practiceMistakes}
      </button>
    </div>
  );
}
