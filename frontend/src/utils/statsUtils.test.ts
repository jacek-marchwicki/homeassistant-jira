import { describe, it, expect } from 'vitest';
import {
  canNavigateNext,
  clampAnchorDateToPresent,
  computeLocalPeriodRange,
  computeSharePercent,
  formatAnchorDate,
  getIsoWeekMonday,
  getIsoWeekNumber,
  isCurrentOrFuturePeriod,
  isCurrentPeriod,
  shiftAnchorDate,
} from './statsUtils.ts';

describe('statsUtils', () => {
  it('formats local dates as YYYY-MM-DD', () => {
    expect(formatAnchorDate(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(formatAnchorDate(new Date(2026, 11, 31))).toBe('2026-12-31');
  });

  it('shifts weeks backward and forward by 7 days', () => {
    expect(shiftAnchorDate('2026-12-06', 'week', -1)).toBe('2026-11-29');
    expect(shiftAnchorDate('2026-12-06', 'week', 1)).toBe('2026-12-13');
  });

  it('shifts months cleanly without month-end overflow (Jan 31 -> Feb 1)', () => {
    expect(shiftAnchorDate('2026-01-31', 'month', 1)).toBe('2026-02-01');
    expect(shiftAnchorDate('2026-03-31', 'month', -1)).toBe('2026-02-01');
    expect(shiftAnchorDate('2026-01-15', 'month', -1)).toBe('2025-12-01');
    expect(shiftAnchorDate('2026-12-15', 'month', 1)).toBe('2027-01-01');
  });

  it('computes ISO week Monday and week number accurately across boundaries', () => {
    // 2026-12-06 is Sunday -> Monday is 2026-11-30 (W49)
    expect(getIsoWeekMonday(new Date(2026, 11, 6))).toBe('2026-11-30');
    expect(getIsoWeekNumber(new Date(2026, 11, 6))).toBe(49);
    // 2026-11-30 is Monday -> W49
    expect(getIsoWeekMonday(new Date(2026, 10, 30))).toBe('2026-11-30');
    expect(getIsoWeekNumber(new Date(2026, 10, 30))).toBe(49);
    // 2025-12-31 is Wednesday in ISO 2026 W1
    expect(getIsoWeekNumber(new Date(2025, 11, 31))).toBe(1);
  });

  it('computes local period range & labels matching backend formatting', () => {
    // Month standard & leap year February
    expect(computeLocalPeriodRange('month', '2026-12-06')).toEqual({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      label: 'December 2026',
    });
    expect(computeLocalPeriodRange('month', '2024-02-10')).toEqual({
      startDate: '2024-02-01',
      endDate: '2024-02-29',
      label: 'February 2024',
    });
    expect(computeLocalPeriodRange('month', '2026-02-10')).toEqual({
      startDate: '2026-02-01',
      endDate: '2026-02-28',
      label: 'February 2026',
    });

    // Week same month
    expect(computeLocalPeriodRange('week', '2026-12-09')).toEqual({
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      label: 'Dec 7 \u2013 13, 2026 (W50)',
    });

    // Week cross-month
    expect(computeLocalPeriodRange('week', '2026-12-06')).toEqual({
      startDate: '2026-11-30',
      endDate: '2026-12-06',
      label: 'Nov 30 \u2013 Dec 6, 2026 (W49)',
    });

    // Week cross-year
    expect(computeLocalPeriodRange('week', '2025-12-31')).toEqual({
      startDate: '2025-12-29',
      endDate: '2026-01-04',
      label: 'Dec 29, 2025 \u2013 Jan 4, 2026 (W1)',
    });
  });

  it('detects whether anchor date is in the current week or month', () => {
    const now = new Date(2026, 11, 9); // Wed Dec 9, 2026
    expect(isCurrentPeriod('2026-12-07', 'week', now)).toBe(true);
    expect(isCurrentPeriod('2026-12-13', 'week', now)).toBe(true);
    expect(isCurrentPeriod('2026-12-06', 'week', now)).toBe(false);
    expect(isCurrentPeriod('2026-12-01', 'month', now)).toBe(true);
    expect(isCurrentPeriod('2026-11-30', 'month', now)).toBe(false);
  });

  it('enforces current/future boundary checks for month and week including year rollover', () => {
    const now = new Date(2026, 11, 6); // Sun Dec 6, 2026 (W49: Nov 30 - Dec 6)

    // Month boundaries
    expect(isCurrentOrFuturePeriod('month', '2026-12-01', now)).toBe(true);
    expect(canNavigateNext('month', '2026-12-01', now)).toBe(false);
    expect(canNavigateNext('month', '2027-01-01', now)).toBe(false);
    expect(canNavigateNext('month', '2026-11-01', now)).toBe(true);
    expect(canNavigateNext('month', '2025-12-15', now)).toBe(true);

    // Week boundaries
    expect(isCurrentOrFuturePeriod('week', '2026-11-30', now)).toBe(true);
    expect(canNavigateNext('week', '2026-12-06', now)).toBe(false);
    expect(canNavigateNext('week', '2026-12-07', now)).toBe(false);
    expect(canNavigateNext('week', '2026-11-29', now)).toBe(true);

    // Year rollover (Jan 2, 2027 is in W53 of 2026 starting Dec 28, 2026)
    const newYearNow = new Date(2027, 0, 2);
    expect(canNavigateNext('month', '2026-12-01', newYearNow)).toBe(true);
    expect(canNavigateNext('month', '2027-01-01', newYearNow)).toBe(false);
    expect(canNavigateNext('week', '2026-12-28', newYearNow)).toBe(false);
    expect(canNavigateNext('week', '2026-12-27', newYearNow)).toBe(true);
  });

  it('clamps future dates back to today while preserving past periods', () => {
    const now = new Date(2026, 11, 6);
    expect(clampAnchorDateToPresent('month', '2027-01-15', now)).toBe('2026-12-06');
    expect(clampAnchorDateToPresent('month', '2026-11-01', now)).toBe('2026-11-01');
    expect(clampAnchorDateToPresent('week', '2026-12-14', now)).toBe('2026-12-06');
    expect(clampAnchorDateToPresent('week', '2026-11-25', now)).toBe('2026-11-25');
  });

  it('computes integer percentage shares safely', () => {
    expect(computeSharePercent(0, 0)).toBe(0);
    expect(computeSharePercent(3, 4)).toBe(75);
    expect(computeSharePercent(1, 3)).toBe(33);
  });
});
