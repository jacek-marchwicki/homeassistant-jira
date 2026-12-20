import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { DndContext } from '@dnd-kit/core';
import { PeopleColumn } from './PeopleColumn.tsx';
import { JiraIssue, BoardColumn } from '../types/jira.ts';
import { useBoardStore } from '../store/boardStore.ts';

const testColumns: BoardColumn[] = [
  { id: 'col-ready', name: 'Ready', category: 'todo', status_ids: ['10'] },
  { id: 'col-inprogress', name: 'In Progress', category: 'inprogress', status_ids: ['20'] },
  { id: 'col-done', name: 'Done', category: 'done', status_ids: ['30'] },
];

const mockNow = new Date('2026-10-05T12:00:00Z');

describe('PeopleColumn Component', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    useBoardStore.setState({
      columns: testColumns,
      currentUser: 'Jacek Marchwicki',
      issues: [],
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('renders person header with displayName, initials avatar, and issue count', async () => {
    const issues: JiraIssue[] = [
      {
        id: '1',
        key: 'PROJ-1',
        summary: 'Task assigned to Alice',
        priority: 'medium',
        status: { id: 'col-ready', name: 'Ready', category: 'todo' },
        assignee: { displayName: 'Alice Engineer', accountId: 'usr-alice' },
      },
    ];

    await act(async () => {
      root.render(
        <DndContext>
          <PeopleColumn
            person={{ displayName: 'Alice Engineer', accountId: 'usr-alice' }}
            issues={issues}
          />
        </DndContext>
      );
    });

    expect(container.textContent).toContain('Alice Engineer');
    expect(container.textContent).toContain('AE'); // Initials in avatar
    expect(container.textContent).toContain('1'); // Count
    expect(container.textContent).toContain('Task assigned to Alice');
  });

  it('renders unassigned tasks and assigned tasks within the column', async () => {
    const issues: JiraIssue[] = [
      {
        id: '1',
        key: 'PROJ-1',
        summary: 'Directly assigned to Bob',
        priority: 'high',
        status: { id: 'col-ready', name: 'Ready', category: 'todo' },
        assignee: { displayName: 'Bob Backend', accountId: 'usr-bob' },
      },
      {
        id: '2',
        key: 'PROJ-2',
        summary: 'Unassigned task visible for Bob',
        priority: 'medium',
        status: { id: 'col-ready', name: 'Ready', category: 'todo' },
        assignee: null,
      },
    ];

    await act(async () => {
      root.render(
        <DndContext>
          <PeopleColumn
            person={{ displayName: 'Bob Backend', accountId: 'usr-bob' }}
            issues={issues}
          />
        </DndContext>
      );
    });

    expect(container.textContent).toContain('Directly assigned to Bob');
    expect(container.textContent).toContain('Unassigned task visible for Bob');
  });

  it('renders Done tasks updated within 24h as crossed out (line-through)', async () => {
    const issues: JiraIssue[] = [
      {
        id: '1',
        key: 'PROJ-1',
        summary: 'Recently completed task',
        priority: 'medium',
        status: { id: 'col-done', name: 'Done', category: 'done' },
        assignee: { displayName: 'Alice Engineer', accountId: 'usr-alice' },
        updated_at: new Date(mockNow.getTime() - 2 * 60 * 60 * 1000).toISOString(), // 2 hours ago
      },
    ];

    await act(async () => {
      root.render(
        <DndContext>
          <PeopleColumn
            person={{ displayName: 'Alice Engineer', accountId: 'usr-alice' }}
            issues={issues}
            now={mockNow}
          />
        </DndContext>
      );
    });

    expect(container.textContent).toContain('Recently completed task');
    const summaryEl = container.querySelector('[title="Click to edit PROJ-1"]');
    expect(summaryEl?.className).toContain('line-through');
  });

  it('filters out Done tasks older than 24 hours', async () => {
    const issues: JiraIssue[] = [
      {
        id: '1',
        key: 'PROJ-1',
        summary: 'Recent completed task',
        priority: 'medium',
        status: { id: 'col-done', name: 'Done', category: 'done' },
        assignee: { displayName: 'Alice Engineer', accountId: 'usr-alice' },
        updated_at: new Date(mockNow.getTime() - 2 * 60 * 60 * 1000).toISOString(),
      },
      {
        id: '2',
        key: 'PROJ-2',
        summary: 'Old completed task from 3 days ago',
        priority: 'low',
        status: { id: 'col-done', name: 'Done', category: 'done' },
        assignee: { displayName: 'Alice Engineer', accountId: 'usr-alice' },
        updated_at: new Date(mockNow.getTime() - 72 * 60 * 60 * 1000).toISOString(),
      },
    ];

    await act(async () => {
      root.render(
        <DndContext>
          <PeopleColumn
            person={{ displayName: 'Alice Engineer', accountId: 'usr-alice' }}
            issues={issues}
            now={mockNow}
          />
        </DndContext>
      );
    });

    expect(container.textContent).toContain('Recent completed task');
    expect(container.textContent).not.toContain('Old completed task from 3 days ago');
  });

  it('renders tasks with recreate_after == "1d" in the normal To Do section without Home as Usual section', async () => {
    const issues: JiraIssue[] = [
      {
        id: '1',
        key: 'PROJ-1',
        summary: 'Daily task treated as normal To Do',
        priority: 'medium',
        status: { id: 'col-ready', name: 'Ready', category: 'todo' },
        assignee: { displayName: 'Alice Engineer', accountId: 'usr-alice' },
        recreate_after: '1d',
        start_date: '2026-10-01',
      },
      {
        id: '2',
        key: 'PROJ-2',
        summary: 'In Progress Task',
        priority: 'medium',
        status: { id: 'col-inprogress', name: 'In Progress', category: 'inprogress' },
        assignee: { displayName: 'Alice Engineer', accountId: 'usr-alice' },
      },
    ];

    await act(async () => {
      root.render(
        <DndContext>
          <PeopleColumn
            person={{ displayName: 'Alice Engineer', accountId: 'usr-alice' }}
            issues={issues}
            now={mockNow}
          />
        </DndContext>
      );
    });

    expect(container.textContent).toContain('Daily task treated as normal To Do');
    expect(container.querySelector('[data-testid="people-section-home-as-usual"]')).toBeNull();
    expect(container.querySelector('[data-testid="people-section-other"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="people-section-other"]')?.textContent).toContain(
      'Daily task treated as normal To Do'
    );
  });

  it('renders animated AllTasksDoneCard for a recently completed child column and stops animating after 2 minutes', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(mockNow);
      useBoardStore.setState({
        accountTypes: { tommy: 'child' },
        celebrationMascot: 'astro-dino',
        currentDateKey: '2026-10-05',
        searchQuery: '',
      });

      const issues: JiraIssue[] = [
        {
          id: '1',
          key: 'HOME-1',
          summary: 'Brush teeth',
          priority: 'medium',
          status: { id: 'col-done', name: 'Done', category: 'done' },
          assignee: { displayName: 'Tommy', accountId: 'usr-tommy' },
          updated_at: new Date(mockNow.getTime() - 15 * 1000).toISOString(),
        },
      ];

      await act(async () => {
        root.render(
          <DndContext>
            <PeopleColumn
              person={{ displayName: 'Tommy', accountId: 'usr-tommy' }}
              issues={issues}
              now={mockNow}
            />
          </DndContext>
        );
      });

      const card = container.querySelector('[data-testid="all-tasks-done-card"]');
      expect(card).not.toBeNull();
      expect(card?.getAttribute('data-animated')).toBe('true');
      const mascot = container.querySelector('[data-testid="mascot-astro-dino"]');
      expect(mascot).not.toBeNull();
      expect(mascot?.getAttribute('data-variant')).toBe('idle');
      expect(container.textContent).toContain('Brush teeth');

      // Advance past the remaining 105 seconds -> animation stops automatically at 2 minutes
      await act(async () => {
        vi.advanceTimersByTime(105 * 1000);
      });
      expect(card?.getAttribute('data-animated')).toBe('false');
      expect(
        container.querySelector('[data-testid="mascot-astro-dino"]')?.getAttribute('data-variant')
      ).toBe('static');
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders AllTasksDoneCard statically for a child column when all tasks were finished more than 2 minutes ago', async () => {
    useBoardStore.setState({
      accountTypes: { tommy: 'child' },
      celebrationMascot: 'astro-dino',
      currentDateKey: '2026-10-05',
      searchQuery: '',
    });

    const issues: JiraIssue[] = [
      {
        id: '1',
        key: 'HOME-1',
        summary: 'Brush teeth',
        priority: 'medium',
        status: { id: 'col-done', name: 'Done', category: 'done' },
        assignee: { displayName: 'Tommy', accountId: 'usr-tommy' },
        updated_at: new Date(mockNow.getTime() - 1 * 60 * 60 * 1000).toISOString(),
      },
    ];

    await act(async () => {
      root.render(
        <DndContext>
          <PeopleColumn
            person={{ displayName: 'Tommy', accountId: 'usr-tommy' }}
            issues={issues}
            now={mockNow}
          />
        </DndContext>
      );
    });

    const card = container.querySelector('[data-testid="all-tasks-done-card"]');
    expect(card).not.toBeNull();
    expect(card?.getAttribute('data-animated')).toBe('false');
    const mascot = container.querySelector('[data-testid="mascot-astro-dino"]');
    expect(mascot).not.toBeNull();
    expect(mascot?.getAttribute('data-variant')).toBe('static');
    expect(container.querySelector('[data-testid="all-done-mascot-button"]')).not.toBeNull();
    expect(container.textContent).toContain('Brush teeth');
  });

  it('renders a static (non-animated) AllTasksDoneCard for parent columns when all active tasks are done', async () => {
    useBoardStore.setState({
      accountTypes: { tommy: 'child' },
      celebrationMascot: 'astro-cat',
      currentDateKey: '2026-10-05',
      searchQuery: '',
    });

    await act(async () => {
      root.render(
        <DndContext>
          <PeopleColumn
            person={{ displayName: 'Alice Engineer', accountId: 'usr-alice' }}
            issues={[
              {
                id: '3',
                key: 'HOME-3',
                summary: 'Parent task done',
                priority: 'medium',
                status: { id: 'col-done', name: 'Done', category: 'done' },
                assignee: { displayName: 'Alice Engineer', accountId: 'usr-alice' },
                updated_at: new Date(mockNow.getTime() - 1 * 60 * 60 * 1000).toISOString(),
              },
            ]}
            now={mockNow}
          />
        </DndContext>
      );
    });

    const card = container.querySelector('[data-testid="all-tasks-done-card"]');
    expect(card).not.toBeNull();
    expect(card?.getAttribute('data-animated')).toBe('false');
    const mascot = container.querySelector('[data-testid="mascot-astro-cat"]');
    expect(mascot).not.toBeNull();
    expect(mascot?.getAttribute('data-variant')).toBe('static');
    expect(container.querySelector('[data-testid="all-done-mascot-button"]')).toBeNull();
  });

  it('does NOT render AllTasksDoneCard when a column has zero tasks or still has active tasks', async () => {
    useBoardStore.setState({
      accountTypes: { tommy: 'child' },
      celebrationMascot: 'astro-cat',
      currentDateKey: '2026-10-05',
      searchQuery: '',
    });

    // 1. Empty column -> No issues, no all-done card
    await act(async () => {
      root.render(
        <DndContext>
          <PeopleColumn
            person={{ displayName: 'Tommy', accountId: 'usr-tommy' }}
            issues={[]}
            now={mockNow}
          />
        </DndContext>
      );
    });
    expect(container.querySelector('[data-testid="all-tasks-done-card"]')).toBeNull();
    expect(container.textContent).toContain('No issues');

    // 2. Column with 1 active + 1 done -> no all-done card
    await act(async () => {
      root.render(
        <DndContext>
          <PeopleColumn
            person={{ displayName: 'Tommy', accountId: 'usr-tommy' }}
            issues={[
              {
                id: '1',
                key: 'HOME-1',
                summary: 'Brush teeth',
                priority: 'medium',
                status: { id: 'col-done', name: 'Done', category: 'done' },
                assignee: { displayName: 'Tommy', accountId: 'usr-tommy' },
                updated_at: new Date(mockNow.getTime() - 1 * 60 * 60 * 1000).toISOString(),
              },
              {
                id: '2',
                key: 'HOME-2',
                summary: 'Tidy Lego',
                priority: 'medium',
                status: { id: 'col-ready', name: 'Ready', category: 'todo' },
                assignee: { displayName: 'Tommy', accountId: 'usr-tommy' },
              },
            ]}
            now={mockNow}
          />
        </DndContext>
      );
    });
    expect(container.querySelector('[data-testid="all-tasks-done-card"]')).toBeNull();
  });

  it('applies deterministic min-w-[116px] and min-h-[30px] to the Assign here drop badge', async () => {
    await act(async () => {
      root.render(
        <DndContext>
          <PeopleColumn
            person={{ displayName: 'Alice Engineer', accountId: 'usr-alice' }}
            issues={[]}
            now={mockNow}
            isHighlighted={true}
          />
        </DndContext>
      );
    });

    const badge = container.querySelector('[data-testid="drop-badge-usr-alice"]') as HTMLElement;
    expect(badge).not.toBeNull();
    expect(badge.className).toContain('min-w-[116px]');
    expect(badge.className).toContain('min-h-[30px]');
  });
});

