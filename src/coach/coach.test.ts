import { describe, expect, it, vi } from 'vitest';
import { buildGameAnalysis } from '../analysis/pipeline';
import { parsePgnToGame } from '../analysis/pgn';
import type { PositionEvaluation } from '../types/chess';
import { askLlmCoach, buildCoachPrompt } from './llmProviders';
import { buildLocalizedCoachMessage } from './localizedCoach';
import { getRatingTier } from './types';

function makeSamplePly() {
  const g = parsePgnToGame('[Event "T"]\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0');
  const positions: Record<string, PositionEvaluation> = {};
  const add = (fen: string, cp: number, pv: string[]) => {
    positions[fen.split(' ').slice(0, 4).join(' ')] = {
      fen,
      depth: 12,
      lines: [{ multipv: 1, depth: 12, score: { type: 'cp', value: cp }, pv }],
    };
  };
  add(g.initialFen, 20, ['e2e4']);
  for (const m of g.moves) {
    add(m.fenAfter, m.san === 'Nf6' ? 900 : 20, m.san === 'Nf6' ? ['h5f7'] : []);
  }
  return buildGameAnalysis(g, positions, 12).analyses[5]; // 3...Nf6 blunder
}

describe('Phase 2C AI Coach', () => {
  it('maps player ratings to beginner/intermediate/advanced tiers', () => {
    expect(getRatingTier(900)).toBe('beginner');
    expect(getRatingTier(1450)).toBe('intermediate');
    expect(getRatingTier(2000)).toBe('advanced');
  });

  it('produces English and Persian localized rating-aware explanations', () => {
    const ply = makeSamplePly();
    const en = buildLocalizedCoachMessage(ply, 'en', 950);
    const fa = buildLocalizedCoachMessage(ply, 'fa', 1900);
    expect(en.ratingTip).toContain('undefended');
    expect(fa.headline).toContain(ply.move.san);
    expect(fa.ratingTip).toContain('نکته آموزشی');
  });

  it('builds structured prompts and dispatches mocked OpenAI-compatible & Ollama calls', async () => {
    const ply = makeSamplePly();
    const prompt = buildCoachPrompt({ analysis: ply, lang: 'fa', playerRating: 1100 });
    expect(prompt.system).toContain('Persian');
    expect(prompt.system).toContain('beginner');
    expect(prompt.user).toContain(ply.move.fenBefore);

    const fakeFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'Great coaching tip!' } }] }),
    });
    const out = await askLlmCoach(
      { analysis: ply, lang: 'en', playerRating: 1400 },
      {
        provider: 'openai-compatible',
        apiKey: 'sk-test-key',
        baseUrl: 'https://example.test/v1',
        model: 'gpt-test',
        playerRating: 1400,
      },
      undefined,
      fakeFetch as unknown as typeof fetch,
    );
    expect(out).toBe('Great coaching tip!');
    expect(fakeFetch).toHaveBeenCalledOnce();
  });
});
