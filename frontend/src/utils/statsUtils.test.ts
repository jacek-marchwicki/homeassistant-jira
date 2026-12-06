import { describe, it, expect } from 'vitest';
import {
  computeSharePercent,
  formatAnchorDate,
  getIsoWeekMonday,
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

  it('computes ISO week Monday correctly for Sunday and Monday', () => {
    // 2026-12-06 is Sunday -> Monday is 2026-11-30
    expect(getIsoWeekMonday(new Date(2026, 11, 6))).toBe('2026-11-30');
    // 2026-11-30 is Monday -> Monday is 2026-11-30
    expect(getIsoWeekMonday(new Date(2026, 10, 30))).toBe('2026-11-30');
  });

  it('detects whether anchor date is in the current week or month', () => {
    const now = new Date(2026, 11, 9); // Wed Dec 9, 2026
    expect(isCurrentPeriod('2026-12-07', 'week', now)).toBe(true);
    expect(isCurrentPeriod('2026-12-13', 'week', now)).toBe(true);
    expect(isCurrentPeriod('2026-12-06', 'week', now)).toBe(false);
    expect(isCurrentPeriod('2026-12-01', 'month', now)).toBe(true);
    expect(isCurrentPeriod('2026-11-30', 'month', now)).toBe(false);
  });

  it('computes integer percentage shares safely', () => {
    expect(computeSharePercent(0, 0)).toBe(0);
    expect(computeSharePercent(3, 4)).toBe(75);
    expect(computeSharePercent(1, 3)).toBe(33);
  });
});
