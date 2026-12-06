import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { StatsView } from './StatsView.tsx';
import { TaskStatsResponse } from '../types/jira.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MOCK_MONTH_STATS: TaskStatsResponse = {
  period: 'month',
  start_date: '2026-12-01',
  end_date: '2026-12-31',
  label: 'December 2026',
  assignee_id: null,
  total_completed: 16,
  recurring_completed: 12,
  one_off_completed: 4,
  by_assignee: [
    {
      account_id: 'usr-1',
      display_name: 'Jacek Marchwicki',
      avatar_url: null,
      total_completed: 10,
      recurring_completed: 8,
      one_off_completed: 2,
    },
    {
      account_id: 'usr-2',
      display_name: 'Alex Lead',
      avatar_url: null,
      total_completed: 6,
      recurring_completed: 4,
      one_off_completed: 2,
    },
  ],
  task_counts: [
    {
      summary: 'Empty dishwasher',
      count: 12,
      is_recurring: true,
      recreate_after: '1d',
      assignees: [
        { account_id: 'usr-1', display_name: 'Jacek Marchwicki', count: 8 },
        { account_id: 'usr-2', display_name: 'Alex Lead', count: 4 },
      ],
      last_completed_at: '2026-12-06T12:00:00Z',
      sample_issue_key: 'HOME-101',
    },
    {
      summary: 'Fix hallway light',
      count: 4,
      is_recurring: false,
      recreate_after: null,
      assignees: [
        { account_id: 'usr-1', display_name: 'Jacek Marchwicki', count: 2 },
        { account_id: 'usr-2', display_name: 'Alex Lead', count: 2 },
      ],
      last_completed_at: '2026-12-04T10:00:00Z',
      sample_issue_key: 'HOME-102',
    },
  ],
  available_assignees: [
    { account_id: 'usr-2', display_name: 'Alex Lead' },
    { account_id: 'usr-1', display_name: 'Jacek Marchwicki' },
    { account_id: 'usr-3', display_name: 'Zoe Zero' },
  ],
};

function setNavigatorOnline(online: boolean): void {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value: online,
  });
}

describe('StatsView component', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    setNavigatorOnline(true);
    window.history.replaceState(null, '', '/stats');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    setNavigatorOnline(true);
    vi.restoreAllMocks();
  });

  it('displays loading indicator before stats resolve and renders KPIs, people, and recurring counts', async () => {
    let resolveFetch!: (val: Response) => void;
    global.fetch = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    await act(async () => {
      root.render(<StatsView initialDate="2026-12-06" />);
    });

    expect(container.querySelector('[data-testid="stats-loading"]')).not.toBeNull();

    await act(async () => {
      resolveFetch({
        ok: true,
        json: async () => MOCK_MONTH_STATS,
      } as Response);
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="stats-loading"]')).toBeNull();
    expect(container.querySelector('[data-testid="stats-period-label"]')?.textContent).toBe(
      'December 2026'
    );
    expect(container.querySelector('[data-testid="kpi-total-done"]')?.textContent).toContain('16');
    expect(container.querySelector('[data-testid="kpi-recurring-done"]')?.textContent).toContain(
      '12'
    );
    expect(container.querySelector('[data-testid="kpi-recurring-done"]')?.textContent).toContain(
      '75%'
    );
    expect(container.querySelector('[data-testid="kpi-oneoff-done"]')?.textContent).toContain('4');

    // Person comparison is visible for All People
    expect(container.querySelector('[data-testid="stats-by-person"]')?.textContent).toContain(
      'Jacek Marchwicki'
    );
    expect(container.querySelector('[data-testid="stats-by-person"]')?.textContent).toContain(
      'Alex Lead'
    );

    // Recurring task row displays repeat badge and 12× count
    const rows = container.querySelectorAll('[data-testid="stats-task-row"]');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('Empty dishwasher');
    expect(rows[0].textContent).toContain('Recurring · 1d');
    expect(rows[0].querySelector('[data-testid="task-count-badge"]')?.textContent).toBe('12×');
    expect(rows[1].textContent).toContain('Fix hallway light');
    expect(rows[1].textContent).toContain('One-off');
  });

  it('switches between Week and Month and navigates Previous / Next periods', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(url, 'http://localhost');
      const period = parsed.searchParams.get('period') || 'month';
      const dateParam = parsed.searchParams.get('date') || '2026-12-06';
      return {
        ok: true,
        json: async () => ({
          ...MOCK_MONTH_STATS,
          period,
          label: `${period}:${dateParam}`,
        }),
      } as Response;
    });
    global.fetch = fetchMock;

    await act(async () => {
      root.render(<StatsView initialDate="2026-12-06" />);
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/stats?period=month&date=2026-12-06',
      expect.objectContaining({ credentials: 'include' })
    );

    // Click Previous month -> 2026-11-01
    await act(async () => {
      (container.querySelector('[data-testid="stats-prev-period"]') as HTMLButtonElement).click();
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/stats?period=month&date=2026-11-01',
      expect.any(Object)
    );
    expect(container.querySelector('[data-testid="stats-period-label"]')?.textContent).toBe(
      'month:2026-11-01'
    );

    // Click Next month -> 2026-12-01
    await act(async () => {
      (container.querySelector('[data-testid="stats-next-period"]') as HTMLButtonElement).click();
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/stats?period=month&date=2026-12-01',
      expect.any(Object)
    );

    // Switch to Week
    await act(async () => {
      (container.querySelector('[data-testid="stats-period-week"]') as HTMLButtonElement).click();
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/stats?period=week&date=2026-12-01',
      expect.any(Object)
    );

    // Previous week -> 2026-11-24
    await act(async () => {
      (container.querySelector('[data-testid="stats-prev-period"]') as HTMLButtonElement).click();
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/stats?period=week&date=2026-11-24',
      expect.any(Object)
    );
  });

  it('filters by person (including zero-task users and Unassigned) and toggles Recurring Only', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const parsed = new URL(url, 'http://localhost');
      const assigneeId = parsed.searchParams.get('assignee_id');
      if (assigneeId === 'usr-3') {
        return {
          ok: true,
          json: async () => ({
            ...MOCK_MONTH_STATS,
            assignee_id: 'usr-3',
            total_completed: 0,
            recurring_completed: 0,
            one_off_completed: 0,
            by_assignee: [],
            task_counts: [],
          }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          ...MOCK_MONTH_STATS,
          assignee_id: assigneeId,
        }),
      } as Response;
    });
    global.fetch = fetchMock;

    await act(async () => {
      root.render(<StatsView initialDate="2026-12-06" />);
    });

    // Toggle Recurring Only -> only recurring tasks shown
    await act(async () => {
      (
        container.querySelector('[data-testid="stats-filter-recurring-only"]') as HTMLButtonElement
      ).click();
    });
    let rows = container.querySelectorAll('[data-testid="stats-task-row"]');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('Empty dishwasher');

    // Toggle back to All tasks
    await act(async () => {
      (
        container.querySelector('[data-testid="stats-filter-all-tasks"]') as HTMLButtonElement
      ).click();
    });
    rows = container.querySelectorAll('[data-testid="stats-task-row"]');
    expect(rows.length).toBe(2);

    // Select zero-task person Zoe Zero -> displays empty state cleanly
    await act(async () => {
      (container.querySelector('[data-testid="stats-person-usr-3"]') as HTMLButtonElement).click();
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/stats?period=month&date=2026-12-06&assignee_id=usr-3',
      expect.any(Object)
    );
    expect(container.querySelector('[data-testid="stats-empty-state"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="stats-by-person"]')).toBeNull();

    // Select Unassigned
    await act(async () => {
      (
        container.querySelector('[data-testid="stats-person-unassigned"]') as HTMLButtonElement
      ).click();
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/stats?period=month&date=2026-12-06&assignee_id=unassigned',
      expect.any(Object)
    );
  });

  it('shows offline online-only message when navigator.onLine is false and retries when back online', async () => {
    setNavigatorOnline(false);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => MOCK_MONTH_STATS,
    } as Response);
    global.fetch = fetchMock;

    await act(async () => {
      root.render(<StatsView initialDate="2026-12-06" />);
    });

    expect(fetchMock).not.toHaveBeenCalled();
    const offlineState = container.querySelector('[data-testid="stats-offline-state"]');
    expect(offlineState).not.toBeNull();
    expect(offlineState?.textContent).toContain('Online connection required to view statistics');

    // Come back online and click Retry
    setNavigatorOnline(true);
    await act(async () => {
      (container.querySelector('[data-testid="stats-retry-button"]') as HTMLButtonElement).click();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="stats-offline-state"]')).toBeNull();
    expect(container.querySelector('[data-testid="kpi-total-done"]')?.textContent).toContain('16');
  });

  it('shows error state with Retry button when API returns 503 and recovers on retry', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({ detail: 'Jira temporarily unreachable' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => MOCK_MONTH_STATS,
      } as Response);
    global.fetch = fetchMock;

    await act(async () => {
      root.render(<StatsView initialDate="2026-12-06" />);
    });

    expect(container.querySelector('[data-testid="stats-offline-state"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="stats-error-detail"]')?.textContent).toContain(
      'Jira temporarily unreachable'
    );

    await act(async () => {
      (container.querySelector('[data-testid="stats-retry-button"]') as HTMLButtonElement).click();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-testid="stats-offline-state"]')).toBeNull();
    expect(container.querySelector('[data-testid="kpi-total-done"]')?.textContent).toContain('16');
  });

  it('prefixes API requests with Home Assistant Ingress base path', async () => {
    window.history.replaceState(null, '', '/api/hassio_ingress/token123/stats');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => MOCK_MONTH_STATS,
    } as Response);
    global.fetch = fetchMock;

    await act(async () => {
      root.render(<StatsView initialDate="2026-12-06" />);
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/hassio_ingress/token123/api/stats?period=month&date=2026-12-06',
      expect.any(Object)
    );
  });
});
