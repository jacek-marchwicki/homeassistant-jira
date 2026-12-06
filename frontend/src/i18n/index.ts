import { useCallback } from 'react';
import { getIntlLocaleTag } from './locale.ts';
import { useI18nStore } from './i18nStore.ts';
import {
  translate,
  translateIssueType,
  translatePlural,
  translatePriority,
  translateStatus,
} from './translate.ts';
import type {
  LanguagePreference,
  SupportedLocale,
  TranslationKey,
  TranslationParams,
} from './types.ts';

export type {
  LanguagePreference,
  SupportedLocale,
  TranslationDictionary,
  TranslationKey,
  TranslationParams,
} from './types.ts';
export {
  detectSystemLocale,
  getIntlLocaleTag,
  normalizeLocale,
  resolveEffectiveLocale,
} from './locale.ts';
export { LANGUAGE_STORAGE_KEY, useI18nStore } from './i18nStore.ts';
export {
  interpolate,
  translate,
  translateIssueType,
  translatePlural,
  translatePriority,
  translateStatus,
} from './translate.ts';

/**
 * Imperative translation helper for non-React modules (e.g. Zustand actions).
 */
export function t(key: TranslationKey, params?: TranslationParams): string {
  return translate(useI18nStore.getState().locale, key, params);
}

/**
 * Imperative pluralized translation helper for non-React modules.
 */
export function tp(
  baseKey: string,
  count: number,
  params?: TranslationParams
): string {
  return translatePlural(useI18nStore.getState().locale, baseKey, count, params);
}

export interface UseTranslationResult {
  locale: SupportedLocale;
  intlLocale: string;
  preference: LanguagePreference;
  systemLocale: SupportedLocale;
  setPreference: (preference: LanguagePreference) => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;
  tp: (baseKey: string, count: number, params?: TranslationParams) => string;
  formatDate: (date: Date, options?: Intl.DateTimeFormatOptions) => string;
  formatTime: (date: Date, options?: Intl.DateTimeFormatOptions) => string;
  translatePriority: (priority: string) => string;
  translateIssueType: (issueType: string) => string;
  translateStatus: (statusName: string) => string;
}

/**
 * React hook subscribed to the active UI locale.
 */
export function useTranslation(): UseTranslationResult {
  const locale = useI18nStore((s) => s.locale);
  const preference = useI18nStore((s) => s.preference);
  const systemLocale = useI18nStore((s) => s.systemLocale);
  const setPreference = useI18nStore((s) => s.setPreference);
  const intlLocale = getIntlLocaleTag(locale);

  const boundT = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(locale, key, params),
    [locale]
  );

  const boundTp = useCallback(
    (baseKey: string, count: number, params?: TranslationParams) =>
      translatePlural(locale, baseKey, count, params),
    [locale]
  );

  const formatDate = useCallback(
    (date: Date, options?: Intl.DateTimeFormatOptions) =>
      date.toLocaleDateString(intlLocale, options),
    [intlLocale]
  );

  const formatTime = useCallback(
    (date: Date, options?: Intl.DateTimeFormatOptions) =>
      date.toLocaleTimeString(intlLocale, options),
    [intlLocale]
  );

  const boundPriority = useCallback(
    (priority: string) => translatePriority(locale, priority),
    [locale]
  );

  const boundIssueType = useCallback(
    (issueType: string) => translateIssueType(locale, issueType),
    [locale]
  );

  const boundStatus = useCallback(
    (statusName: string) => translateStatus(locale, statusName),
    [locale]
  );

  return {
    locale,
    intlLocale,
    preference,
    systemLocale,
    setPreference,
    t: boundT,
    tp: boundTp,
    formatDate,
    formatTime,
    translatePriority: boundPriority,
    translateIssueType: boundIssueType,
    translateStatus: boundStatus,
  };
}
