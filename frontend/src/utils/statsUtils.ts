/**
 * Pure date and formatting helpers for Task Statistics period navigation.
 */
import { StatsPeriod } from '../types/jira.ts';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export interface LocalPeriodRange {
  startDate: string;
  endDate: string;
  label: string;
}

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
 * Computes the ISO 8601 week number (1..53) for a local calendar Date.
 */
export function getIsoWeekNumber(date: Date): number {
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = tmp.getUTCDay() || 7; // Mon=1 .. Sun=7
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum); // Thursday of the same ISO week
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  return Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/**
 * Computes the formatted period start date, end date, and human label locally
 * without waiting for any backend response. Matches backend compute_period_range formatting.
 */
export function computeLocalPeriodRange(
  period: StatsPeriod,
  anchorDateStr: string
): LocalPeriodRange {
  const ref = parseAnchorDate(anchorDateStr);

  if (period === 'week') {
    const mondayStr = getIsoWeekMonday(ref);
    const start = parseAnchorDate(mondayStr);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    const isoWeek = getIsoWeekNumber(ref);

    let label: string;
    if (start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth()) {
      label = `${SHORT_MONTH_NAMES[start.getMonth()]} ${start.getDate()} \u2013 ${end.getDate()}, ${end.getFullYear()} (W${isoWeek})`;
    } else if (start.getFullYear() === end.getFullYear()) {
      label = `${SHORT_MONTH_NAMES[start.getMonth()]} ${start.getDate()} \u2013 ${SHORT_MONTH_NAMES[end.getMonth()]} ${end.getDate()}, ${end.getFullYear()} (W${isoWeek})`;
    } else {
      label = `${SHORT_MONTH_NAMES[start.getMonth()]} ${start.getDate()}, ${start.getFullYear()} \u2013 ${SHORT_MONTH_NAMES[end.getMonth()]} ${end.getDate()}, ${end.getFullYear()} (W${isoWeek})`;
    }

    return {
      startDate: formatAnchorDate(start),
      endDate: formatAnchorDate(end),
      label,
    };
  }

  const start = new Date(ref.getFullYear(), ref.getMonth(), 1);
  const end = new Date(ref.getFullYear(), ref.getMonth() + 1, 0);
  const label = `${MONTH_NAMES[start.getMonth()]} ${start.getFullYear()}`;
  return {
    startDate: formatAnchorDate(start),
    endDate: formatAnchorDate(end),
    label,
  };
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
 * Returns true if anchorDateStr falls in the current or a future ISO week / calendar month.
 */
export function isCurrentOrFuturePeriod(
  period: StatsPeriod,
  anchorDateStr: string,
  now: Date = new Date()
): boolean {
  const anchor = parseAnchorDate(anchorDateStr);
  if (period === 'month') {
    if (anchor.getFullYear() !== now.getFullYear()) {
      return anchor.getFullYear() > now.getFullYear();
    }
    return anchor.getMonth() >= now.getMonth();
  }
  return getIsoWeekMonday(anchor) >= getIsoWeekMonday(now);
}

/**
 * Returns true if navigating forward to the next week/month is permitted (strictly before current period).
 */
export function canNavigateNext(
  period: StatsPeriod,
  anchorDateStr: string,
  now: Date = new Date()
): boolean {
  return !isCurrentOrFuturePeriod(period, anchorDateStr, now);
}

/**
 * Clamps anchorDateStr so it never exceeds the current week or current month.
 */
export function clampAnchorDateToPresent(
  period: StatsPeriod,
  anchorDateStr: string,
  now: Date = new Date()
): string {
  const todayStr = formatAnchorDate(now);
  const anchor = parseAnchorDate(anchorDateStr);
  if (period === 'month') {
    if (
      anchor.getFullYear() > now.getFullYear() ||
      (anchor.getFullYear() === now.getFullYear() && anchor.getMonth() > now.getMonth())
    ) {
      return todayStr;
    }
    return anchorDateStr;
  }
  if (getIsoWeekMonday(anchor) > getIsoWeekMonday(now)) {
    return todayStr;
  }
  return anchorDateStr;
}

/**
 * Computes integer percentage share safely (returns 0 when total <= 0).
 */
export function computeSharePercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}
