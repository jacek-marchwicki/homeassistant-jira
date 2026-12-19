import type { JiraIssueType, JiraPriority } from '../types/jira.ts';
import { en } from './locales/en.ts';
import { pl } from './locales/pl.ts';
import type {
  SupportedLocale,
  TranslationDictionary,
  TranslationKey,
  TranslationParams,
} from './types.ts';

const DICTIONARIES: Record<SupportedLocale, TranslationDictionary> = {
  en,
  pl,
};

const pluralRulesCache: Partial<Record<SupportedLocale, Intl.PluralRules>> = {};

function getPluralRules(locale: SupportedLocale): Intl.PluralRules {
  let rules = pluralRulesCache[locale];
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRulesCache[locale] = rules;
  }
  return rules;
}

/**
 * Replaces `{{key}}` placeholders with provided parameter values.
 */
export function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const value = params[key];
    return value !== undefined && value !== null ? String(value) : match;
  });
}

/**
 * Looks up a translation key in the specified locale (falling back to English)
 * and interpolates any `{{param}}` placeholders.
 */
export function translate(
  locale: SupportedLocale,
  key: TranslationKey,
  params?: TranslationParams
): string {
  const dict = DICTIONARIES[locale] ?? en;
  const template = dict[key] ?? en[key] ?? key;
  return interpolate(template, params);
}

/**
 * Selects the appropriate plural form (`one` | `few` | `many` | `other`) via
 * `Intl.PluralRules` and interpolates `{{count}}` plus any extra parameters.
 */
export function translatePlural(
  locale: SupportedLocale,
  baseKey: string,
  count: number,
  params?: TranslationParams
): string {
  const category = getPluralRules(locale).select(count);
  const dict = DICTIONARIES[locale] as Record<string, string>;
  const enDict = en as Record<string, string>;
  const specificKey = `${baseKey}.${category}`;
  const fallbackKey = `${baseKey}.other`;
  const template =
    dict[specificKey] ??
    dict[fallbackKey] ??
    enDict[specificKey] ??
    enDict[fallbackKey] ??
    baseKey;
  return interpolate(template, { count, ...params });
}

const PRIORITY_KEY_MAP: Record<JiraPriority, TranslationKey> = {
  highest: 'priority.highest',
  high: 'priority.high',
  medium: 'priority.medium',
  low: 'priority.low',
  lowest: 'priority.lowest',
};

export function translatePriority(locale: SupportedLocale, priority: string): string {
  const normalized = priority.trim().toLowerCase() as JiraPriority;
  const key = PRIORITY_KEY_MAP[normalized];
  return key ? translate(locale, key) : priority;
}

const ISSUE_TYPE_KEY_MAP: Record<JiraIssueType, TranslationKey> = {
  story: 'issueType.story',
  task: 'issueType.task',
  bug: 'issueType.bug',
  epic: 'issueType.epic',
  subtask: 'issueType.subtask',
};

export function translateIssueType(locale: SupportedLocale, issueType: string): string {
  const normalized = issueType.trim().toLowerCase() as JiraIssueType;
  const key = ISSUE_TYPE_KEY_MAP[normalized];
  return key ? translate(locale, key) : issueType;
}

const STANDARD_STATUS_KEY_MAP: Record<string, TranslationKey> = {
  backlog: 'status.backlog',
  ready: 'status.ready',
  'gotowe do realizacji': 'status.ready',
  'to do': 'status.todo',
  todo: 'status.todo',
  'do zrobienia': 'status.todo',
  'in progress': 'status.inProgress',
  'in-progress': 'status.inProgress',
  inprogress: 'status.inProgress',
  'w toku': 'status.inProgress',
  'w trakcie': 'status.inProgress',
  'in review': 'status.inReview',
  'in-review': 'status.inReview',
  inreview: 'status.inReview',
  'w przeglądzie': 'status.inReview',
  'w przegladzie': 'status.inReview',
  done: 'status.done',
  gotowe: 'status.done',
  ukończone: 'status.done',
  ukonczone: 'status.done',
  zrobione: 'status.done',
  blocked: 'status.blocked',
  zablokowane: 'status.blocked',
};

/**
 * Translates known standard English Jira status names for UI display,
 * while passing custom workflow status names through untouched.
 */
export function translateStatus(locale: SupportedLocale, statusName: string): string {
  if (!statusName) return statusName;
  const key = STANDARD_STATUS_KEY_MAP[statusName.trim().toLowerCase()];
  return key ? translate(locale, key) : statusName;
}
