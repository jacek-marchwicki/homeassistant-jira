import type { LanguagePreference, SupportedLocale } from './types.ts';

export interface LocaleDetectionSources {
  kioskLocale?: string | null;
  navigatorLanguages?: readonly string[] | null;
  navigatorLanguage?: string | null;
}

declare global {
  interface Window {
    __KIOSK_APP_LOCALE__?: string;
  }
}

/**
 * Normalizes a BCP-47 language tag (e.g. "pl-PL", "en_GB") to a supported locale,
 * or returns null when unsupported.
 */
export function normalizeLocale(tag?: string | null): SupportedLocale | null {
  if (!tag || typeof tag !== 'string') return null;
  const primary = tag.trim().toLowerCase().split(/[-_]/)[0];
  if (primary === 'pl') return 'pl';
  if (primary === 'en') return 'en';
  return null;
}

/**
 * Returns the canonical BCP-47 tag suitable for Intl formatters.
 */
export function getIntlLocaleTag(locale: SupportedLocale): string {
  return locale === 'pl' ? 'pl-PL' : 'en-US';
}

/**
 * Reads the live browser / Android WebView locale sources.
 */
export function readRuntimeLocaleSources(): LocaleDetectionSources {
  const kioskLocale =
    typeof window !== 'undefined' ? window.__KIOSK_APP_LOCALE__ ?? null : null;
  const navigatorLanguages =
    typeof navigator !== 'undefined' && Array.isArray(navigator.languages)
      ? navigator.languages
      : null;
  const navigatorLanguage =
    typeof navigator !== 'undefined' ? navigator.language ?? null : null;

  return {
    kioskLocale,
    navigatorLanguages,
    navigatorLanguage,
  };
}

/**
 * Detects the best matching system locale following strict priority:
 * 1. Android Kiosk WebView injected locale (`window.__KIOSK_APP_LOCALE__`)
 * 2. `navigator.languages` (first supported match)
 * 3. `navigator.language`
 * 4. Default fallback `'en'`
 */
export function detectSystemLocale(
  sources: LocaleDetectionSources = readRuntimeLocaleSources()
): SupportedLocale {
  const fromKiosk = normalizeLocale(sources.kioskLocale);
  if (fromKiosk) return fromKiosk;

  if (sources.navigatorLanguages) {
    for (const candidate of sources.navigatorLanguages) {
      const normalized = normalizeLocale(candidate);
      if (normalized) return normalized;
    }
  }

  const fromNavigator = normalizeLocale(sources.navigatorLanguage);
  if (fromNavigator) return fromNavigator;

  return 'en';
}

/**
 * Resolves the active locale from the user's preference and runtime locale sources.
 */
export function resolveEffectiveLocale(
  preference: LanguagePreference,
  sources: LocaleDetectionSources = readRuntimeLocaleSources()
): SupportedLocale {
  if (preference === 'en' || preference === 'pl') {
    return preference;
  }
  return detectSystemLocale(sources);
}
