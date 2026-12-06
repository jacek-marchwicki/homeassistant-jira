import { useEffect, useRef } from 'react';

/** Default buffer past local 00:00:00 so date calculations reliably see the new calendar day (00:00:01). */
export const MIDNIGHT_BUFFER_MS = 1000;

/** Lightweight periodic drift check interval (60s) to catch missed rollovers after OS sleep or clock jumps. */
export const DRIFT_CHECK_INTERVAL_MS = 60_000;

/**
 * Formats a Date into a local calendar date key (`YYYY-MM-DD`).
 * Uses local year/month/day (never UTC) so midnight aligns with the user's wallboard timezone.
 */
export function getLocalDateKey(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Calculates the exact milliseconds from `now` until `00:00:00.000` of the next local calendar day
 * plus an optional safety buffer (default 1000ms -> 00:00:01 local time).
 *
 * Uses `new Date(year, month, day + 1, 0, 0, 0, 0)` so DST spring-forward (23h) and fall-back (25h)
 * days as well as month/year boundaries are computed accurately.
 */
export function getMsUntilNextMidnight(
  now: Date = new Date(),
  bufferMs: number = MIDNIGHT_BUFFER_MS
): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  );
  const safeBuffer = Math.max(0, bufferMs);
  const delay = nextMidnight.getTime() - now.getTime() + safeBuffer;
  return delay > 0 ? delay : Math.max(1000, safeBuffer);
}

export interface UseMidnightRefreshOptions {
  /** Callback invoked once whenever the local calendar date changes (rolls over). */
  onDateRollover: (newDateKey: string, previousDateKey: string) => void;
  /** Buffer after 00:00:00 local time before firing the midnight timer (default: 1000ms). */
  bufferMs?: number;
  /** Interval for periodic date-drift checking in ms (default: 60000ms). */
  driftCheckIntervalMs?: number;
  /** Optional clock provider (defaults to `() => new Date()`). */
  getNow?: () => Date;
  /** Enable/disable midnight rollover monitoring (default: true). */
  enabled?: boolean;
}

const defaultGetNow = () => new Date();

/**
 * Schedules a self-rescheduling local-midnight rollover watcher for 24/7 wallboards and kiosks.
 *
 * Detects date rollovers via:
 * 1. Exact dynamic `setTimeout` targeting next local midnight + buffer (DST-safe, auto-rescheduling).
 * 2. Wake/resume listeners (`visibilitychange` when visible, `window` `focus`, and `online`).
 * 3. Lightweight periodic drift check interval (default every 60s).
 *
 * Deduplicates callbacks per calendar day key and cleans up all timers & listeners on unmount.
 */
export function useMidnightRefresh({
  onDateRollover,
  bufferMs = MIDNIGHT_BUFFER_MS,
  driftCheckIntervalMs = DRIFT_CHECK_INTERVAL_MS,
  getNow = defaultGetNow,
  enabled = true,
}: UseMidnightRefreshOptions): void {
  const onDateRolloverRef = useRef(onDateRollover);
  onDateRolloverRef.current = onDateRollover;

  const getNowRef = useRef(getNow);
  getNowRef.current = getNow;

  const lastDateKeyRef = useRef<string>(getLocalDateKey(getNow()));

  useEffect(() => {
    if (!enabled) return;

    // Sync baseline date key when effect activates
    lastDateKeyRef.current = getLocalDateKey(getNowRef.current());

    let midnightTimer: ReturnType<typeof setTimeout> | null = null;
    let driftInterval: ReturnType<typeof setInterval> | null = null;

    const checkAndHandleRollover = (): boolean => {
      const currentKey = getLocalDateKey(getNowRef.current());
      if (currentKey !== lastDateKeyRef.current) {
        const previousKey = lastDateKeyRef.current;
        lastDateKeyRef.current = currentKey;
        onDateRolloverRef.current(currentKey, previousKey);
        return true;
      }
      return false;
    };

    const scheduleNextMidnight = () => {
      if (midnightTimer !== null) {
        clearTimeout(midnightTimer);
      }
      const delay = getMsUntilNextMidnight(getNowRef.current(), bufferMs);
      midnightTimer = setTimeout(() => {
        checkAndHandleRollover();
        scheduleNextMidnight();
      }, delay);
    };

    const handleResume = () => {
      checkAndHandleRollover();
      // Re-anchor timer against real clock in case OS sleep paused setTimeout countdown
      scheduleNextMidnight();
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        handleResume();
      }
    };

    scheduleNextMidnight();

    if (driftCheckIntervalMs > 0) {
      driftInterval = setInterval(() => {
        if (checkAndHandleRollover()) {
          scheduleNextMidnight();
        }
      }, driftCheckIntervalMs);
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleResume);
      window.addEventListener('online', handleResume);
    }

    return () => {
      if (midnightTimer !== null) {
        clearTimeout(midnightTimer);
      }
      if (driftInterval !== null) {
        clearInterval(driftInterval);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleResume);
        window.removeEventListener('online', handleResume);
      }
    };
  }, [enabled, bufferMs, driftCheckIntervalMs]);
}
