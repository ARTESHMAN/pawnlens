import type { AciMoveSuggestion, PlyAnalysis } from '../types/chess';
import type { Language } from '../i18n/dict';
import type { ThreatSummary } from '../analysis/tactics';

export type LlmProviderId =
  | 'none'
  | 'openai-compatible'
  | 'gemini'
  | 'anthropic'
  | 'ollama';

export type RatingTier = 'beginner' | 'intermediate' | 'advanced';

export interface LlmSettings {
  provider: LlmProviderId;
  /** User-supplied key stored ONLY in browser localStorage. Never hardcoded. */
  apiKey: string;
  baseUrl: string;
  model: string;
  playerRating: number;
}

export interface CoachContext {
  analysis: PlyAnalysis;
  lang: Language;
  playerRating: number;
  threats?: ThreatSummary;
  aciTopMoves?: AciMoveSuggestion[];
  /** Optional recent move history (SAN) leading up to this position */
  previousMoves?: string[];
  /** Optional recurring weakness motifs from the player's past analyzed games */
  historicalMistakes?: string[];
}

export const DEFAULT_LLM_SETTINGS: LlmSettings = {
  provider: 'none',
  apiKey: '',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  playerRating: 1200,
};

export function getRatingTier(rating: number): RatingTier {
  if (rating < 1200) return 'beginner';
  if (rating < 1700) return 'intermediate';
  return 'advanced';
}
