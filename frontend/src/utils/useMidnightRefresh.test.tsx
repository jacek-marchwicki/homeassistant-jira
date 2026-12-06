import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import {
  DRIFT_CHECK_INTERVAL_MS,
  MIDNIGHT_BUFFER_MS,
  getLocalDateKey,
  getMsUntilNextMidnight,
  useMidnightRefresh,
  type UseMidnightRefreshOptions,
} from './useMidnightRefresh.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function MidnightHarness(props: UseMidnightRefreshOptions) {
  useMidnightRefresh(props);
  return <div data-testid="midnight-harness" />;
}

describe('useMidnightRefresh utilities', () => {
  it('formats local calendar dates as zero-padded YYYY-MM-DD', () => {
    expect(getLocalDateKey(new Date(2026, 0, 5, 9, 30, 0))).toBe('2026-01-05');
    expect(getLocalDateKey(new Date(2026, 11, 31, 23, 59, 59))).toBe('2026-12-31');
    expect(getLocalDateKey(new Date(2026, 3, 12, 0, 0, 0))).toBe('2026-04-12');
  });

  it('calculates exact delay until next local midnight plus buffer', () => {
    const nearMidnight = new Date(2026, 5, 10, 23, 59, 50, 0);
    expect(getMsUntilNextMidnight(nearMidnight)).toBe(10_000 + MIDNIGHT_BUFFER_MS);
    expect(getMsUntilNextMidnight(nearMidnight, 0)).toBe(10_000);
    expect(getMsUntilNextMidnight(nearMidnight, 2500)).toBe(12_500);

    const yearEnd = new Date(2026, 11, 31, 23, 59, 0, 0);
    expect(getMsUntilNextMidnight(yearEnd)).toBe(60_000 + MIDNIGHT_BUFFER_MS);
  });

  it('computes DST-safe delay dynamically using local next-day midnight', () => {
    // Check multiple calendar dates across seasons (including typical spring/fall DST days)
    const dates = [
      new Date(2026, 2, 8, 1, 0, 0, 0),   // US spring-forward
      new Date(2026, 2, 29, 1, 0, 0, 0),  // EU spring-forward
      new Date(2026, 9, 25, 1, 0, 0, 0),  // EU fall-back
      new Date(2026, 10, 1, 1, 0, 0, 0),  // US fall-back
    ];

    for (const d of dates) {
      const expectedNextMidnight = new Date(
        d.getFullYear(),
        d.getMonth(),
        d.getDate() + 1,
        0,
        0,
        0,
        0
      );
      const expected = expectedNextMidnight.getTime() - d.getTime() + MIDNIGHT_BUFFER_MS;
      expect(getMsUntilNextMidnight(d)).toBe(expected);
    }
  });
});

describe('useMidnightRefresh hook', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('triggers onDateRollover right after local midnight and not prematurely', async () => {
    vi.setSystemTime(new Date(2026, 5, 10, 23, 59, 50, 0));
    const onDateRollover = vi.fn();

    await act(async () => {
      root.render(<MidnightHarness onDateRollover={onDateRollover} />);
    });

    // Advance to 23:59:59.999 -> still June 10
    await act(async () => {
      vi.advanceTimersByTime(9_999);
    });
    expect(onDateRollover).not.toHaveBeenCalled();

    // Advance past 00:00:01 (buffer = 1000ms) -> June 11
    await act(async () => {
      vi.advanceTimersByTime(1_001);
    });
    expect(onDateRollover).toHaveBeenCalledTimes(1);
    expect(onDateRollover).toHaveBeenCalledWith('2026-06-11', '2026-06-10');
  });

  it('automatically reschedules across consecutive midnights for 24/7 wallboards', async () => {
    vi.setSystemTime(new Date(2026, 5, 10, 23, 59, 55, 0));
    const onDateRollover = vi.fn();

    await act(async () => {
      root.render(<MidnightHarness onDateRollover={onDateRollover} />);
    });

    // Cross first midnight: June 10 -> June 11 (5s + 1s buffer = 6s)
    await act(async () => {
      vi.advanceTimersByTime(6_000);
    });
    expect(onDateRollover).toHaveBeenCalledTimes(1);
    expect(onDateRollover).toHaveBeenNthCalledWith(1, '2026-06-11', '2026-06-10');

    // Cross second midnight: June 11 -> June 12 (24 hours)
    await act(async () => {
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    });
    expect(onDateRollover).toHaveBeenCalledTimes(2);
    expect(onDateRollover).toHaveBeenNthCalledWith(2, '2026-06-12', '2026-06-11');

    // Cross third midnight: June 12 -> June 13 (24 hours)
    await act(async () => {
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    });
    expect(onDateRollover).toHaveBeenCalledTimes(3);
    expect(onDateRollover).toHaveBeenNthCalledWith(3, '2026-06-13', '2026-06-12');
  });

  it('catches a missed midnight rollover on visibilitychange when becoming visible and deduplicates focus', async () => {
    vi.setSystemTime(new Date(2026, 5, 10, 22, 0, 0, 0));
    const onDateRollover = vi.fn();

    await act(async () => {
      root.render(<MidnightHarness onDateRollover={onDateRollover} />);
    });

    // Simulate OS sleep over midnight (system clock jumps without timers firing)
    vi.setSystemTime(new Date(2026, 5, 11, 7, 30, 0, 0));

    // Hidden event should NOT trigger rollover
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(onDateRollover).not.toHaveBeenCalled();

    // Visible event catches missed rollover
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(onDateRollover).toHaveBeenCalledTimes(1);
    expect(onDateRollover).toHaveBeenCalledWith('2026-06-11', '2026-06-10');

    // Subsequent focus event on the same new day should NOT duplicate the callback
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(onDateRollover).toHaveBeenCalledTimes(1);
  });

  it('catches a missed midnight rollover on window focus and online events', async () => {
    vi.setSystemTime(new Date(2026, 5, 10, 22, 0, 0, 0));
    const onDateRollover = vi.fn();

    await act(async () => {
      root.render(<MidnightHarness onDateRollover={onDateRollover} />);
    });

    // Missed midnight caught by window focus
    vi.setSystemTime(new Date(2026, 5, 11, 8, 0, 0, 0));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(onDateRollover).toHaveBeenCalledTimes(1);
    expect(onDateRollover).toHaveBeenLastCalledWith('2026-06-11', '2026-06-10');

    // Another missed midnight caught by window online
    vi.setSystemTime(new Date(2026, 5, 12, 6, 15, 0, 0));
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    expect(onDateRollover).toHaveBeenCalledTimes(2);
    expect(onDateRollover).toHaveBeenLastCalledWith('2026-06-12', '2026-06-11');
  });

  it('catches a missed midnight rollover via periodic drift check interval', async () => {
    let fakeClock = new Date(2026, 5, 10, 23, 0, 0, 0);
    const onDateRollover = vi.fn();

    await act(async () => {
      root.render(
        <MidnightHarness
          onDateRollover={onDateRollover}
          getNow={() => fakeClock}
          driftCheckIntervalMs={DRIFT_CHECK_INTERVAL_MS}
        />
      );
    });

    // Simulate clock jumping past midnight while the midnight setTimeout hasn't fired yet
    fakeClock = new Date(2026, 5, 11, 0, 2, 0, 0);

    await act(async () => {
      vi.advanceTimersByTime(DRIFT_CHECK_INTERVAL_MS);
    });

    expect(onDateRollover).toHaveBeenCalledTimes(1);
    expect(onDateRollover).toHaveBeenCalledWith('2026-06-11', '2026-06-10');
  });

  it('cleans up timers and event listeners on unmount', async () => {
    vi.setSystemTime(new Date(2026, 5, 10, 23, 59, 50, 0));
    const onDateRollover = vi.fn();

    await act(async () => {
      root.render(<MidnightHarness onDateRollover={onDateRollover} />);
    });

    await act(async () => {
      root.unmount();
    });

    // Advance past midnight and dispatch wake events after unmount
    await act(async () => {
      vi.advanceTimersByTime(60_000);
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(onDateRollover).not.toHaveBeenCalled();
  });

  it('does not trigger when enabled is false', async () => {
    vi.setSystemTime(new Date(2026, 5, 10, 23, 59, 50, 0));
    const onDateRollover = vi.fn();

    await act(async () => {
      root.render(<MidnightHarness onDateRollover={onDateRollover} enabled={false} />);
    });

    await act(async () => {
      vi.advanceTimersByTime(120_000);
      window.dispatchEvent(new Event('focus'));
    });

    expect(onDateRollover).not.toHaveBeenCalled();
  });
});
