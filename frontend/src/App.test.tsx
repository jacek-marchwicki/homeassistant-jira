import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { useBoardStore } from './store/boardStore.ts';
import { JiraIssue } from './types/jira.ts';
import { registerServiceWorker, resetPwaStateForTests } from './utils/pwa.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const testIssue: JiraIssue = {
  id: '101',
  key: 'PROJ-101',
  summary: 'Setup CI/CD pipeline',
  priority: 'high',
  status: { id: 'col-todo', name: 'To Do', category: 'todo' },
  updated_at: '2026-10-05T00:00:00Z',
};

describe('App component loading indicator & board rendering', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.restoreAllMocks();
    act(() => {
      useBoardStore.setState({
        isLoading: true,
        boardName: '',
        sprintName: '',
        issues: [],
        errorMessage: null,
      });
    });
    global.fetch = vi.fn().mockImplementation(() => new Promise(() => {})); // pending promise
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('renders loading progress indicator while board data is loading', async () => {
    // Return pending promise so it stays loading
    global.fetch = vi.fn().mockImplementation(() => new Promise(() => {}));

    act(() => {
      useBoardStore.setState({
        isLoading: true,
        boardName: '',
        sprintName: '',
        issues: [],
      });
    });

    await act(async () => {
      root.render(<App />);
    });

    // Verify progress indicator is rendered
    const loader = container.querySelector('[data-testid="loading-indicator"]');
    expect(loader).not.toBeNull();
    expect(container.textContent).toContain('Loading board data...');
    expect(container.textContent).toContain('Connecting to Jira and fetching active sprint issues...');

    // Verify hardcoded sample titles/data are NOT visible during loading
    expect(container.textContent).not.toContain('Engineering Sprint Board');
    expect(container.textContent).not.toContain('Active Sprint 42');
  });

  it('renders board header, filters, and columns once loading completes', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (String(url).includes('/comments') || String(url).includes('/transitions')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          board_name: 'Engineering Sprint Board',
          sprint_name: 'Active Sprint 42',
          columns: [],
          issues: [testIssue],
        }),
      });
    });

    await act(async () => {
      root.render(<App />);
    });

    expect(container.querySelector('[data-testid="loading-indicator"]')).toBeNull();
    expect(container.textContent).toContain('Engineering Sprint Board');
    expect(container.textContent).toContain('Active Sprint 42');
    expect(container.textContent).toContain('Setup CI/CD pipeline');
  });

  it('renders error state with retry button when initial board loading fails', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ detail: 'Unable to connect to Jira backend server.' }),
    });

    await act(async () => {
      root.render(<App />);
    });

    expect(container.textContent).toContain('Failed to load board');
    expect(container.textContent).toContain('Unable to connect to Jira backend server.');
    const retryBtn = container.querySelector('button');
    expect(retryBtn).not.toBeNull();
    expect(retryBtn?.textContent).toContain('Retry');
  });

  it('renders board immediately without loading screen when issues are already cached', async () => {
    // Pending fetch to simulate background revalidation
    global.fetch = vi.fn().mockImplementation(() => new Promise(() => {}));

    act(() => {
      useBoardStore.setState({
        isLoading: false,
        isSyncing: true,
        boardName: 'Engineering Sprint Board',
        sprintName: 'Active Sprint 42',
        issues: [testIssue],
      });
    });

    await act(async () => {
      root.render(<App />);
    });

    // Verify loading indicator is NOT shown
    expect(container.querySelector('[data-testid="loading-indicator"]')).toBeNull();
    // Verify board is immediately rendered
    expect(container.textContent).toContain('Engineering Sprint Board');
    expect(container.textContent).toContain('Setup CI/CD pipeline');
  });

  it('renders board immediately without loading screen when boardName is cached even if issues are empty', async () => {
    global.fetch = vi.fn().mockImplementation(() => new Promise(() => {}));

    act(() => {
      useBoardStore.setState({
        isLoading: false,
        isSyncing: true,
        boardName: 'Engineering Sprint Board',
        sprintName: 'Active Sprint 42',
        issues: [],
      });
    });

    await act(async () => {
      root.render(<App />);
    });

    expect(container.querySelector('[data-testid="loading-indicator"]')).toBeNull();
    expect(container.textContent).toContain('Engineering Sprint Board');
  });

  it('keeps cached board rendered without error banner when background sync encounters network failure', async () => {
    // Network fetch fails (offline)
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    act(() => {
      useBoardStore.setState({
        isLoading: false,
        isSyncing: false,
        boardName: 'Engineering Sprint Board',
        sprintName: 'Active Sprint 42',
        issues: [testIssue],
        syncStatus: 'synced',
        errorMessage: null,
      });
    });

    await act(async () => {
      root.render(<App />);
    });

    // Verify loading indicator is NOT shown and cached data is visible
    expect(container.querySelector('[data-testid="loading-indicator"]')).toBeNull();
    expect(container.textContent).toContain('Engineering Sprint Board');
    expect(container.textContent).toContain('Setup CI/CD pipeline');

    // Verify syncStatus became offline and no disruptive error banner is shown
    expect(useBoardStore.getState().syncStatus).toBe('offline');
    expect(useBoardStore.getState().errorMessage).toBeNull();
    expect(container.textContent).not.toContain('Unable to connect to Jira backend server.');
  });

  it('renders UndoSnackbar when pendingQuickDone is present', async () => {
    act(() => {
      useBoardStore.setState({
        isLoading: false,
        boardName: 'Engineering Sprint Board',
        issues: [testIssue],
        pendingQuickDone: {
          issueKey: 'PROJ-101',
          originalIssue: testIssue,
          timeoutId: 100 as unknown as ReturnType<typeof setTimeout>,
          targetCategory: 'done',
          targetStatus: 'Done',
          startTime: Date.now(),
          durationMs: 5000,
        },
      });
    });

    await act(async () => {
      root.render(<App />);
    });

    const snackbar = container.querySelector('[data-testid="undo-snackbar"]');
    expect(snackbar).not.toBeNull();
    expect(snackbar?.textContent).toContain('PROJ-101');
    expect(snackbar?.textContent).toContain('Undo');
  });

  it('renders loading state within task details modal on direct task URL, then displays task upon sync', async () => {
    window.history.replaceState(null, '', '/task/PROJ-101');

    let resolveFetchBoard!: (val: unknown) => void;
    global.fetch = vi.fn().mockImplementation(() => new Promise((resolve) => {
      resolveFetchBoard = resolve;
    }));

    act(() => {
      useBoardStore.setState({
        routeTaskKey: 'PROJ-101',
        routeTaskStatus: 'loading',
        editingIssue: null,
        isLoading: true,
        initialSyncCompleted: false,
      });
    });

    await act(async () => {
      root.render(<App />);
    });

    // Verify task details modal is open with loading screen
    const loadingScreen = container.querySelector('[data-testid="task-sync-loading"]');
    expect(loadingScreen).not.toBeNull();
    expect(container.textContent).toContain('PROJ-101');

    // Simulate board sync finishing with PROJ-101
    await act(async () => {
      resolveFetchBoard({
        ok: true,
        json: async () => ({
          board_name: 'Engineering Sprint Board',
          sprint_name: 'Active Sprint 42',
          columns: [],
          issues: [testIssue],
        }),
      });
    });

    // Flush store update
    await act(async () => {
      useBoardStore.getState().resolveRouteTask();
    });

    expect(container.querySelector('[data-testid="task-sync-loading"]')).toBeNull();
    const summaryInput = container.querySelector('#edit-summary') as HTMLInputElement;
    expect(summaryInput?.value).toBe('Setup CI/CD pipeline');
  });

  it('triggers flushOfflineQueue on websocket open when pending offline items exist', async () => {
    let wsInstance: any = null;
    class MockWebSocket {
      onopen: (() => void) | null = null;
      onmessage: ((event: any) => void) | null = null;
      onclose: ((event: any) => void) | null = null;
      onerror: (() => void) | null = null;
      close = vi.fn();
      constructor() {
        wsInstance = this;
      }
    }
    const originalWebSocket = global.WebSocket;
    global.WebSocket = MockWebSocket as any;

    try {
      const flushSpy = vi.fn().mockResolvedValue(undefined);
      (useBoardStore.getState() as any).flushOfflineQueue = flushSpy;

      act(() => {
        useBoardStore.setState({
          isLoading: false,
          boardName: 'Engineering Sprint Board',
          issues: [testIssue],
          offlineOutbox: [
            {
              id: 'tx-offline-1',
              action: 'update_issue',
              issueKey: 'PROJ-101',
              payload: { summary: 'New summary' },
              createdAt: Date.now(),
            },
          ],
          syncStatus: 'offline',
          pendingSyncCount: 1,
        });
      });

      await act(async () => {
        root.render(<App />);
      });

      expect(wsInstance).not.toBeNull();

      // Trigger socket onopen
      await act(async () => {
        wsInstance.onopen?.();
      });

      expect(flushSpy).toHaveBeenCalled();
    } finally {
      global.WebSocket = originalWebSocket;
    }
  });
});

describe('App midnight / day-rollover auto-refresh (HOME-15715)', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const originalWebSocket = global.WebSocket;

  const futureStartIssue: JiraIssue = {
    id: '201',
    key: 'HOME-201',
    summary: 'Task starting tomorrow morning',
    priority: 'medium',
    status: { id: 'col-todo', name: 'To Do', category: 'todo' },
    assignee: { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
    start_date: '2026-06-11',
    updated_at: '2026-06-10T10:00:00Z',
  };

  const dueTodayIssue: JiraIssue = {
    id: '202',
    key: 'HOME-202',
    summary: 'Task due June 10 becoming overdue',
    priority: 'medium',
    status: { id: 'col-todo', name: 'To Do', category: 'todo' },
    assignee: { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
    due_date: '2026-06-10',
    updated_at: '2026-06-10T10:00:00Z',
  };

  const dueTomorrowIssue: JiraIssue = {
    id: '203',
    key: 'HOME-203',
    summary: 'Task due June 11 becoming expedited',
    priority: 'medium',
    status: { id: 'col-todo', name: 'To Do', category: 'todo' },
    assignee: { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
    due_date: '2026-06-11',
    updated_at: '2026-06-10T10:00:00Z',
  };

  beforeEach(() => {
    vi.useFakeTimers();
    class StubWebSocket {
      onopen: (() => void) | null = null;
      onmessage: ((event: any) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      close = vi.fn();
    }
    global.WebSocket = StubWebSocket as any;
    window.history.replaceState(null, '', '/people');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    global.WebSocket = originalWebSocket;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('automatically updates date-dependent filtering, sections, and refreshes board at local midnight', async () => {
    vi.setSystemTime(new Date(2026, 5, 10, 23, 59, 50, 0));

    const boardPayload = {
      board_name: 'Home Tasks',
      sprint_name: 'Active Sprint',
      columns: [
        { id: 'col-todo', name: 'To Do', category: 'todo', status_ids: ['1'] },
        { id: 'col-done', name: 'Done', category: 'done', status_ids: ['3'] },
      ],
      issues: [futureStartIssue, dueTodayIssue, dueTomorrowIssue],
    };

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (String(url).includes('/api/auth/config')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ authMode: 'none', googleClientId: null, authenticated: true, user: null }),
        });
      }
      if (String(url).includes('/api/users')) {
        return Promise.resolve({ ok: true, json: async () => [] });
      }
      if (String(url).includes('/api/account-types')) {
        return Promise.resolve({ ok: true, json: async () => ({ account_types: {} }) });
      }
      return Promise.resolve({
        ok: true,
        json: async () => boardPayload,
      });
    });
    global.fetch = fetchMock;

    act(() => {
      useBoardStore.setState({
        isLoading: false,
        boardName: 'Home Tasks',
        sprintName: 'Active Sprint',
        currentView: 'people',
        currentUser: 'Jacek Marchwicki',
        activeFilters: ['my', 'active', 'hide_epics'],
        activeFilter: 'my,active,hide_epics',
        issues: [futureStartIssue, dueTodayIssue, dueTomorrowIssue],
        offlineOutbox: [],
        pendingRolloverRefresh: false,
        errorMessage: null,
        isAuthRequired: false,
        editingIssue: null,
        routeTaskKey: null,
      });
    });

    await act(async () => {
      root.render(<App />);
    });

    // Before midnight (June 10 23:59:50):
    expect(useBoardStore.getState().currentDateKey).toBe('2026-06-10');
    expect(container.textContent).not.toContain('Task starting tomorrow morning');
    expect(container.querySelector('[data-testid="people-section-overdue"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="people-section-expedited"]')?.textContent
    ).toContain('Task due June 10 becoming overdue');
    expect(
      container.querySelector('[data-testid="people-section-other"]')?.textContent
    ).toContain('Task due June 11 becoming expedited');

    const boardCallsBefore = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes('/api/board')
    ).length;

    // Cross midnight into June 11 00:00:01
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });

    // After midnight (June 11 00:00:01):
    expect(useBoardStore.getState().currentDateKey).toBe('2026-06-11');
    // 1. Future start_date task now appears immediately
    expect(container.textContent).toContain('Task starting tomorrow morning');
    // 2. Task due June 10 moved from Expedited -> Overdue
    expect(
      container.querySelector('[data-testid="people-section-overdue"]')?.textContent
    ).toContain('Task due June 10 becoming overdue');
    // 3. Task due June 11 moved from To Do -> Expedited
    expect(
      container.querySelector('[data-testid="people-section-expedited"]')?.textContent
    ).toContain('Task due June 11 becoming expedited');
    // 4. Silent background /api/board refresh was triggered
    const boardCallsAfter = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes('/api/board')
    ).length;
    expect(boardCallsAfter).toBeGreaterThan(boardCallsBefore);
  });

  it('re-evaluates task visibility and overdue badges at midnight even while offline without crashing or showing errors', async () => {
    vi.setSystemTime(new Date(2026, 5, 10, 23, 59, 50, 0));

    // All network requests fail (offline)
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    act(() => {
      useBoardStore.setState({
        isLoading: false,
        boardName: 'Home Tasks',
        sprintName: 'Active Sprint',
        currentView: 'people',
        currentUser: 'Jacek Marchwicki',
        activeFilters: ['my', 'active', 'hide_epics'],
        activeFilter: 'my,active,hide_epics',
        issues: [futureStartIssue, dueTodayIssue],
        offlineOutbox: [],
        pendingRolloverRefresh: false,
        errorMessage: null,
        isAuthRequired: false,
        editingIssue: null,
        routeTaskKey: null,
      });
    });

    await act(async () => {
      root.render(<App />);
    });

    expect(container.textContent).not.toContain('Task starting tomorrow morning');
    expect(container.querySelector('[data-testid="people-section-overdue"]')).toBeNull();

    // Advance across midnight while offline
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000);
    });

    // UI still immediately reflects June 11 even though fetch rejected
    expect(useBoardStore.getState().currentDateKey).toBe('2026-06-11');
    expect(container.textContent).toContain('Task starting tomorrow morning');
    expect(
      container.querySelector('[data-testid="people-section-overdue"]')?.textContent
    ).toContain('Task due June 10 becoming overdue');
    // No disruptive error banner shown
    expect(useBoardStore.getState().errorMessage).toBeNull();
    expect(useBoardStore.getState().pendingRolloverRefresh).toBe(true);
  });

  it('catches missed midnight rollover when waking from sleep via visibilitychange', async () => {
    vi.setSystemTime(new Date(2026, 5, 10, 22, 0, 0, 0));

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        board_name: 'Home Tasks',
        sprint_name: 'Active Sprint',
        columns: [
          { id: 'col-todo', name: 'To Do', category: 'todo', status_ids: ['1'] },
          { id: 'col-done', name: 'Done', category: 'done', status_ids: ['3'] },
        ],
        issues: [futureStartIssue, dueTodayIssue],
      }),
    });
    global.fetch = fetchMock;

    act(() => {
      useBoardStore.setState({
        isLoading: false,
        boardName: 'Home Tasks',
        sprintName: 'Active Sprint',
        currentView: 'people',
        currentUser: 'Jacek Marchwicki',
        activeFilters: ['my', 'active', 'hide_epics'],
        activeFilter: 'my,active,hide_epics',
        issues: [futureStartIssue, dueTodayIssue],
        offlineOutbox: [],
        pendingRolloverRefresh: false,
        errorMessage: null,
        isAuthRequired: false,
        editingIssue: null,
        routeTaskKey: null,
      });
    });

    await act(async () => {
      root.render(<App />);
    });

    expect(container.textContent).not.toContain('Task starting tomorrow morning');
    const boardCallsBefore = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes('/api/board')
    ).length;

    // Simulate tablet sleeping overnight and waking at 07:15 next morning
    vi.setSystemTime(new Date(2026, 5, 11, 7, 15, 0, 0));
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(useBoardStore.getState().currentDateKey).toBe('2026-06-11');
    expect(container.textContent).toContain('Task starting tomorrow morning');
    const boardCallsAfter = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes('/api/board')
    ).length;
    expect(boardCallsAfter).toBeGreaterThan(boardCallsBefore);
  });
});

describe('App PWA Auto-Update Integration', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const originalNavigator = window.navigator;

  beforeEach(() => {
    vi.restoreAllMocks();
    resetPwaStateForTests();
    window.sessionStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (String(url).includes('/comments') || String(url).includes('/transitions')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          board_name: 'Engineering Sprint Board',
          sprint_name: 'Active Sprint 42',
          columns: [],
          issues: [testIssue],
        }),
      });
    });

    act(() => {
      useBoardStore.setState({
        isLoading: false,
        boardName: 'Engineering Sprint Board',
        sprintName: 'Active Sprint 42',
        issues: [testIssue],
        editingIssue: null,
        isCreateModalOpen: false,
        isAuthRequired: false,
        errorMessage: null,
        routeTaskKey: null,
      });
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    resetPwaStateForTests();
    Object.defineProperty(window, 'navigator', {
      value: originalNavigator,
      writable: true,
      configurable: true,
    });
  });

  it('defers automatic PWA update reload while Edit modal is open and reloads immediately on close', async () => {
    const swListeners: Record<string, Array<() => void>> = {};
    const mockReload = vi.fn();

    Object.defineProperty(window, 'navigator', {
      value: {
        ...originalNavigator,
        onLine: true,
        serviceWorker: {
          controller: {} as ServiceWorker,
          register: vi.fn().mockResolvedValue({
            scope: './',
            update: vi.fn().mockResolvedValue(undefined),
          }),
          addEventListener: vi.fn((type: string, cb: () => void) => {
            swListeners[type] = swListeners[type] || [];
            swListeners[type].push(cb);
          }),
          removeEventListener: vi.fn(),
        },
      },
      writable: true,
      configurable: true,
    });

    await registerServiceWorker({ reload: mockReload });

    act(() => {
      useBoardStore.setState({ editingIssue: testIssue });
    });

    await act(async () => {
      root.render(<App />);
    });

    // New SW activates while user is editing an issue -> must NOT interrupt editing
    swListeners['controllerchange']?.forEach((fn) => fn());
    expect(mockReload).not.toHaveBeenCalled();

    // Once user closes the modal, pending PWA update reload triggers immediately
    await act(async () => {
      useBoardStore.setState({ editingIssue: null });
    });
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('checks for PWA updates when WebSocket connects while online', async () => {
    let wsInstance: any = null;
    class MockWebSocket {
      onopen: (() => void) | null = null;
      onmessage: ((event: any) => void) | null = null;
      onclose: ((event: any) => void) | null = null;
      onerror: ((event: any) => void) | null = null;
      close = vi.fn();
      constructor() {
        wsInstance = this;
      }
    }
    const originalWebSocket = global.WebSocket;
    global.WebSocket = MockWebSocket as any;

    const mockUpdate = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window, 'navigator', {
      value: {
        ...originalNavigator,
        onLine: true,
        serviceWorker: {
          controller: {} as ServiceWorker,
          register: vi.fn().mockResolvedValue({
            scope: './',
            update: mockUpdate,
          }),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        },
      },
      writable: true,
      configurable: true,
    });

    try {
      await registerServiceWorker();

      await act(async () => {
        root.render(<App />);
      });

      expect(wsInstance).not.toBeNull();
      await act(async () => {
        wsInstance.onopen?.();
      });

      expect(mockUpdate).toHaveBeenCalledTimes(1);
    } finally {
      global.WebSocket = originalWebSocket;
    }
  });

  it('reactively updates resolved theme when system prefers-color-scheme changes in auto mode', async () => {
    const originalMatchMedia = window.matchMedia;
    let isDark = true;
    const listeners = new Set<(e: MediaQueryListEvent) => void>();

    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches:
        query === '(prefers-color-scheme: dark)'
          ? isDark
          : query === '(prefers-color-scheme: light)'
            ? !isDark
            : false,
      media: query,
      onchange: null,
      addEventListener: (_event: string, cb: (e: MediaQueryListEvent) => void) => {
        if (query === '(prefers-color-scheme: dark)') listeners.add(cb);
      },
      removeEventListener: (_event: string, cb: (e: MediaQueryListEvent) => void) => {
        listeners.delete(cb);
      },
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;

    try {
      act(() => {
        useBoardStore.setState({
          theme: 'auto',
          darkVariant: 'kiosk',
          resolvedTheme: 'kiosk',
        });
      });

      await act(async () => {
        root.render(<App />);
      });

      isDark = false;
      await act(async () => {
        for (const cb of listeners) {
          cb({ matches: false } as MediaQueryListEvent);
        }
      });

      expect(useBoardStore.getState().resolvedTheme).toBe('light');
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');

      isDark = true;
      await act(async () => {
        for (const cb of listeners) {
          cb({ matches: true } as MediaQueryListEvent);
        }
      });

      expect(useBoardStore.getState().resolvedTheme).toBe('kiosk');
      expect(document.documentElement.getAttribute('data-theme')).toBe('kiosk');
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});
