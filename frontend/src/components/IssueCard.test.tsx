import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { IssueCard } from './IssueCard.tsx';
import { clearBackgroundCache } from '../utils/useTaskBackground.ts';
import { useBoardStore } from '../store/boardStore.ts';
import { JiraIssue } from '../types/jira.ts';
import * as celebrationEffects from '../utils/celebrationEffects.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockIssueTodo: JiraIssue = {
  id: '101',
  key: 'PROJ-101',
  summary: 'Implement dynamic proxy root path support',
  priority: 'high',
  status: { id: 'col-todo', name: 'To Do', category: 'todo' },
  assignee: { displayName: 'Jacek Marchwicki' },
  due_date: '2026-10-15',
};

const mockIssueDone: JiraIssue = {
  id: '102',
  key: 'PROJ-102',
  summary: 'Zero perceptual latency optimistic state store',
  priority: 'highest',
  status: { id: 'col-done', name: 'Done', category: 'done' },
  assignee: { displayName: 'Jacek Marchwicki' },
};

const choreIssue: JiraIssue = {
  id: '103',
  key: 'CHORE-101',
  summary: 'Clean bedroom and fold clothes',
  priority: 'high',
  status: { id: 'col-todo', name: 'To Do', category: 'todo' },
};

describe('IssueCard component', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let originalImage: typeof Image;

  beforeEach(() => {
    clearBackgroundCache();
    originalImage = window.Image;
    act(() => {
      useBoardStore.setState({
        issues: [mockIssueTodo, mockIssueDone, choreIssue],
        columns: [
          { id: 'col-todo', name: 'To Do', category: 'todo', status_ids: ['col-todo'] },
          { id: 'col-inprogress', name: 'In Progress', category: 'inprogress', status_ids: ['col-inprogress'] },
          { id: 'col-done', name: 'Done', category: 'done', status_ids: ['col-done'] },
        ],
        jiraUrl: 'https://jira.example.com',
      });
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    window.Image = originalImage;
    globalThis.Image = originalImage;
    vi.restoreAllMocks();
  });

  it('renders key, summary, priority, and quick Done button for todo issue without Jira link or Edit button', async () => {
    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueTodo.key]}>
            <IssueCard issue={mockIssueTodo} />
          </SortableContext>
        </DndContext>
      );
    });

    expect(container.textContent).toContain('PROJ-101');
    expect(container.textContent).toContain('Implement dynamic proxy root path support');
    expect(container.textContent).toContain('Done');

    // Issue key Jira link should NOT exist on the board
    const link = container.querySelector('a[aria-label="Open PROJ-101 in Jira"]');
    expect(link).toBeNull();

    // Edit button should be removed
    const editBtn = container.querySelector('button[aria-label="Edit PROJ-101"]');
    expect(editBtn).toBeNull();

    // Quick Done button must exist
    const doneBtn = container.querySelector('button[aria-label="Mark PROJ-101 as Done"]');
    expect(doneBtn).not.toBeNull();
  });

  it('does NOT render status picker dropdown in IssueCard', async () => {
    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueTodo.key]}>
            <IssueCard issue={mockIssueTodo} />
          </SortableContext>
        </DndContext>
      );
    });

    // Verify status picker select or combobox is NOT rendered
    const statusSelect = container.querySelector('select[id^="status-select"]');
    expect(statusSelect).toBeNull();

    const statusCombobox = container.querySelector('[role="combobox"][aria-label^="Change status"]');
    expect(statusCombobox).toBeNull();

    const changeStatusElem = container.querySelector('[title="Change Status"]');
    expect(changeStatusElem).toBeNull();
  });

  it('does not render quick Done button for Done issue, and does not render status picker', async () => {
    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueDone.key]}>
            <IssueCard issue={mockIssueDone} />
          </SortableContext>
        </DndContext>
      );
    });

    // Mark as Done button should not exist on already Done issues
    const doneBtn = container.querySelector('button[aria-label="Mark PROJ-102 as Done"]');
    expect(doneBtn).toBeNull();

    // Status picker must not exist
    const statusSelect = container.querySelector('select[id^="status-select"]');
    expect(statusSelect).toBeNull();
  });

  it('calls markIssueDoneWithUndo when quick Done button is clicked', async () => {
    const markDoneSpy = vi.fn();
    act(() => {
      useBoardStore.setState({
        markIssueDoneWithUndo: markDoneSpy,
      });
    });

    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueTodo.key]}>
            <IssueCard issue={mockIssueTodo} />
          </SortableContext>
        </DndContext>
      );
    });

    const doneBtn = container.querySelector('button[aria-label="Mark PROJ-101 as Done"]');
    expect(doneBtn).not.toBeNull();

    await act(async () => {
      doneBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(markDoneSpy).toHaveBeenCalledWith('PROJ-101', 'done', 'Done', undefined, {
      targetStatusId: 'col-done',
      allowCategoryFallback: true,
    });
  });

  it('applies stable viewTransitionName style based on issue key regardless of status, but omits it for drag overlays', async () => {
    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueTodo.key]}>
            <IssueCard issue={mockIssueTodo} />
          </SortableContext>
        </DndContext>
      );
    });

    const todoArticle = container.querySelector('article[data-testid="issue-card-PROJ-101"]') as HTMLElement | null;
    expect(todoArticle).not.toBeNull();
    expect(todoArticle?.style.viewTransitionName).toBe('issue-proj-101');

    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueDone.key]}>
            <IssueCard issue={mockIssueDone} />
          </SortableContext>
        </DndContext>
      );
    });

    const doneArticle = container.querySelector('article[data-testid="issue-card-PROJ-102"]') as HTMLElement | null;
    expect(doneArticle).not.toBeNull();
    // Must remain stable (issue-proj-102) rather than changing to issue-done-proj-102
    // so CSS View Transitions morphs the card smoothly without disappearing background image
    expect(doneArticle?.style.viewTransitionName).toBe('issue-proj-102');

    await act(async () => {
      root.render(
        <DndContext>
          <IssueCard issue={mockIssueTodo} isDragOverlay />
        </DndContext>
      );
    });

    const overlayArticle = container.querySelector('article[data-testid="issue-card-PROJ-101"]') as HTMLElement | null;
    expect(overlayArticle).not.toBeNull();
    expect(overlayArticle?.style.viewTransitionName).toBeFalsy();

    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueTodo.key]}>
            <IssueCard issue={mockIssueTodo} sourceColumnId="user-123" />
          </SortableContext>
        </DndContext>
      );
    });

    const scopedArticle = container.querySelector('article[data-testid="issue-card-PROJ-101"]') as HTMLElement | null;
    expect(scopedArticle).not.toBeNull();
    expect(scopedArticle?.style.viewTransitionName).toBe('issue-user-123-proj-101');
  });

  it('keeps stable viewTransitionName and continuously renders background when marked as done', async () => {
    let triggerOnload: (() => void) | null = null;
    const MockImg = class {
      set onload(cb: () => void) {
        triggerOnload = cb;
      }
      set onerror(_cb: () => void) {}
      set src(_val: string) {}
    } as unknown as typeof Image;
    window.Image = MockImg;
    globalThis.Image = MockImg;

    // 1. Initial render with active issue
    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueTodo.key]}>
            <IssueCard issue={mockIssueTodo} sourceColumnId="col-1" />
          </SortableContext>
        </DndContext>
      );
    });

    // 2. Image loads
    await act(async () => {
      triggerOnload?.();
    });

    const todoCard = container.querySelector('article[data-testid="issue-card-PROJ-101"]') as HTMLElement;
    expect(todoCard).not.toBeNull();
    expect(todoCard.style.viewTransitionName).toBe('issue-col-1-proj-101');
    expect(todoCard.style.backgroundImage).toContain('/api/issues/PROJ-101/background');

    // 3. Mark as done: re-render with done status category
    const completedIssue: JiraIssue = {
      ...mockIssueTodo,
      status: { id: 'col-done', name: 'Done', category: 'done' },
    };

    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[completedIssue.key]}>
            <IssueCard issue={completedIssue} sourceColumnId="col-1" />
          </SortableContext>
        </DndContext>
      );
    });

    const doneCard = container.querySelector('article[data-testid="issue-card-PROJ-101"]') as HTMLElement;
    expect(doneCard).not.toBeNull();
    // Stable view-transition-name guarantees browser morphs the card instead of cross-fading
    expect(doneCard.style.viewTransitionName).toBe('issue-col-1-proj-101');
    // Background image is immediately preserved without blank/empty flash
    expect(doneCard.style.backgroundImage).toContain('/api/issues/PROJ-101/background');
  });

  it('invokes document.startViewTransition when available on quick Done action', async () => {
    const startViewTransitionSpy = vi.fn((cb: () => void) => {
      cb();
    });
    (document as unknown as { startViewTransition: unknown }).startViewTransition = startViewTransitionSpy;

    const markDoneSpy = vi.fn();
    act(() => {
      useBoardStore.setState({
        markIssueDoneWithUndo: markDoneSpy,
      });
    });

    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueTodo.key]}>
            <IssueCard issue={mockIssueTodo} />
          </SortableContext>
        </DndContext>
      );
    });

    const doneBtn = container.querySelector('button[aria-label="Mark PROJ-101 as Done"]');
    await act(async () => {
      doneBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(startViewTransitionSpy).toHaveBeenCalledTimes(1);
    expect(markDoneSpy).toHaveBeenCalledWith('PROJ-101', 'done', 'Done', undefined, {
      targetStatusId: 'col-done',
      allowCategoryFallback: true,
    });

    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
  });

  it('calls setEditingIssue when clicking anywhere on the card, but NOT when clicking Done button', async () => {
    const setEditingIssueSpy = vi.fn();
    const markDoneSpy = vi.fn();
    act(() => {
      useBoardStore.setState({
        setEditingIssue: setEditingIssueSpy,
        markIssueDoneWithUndo: markDoneSpy,
      });
    });

    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueTodo.key]}>
            <IssueCard issue={mockIssueTodo} />
          </SortableContext>
        </DndContext>
      );
    });

    // 1. Click on card article itself
    const card = container.querySelector('[data-testid="issue-card-PROJ-101"]') as HTMLElement;
    expect(card).not.toBeNull();

    await act(async () => {
      card.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(setEditingIssueSpy).toHaveBeenCalledTimes(1);
    expect(setEditingIssueSpy).toHaveBeenCalledWith(mockIssueTodo);

    setEditingIssueSpy.mockClear();

    // 2. Click on summary
    const summary = container.querySelector('p') as HTMLElement;
    expect(summary).not.toBeNull();
    await act(async () => {
      summary.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(setEditingIssueSpy).toHaveBeenCalledTimes(1);
    expect(setEditingIssueSpy).toHaveBeenCalledWith(mockIssueTodo);

    setEditingIssueSpy.mockClear();

    // 3. Click on Done button - should NOT trigger setEditingIssue
    const doneBtn = container.querySelector('button[aria-label="Mark PROJ-101 as Done"]') as HTMLElement;
    expect(doneBtn).not.toBeNull();

    await act(async () => {
      doneBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(markDoneSpy).toHaveBeenCalledWith('PROJ-101', 'done', 'Done', undefined, {
      targetStatusId: 'col-done',
      allowCategoryFallback: true,
    });
    expect(setEditingIssueSpy).not.toHaveBeenCalled();
  });

  it('renders anchor element with href to /task/:key allowing right-click URL copy and new tab opening', async () => {
    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueTodo.key]}>
            <IssueCard issue={mockIssueTodo} />
          </SortableContext>
        </DndContext>
      );
    });

    const taskLink = container.querySelector('a[href="/task/PROJ-101"]') as HTMLAnchorElement;
    expect(taskLink).not.toBeNull();
    expect(taskLink.getAttribute('href')).toBe('/task/PROJ-101');
  });

  it('renders default surface background styling when no background image is available', async () => {
    let triggerOnerror: (() => void) | null = null;
    const MockImg = class {
      set onload(_cb: () => void) {}
      set onerror(cb: () => void) {
        triggerOnerror = cb;
      }
      set src(_val: string) {}
    } as unknown as typeof Image;
    window.Image = MockImg;
    globalThis.Image = MockImg;

    await act(async () => {
      root.render(
        <DndContext>
          <IssueCard issue={choreIssue} />
        </DndContext>
      );
    });

    await act(async () => {
      triggerOnerror?.();
    });

    const card = container.querySelector('[data-testid="issue-card-CHORE-101"]') as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.style.backgroundImage).toBe('');
    expect(card.className).toContain('bg-[var(--jira-surface-elevated)]');
  });

  it('applies gradient overlay and background image when image loads successfully', async () => {
    let triggerOnload: (() => void) | null = null;
    const MockImg = class {
      set onload(cb: () => void) {
        triggerOnload = cb;
      }
      set onerror(_cb: () => void) {}
      set src(_val: string) {}
    } as unknown as typeof Image;
    window.Image = MockImg;
    globalThis.Image = MockImg;

    await act(async () => {
      root.render(
        <DndContext>
          <IssueCard issue={choreIssue} />
        </DndContext>
      );
    });

    await act(async () => {
      triggerOnload?.();
    });

    const card = container.querySelector('[data-testid="issue-card-CHORE-101"]') as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.style.backgroundImage).toContain('/api/issues/CHORE-101/background');
    expect(card.style.backgroundImage).toContain('linear-gradient');
    expect(card.style.backgroundSize).toBe('cover');
  });

  it('triggers celebration animation when quick Done is clicked for a child task', async () => {
    const triggerSpy = vi.spyOn(celebrationEffects, 'triggerDoneCelebration').mockImplementation(() => 'dual-cannon');
    const childIssue: JiraIssue = {
      ...mockIssueTodo,
      key: 'CHILD-1',
      assignee: { displayName: 'Tommy' },
    };

    act(() => {
      useBoardStore.setState({
        accountTypes: { tommy: 'child' },
        transitionIssueOptimistic: vi.fn(),
      });
    });

    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[childIssue.key]}>
            <IssueCard issue={childIssue} />
          </SortableContext>
        </DndContext>
      );
    });

    const doneBtn = container.querySelector('button[aria-label="Mark CHILD-1 as Done"]');
    expect(doneBtn).not.toBeNull();

    await act(async () => {
      doneBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(triggerSpy).toHaveBeenCalledTimes(1);
    triggerSpy.mockRestore();
  });

  it('does NOT trigger celebration animation when quick Done is clicked for a parent or unassigned task', async () => {
    const triggerSpy = vi.spyOn(celebrationEffects, 'triggerDoneCelebration').mockImplementation(() => 'dual-cannon');
    const parentIssue: JiraIssue = {
      ...mockIssueTodo,
      key: 'PARENT-1',
      assignee: { displayName: 'Alice' },
    };

    act(() => {
      useBoardStore.setState({
        accountTypes: { alice: 'parent' },
        transitionIssueOptimistic: vi.fn(),
      });
    });

    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[parentIssue.key]}>
            <IssueCard issue={parentIssue} />
          </SortableContext>
        </DndContext>
      );
    });

    const doneBtn = container.querySelector('button[aria-label="Mark PARENT-1 as Done"]');
    expect(doneBtn).not.toBeNull();

    await act(async () => {
      doneBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(triggerSpy).not.toHaveBeenCalled();
    triggerSpy.mockRestore();
  });

  it('renders a larger, less transparent Done button with min-h-[38px]', async () => {
    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueTodo.key]}>
            <IssueCard issue={mockIssueTodo} />
          </SortableContext>
        </DndContext>
      );
    });

    const doneBtn = container.querySelector('button[aria-label="Mark PROJ-101 as Done"]') as HTMLElement;
    expect(doneBtn).not.toBeNull();
    expect(doneBtn.className).toContain('min-h-[38px]');
  });

  it('skips regular triggerDoneCelebration and schedules grand all-done celebration on a child last active task (zero collision)', async () => {
    const triggerSpy = vi.spyOn(celebrationEffects, 'triggerDoneCelebration').mockImplementation(() => 'dual-cannon');
    const scheduleAllDoneMock = vi.fn();

    const lastChildTask: JiraIssue = {
      ...mockIssueTodo,
      key: 'CHILD-LAST',
      assignee: { displayName: 'Tommy' },
    };

    act(() => {
      useBoardStore.setState({
        issues: [lastChildTask],
        accountTypes: { tommy: 'child' },
        activeFilters: ['active', 'hide_epics'],
        activeFilter: 'active,hide_epics',
        searchQuery: '',
        scheduleAllDoneCelebration: scheduleAllDoneMock,
      });
    });

    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[lastChildTask.key]}>
            <IssueCard issue={lastChildTask} />
          </SortableContext>
        </DndContext>
      );
    });

    const doneBtn = container.querySelector('button[aria-label="Mark CHILD-LAST as Done"]');
    await act(async () => {
      doneBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // Zero collision: regular per-task confetti MUST NOT run on the last task
    expect(triggerSpy).not.toHaveBeenCalled();
    expect(scheduleAllDoneMock).toHaveBeenCalledTimes(1);
    expect(scheduleAllDoneMock).toHaveBeenCalledWith(
      expect.objectContaining({
        personName: 'Tommy',
        issueKey: 'CHILD-LAST',
      })
    );
    triggerSpy.mockRestore();
  });

  it('plays regular triggerDoneCelebration and does NOT schedule all-done celebration when child has more active tasks', async () => {
    const triggerSpy = vi.spyOn(celebrationEffects, 'triggerDoneCelebration').mockImplementation(() => 'dual-cannon');
    const scheduleAllDoneMock = vi.fn();

    const task1: JiraIssue = {
      ...mockIssueTodo,
      id: '1',
      key: 'CHILD-1',
      assignee: { displayName: 'Tommy' },
    };
    const task2: JiraIssue = {
      ...mockIssueTodo,
      id: '2',
      key: 'CHILD-2',
      assignee: { displayName: 'Tommy' },
    };

    act(() => {
      useBoardStore.setState({
        issues: [task1, task2],
        accountTypes: { tommy: 'child' },
        activeFilters: ['active', 'hide_epics'],
        activeFilter: 'active,hide_epics',
        searchQuery: '',
        scheduleAllDoneCelebration: scheduleAllDoneMock,
      });
    });

    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[task1.key]}>
            <IssueCard issue={task1} />
          </SortableContext>
        </DndContext>
      );
    });

    const doneBtn = container.querySelector('button[aria-label="Mark CHILD-1 as Done"]');
    await act(async () => {
      doneBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(triggerSpy).toHaveBeenCalledTimes(1);
    expect(scheduleAllDoneMock).not.toHaveBeenCalled();
    triggerSpy.mockRestore();
  });

  it('wraps dense footer metadata pills without horizontal overflow (HOME-15804)', async () => {
    const denseDoneIssue: JiraIssue = {
      id: '15828',
      key: 'HOME-15828',
      summary: 'https://home-taskmanager-4ln37ygzvq-ew.a.run.app/task/HOME-15804-very-long-unbroken-link',
      priority: 'highest',
      status: { id: 'col-done', name: 'Done', category: 'done' },
      assignee: { displayName: 'Zoja' },
      due_date: '2026-12-12',
      recreate_after: '2d',
      updated_at: '2026-12-13T19:02:00.000Z',
    };

    act(() => {
      useBoardStore.setState({
        issues: [denseDoneIssue],
      });
    });

    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[denseDoneIssue.key]}>
            <IssueCard issue={denseDoneIssue} now={new Date('2026-12-13T20:00:00.000Z')} />
          </SortableContext>
        </DndContext>
      );
    });

    const card = container.querySelector('[data-testid="issue-card-HOME-15828"]');
    expect(card).not.toBeNull();
    expect(card?.className).toContain('min-w-0');

    const summary = card?.querySelector('p');
    expect(summary?.className).toContain('break-words');

    const footer = card?.querySelector('[data-testid="issue-card-footer"]');
    expect(footer).not.toBeNull();
    expect(footer?.className).toContain('flex-wrap');
    expect(footer?.className).toContain('min-w-0');

    const metaGroup = card?.querySelector('[data-testid="issue-card-metadata"]');
    expect(metaGroup).not.toBeNull();
    expect(metaGroup?.className).toContain('flex-wrap');

    // Individual metadata pills should stay on one line instead of breaking mid-date/mid-time
    const pills = metaGroup?.querySelectorAll('span.rounded.border');
    expect(pills?.length).toBe(3);
    pills?.forEach((pill) => {
      expect(pill.className).toContain('whitespace-nowrap');
    });
  });

  it('passes targetStatusId and allowCategoryFallback when Quick Done is clicked on Polish Done column', async () => {
    const markDoneSpy = vi.fn();
    act(() => {
      useBoardStore.setState({
        columns: [
          { id: 'col-10001', name: 'Do zrobienia', category: 'todo', status_ids: ['10001'] },
          { id: 'col-10050', name: 'Gotowe', category: 'done', status_ids: ['10050'] },
        ],
        markIssueDoneWithUndo: markDoneSpy,
      });
    });

    await act(async () => {
      root.render(
        <DndContext>
          <SortableContext items={[mockIssueTodo.key]}>
            <IssueCard issue={mockIssueTodo} />
          </SortableContext>
        </DndContext>
      );
    });

    const doneBtn = container.querySelector('button[aria-label="Mark PROJ-101 as Done"]');
    expect(doneBtn).not.toBeNull();

    await act(async () => {
      doneBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(markDoneSpy).toHaveBeenCalledWith(
      'PROJ-101',
      'done',
      'Gotowe',
      undefined,
      expect.objectContaining({
        targetStatusId: '10050',
        allowCategoryFallback: true,
      })
    );
  });
});
