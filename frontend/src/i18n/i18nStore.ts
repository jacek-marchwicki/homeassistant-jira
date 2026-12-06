import { create } from 'zustand';
import {
  detectSystemLocale,
  resolveEffectiveLocale,
} from './locale.ts';
import type { LanguagePreference, SupportedLocale } from './types.ts';

export const LANGUAGE_STORAGE_KEY = 'ha_jira_language_v1';

function readPersistedPreference(): LanguagePreference {
  try {
    if (typeof localStorage === 'undefined') return 'system';
    const raw = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (raw === 'en' || raw === 'pl' || raw === 'system') {
      return raw;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return 'system';
}

function persistPreference(pref: LanguagePreference): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (pref === 'system') {
      localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    } else {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, pref);
    }
  } catch {
    // Ignore storage quota or private mode errors
  }
}

function applyDocumentLang(locale: SupportedLocale): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = locale;
  }
}

export interface I18nState {
  preference: LanguagePreference;
  systemLocale: SupportedLocale;
  locale: SupportedLocale;
  setPreference: (preference: LanguagePreference) => void;
  refreshSystemLocale: () => void;
  resetForTesting: () => void;
}

const initialPreference = readPersistedPreference();
const initialSystemLocale = detectSystemLocale();
const initialEffectiveLocale = resolveEffectiveLocale(initialPreference);
applyDocumentLang(initialEffectiveLocale);

export const useI18nStore = create<I18nState>((set, get) => ({
  preference: initialPreference,
  systemLocale: initialSystemLocale,
  locale: initialEffectiveLocale,

  setPreference: (preference: LanguagePreference) => {
    persistPreference(preference);
    const systemLocale = detectSystemLocale();
    const locale = resolveEffectiveLocale(preference);
    applyDocumentLang(locale);
    set({ preference, systemLocale, locale });
  },

  refreshSystemLocale: () => {
    const preference = get().preference;
    const systemLocale = detectSystemLocale();
    const locale = resolveEffectiveLocale(preference);
    applyDocumentLang(locale);
    set({ systemLocale, locale });
  },

  resetForTesting: () => {
    persistPreference('system');
    const systemLocale = detectSystemLocale();
    const locale = resolveEffectiveLocale('system');
    applyDocumentLang(locale);
    set({ preference: 'system', systemLocale, locale });
  },
}));

if (typeof window !== 'undefined') {
  const handleLocaleUpdate = () => {
    useI18nStore.getState().refreshSystemLocale();
  };
  window.addEventListener('languagechange', handleLocaleUpdate);
  window.addEventListener('kiosk-locale-change', handleLocaleUpdate);
}
