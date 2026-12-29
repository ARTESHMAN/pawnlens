export type BoardThemeId = 'classic-green' | 'tournament-blue' | 'walnut-wood' | 'midnight-slate';

export interface BoardTheme {
  id: BoardThemeId;
  label: string;
  light: string;
  dark: string;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  'classic-green': {
    id: 'classic-green',
    label: 'Classic Green',
    light: '#ebecd0',
    dark: '#739552',
  },
  'tournament-blue': {
    id: 'tournament-blue',
    label: 'Tournament Blue',
    light: '#e2e8f0',
    dark: '#5b82a6',
  },
  'walnut-wood': {
    id: 'walnut-wood',
    label: 'Walnut Wood',
    light: '#f0d9b5',
    dark: '#b58863',
  },
  'midnight-slate': {
    id: 'midnight-slate',
    label: 'Midnight Slate',
    light: '#cbd5e1',
    dark: '#475569',
  },
};

export interface BoardSettings {
  theme: BoardThemeId;
  animations: boolean;
  showLegalMovesBar: boolean;
}

const STORAGE_KEY = 'pawnlens:board-settings';

export const DEFAULT_BOARD_SETTINGS: BoardSettings = {
  theme: 'classic-green',
  animations: true,
  showLegalMovesBar: true,
};

export function readBoardSettings(): BoardSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_BOARD_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_BOARD_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<BoardSettings>;
    const theme: BoardThemeId =
      parsed.theme && parsed.theme in BOARD_THEMES ? parsed.theme : DEFAULT_BOARD_SETTINGS.theme;
    return {
      theme,
      animations: parsed.animations ?? DEFAULT_BOARD_SETTINGS.animations,
      showLegalMovesBar: parsed.showLegalMovesBar ?? DEFAULT_BOARD_SETTINGS.showLegalMovesBar,
    };
  } catch {
    return { ...DEFAULT_BOARD_SETTINGS };
  }
}

export function saveBoardSettings(settings: BoardSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent('pawnlens:board-settings-changed', { detail: settings }));
  } catch {
    // ignore storage errors
  }
}
