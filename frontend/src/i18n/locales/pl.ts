import type { TranslationDictionary } from '../types.ts';

export const pl = {
  // Language names (always recognizable)
  'language.en': 'English',
  'language.pl': 'Polski',
  'language.system': 'Domyślny systemowy',

  // Settings
  'settings.title': 'Ustawienia',

  // Priorities
  'priority.highest': 'Najwyższy',
  'priority.high': 'Wysoki',
  'priority.medium': 'Średni',
  'priority.low': 'Niski',
  'priority.lowest': 'Najniższy',

  // Issue types
  'issueType.story': 'Historyjka',
  'issueType.task': 'Zadanie',
  'issueType.bug': 'Błąd',
  'issueType.epic': 'Epik',
  'issueType.subtask': 'Podzadanie',

  // Standard Jira statuses
  'status.backlog': 'Backlog',
  'status.ready': 'Gotowe do realizacji',
  'status.todo': 'Do zrobienia',
  'status.inProgress': 'W toku',
  'status.inReview': 'W przeglądzie',
  'status.done': 'Gotowe',
  'status.blocked': 'Zablokowane',

  // Plurals (Polish: 1 -> one, 2-4 -> few, 0/5+ -> many)
  'plural.task.one': '{{count}} zadanie',
  'plural.task.few': '{{count}} zadania',
  'plural.task.many': '{{count}} zadań',
  'plural.task.other': '{{count}} zadań',
} as const satisfies TranslationDictionary;
