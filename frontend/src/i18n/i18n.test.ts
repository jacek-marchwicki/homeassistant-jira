import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from './locales/en.ts';
import { pl } from './locales/pl.ts';
import {
  detectSystemLocale,
  getIntlLocaleTag,
  normalizeLocale,
  resolveEffectiveLocale,
} from './locale.ts';
import {
  interpolate,
  translate,
  translateIssueType,
  translatePlural,
  translatePriority,
  translateStatus,
} from './translate.ts';
import {
  LANGUAGE_STORAGE_KEY,
  useI18nStore,
} from './i18nStore.ts';

function extractPlaceholders(text: string): string[] {
  const matches = text.match(/\{\{[^}]+\}\}/g) || [];
  return [...new Set(matches)].sort();
}

describe('i18n locale normalization & resolution', () => {
  it('normalizes supported BCP-47 language tags and returns null for unsupported ones', () => {
    expect(normalizeLocale('en')).toBe('en');
    expect(normalizeLocale('en-US')).toBe('en');
    expect(normalizeLocale('EN_gb')).toBe('en');
    expect(normalizeLocale('pl')).toBe('pl');
    expect(normalizeLocale('pl-PL')).toBe('pl');
    expect(normalizeLocale('PL')).toBe('pl');
    expect(normalizeLocale('de-DE')).toBeNull();
    expect(normalizeLocale('')).toBeNull();
    expect(normalizeLocale(null)).toBeNull();
    expect(normalizeLocale(undefined)).toBeNull();
  });

  it('resolves Intl locale tags for supported locales', () => {
    expect(getIntlLocaleTag('en')).toBe('en-US');
    expect(getIntlLocaleTag('pl')).toBe('pl-PL');
  });

  it('follows strict priority: kioskLocale > navigator.languages > navigator.language > en fallback', () => {
    expect(
      detectSystemLocale({
        kioskLocale: 'pl-PL',
        navigatorLanguages: ['en-US'],
        navigatorLanguage: 'en-US',
      })
    ).toBe('pl');

    expect(
      detectSystemLocale({
        kioskLocale: 'de-DE',
        navigatorLanguages: ['fr-FR', 'pl-PL', 'en-US'],
        navigatorLanguage: 'en-US',
      })
    ).toBe('pl');

    expect(
      detectSystemLocale({
        kioskLocale: null,
        navigatorLanguages: ['de-DE'],
        navigatorLanguage: 'pl',
      })
    ).toBe('pl');

    expect(
      detectSystemLocale({
        kioskLocale: null,
        navigatorLanguages: ['ja-JP', 'fr-FR'],
        navigatorLanguage: 'es-ES',
      })
    ).toBe('en');
  });

  it('prefers explicit language override over system detection', () => {
    const sources = { kioskLocale: 'pl', navigatorLanguages: ['pl-PL'], navigatorLanguage: 'pl' };
    expect(resolveEffectiveLocale('en', sources)).toBe('en');
    expect(resolveEffectiveLocale('pl', { kioskLocale: 'en', navigatorLanguages: ['en-US'] })).toBe('pl');
    expect(resolveEffectiveLocale('system', sources)).toBe('pl');
  });
});

describe('i18n translation, interpolation & pluralization', () => {
  it('interpolates {{param}} placeholders safely', () => {
    expect(interpolate('Hello {{name}}, {{count}} left', { name: 'Jacek', count: 3 })).toBe(
      'Hello Jacek, 3 left'
    );
    expect(interpolate('No params here')).toBe('No params here');
  });

  it('translates English and Polish plural forms accurately with Intl.PluralRules', () => {
    expect(translatePlural('en', 'plural.task', 0, { count: 0 })).toBe('0 tasks');
    expect(translatePlural('en', 'plural.task', 1, { count: 1 })).toBe('1 task');
    expect(translatePlural('en', 'plural.task', 2, { count: 2 })).toBe('2 tasks');
    expect(translatePlural('en', 'plural.task', 5, { count: 5 })).toBe('5 tasks');

    expect(translatePlural('pl', 'plural.task', 0, { count: 0 })).toBe('0 zadań');
    expect(translatePlural('pl', 'plural.task', 1, { count: 1 })).toBe('1 zadanie');
    expect(translatePlural('pl', 'plural.task', 2, { count: 2 })).toBe('2 zadania');
    expect(translatePlural('pl', 'plural.task', 4, { count: 4 })).toBe('4 zadania');
    expect(translatePlural('pl', 'plural.task', 5, { count: 5 })).toBe('5 zadań');
    expect(translatePlural('pl', 'plural.task', 12, { count: 12 })).toBe('12 zadań');
    expect(translatePlural('pl', 'plural.task', 14, { count: 14 })).toBe('14 zadań');
    expect(translatePlural('pl', 'plural.task', 22, { count: 22 })).toBe('22 zadania');
    expect(translatePlural('pl', 'plural.task', 25, { count: 25 })).toBe('25 zadań');
  });

  it('translates standard Jira priorities, issue types, and statuses while passing through custom statuses', () => {
    expect(translatePriority('pl', 'highest')).toBe('Najwyższy');
    expect(translatePriority('en', 'highest')).toBe('Highest');
    expect(translateIssueType('pl', 'task')).toBe('Zadanie');
    expect(translateIssueType('en', 'bug')).toBe('Bug');
    expect(translateStatus('pl', 'To Do')).toBe('Do zrobienia');
    expect(translateStatus('pl', 'In Progress')).toBe('W toku');
    expect(translateStatus('pl', 'Done')).toBe('Gotowe');
    expect(translateStatus('pl', 'Backlog')).toBe('Backlog');
    expect(translateStatus('pl', 'Custom Family Column')).toBe('Custom Family Column');
    // Bidirectional: Polish Jira statuses translate to English when UI is in English
    expect(translateStatus('en', 'Do zrobienia')).toBe('To Do');
    expect(translateStatus('en', 'W toku')).toBe('In Progress');
    expect(translateStatus('en', 'W przeglądzie')).toBe('In Review');
    expect(translateStatus('en', 'Gotowe')).toBe('Done');
    expect(translateStatus('en', 'Ukończone')).toBe('Done');
    expect(translateStatus('en', 'Zablokowane')).toBe('Blocked');
    expect(translateStatus('pl', 'Gotowe')).toBe('Gotowe');
  });

  it('guarantees 100% key parity, non-empty values, and matching placeholders between en and pl', () => {
    const enKeys = Object.keys(en).sort();
    const plKeys = Object.keys(pl).sort();

    expect(plKeys).toEqual(enKeys);

    for (const key of enKeys) {
      const enVal = en[key as keyof typeof en];
      const plVal = pl[key as keyof typeof pl];

      expect(enVal.trim().length, `Empty EN translation for key "${key}"`).toBeGreaterThan(0);
      expect(plVal.trim().length, `Empty PL translation for key "${key}"`).toBeGreaterThan(0);
      expect(
        extractPlaceholders(plVal),
        `Placeholder mismatch for key "${key}"`
      ).toEqual(extractPlaceholders(enVal));
    }
  });
});

describe('i18nStore reactivity, persistence, offline safety & Android WebView bridge', () => {
  beforeEach(() => {
    localStorage.clear();
    delete (window as unknown as Record<string, unknown>).__KIOSK_APP_LOCALE__;
    useI18nStore.getState().resetForTesting();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as unknown as Record<string, unknown>).__KIOSK_APP_LOCALE__;
  });

  it('defaults to system preference and updates document.documentElement.lang synchronously while offline', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network offline'));

    expect(useI18nStore.getState().preference).toBe('system');

    const start = performance.now();
    useI18nStore.getState().setPreference('pl');
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(50);
    expect(useI18nStore.getState().preference).toBe('pl');
    expect(useI18nStore.getState().locale).toBe('pl');
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('pl');
    expect(document.documentElement.lang).toBe('pl');
    expect(localStorage.getItem('ha_jira_offline_outbox_v1')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reacts immediately to Android WebView kiosk-locale-change events when in system mode', () => {
    useI18nStore.getState().setPreference('system');

    (window as unknown as Record<string, unknown>).__KIOSK_APP_LOCALE__ = 'pl';
    window.dispatchEvent(new CustomEvent('kiosk-locale-change', { detail: { locale: 'pl' } }));

    expect(useI18nStore.getState().locale).toBe('pl');
    expect(useI18nStore.getState().systemLocale).toBe('pl');
    expect(document.documentElement.lang).toBe('pl');

    // Explicit user override ignores kiosk-locale-change for effective locale
    useI18nStore.getState().setPreference('en');
    (window as unknown as Record<string, unknown>).__KIOSK_APP_LOCALE__ = 'pl';
    window.dispatchEvent(new CustomEvent('kiosk-locale-change', { detail: { locale: 'pl' } }));
    expect(useI18nStore.getState().locale).toBe('en');
  });

  it('translates via translate() helper', () => {
    expect(translate('en', 'settings.title')).toBe('Settings');
    expect(translate('pl', 'settings.title')).toBe('Ustawienia');
  });
});
