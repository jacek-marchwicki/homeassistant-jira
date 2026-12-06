/**
 * Pure date and formatting helpers for Task Statistics period navigation.
 */
import { StatsPeriod } from '../types/jira.ts';

/**
 * Formats a Date as a local YYYY-MM-DD string.
 */
export function formatAnchorDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parses a YYYY-MM-DD string into a local-midnight Date.
 */
export function parseAnchorDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/**
 * Shifts an anchor date backward (-1) or forward (+1) by one week or one month.
 * For months, normalizes to the 1st of the month so month-end dates never overflow.
 */
export function shiftAnchorDate(
  anchorDateStr: string,
  period: StatsPeriod,
  delta: -1 | 1
): string {
  const base = parseAnchorDate(anchorDateStr);
  if (period === 'week') {
    base.setDate(base.getDate() + delta * 7);
    return formatAnchorDate(base);
  }
  const shifted = new Date(base.getFullYear(), base.getMonth() + delta, 1);
  return formatAnchorDate(shifted);
}

/**
 * Returns the Monday date (YYYY-MM-DD) of the ISO week containing the given Date.
 */
export function getIsoWeekMonday(date: Date): string {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay(); // 0=Sun .. 6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return formatAnchorDate(copy);
}

/**
 * Returns true if anchorDateStr falls in the same ISO week or calendar month as `now`.
 */
export function isCurrentPeriod(
  anchorDateStr: string,
  period: StatsPeriod,
  now: Date = new Date()
): boolean {
  const anchor = parseAnchorDate(anchorDateStr);
  if (period === 'month') {
    return anchor.getFullYear() === now.getFullYear() && anchor.getMonth() === now.getMonth();
  }
  return getIsoWeekMonday(anchor) === getIsoWeekMonday(now);
}

/**
 * Computes integer percentage share safely (returns 0 when total <= 0).
 */
export function computeSharePercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}
