import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { BacklogView } from './BacklogView.tsx';
import { useBoardStore } from '../store/boardStore.ts';
import { JiraIssue } from '../types/jira.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const testIssues: JiraIssue[] = [
  {
    id: '1',
    key: 'PROJ-1',
    summary: 'Active sprint task',
    priority: 'high',
    status: { id: 'col-todo', name: 'To Do', category: 'todo' },
    story_points: 5,
    assignee: { displayName: 'Jacek Marchwicki' },
    start_date: '2026-10-01',
  },
  {
    id: '2',
    key: 'PROJ-2',
    summary: 'Backlog feature item',
    priority: 'medium',
    status: { id: '0', name: 'Backlog', category: 'todo' },
    story_points: 3,
    assignee: { displayName: 'Alex Lead' },
    start_date: '2026-10-01',
  },
  {
    id: '3',
    key: 'PROJ-3',
    summary: 'Unassigned backlog item',
    priority: 'low',
    status: { id: '0', name: 'Backlog', category: 'todo' },
    story_points: 2,
    assignee: null,
    start_date: null,
  },
  {
    id: '4',
    key: 'PROJ-4',
    summary: 'Future sprint task',
    priority: 'low',
    status: { id: 'col-todo', name: 'To Do', category: 'todo' },
    story_points: 1,
    assignee: { displayName: 'Jacek Marchwicki' },
    start_date: '2099-01-01',
  },
];

describe('BacklogView component', () => {
  beforeEach(() => {
    act(() => {
      useBoardStore.setState({
        issues: testIssues,
        sprintName: 'Sprint 42',
        searchQuery: '',
        activeFilters: [],
        activeFilter: 'all',
        columns: [
          { id: 'col-todo', name: 'To Do', category: 'todo' },
          { id: 'col-done', name: 'Done', category: 'done' },
        ],
      });
    });
  });

  it('renders both the Active Sprint and Backlog sections with their respective issues', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);

    await act(async () => {
      root.render(<BacklogView />);
    });

    expect(container.textContent).toContain('Sprint 42');
    expect(container.textContent).toContain('Active sprint task');
    expect(container.textContent).toContain('Backlog');
    expect(container.textContent).toContain('Backlog feature item');
    expect(container.textContent).toContain('Unassigned backlog item');
    expect(container.textContent).toContain('Future sprint task');

    await act(async () => {
      root.unmount();
    });
  });

  it('filters issues by search query across both sections', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);

    await act(async () => {
      useBoardStore.setState({ searchQuery: 'Backlog feature' });
      root.render(<BacklogView />);
    });

    expect(container.textContent).not.toContain('Active sprint task');
    expect(container.textContent).toContain('Backlog feature item');

    await act(async () => {
      root.unmount();
    });
  });

  it('filters issues when "my" filter is active (includes me and unassigned, excludes others)', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);

    await act(async () => {
      useBoardStore.setState({ activeFilters: ['my'], activeFilter: 'my' });
      root.render(<BacklogView />);
    });

    expect(container.textContent).toContain('Active sprint task');
    expect(container.textContent).toContain('Unassigned backlog item');
    expect(container.textContent).not.toContain('Backlog feature item');

    await act(async () => {
      root.unmount();
    });
  });

  it('filters issues when "active" filter is active (excludes future start dates)', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);

    await act(async () => {
      useBoardStore.setState({ activeFilters: ['active'], activeFilter: 'active' });
      root.render(<BacklogView />);
    });

    expect(container.textContent).toContain('Active sprint task');
    expect(container.textContent).toContain('Backlog feature item');
    expect(container.textContent).toContain('Unassigned backlog item');
    expect(container.textContent).not.toContain('Future sprint task');

    await act(async () => {
      root.unmount();
    });
  });

  it('applies safe-area bottom inset padding so content is fully scrollable above navigation buttons', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);

    await act(async () => {
      root.render(<BacklogView />);
    });

    const main = container.querySelector('main');
    expect(main).not.toBeNull();
    expect(main?.className).toContain('pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]');

    await act(async () => {
      root.unmount();
    });
  });

  it('re-evaluates active start_date filter and due date badges immediately when currentDateKey rolls over', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 5, 10, 23, 59, 55, 0));

      const rollingIssues: JiraIssue[] = [
        {
          id: '10',
          key: 'HOME-10',
          summary: 'Starts on June 11',
          priority: 'medium',
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
          assignee: { displayName: 'Jacek Marchwicki' },
          start_date: '2026-06-11',
        },
        {
          id: '11',
          key: 'HOME-11',
          summary: 'Due on June 10',
          priority: 'medium',
          status: { id: '0', name: 'Backlog', category: 'todo' },
          assignee: { displayName: 'Jacek Marchwicki' },
          due_date: '2026-06-10',
        },
      ];

      act(() => {
        useBoardStore.setState({
          issues: rollingIssues,
          activeFilters: ['active'],
          activeFilter: 'active',
          currentDateKey: '2026-06-10',
        });
      });

      const container = document.createElement('div');
      const root = createRoot(container);

      await act(async () => {
        root.render(<BacklogView />);
      });

      // Before midnight: HOME-10 is hidden, HOME-11 is not yet Overdue
      expect(container.textContent).not.toContain('Starts on June 11');
      expect(container.querySelector('[title*="Overdue"]')).toBeNull();

      // Roll clock & currentDateKey to June 11
      vi.setSystemTime(new Date(2026, 5, 11, 0, 0, 1, 0));
      await act(async () => {
        useBoardStore.getState().setCurrentDateKey('2026-06-11');
      });

      expect(container.textContent).toContain('Starts on June 11');
      expect(container.querySelector('[title="Due date: 2026-06-10 (Overdue)"]')).not.toBeNull();

      await act(async () => {
        root.unmount();
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
