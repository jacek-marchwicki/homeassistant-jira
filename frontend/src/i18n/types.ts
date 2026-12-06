import type { en } from './locales/en.ts';

export type SupportedLocale = 'en' | 'pl';

export type LanguagePreference = 'system' | SupportedLocale;

export type TranslationKey = keyof typeof en;

export type TranslationDictionary = Record<TranslationKey, string>;

export type TranslationParams = Record<string, string | number>;
