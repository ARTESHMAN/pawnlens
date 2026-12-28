import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { EN_DICT, FA_DICT, type Language } from './dict';

const LANG_STORAGE_KEY = 'pawnlens:language';

interface I18nContextValue {
  lang: Language;
  dir: 'ltr' | 'rtl';
  t: typeof EN_DICT | typeof FA_DICT;
  setLang: (lang: Language) => void;
  toggleLang: () => void;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  dir: 'ltr',
  t: EN_DICT,
  setLang: () => {},
  toggleLang: () => {},
});

function readStoredLang(): Language {
  try {
    const v = window.localStorage.getItem(LANG_STORAGE_KEY);
    return v === 'fa' ? 'fa' : 'en';
  } catch {
    return 'en';
  }
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>(readStoredLang);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'en' ? 'fa' : 'en');
  }, [lang, setLang]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  }, [lang]);

  const value: I18nContextValue = {
    lang,
    dir: lang === 'fa' ? 'rtl' : 'ltr',
    t: lang === 'fa' ? FA_DICT : EN_DICT,
    setLang,
    toggleLang,
  };

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
