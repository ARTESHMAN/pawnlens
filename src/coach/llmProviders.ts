import { formatEval } from '../analysis/metrics';
import { uciPvToSan } from '../analysis/pgn';
import {
  DEFAULT_LLM_SETTINGS,
  getRatingTier,
  type CoachContext,
  type LlmProviderId,
  type LlmSettings,
} from './types';

const LLM_SETTINGS_KEY = 'pawnlens:llm-settings';

export const PROVIDER_DEFAULTS: Record<
  LlmProviderId,
  { label: string; baseUrl: string; model: string; requiresKey: boolean }
> = {
  none: { label: 'Offline Rule-Based Coach', baseUrl: '', model: '', requiresKey: false },
  'openai-compatible': {
    label: 'OpenAI-Compatible (OpenAI / OpenRouter / Groq)',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    requiresKey: true,
  },
  gemini: {
    label: 'Google Gemini API',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.0-flash',
    requiresKey: true,
  },
  anthropic: {
    label: 'Anthropic Claude API',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-3-5-haiku-latest',
    requiresKey: true,
  },
  ollama: {
    label: 'Local Ollama (No API Key)',
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2',
    requiresKey: false,
  },
};

export function readLlmSettings(): LlmSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_LLM_SETTINGS };
  try {
    const raw = window.localStorage.getItem(LLM_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_LLM_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<LlmSettings>;
    return {
      provider: (parsed.provider as LlmProviderId) || 'none',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : DEFAULT_LLM_SETTINGS.baseUrl,
      model: typeof parsed.model === 'string' ? parsed.model : DEFAULT_LLM_SETTINGS.model,
      playerRating: Number.isFinite(Number(parsed.playerRating))
        ? Number(parsed.playerRating)
        : 1200,
    };
  } catch {
    return { ...DEFAULT_LLM_SETTINGS };
  }
}

export function saveLlmSettings(settings: LlmSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LLM_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

/**
 * Builds a structured, rating-calibrated prompt in English or Persian (Farsi).
 */
export function buildCoachPrompt(ctx: CoachContext): { system: string; user: string } {
  const { analysis, lang, playerRating, threats, aciTopMoves, previousMoves, historicalMistakes } = ctx;
  const tier = getRatingTier(playerRating);
  const { move } = analysis;

  const evalBefore = formatEval(analysis.evalBefore.lines[0]?.score);
  const evalAfter = formatEval(analysis.evalAfter.lines[0]?.score);
  const bestPv = uciPvToSan(move.fenBefore, analysis.evalBefore.lines[0]?.pv ?? [], 6).join(' ');
  const altPvs = analysis.evalBefore.lines
    .slice(1, 3)
    .map((l, i) => {
      const sanLine = uciPvToSan(move.fenBefore, l.pv ?? [], 5).join(' ');
      return sanLine ? `PV${i + 2} (${formatEval(l.score)}): ${sanLine}` : '';
    })
    .filter(Boolean);
  const replyPv = uciPvToSan(move.fenAfter, analysis.evalAfter.lines[0]?.pv ?? [], 6).join(' ');

  const langRule =
    lang === 'fa'
      ? 'Respond strictly in clear, natural Persian (Farsi). Keep algebraic move notation (like Nf3, Qxh7+) in standard Latin SAN.'
      : 'Respond strictly in concise, clear English.';

  const tierRule =
    tier === 'beginner'
      ? 'The student is a beginner (<1200 Elo). Keep explanations very simple, avoid heavy jargon, and focus on piece safety, hanging pieces, checks, and basic goals.'
      : tier === 'intermediate'
        ? 'The student is intermediate (1200–1700 Elo). Explain concrete tactical motifs, opponent threats, and practical plans clearly.'
        : 'The student is advanced (1700+ Elo). Give crisp positional/tactical nuance, candidate move comparisons, and key calculation ideas.';

  const system = [
    'You are an expert, encouraging chess coach reviewing a completed game.',
    langRule,
    tierRule,
    'Limit your response to 3–5 concise sentences with clear takeaways. Stockfish evaluations provided are ground truth: never invent evaluations or illegal moves.',
  ].join(' ');

  const threatNotes: string[] = [];
  if (threats?.mateInOneThreat) threatNotes.push(`Mate-in-1 threat: ${threats.mateInOneThreat}`);
  if (threats?.backRankWeakness) threatNotes.push('Back-rank weakness present');
  if (threats?.pins.length) {
    threatNotes.push(
      `Pins: ${threats.pins.map((p) => `${p.pinnedType} on ${p.pinnedSquare} pinned by ${p.pinnerType} on ${p.pinnerSquare}`).join('; ')}`,
    );
  }

  const lines = [
    `Position FEN (before move): ${move.fenBefore}`,
    previousMoves?.length ? `Recent moves: ${previousMoves.slice(-10).join(' ')}` : '',
    `Played move: ${move.moveNumber}${move.color === 'b' ? '...' : '.'} ${move.san} (classification: ${analysis.classification})`,
    `Evaluation shift: ${evalBefore} -> ${evalAfter} (win% lost: ${analysis.winLoss.toFixed(1)}%)`,
    `Engine best move: ${analysis.bestMoveSan ?? 'N/A'} (PV: ${bestPv || 'N/A'})`,
    altPvs.length ? `Candidate variations: ${altPvs.join(' | ')}` : '',
    `Opponent top reply after played move: ${replyPv || 'N/A'}`,
    `Detected rule tags: ${analysis.coach.tags.join(', ') || 'None'}`,
    threatNotes.length ? `Board threats: ${threatNotes.join(' | ')}` : '',
    historicalMistakes?.length
      ? `Player's recurring historical mistakes: ${historicalMistakes.slice(0, 4).join(', ')}`
      : '',
    aciTopMoves?.length
      ? `ACI v3 neural policy top moves: ${aciTopMoves.map((m) => `${m.san} (${(m.prob * 100).toFixed(0)}%)`).join(', ')}`
      : '',
    'Explain why the played move succeeded or failed and what practical lesson the player should remember.',
  ].filter(Boolean);

  return { system, user: lines.join('\n') };
}

/**
 * Calls the configured user-supplied LLM provider. Never uses hardcoded keys.
 */
export async function askLlmCoach(
  ctx: CoachContext,
  settings: LlmSettings,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  if (settings.provider === 'none') {
    throw new Error('Select an AI provider in AI Settings first.');
  }
  const meta = PROVIDER_DEFAULTS[settings.provider];
  if (meta.requiresKey && !settings.apiKey.trim()) {
    throw new Error(`API key is required for ${meta.label}. Configure it in AI Settings.`);
  }

  const { system, user } = buildCoachPrompt(ctx);
  const base = (settings.baseUrl || meta.baseUrl).replace(/\/+$/, '');
  const model = settings.model.trim() || meta.model;

  if (settings.provider === 'openai-compatible') {
    const res = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        max_tokens: 320,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal,
    });
    if (!res.ok) throw new Error(`Provider returned HTTP ${res.status}.`);
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('Empty response from AI provider.');
    return text;
  }

  if (settings.provider === 'gemini') {
    const res = await fetchImpl(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': settings.apiKey.trim(),
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 320 },
      }),
      signal,
    });
    if (!res.ok) throw new Error(`Gemini returned HTTP ${res.status}.`);
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) throw new Error('Empty response from Gemini.');
    return text;
  }

  if (settings.provider === 'anthropic') {
    const res = await fetchImpl(`${base}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': settings.apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 320,
        system,
        messages: [{ role: 'user', content: user }],
      }),
      signal,
    });
    if (!res.ok) throw new Error(`Anthropic returned HTTP ${res.status}.`);
    const json = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = json.content?.find((c) => c.type === 'text')?.text?.trim();
    if (!text) throw new Error('Empty response from Anthropic.');
    return text;
  }

  // Local Ollama
  const res = await fetchImpl(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
    signal,
  });
  if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}. Is Ollama running locally?`);
  const json = (await res.json()) as { message?: { content?: string } };
  const text = json.message?.content?.trim();
  if (!text) throw new Error('Empty response from Ollama.');
  return text;
}
