import { describe, it, expect, vi } from 'vitest';
import {
  getColumnForIssue,
  getCategoryColorVar,
  getColumnFromOver,
  isBacklogIssue,
  getActiveBoardColumns,
  splitIssuesByBacklog,
  getAvailableStatuses,
  transitionsToStatusOptions,
  parseDate,
  formatLocalIsoDate,
  getLocalIsoDateWithOffset,
  getTodayIsoDate,
  getTomorrowIsoDate,
  isIssueOverdue,
  isIssueExpedited,
  isIssueInProgress,
  isEpicIssue,
  isReadyColumn,
  isInProgressColumn,
  splitReadyIssues,
  isAssignedToMeOrUnassigned,
  isIssueActive,
  filterIssues,
  isDoneIssueWithinDays,
  filterIssuesForColumn,
  getJiraIssueUrl,
  sortIssuesByRank,
  calculateRankBetween,
  handleKanbanDragEnd,
  handleBacklogDragEnd,
  isAssignedToPersonOrUnassigned,
  getAssigneesFromBoard,
  splitReadyAndDoneIssues,
  filterIssuesForPeopleColumn,
  extractIssueKey,
  generateTempIssueKey,
  handlePeopleDragEnd,
  getAccountType,
  isPersonAllDoneForDay,
  isLastActiveTaskForPerson,
  ALL_DONE_ANIMATION_DURATION_MS,
  getLatestCompletedAtMs,
  getRemainingCelebrationAnimationMs,
  isTempIssueKey,
} from './boardUtils.ts';
import { BoardColumn, JiraIssue } from '../types/jira.ts';

const homeColumns: BoardColumn[] = [
  { id: 'col-backlog', name: 'Backlog', category: 'todo', status_ids: ['10002'] },
  { id: 'col-ready', name: 'Ready', category: 'todo', status_ids: ['10003'] },
  { id: 'col-in-progress', name: 'In Progress', category: 'inprogress', status_ids: ['3'] },
  { id: 'col-done', name: 'Done', category: 'done', status_ids: ['10001'] },
];

const mockBaseIssue: JiraIssue = {
  id: '1',
  key: 'HOME-1',
  summary: 'Test task',
  priority: 'medium',
  status: { id: '10002', name: 'Backlog', category: 'todo' },
};

// Fixed reference time for deterministic testing: 2026-10-05 12:00:00 local time
const fixedNow = new Date(2026, 9, 5, 12, 0, 0); // October 5, 2026

describe('boardUtils', () => {
  it('correctly maps issue by status ID when columns share the same category', () => {
    const backlogIssue: JiraIssue = {
      ...mockBaseIssue,
      status: { id: '10002', name: 'Backlog', category: 'todo' },
    };
    const readyIssue: JiraIssue = {
      ...mockBaseIssue,
      status: { id: '10003', name: 'Ready', category: 'todo' },
    };

    expect(getColumnForIssue(backlogIssue, homeColumns)?.id).toBe('col-backlog');
    expect(getColumnForIssue(readyIssue, homeColumns)?.id).toBe('col-ready');
  });

  it('correctly maps issue by status name when status ID is missing or unknown', () => {
    const issueByName: JiraIssue = {
      ...mockBaseIssue,
      status: { id: '99999', name: 'Ready', category: 'todo' },
    };

    expect(getColumnForIssue(issueByName, homeColumns)?.id).toBe('col-ready');
  });

  it('falls back to category match when neither ID nor name match', () => {
    const unknownStatusIssue: JiraIssue = {
      ...mockBaseIssue,
      status: { id: '8888', name: 'Custom Progress Step', category: 'inprogress' },
    };

    expect(getColumnForIssue(unknownStatusIssue, homeColumns)?.id).toBe('col-in-progress');
  });

  it('returns default column if columns is empty or no match', () => {
    expect(getColumnForIssue(mockBaseIssue, [])).toBeUndefined();
  });

  it('resolves CSS variables for status categories', () => {
    expect(getCategoryColorVar('todo')).toBe('var(--jira-status-todo)');
    expect(getCategoryColorVar('inprogress')).toBe('var(--jira-status-inprogress)');
    expect(getCategoryColorVar('inreview')).toBe('var(--jira-status-inreview)');
    expect(getCategoryColorVar('done')).toBe('var(--jira-status-done)');
    expect(getCategoryColorVar('blocked')).toBe('var(--jira-status-blocked)');
  });

  describe('getColumnFromOver', () => {
    it('returns undefined when over is null or undefined', () => {
      expect(getColumnFromOver(null, homeColumns, [mockBaseIssue])).toBeUndefined();
      expect(getColumnFromOver(undefined, homeColumns, [mockBaseIssue])).toBeUndefined();
    });

    it('returns undefined when columns array is empty', () => {
      expect(
        getColumnFromOver({ id: 'col-ready' }, [], [mockBaseIssue])
      ).toBeUndefined();
    });

    it('resolves target column from a Column droppable', () => {
      const over = {
        id: 'col-in-progress',
        data: {
          current: {
            type: 'Column',
            columnId: 'col-in-progress',
          },
        },
      };
      expect(getColumnFromOver(over, homeColumns, [mockBaseIssue])?.id).toBe(
        'col-in-progress'
      );
    });

    it('resolves In Progress column when over ready-drop-target-inprogress droppable', () => {
      const over = {
        id: 'ready-drop-target-inprogress',
        data: {
          current: {
            type: 'InProgressDropTarget',
            targetType: 'inprogress',
          },
        },
      };
      expect(getColumnFromOver(over, homeColumns, [mockBaseIssue])?.id).toBe(
        'col-in-progress'
      );
    });

    it('resolves target column from an Issue sortable item', () => {
      const over = {
        id: 'HOME-1',
        data: {
          current: {
            type: 'Issue',
            issue: mockBaseIssue, // Backlog (col-backlog)
          },
        },
      };
      expect(getColumnFromOver(over, homeColumns, [mockBaseIssue])?.id).toBe(
        'col-backlog'
      );
    });

    it('resolves target column by column ID fallback', () => {
      const over = {
        id: 'col-done',
      };
      expect(getColumnFromOver(over, homeColumns, [mockBaseIssue])?.id).toBe(
        'col-done'
      );
    });

    it('resolves target column by issue key fallback', () => {
      const over = {
        id: 'HOME-1',
      };
      expect(getColumnFromOver(over, homeColumns, [mockBaseIssue])?.id).toBe(
        'col-backlog'
      );
    });

    it('returns undefined when over does not match any column or issue', () => {
      const over = {
        id: 'non-existent-id',
      };
      expect(getColumnFromOver(over, homeColumns, [mockBaseIssue])).toBeUndefined();
    });
  });

  describe('Backlog utilities', () => {
    it('identifies issues by status name "Backlog"', () => {
      const issue: JiraIssue = {
        ...mockBaseIssue,
        status: { id: '99', name: 'Backlog', category: 'todo' },
      };
      expect(isBacklogIssue(issue)).toBe(true);
    });

    it('identifies issues with in_backlog flag', () => {
      const issue = {
        ...mockBaseIssue,
        status: { id: '1', name: 'To Do', category: 'todo' as const },
        in_backlog: true,
      };
      expect(isBacklogIssue(issue as JiraIssue)).toBe(true);
    });

    it('identifies issues mapped to Backlog column', () => {
      const issue: JiraIssue = {
        ...mockBaseIssue,
        status: { id: '10002', name: 'Raw Ingest', category: 'todo' },
      };
      expect(isBacklogIssue(issue, homeColumns)).toBe(true);
    });

    it('returns false for active sprint issues', () => {
      const issue: JiraIssue = {
        ...mockBaseIssue,
        status: { id: '3', name: 'In Progress', category: 'inprogress' },
      };
      expect(isBacklogIssue(issue, homeColumns)).toBe(false);
    });

    it('filters out Backlog column in getActiveBoardColumns', () => {
      const active = getActiveBoardColumns(homeColumns);
      expect(active.some((c) => c.name.toLowerCase() === 'backlog')).toBe(false);
      expect(active.map((c) => c.name)).toEqual(['Ready', 'In Progress', 'Done']);
    });

    it('splits issues cleanly into boardIssues and backlogIssues', () => {
      const issues: JiraIssue[] = [
        { ...mockBaseIssue, key: 'ISSUE-1', status: { id: '10002', name: 'Backlog', category: 'todo' } },
        { ...mockBaseIssue, key: 'ISSUE-2', status: { id: '3', name: 'In Progress', category: 'inprogress' } },
        { ...mockBaseIssue, key: 'ISSUE-3', status: { id: '10001', name: 'Done', category: 'done' } },
      ];

      const { boardIssues, backlogIssues } = splitIssuesByBacklog(issues, homeColumns);
      expect(backlogIssues.map((i) => i.key)).toEqual(['ISSUE-1']);
      expect(boardIssues.map((i) => i.key)).toEqual(['ISSUE-2', 'ISSUE-3']);
    });

    it('provides available statuses including Backlog with real Jira statusId', () => {
      const colsWithoutBacklog: BoardColumn[] = [
        { id: 'col-10001', name: 'To Do', category: 'todo', status_ids: ['10001'] },
        { id: 'col-10002', name: 'Done', category: 'done', status_ids: ['10002'] },
      ];
      const options = getAvailableStatuses(colsWithoutBacklog);
      expect(options.some((o) => o.name === 'Backlog')).toBe(true);
      expect(options.find((o) => o.name === 'To Do')?.statusId).toBe('10001');
      expect(options.find((o) => o.name === 'Done')?.statusId).toBe('10002');
    });

    it('maps per-issue JiraTransition list to StatusOption list preserving transitionId, statusId, and current status', () => {
      const currentStatus = { id: '10001', name: 'Do zrobienia', category: 'todo' as const };
      const options = transitionsToStatusOptions(
        [
          {
            id: '21',
            name: 'Start',
            to_status: { id: '10002', name: 'W toku', category: 'inprogress' },
          },
          {
            id: '31',
            name: 'Finish',
            to_status: { id: '10003', name: 'Gotowe', category: 'done' },
          },
        ],
        currentStatus
      );
      expect(options).toHaveLength(3);
      expect(options[0]).toMatchObject({ name: 'Do zrobienia', statusId: '10001', category: 'todo' });
      expect(options[1]).toMatchObject({
        name: 'W toku',
        statusId: '10002',
        transitionId: '21',
        category: 'inprogress',
      });
      expect(options[2]).toMatchObject({
        name: 'Gotowe',
        statusId: '10003',
        transitionId: '31',
        category: 'done',
      });
    });
  });

  describe('Ready section splitting (Overdue, Expedited, Other)', () => {
    it('correctly parses dates in YYYY-MM-DD format in local time', () => {
      const parsed = parseDate('2026-10-05');
      expect(parsed).not.toBeNull();
      expect(parsed?.getFullYear()).toBe(2026);
      expect(parsed?.getMonth()).toBe(9); // 0-indexed October
      expect(parsed?.getDate()).toBe(5);

      expect(parseDate(null)).toBeNull();
      expect(parseDate(undefined)).toBeNull();
      expect(parseDate('')).toBeNull();
      expect(parseDate('invalid-date')).toBeNull();
    });

    it('identifies an issue as Overdue when due date is strictly before today', () => {
      const overdueIssue: JiraIssue = {
        ...mockBaseIssue,
        due_date: '2026-10-04', // Yesterday
      };
      const todayIssue: JiraIssue = {
        ...mockBaseIssue,
        due_date: '2026-10-05', // Today
      };
      const futureIssue: JiraIssue = {
        ...mockBaseIssue,
        due_date: '2026-10-06', // Tomorrow
      };
      const noDueDateIssue: JiraIssue = {
        ...mockBaseIssue,
        due_date: null,
      };

      expect(isIssueOverdue(overdueIssue, fixedNow)).toBe(true);
      expect(isIssueOverdue(todayIssue, fixedNow)).toBe(false);
      expect(isIssueOverdue(futureIssue, fixedNow)).toBe(false);
      expect(isIssueOverdue(noDueDateIssue, fixedNow)).toBe(false);
    });

    it('identifies an issue as Expedited when priority = Highest and Start date is EMPTY or <= now', () => {
      const highestNoStartDate: JiraIssue = {
        ...mockBaseIssue,
        priority: 'highest',
        start_date: null,
      };
      const highestStartedPast: JiraIssue = {
        ...mockBaseIssue,
        priority: 'highest',
        start_date: '2026-10-01', // Before now
      };
      const highestStartInFuture: JiraIssue = {
        ...mockBaseIssue,
        priority: 'highest',
        start_date: '2026-10-15', // After now
      };
      const highPriorityIssue: JiraIssue = {
        ...mockBaseIssue,
        priority: 'high',
        start_date: null,
      };

      expect(isIssueExpedited(highestNoStartDate, fixedNow)).toBe(true);
      expect(isIssueExpedited(highestStartedPast, fixedNow)).toBe(true);
      expect(isIssueExpedited(highestStartInFuture, fixedNow)).toBe(false);
      expect(isIssueExpedited(highPriorityIssue, fixedNow)).toBe(false);
    });

    it('identifies an issue as Expedited when due date is <= endOfDay', () => {
      const dueToday: JiraIssue = {
        ...mockBaseIssue,
        priority: 'medium',
        due_date: '2026-10-05', // Today
      };
      const dueTomorrow: JiraIssue = {
        ...mockBaseIssue,
        priority: 'medium',
        due_date: '2026-10-06',
      };

      expect(isIssueExpedited(dueToday, fixedNow)).toBe(true);
      expect(isIssueExpedited(dueTomorrow, fixedNow)).toBe(false);
    });

    it('excludes overdue issues from Expedited (overdue takes precedence)', () => {
      const overdueHighest: JiraIssue = {
        ...mockBaseIssue,
        priority: 'highest',
        due_date: '2026-10-01',
      };

      expect(isIssueOverdue(overdueHighest, fixedNow)).toBe(true);
      expect(isIssueExpedited(overdueHighest, fixedNow)).toBe(false);
    });

    it('splits a collection of Ready issues into Overdue, Expedited, and Other cleanly', () => {
      const issues: JiraIssue[] = [
        // 1. Overdue issue (due date in past)
        {
          ...mockBaseIssue,
          key: 'TASK-OVERDUE',
          summary: 'Overdue task',
          due_date: '2026-09-30',
          priority: 'medium',
        },
        // 2. Expedited: Highest priority with empty start date
        {
          ...mockBaseIssue,
          key: 'TASK-EXP-HIGHEST',
          summary: 'Highest priority active task',
          priority: 'highest',
          start_date: null,
          due_date: '2026-10-20',
        },
        // 3. Expedited: Medium priority but due today
        {
          ...mockBaseIssue,
          key: 'TASK-EXP-TODAY',
          summary: 'Due today task',
          priority: 'medium',
          due_date: '2026-10-05',
        },
        // 4. Other: Highest priority but start date is in the future
        {
          ...mockBaseIssue,
          key: 'TASK-OTHER-FUTURE-START',
          summary: 'Highest priority future task',
          priority: 'highest',
          start_date: '2026-10-25',
          due_date: '2026-10-30',
        },
        // 5. Other: Normal medium priority task due in future
        {
          ...mockBaseIssue,
          key: 'TASK-OTHER-NORMAL',
          summary: 'Normal scheduled task',
          priority: 'medium',
          due_date: '2026-10-15',
        },
        // 6. Other: Task with no due date and no start date
        {
          ...mockBaseIssue,
          key: 'TASK-OTHER-NO-DATES',
          summary: 'Unscheduled task',
          priority: 'low',
        },
      ];

      const { overdue, expedited, other } = splitReadyIssues(issues, fixedNow);

      expect(overdue.map((i) => i.key)).toEqual(['TASK-OVERDUE']);
      expect(expedited.map((i) => i.key)).toEqual(['TASK-EXP-HIGHEST', 'TASK-EXP-TODAY']);
      expect(other.map((i) => i.key)).toEqual([
        'TASK-OTHER-FUTURE-START',
        'TASK-OTHER-NORMAL',
        'TASK-OTHER-NO-DATES',
      ]);
    });

    it('handles In Progress tasks with correct precedence (Overdue > Expedited > In Progress > Other)', () => {
      const issues: JiraIssue[] = [
        // 1. In Progress and Overdue -> lands in Overdue
        {
          ...mockBaseIssue,
          key: 'PROG-OVERDUE',
          summary: 'In Progress but Overdue',
          priority: 'medium',
          status: { id: '3', name: 'In Progress', category: 'inprogress' },
          due_date: '2026-09-30',
        },
        // 2. In Progress and Expedited -> lands in Expedited
        {
          ...mockBaseIssue,
          key: 'PROG-EXPEDITED',
          summary: 'In Progress and Highest Priority',
          priority: 'highest',
          status: { id: '3', name: 'In Progress', category: 'inprogress' },
          start_date: null,
          due_date: '2026-10-20',
        },
        // 3. In Progress (normal) -> lands in inProgress
        {
          ...mockBaseIssue,
          key: 'PROG-NORMAL',
          summary: 'In Progress regular task',
          priority: 'medium',
          status: { id: '3', name: 'In Progress', category: 'inprogress' },
          due_date: '2026-10-20',
        },
        // 4. Ready / To Do task -> lands in other
        {
          ...mockBaseIssue,
          key: 'READY-NORMAL',
          summary: 'Ready regular task',
          priority: 'medium',
          status: { id: '10003', name: 'Ready', category: 'todo' },
          due_date: '2026-10-20',
        },
      ];

      const { overdue, expedited, inProgress, other } = splitReadyIssues(
        issues,
        fixedNow,
        homeColumns
      );

      expect(overdue.map((i) => i.key)).toEqual(['PROG-OVERDUE']);
      expect(expedited.map((i) => i.key)).toEqual(['PROG-EXPEDITED']);
      expect(inProgress.map((i) => i.key)).toEqual(['PROG-NORMAL']);
      expect(other.map((i) => i.key)).toEqual(['READY-NORMAL']);
    });

    it('splits Ready column into Overdue, Expedited, In Progress, and Other with correct precedence, treating daily recreate_after tasks as normal To Do tasks', () => {
      const issues: JiraIssue[] = [
        // 1. Overdue with recreate_after == '1d' -> Overdue takes precedence
        {
          ...mockBaseIssue,
          key: 'TASK-OVERDUE-DAILY',
          summary: 'Overdue Daily Task',
          priority: 'medium',
          status: { id: '10003', name: 'Ready', category: 'todo' },
          due_date: '2026-09-30',
          recreate_after: '1d',
        },
        // 2. Expedited with recreate_after == '1d' -> Expedited takes precedence
        {
          ...mockBaseIssue,
          key: 'TASK-EXP-DAILY',
          summary: 'Expedited Daily Task',
          priority: 'highest',
          status: { id: '10003', name: 'Ready', category: 'todo' },
          start_date: null,
          due_date: '2026-10-20',
          recreate_after: '1d',
        },
        // 3. In Progress with recreate_after == '1d' -> In Progress takes precedence
        {
          ...mockBaseIssue,
          key: 'TASK-PROG-DAILY',
          summary: 'In Progress Daily Task',
          priority: 'medium',
          status: { id: '3', name: 'In Progress', category: 'inprogress' },
          start_date: null,
          due_date: '2026-10-20',
          recreate_after: '1d',
        },
        // 4. Daily task: Active and recreate_after == '1d' -> Treated as normal other / To Do task
        {
          ...mockBaseIssue,
          key: 'TASK-HOME-AS-USUAL',
          summary: 'Daily Task',
          priority: 'medium',
          status: { id: '10003', name: 'Ready', category: 'todo' },
          start_date: '2026-10-01',
          due_date: '2026-10-20',
          recreate_after: '1d',
        },
        // 5. Inactive with recreate_after == '1d' -> Lands in Other
        {
          ...mockBaseIssue,
          key: 'TASK-INACTIVE-DAILY',
          summary: 'Inactive Daily Task',
          priority: 'medium',
          status: { id: '10003', name: 'Ready', category: 'todo' },
          start_date: '2026-10-25', // Future start date
          due_date: '2026-10-30',
          recreate_after: '1d',
        },
        // 6. Regular Ready task -> Lands in Other
        {
          ...mockBaseIssue,
          key: 'TASK-REGULAR-OTHER',
          summary: 'Regular Task',
          priority: 'medium',
          status: { id: '10003', name: 'Ready', category: 'todo' },
          due_date: '2026-10-20',
          recreate_after: '1w',
        },
      ];

      const { overdue, expedited, inProgress, other } = splitReadyIssues(
        issues,
        fixedNow,
        homeColumns
      );

      expect(overdue.map((i) => i.key)).toEqual(['TASK-OVERDUE-DAILY']);
      expect(expedited.map((i) => i.key)).toEqual(['TASK-EXP-DAILY']);
      expect(inProgress.map((i) => i.key)).toEqual(['TASK-PROG-DAILY']);
      expect(other.map((i) => i.key)).toEqual([
        'TASK-HOME-AS-USUAL',
        'TASK-INACTIVE-DAILY',
        'TASK-REGULAR-OTHER',
      ]);
    });
  });

  describe('isAssignedToMeOrUnassigned', () => {
    it('returns true when issue has no assignee', () => {
      const issueWithoutAssignee: JiraIssue = {
        ...mockBaseIssue,
        assignee: null,
      };
      expect(isAssignedToMeOrUnassigned(issueWithoutAssignee)).toBe(true);

      const issueUndefinedAssignee: JiraIssue = {
        ...mockBaseIssue,
        assignee: undefined,
      };
      expect(isAssignedToMeOrUnassigned(issueUndefinedAssignee)).toBe(true);
    });

    it('returns true when assignee name is empty or whitespace', () => {
      const issueWithEmptyName: JiraIssue = {
        ...mockBaseIssue,
        assignee: { displayName: '' },
      };
      expect(isAssignedToMeOrUnassigned(issueWithEmptyName)).toBe(true);

      const issueWithWhitespace: JiraIssue = {
        ...mockBaseIssue,
        assignee: { displayName: '   ' },
      };
      expect(isAssignedToMeOrUnassigned(issueWithWhitespace)).toBe(true);
    });

    it('returns true when issue is assigned to Jacek (default me)', () => {
      const issueMe: JiraIssue = {
        ...mockBaseIssue,
        assignee: { displayName: 'Jacek Marchwicki' },
      };
      expect(isAssignedToMeOrUnassigned(issueMe)).toBe(true);

      const issueSnakeCase: JiraIssue = {
        ...mockBaseIssue,
        assignee: { display_name: 'jacek' },
      };
      expect(isAssignedToMeOrUnassigned(issueSnakeCase)).toBe(true);
    });

    it('returns false when issue is assigned to someone else', () => {
      const issueOther: JiraIssue = {
        ...mockBaseIssue,
        assignee: { displayName: 'Alex Lead' },
      };
      expect(isAssignedToMeOrUnassigned(issueOther)).toBe(false);
    });

    it('supports custom currentUser name', () => {
      const issueAlex: JiraIssue = {
        ...mockBaseIssue,
        assignee: { displayName: 'Alex Lead' },
      };
      expect(isAssignedToMeOrUnassigned(issueAlex, 'Alex')).toBe(true);
      expect(isAssignedToMeOrUnassigned(issueAlex, 'Jacek')).toBe(false);
    });
  });

  describe('isIssueActive', () => {
    it('returns true when issue has no start date', () => {
      const noStartDate: JiraIssue = {
        ...mockBaseIssue,
        start_date: null,
      };
      expect(isIssueActive(noStartDate, fixedNow)).toBe(true);

      const undefinedStartDate: JiraIssue = {
        ...mockBaseIssue,
        start_date: undefined,
      };
      expect(isIssueActive(undefinedStartDate, fixedNow)).toBe(true);
    });

    it('returns true when start date is in the past', () => {
      const pastStart: JiraIssue = {
        ...mockBaseIssue,
        start_date: '2026-10-01',
      };
      expect(isIssueActive(pastStart, fixedNow)).toBe(true);
    });

    it('returns true when start date is today', () => {
      const todayStart: JiraIssue = {
        ...mockBaseIssue,
        start_date: '2026-10-05',
      };
      expect(isIssueActive(todayStart, fixedNow)).toBe(true);
    });

    it('returns false when start date is in the future', () => {
      const tomorrowStart: JiraIssue = {
        ...mockBaseIssue,
        start_date: '2026-10-06',
      };
      expect(isIssueActive(tomorrowStart, fixedNow)).toBe(false);

      const futureStart: JiraIssue = {
        ...mockBaseIssue,
        start_date: '2026-10-25',
      };
      expect(isIssueActive(futureStart, fixedNow)).toBe(false);
    });
  });

  describe('filterIssues', () => {
    const issuesList: JiraIssue[] = [
      {
        ...mockBaseIssue,
        key: 'ISSUE-1',
        summary: 'Me with past start date',
        assignee: { displayName: 'Jacek Marchwicki' },
        start_date: '2026-10-01',
      },
      {
        ...mockBaseIssue,
        key: 'ISSUE-2',
        summary: 'Unassigned with no start date',
        assignee: null,
        start_date: null,
      },
      {
        ...mockBaseIssue,
        key: 'ISSUE-3',
        summary: 'Alex with past start date',
        assignee: { displayName: 'Alex Lead' },
        start_date: '2026-10-01',
      },
      {
        ...mockBaseIssue,
        key: 'ISSUE-4',
        summary: 'Me with future start date',
        assignee: { displayName: 'Jacek Marchwicki' },
        start_date: '2026-10-15',
      },
      {
        ...mockBaseIssue,
        key: 'ISSUE-5',
        summary: 'Unassigned with future start date',
        assignee: null,
        start_date: '2026-10-20',
      },
    ];

    it('applies default quick filters (my + active) when no options provided', () => {
      const result = filterIssues(issuesList, { now: fixedNow });
      // Expect: ISSUE-1 (me, past start) and ISSUE-2 (unassigned, no start)
      expect(result.map((i) => i.key)).toEqual(['ISSUE-1', 'ISSUE-2']);
    });

    it('filters by only "my" when activeFilters is ["my"]', () => {
      const result = filterIssues(issuesList, { activeFilters: ['my'], now: fixedNow });
      // Expect all issues assigned to me or unassigned, even if future start date:
      // ISSUE-1 (me), ISSUE-2 (unassigned), ISSUE-4 (me), ISSUE-5 (unassigned)
      expect(result.map((i) => i.key)).toEqual(['ISSUE-1', 'ISSUE-2', 'ISSUE-4', 'ISSUE-5']);
    });

    it('filters by only "active" when activeFilters is ["active"]', () => {
      const result = filterIssues(issuesList, { activeFilters: ['active'], now: fixedNow });
      // Expect all issues with start date <= today or empty, regardless of assignee:
      // ISSUE-1 (me, past), ISSUE-2 (unassigned, empty), ISSUE-3 (Alex, past)
      expect(result.map((i) => i.key)).toEqual(['ISSUE-1', 'ISSUE-2', 'ISSUE-3']);
    });

    it('returns all issues when activeFilters is empty (All Issues)', () => {
      const result = filterIssues(issuesList, { activeFilters: [], now: fixedNow });
      expect(result.map((i) => i.key)).toEqual([
        'ISSUE-1',
        'ISSUE-2',
        'ISSUE-3',
        'ISSUE-4',
        'ISSUE-5',
      ]);
    });

    it('respects legacy activeFilter="all"', () => {
      const result = filterIssues(issuesList, { activeFilter: 'all', now: fixedNow });
      expect(result.map((i) => i.key)).toEqual([
        'ISSUE-1',
        'ISSUE-2',
        'ISSUE-3',
        'ISSUE-4',
        'ISSUE-5',
      ]);
    });

    it('filters out Epics when "hide_epics" filter is active, and includes them when inactive', () => {
      const issuesWithEpic: JiraIssue[] = [
        {
          ...mockBaseIssue,
          key: 'TASK-1',
          summary: 'Normal task',
          issue_type: 'task',
        },
        {
          ...mockBaseIssue,
          key: 'EPIC-1',
          summary: 'Epic initiative',
          issue_type: 'epic',
        },
      ];

      // When hide_epics is active, EPIC-1 is excluded
      const withFilter = filterIssues(issuesWithEpic, {
        activeFilters: ['hide_epics'],
        now: fixedNow,
      });
      expect(withFilter.map((i) => i.key)).toEqual(['TASK-1']);

      // When hide_epics is not active, EPIC-1 is included
      const withoutFilter = filterIssues(issuesWithEpic, {
        activeFilters: [],
        now: fixedNow,
      });
      expect(withoutFilter.map((i) => i.key)).toEqual(['TASK-1', 'EPIC-1']);
    });

    it('combines text search with quick filters', () => {
      const result = filterIssues(issuesList, {
        activeFilters: ['my', 'active'],
        searchQuery: 'ISSUE-2',
        now: fixedNow,
      });
      expect(result.map((i) => i.key)).toEqual(['ISSUE-2']);
    });

    it('searches issues by key, summary, and description', () => {
      const issuesWithDesc: JiraIssue[] = [
        {
          ...mockBaseIssue,
          key: 'FEAT-10',
          summary: 'Build authentication flow',
          description: 'OAuth2 code exchange with Home Assistant Ingress proxy',
        },
        {
          ...mockBaseIssue,
          key: 'BUG-20',
          summary: 'Fix websocket disconnect bug',
          description: 'Handle reconnect backoff and heartbeat timeouts',
        },
        {
          ...mockBaseIssue,
          key: 'TASK-30',
          summary: 'Optimize query index',
          description: 'Improve telemetry packet latency across MQTT bridge',
        },
      ];

      // 1. Search by Key
      const keyMatches = filterIssues(issuesWithDesc, {
        activeFilters: [],
        searchQuery: 'FEAT-10',
        now: fixedNow,
      });
      expect(keyMatches.map((i) => i.key)).toEqual(['FEAT-10']);

      // 2. Search by Summary
      const summaryMatches = filterIssues(issuesWithDesc, {
        activeFilters: [],
        searchQuery: 'websocket disconnect',
        now: fixedNow,
      });
      expect(summaryMatches.map((i) => i.key)).toEqual(['BUG-20']);

      // 3. Search by Description
      const descMatches = filterIssues(issuesWithDesc, {
        activeFilters: [],
        searchQuery: 'telemetry packet',
        now: fixedNow,
      });
      expect(descMatches.map((i) => i.key)).toEqual(['TASK-30']);

      // 4. Case-insensitive and trimmed search
      const caseMatches = filterIssues(issuesWithDesc, {
        activeFilters: [],
        searchQuery: '   OAUTH2   ',
        now: fixedNow,
      });
      expect(caseMatches.map((i) => i.key)).toEqual(['FEAT-10']);

      // 5. No matches returns empty array
      const noMatches = filterIssues(issuesWithDesc, {
        activeFilters: [],
        searchQuery: 'nonexistent keyword',
        now: fixedNow,
      });
      expect(noMatches).toEqual([]);
    });
  });

  describe('Done column filtering (updated <= 2 days ago)', () => {
    // fixedNow = 2026-10-05 12:00:00
    it('returns true for issues not in the Done category', () => {
      const todoIssue: JiraIssue = {
        ...mockBaseIssue,
        status: { id: '1', name: 'To Do', category: 'todo' },
        updated_at: '2026-09-01T00:00:00Z', // 1 month ago
      };
      expect(isDoneIssueWithinDays(todoIssue, 2, fixedNow)).toBe(true);
    });

    it('returns true for Done issues with no updated_at timestamp', () => {
      const doneNoTimestamp: JiraIssue = {
        ...mockBaseIssue,
        status: { id: '4', name: 'Done', category: 'done' },
        updated_at: undefined,
      };
      expect(isDoneIssueWithinDays(doneNoTimestamp, 2, fixedNow)).toBe(true);
    });

    it('returns true for Done issues updated within the last 2 days', () => {
      // 1 day ago: 2026-10-04 12:00:00
      const done1DayAgo: JiraIssue = {
        ...mockBaseIssue,
        status: { id: '4', name: 'Done', category: 'done' },
        updated_at: '2026-10-04T12:00:00Z',
      };
      expect(isDoneIssueWithinDays(done1DayAgo, 2, fixedNow)).toBe(true);

      // 2 days ago: 2026-10-03 12:00:00
      const done2DaysAgo: JiraIssue = {
        ...mockBaseIssue,
        status: { id: '4', name: 'Done', category: 'done' },
        updated_at: '2026-10-03T12:00:00Z',
      };
      expect(isDoneIssueWithinDays(done2DaysAgo, 2, fixedNow)).toBe(true);
    });

    it('returns false for Done issues updated more than 2 days ago', () => {
      // 3 days ago: 2026-10-02 00:00:00
      const done3DaysAgo: JiraIssue = {
        ...mockBaseIssue,
        status: { id: '4', name: 'Done', category: 'done' },
        updated_at: '2026-10-02T00:00:00Z',
      };
      expect(isDoneIssueWithinDays(done3DaysAgo, 2, fixedNow)).toBe(false);

      // 7 days ago: 2026-09-28 12:00:00
      const done7DaysAgo: JiraIssue = {
        ...mockBaseIssue,
        status: { id: '4', name: 'Done', category: 'done' },
        updated_at: '2026-09-28T12:00:00Z',
      };
      expect(isDoneIssueWithinDays(done7DaysAgo, 2, fixedNow)).toBe(false);
    });

    it('splitIssuesByBacklog excludes Done issues older than 2 days from boardIssues', () => {
      const issues: JiraIssue[] = [
        {
          ...mockBaseIssue,
          key: 'RECENT-DONE',
          status: { id: '10001', name: 'Done', category: 'done' },
          updated_at: '2026-10-04T10:00:00Z',
        },
        {
          ...mockBaseIssue,
          key: 'OLD-DONE',
          status: { id: '10001', name: 'Done', category: 'done' },
          updated_at: '2026-10-01T10:00:00Z',
        },
        {
          ...mockBaseIssue,
          key: 'ACTIVE-TODO',
          status: { id: '10003', name: 'Ready', category: 'todo' },
          updated_at: '2026-10-01T10:00:00Z',
        },
      ];

      const { boardIssues } = splitIssuesByBacklog(issues, homeColumns, 2, fixedNow);
      expect(boardIssues.map((i) => i.key)).toContain('RECENT-DONE');
      expect(boardIssues.map((i) => i.key)).toContain('ACTIVE-TODO');
      expect(boardIssues.map((i) => i.key)).not.toContain('OLD-DONE');
    });

    it('filterIssuesForColumn filters Done column issues while leaving other columns untouched', () => {
      const issues: JiraIssue[] = [
        {
          ...mockBaseIssue,
          key: 'DONE-1',
          status: { id: '10001', name: 'Done', category: 'done' },
          updated_at: '2026-10-04T12:00:00Z',
        },
        {
          ...mockBaseIssue,
          key: 'DONE-OLD',
          status: { id: '10001', name: 'Done', category: 'done' },
          updated_at: '2026-10-01T12:00:00Z',
        },
      ];

      const doneCol = homeColumns.find((c) => c.category === 'done')!;
      const filtered = filterIssuesForColumn(issues, doneCol, homeColumns, 2, fixedNow);
      expect(filtered.map((i) => i.key)).toEqual(['DONE-1']);
    });

    it('merges unfinished issues (both Ready and In Progress) into the Ready column', () => {
      const issues: JiraIssue[] = [
        {
          ...mockBaseIssue,
          key: 'READY-1',
          status: { id: '10003', name: 'Ready', category: 'todo' },
        },
        {
          ...mockBaseIssue,
          key: 'INPROG-1',
          status: { id: '3', name: 'In Progress', category: 'inprogress' },
        },
        {
          ...mockBaseIssue,
          key: 'DONE-1',
          status: { id: '10001', name: 'Done', category: 'done' },
        },
      ];

      const readyCol = homeColumns.find((c) => c.id === 'col-ready')!;
      const filtered = filterIssuesForColumn(issues, readyCol, homeColumns, 2, fixedNow);
      expect(filtered.map((i) => i.key)).toEqual(['READY-1', 'INPROG-1']);
    });

    it('returns an empty array for In Progress column so it acts strictly as a drop target', () => {
      const issues: JiraIssue[] = [
        {
          ...mockBaseIssue,
          key: 'INPROG-1',
          status: { id: '3', name: 'In Progress', category: 'inprogress' },
        },
      ];

      const inProgressCol = homeColumns.find((c) => c.category === 'inprogress')!;
      const filtered = filterIssuesForColumn(issues, inProgressCol, homeColumns, 2, fixedNow);
      expect(filtered).toEqual([]);
    });
  });

  describe('Classification helpers', () => {
    it('correctly identifies Epic issues via isEpicIssue', () => {
      expect(isEpicIssue({ ...mockBaseIssue, issue_type: 'epic' })).toBe(true);
      expect(isEpicIssue({ ...mockBaseIssue, issueType: 'epic' })).toBe(true);
      expect(isEpicIssue({ ...mockBaseIssue, issue_type: 'story' })).toBe(false);
      expect(isEpicIssue({ ...mockBaseIssue, issue_type: 'task' })).toBe(false);
    });

    it('correctly identifies In Progress issues via isIssueInProgress', () => {
      expect(
        isIssueInProgress({
          ...mockBaseIssue,
          status: { id: '3', name: 'In Progress', category: 'inprogress' },
        })
      ).toBe(true);
      expect(
        isIssueInProgress({
          ...mockBaseIssue,
          status: { id: '10003', name: 'Ready', category: 'todo' },
        })
      ).toBe(false);
    });

    it('identifies Ready and In Progress columns correctly', () => {
      expect(isReadyColumn({ id: 'col-ready', name: 'Ready', category: 'todo' })).toBe(true);
      expect(isReadyColumn({ id: 'col-todo', name: 'To Do', category: 'todo' })).toBe(true);
      expect(isReadyColumn({ id: 'col-done', name: 'Done', category: 'done' })).toBe(false);

      expect(
        isInProgressColumn({ id: 'col-inprogress', name: 'In Progress', category: 'inprogress' })
      ).toBe(true);
      expect(
        isInProgressColumn({ id: 'col-ready', name: 'Ready', category: 'todo' })
      ).toBe(false);
    });
  });

  describe('getJiraIssueUrl', () => {
    it('returns direct issue.url when present', () => {
      const issueWithUrl: JiraIssue = {
        ...mockBaseIssue,
        key: 'PROJ-101',
        url: 'https://custom-jira.atlassian.net/browse/PROJ-101',
      };
      expect(getJiraIssueUrl(issueWithUrl)).toBe(
        'https://custom-jira.atlassian.net/browse/PROJ-101'
      );
    });

    it('constructs url from jiraBaseUrl when issue.url is not set', () => {
      const issueWithoutUrl: JiraIssue = {
        ...mockBaseIssue,
        key: 'HOME-15103',
        url: undefined,
      };
      expect(getJiraIssueUrl(issueWithoutUrl, 'https://marchwicki.atlassian.net')).toBe(
        'https://marchwicki.atlassian.net/browse/HOME-15103'
      );
    });

    it('overrides api.atlassian.com in issue.url with canonical browse URL using jiraBaseUrl', () => {
      const issueWithApiUrl: JiraIssue = {
        ...mockBaseIssue,
        key: 'HOME-15103',
        url: 'https://api.atlassian.com/ex/jira/12345/browse/HOME-15103',
      };
      expect(getJiraIssueUrl(issueWithApiUrl, 'https://marchwicki.atlassian.net')).toBe(
        'https://marchwicki.atlassian.net/browse/HOME-15103'
      );
    });

    it('handles trailing slash on jiraBaseUrl correctly', () => {
      const issue: JiraIssue = {
        ...mockBaseIssue,
        key: 'HOME-15103',
      };
      expect(getJiraIssueUrl(issue, 'https://marchwicki.atlassian.net///')).toBe(
        'https://marchwicki.atlassian.net/browse/HOME-15103'
      );
    });

    it('strips accidental trailing /browse or /browse/ on jiraBaseUrl', () => {
      const issue: JiraIssue = {
        ...mockBaseIssue,
        key: 'HOME-15103',
      };
      expect(getJiraIssueUrl(issue, 'https://marchwicki.atlassian.net/browse/')).toBe(
        'https://marchwicki.atlassian.net/browse/HOME-15103'
      );
    });

    it('rejects api.atlassian.com and falls back when no custom base url is provided', () => {
      const issue: JiraIssue = {
        ...mockBaseIssue,
        key: 'HOME-15103',
        url: 'https://api.atlassian.com/ex/jira/cloud-id/browse/HOME-15103',
      };
      expect(getJiraIssueUrl(issue)).toBe('https://jira.example.com/browse/HOME-15103');
    });

    it('defaults to https://jira.example.com when no base url or issue url is present', () => {
      const issue: JiraIssue = {
        ...mockBaseIssue,
        key: 'PROJ-400',
      };
      expect(getJiraIssueUrl(issue)).toBe('https://jira.example.com/browse/PROJ-400');
    });
  });

  describe('sortIssuesByRank and calculateRankBetween', () => {
    it('sorts issues ascending by rank', () => {
      const issues: JiraIssue[] = [
        { ...mockBaseIssue, key: 'B', rank: '0|i00002:' },
        { ...mockBaseIssue, key: 'A', rank: '0|i00001:' },
        { ...mockBaseIssue, key: 'C', rank: '0|i00003:' },
      ];
      const sorted = sortIssuesByRank(issues);
      expect(sorted.map((i) => i.key)).toEqual(['A', 'B', 'C']);
    });

    it('places unranked issues after ranked issues, sorted by updated_at or key', () => {
      const issues: JiraIssue[] = [
        { ...mockBaseIssue, key: 'NO-RANK-1', rank: undefined, updated_at: '2026-10-02T00:00:00Z' },
        { ...mockBaseIssue, key: 'A', rank: '0|i00001:', updated_at: '2026-10-01T00:00:00Z' },
        { ...mockBaseIssue, key: 'NO-RANK-2', rank: undefined, updated_at: '2026-10-03T00:00:00Z' },
      ];
      const sorted = sortIssuesByRank(issues);
      expect(sorted[0].key).toBe('A');
      expect(sorted[1].key).toBe('NO-RANK-2');
      expect(sorted[2].key).toBe('NO-RANK-1');
    });

    it('calculates intermediate rank between two ranks', () => {
      const rank = calculateRankBetween('0|i00001:', '0|i00003:');
      expect(rank > '0|i00001:').toBe(true);
      expect(rank < '0|i00003:').toBe(true);
    });

    it('calculates rank before first issue or after last issue', () => {
      const beforeFirst = calculateRankBetween(null, '0|i00002:');
      expect(beforeFirst < '0|i00002:').toBe(true);

      const afterLast = calculateRankBetween('0|i00002:', null);
      expect(afterLast > '0|i00002:').toBe(true);
    });

    it('calculates rank before zero-based LexoRanks strictly descending', () => {
      const r0 = '0|i00001:';
      const r1 = calculateRankBetween(null, r0);
      expect(r1 < r0).toBe(true);
      expect(r1).toBe('0|i00000:');

      const r2 = calculateRankBetween(null, r1);
      expect(r2 < r1).toBe(true);
      expect(r2).toBe('0|hzzzzz:');

      const r3 = calculateRankBetween(null, r2);
      expect(r3 < r2).toBe(true);

      const r4 = calculateRankBetween(null, r3);
      expect(r4 < r3).toBe(true);
    });

    it('calculates intermediate rank between complex real-world Jira LexoRanks', () => {
      const rA = '0|i000f3:000x';
      const rB = '0|i000f3:000xi';
      const mid = calculateRankBetween(rA, rB);
      expect(mid > rA).toBe(true);
      expect(mid < rB).toBe(true);

      const beforeA = calculateRankBetween(null, rA);
      expect(beforeA < rA).toBe(true);

      const afterB = calculateRankBetween(rB, null);
      expect(afterB > rB).toBe(true);
    });

    it('calculates rank before custom LexoRank prefixes strictly descending', () => {
      const customRank = '0|hzzzzz:';
      const beforeCustom = calculateRankBetween(null, customRank);
      expect(beforeCustom < customRank).toBe(true);
    });
  });

  describe('handleKanbanDragEnd and handleBacklogDragEnd', () => {
    const readyCol: BoardColumn = { id: 'col-todo', name: 'Ready', category: 'todo', status_ids: ['1'] };
    const doneCol: BoardColumn = { id: 'col-done', name: 'Done', category: 'done', status_ids: ['3'] };
    const inProgressCol: BoardColumn = { id: 'col-inprogress', name: 'In Progress', category: 'inprogress', status_ids: ['2'] };
    const columns = [readyCol, inProgressCol, doneCol];

    it('handleKanbanDragEnd: reorders issues within the same column and invokes rankIssueOptimistic', () => {
      const issueA: JiraIssue = { ...mockBaseIssue, key: 'A', rank: '0|i00001:', status: { id: '1', name: 'Ready', category: 'todo' } };
      const issueB: JiraIssue = { ...mockBaseIssue, key: 'B', rank: '0|i00002:', status: { id: '1', name: 'Ready', category: 'todo' } };
      const issueC: JiraIssue = { ...mockBaseIssue, key: 'C', rank: '0|i00003:', status: { id: '1', name: 'Ready', category: 'todo' } };
      const issues = [issueA, issueB, issueC];

      const rankIssueOptimistic = vi.fn();
      const transitionIssueOptimistic = vi.fn();
      const moveToBacklog = vi.fn();

      // Drag C over A
      handleKanbanDragEnd(
        { active: { id: 'C' }, over: { id: 'A', data: { current: {} } } } as any,
        {
          issues,
          columns,
          displayedColumns: [readyCol, doneCol],
          activeColumns: columns,
          boardIssues: issues,
          backlogIssues: [],
          transitionIssueOptimistic,
          rankIssueOptimistic,
          moveToBacklog,
        }
      );

      expect(transitionIssueOptimistic).not.toHaveBeenCalled();
      expect(rankIssueOptimistic).toHaveBeenCalledWith(
        'C',
        'A',
        undefined,
        expect.stringMatching(/.+/)
      );
    });

    it('handleKanbanDragEnd: transitions and ranks issue when dropped into another column over a card', () => {
      const issueA: JiraIssue = { ...mockBaseIssue, key: 'A', rank: '0|i00001:', status: { id: '1', name: 'Ready', category: 'todo' } };
      const issueD: JiraIssue = { ...mockBaseIssue, key: 'D', rank: '0|i00004:', status: { id: '3', name: 'Done', category: 'done' } };
      const issues = [issueA, issueD];

      const rankIssueOptimistic = vi.fn();
      const transitionIssueOptimistic = vi.fn();
      const moveToBacklog = vi.fn();

      // Drag A to Done column over D
      handleKanbanDragEnd(
        { active: { id: 'A' }, over: { id: 'D', data: { current: {} } } } as any,
        {
          issues,
          columns,
          displayedColumns: [readyCol, doneCol],
          activeColumns: columns,
          boardIssues: issues,
          backlogIssues: [],
          transitionIssueOptimistic,
          rankIssueOptimistic,
          moveToBacklog,
        }
      );

      expect(transitionIssueOptimistic).toHaveBeenCalledWith('A', 'done', 'Done');
      expect(rankIssueOptimistic).toHaveBeenCalled();
    });

    it('handleBacklogDragEnd: reorders issues within backlog list and invokes rankIssueOptimistic', () => {
      const b1: JiraIssue = { ...mockBaseIssue, key: 'B1', rank: '0|i00001:', status: { id: '0', name: 'Backlog', category: 'todo' } };
      const b2: JiraIssue = { ...mockBaseIssue, key: 'B2', rank: '0|i00002:', status: { id: '0', name: 'Backlog', category: 'todo' } };
      const issues = [b1, b2];

      const rankIssueOptimistic = vi.fn();
      const moveToBoard = vi.fn();
      const moveToBacklog = vi.fn();

      handleBacklogDragEnd(
        { active: { id: 'B2' }, over: { id: 'B1', data: { current: {} } } } as any,
        {
          issues,
          boardIssues: [],
          backlogIssues: [b1, b2],
          moveToBoard,
          moveToBacklog,
          rankIssueOptimistic,
        }
      );

      expect(moveToBoard).not.toHaveBeenCalled();
      expect(moveToBacklog).not.toHaveBeenCalled();
      expect(rankIssueOptimistic).toHaveBeenCalledWith('B2', 'B1', undefined, expect.any(String));
    });

    it('handleBacklogDragEnd: moves issue to top of sprint list when dropped on sprint container', () => {
      const s1: JiraIssue = { ...mockBaseIssue, key: 'S1', rank: '0|i00001:', status: { id: '1', name: 'Ready', category: 'todo' } };
      const s2: JiraIssue = { ...mockBaseIssue, key: 'S2', rank: '0|i00002:', status: { id: '1', name: 'Ready', category: 'todo' } };
      const issues = [s1, s2];

      const rankIssueOptimistic = vi.fn();
      const moveToBoard = vi.fn();
      const moveToBacklog = vi.fn();

      handleBacklogDragEnd(
        { active: { id: 'S2' }, over: { id: 'backlog-view-sprint-list', data: { current: { targetType: 'board' } } } } as any,
        {
          issues,
          boardIssues: [s1, s2],
          backlogIssues: [],
          moveToBoard,
          moveToBacklog,
          rankIssueOptimistic,
        }
      );

      expect(rankIssueOptimistic).toHaveBeenCalledWith(
        'S2',
        'S1',
        undefined,
        expect.stringMatching(/.+/)
      );
      const callArgs = rankIssueOptimistic.mock.calls[0];
      expect(callArgs[3] < '0|i00001:').toBe(true);
    });

    it('handleBacklogDragEnd: moves issue to top of backlog list when dropped on backlog container', () => {
      const b1: JiraIssue = { ...mockBaseIssue, key: 'B1', rank: '0|i00001:', status: { id: '0', name: 'Backlog', category: 'todo' } };
      const b2: JiraIssue = { ...mockBaseIssue, key: 'B2', rank: '0|i00002:', status: { id: '0', name: 'Backlog', category: 'todo' } };
      const issues = [b1, b2];

      const rankIssueOptimistic = vi.fn();
      const moveToBoard = vi.fn();
      const moveToBacklog = vi.fn();

      handleBacklogDragEnd(
        { active: { id: 'B2' }, over: { id: 'backlog-view-backlog-list', data: { current: { targetType: 'backlog' } } } } as any,
        {
          issues,
          boardIssues: [],
          backlogIssues: [b1, b2],
          moveToBoard,
          moveToBacklog,
          rankIssueOptimistic,
        }
      );

      expect(rankIssueOptimistic).toHaveBeenCalledWith(
        'B2',
        'B1',
        undefined,
        expect.stringMatching(/.+/)
      );
      const callArgs = rankIssueOptimistic.mock.calls[0];
      expect(callArgs[3] < '0|i00001:').toBe(true);
    });
  });

  describe('People Board Utilities', () => {
    describe('isAssignedToPersonOrUnassigned', () => {
      it('returns true when issue has no assignee (unassigned task)', () => {
        const unassignedIssue: JiraIssue = { ...mockBaseIssue, assignee: null };
        expect(isAssignedToPersonOrUnassigned(unassignedIssue, 'Jacek Marchwicki')).toBe(true);
        expect(isAssignedToPersonOrUnassigned(unassignedIssue, 'Alex Lead')).toBe(true);
      });

      it('returns true when issue assignee displayName is empty or blank', () => {
        const blankAssignee: JiraIssue = {
          ...mockBaseIssue,
          assignee: { displayName: '   ' },
        };
        expect(isAssignedToPersonOrUnassigned(blankAssignee, 'Jacek Marchwicki')).toBe(true);
      });

      it('returns true when issue matches person displayName', () => {
        const assignedIssue: JiraIssue = {
          ...mockBaseIssue,
          assignee: { displayName: 'Jacek Marchwicki', accountId: 'usr-1' },
        };
        expect(isAssignedToPersonOrUnassigned(assignedIssue, 'Jacek Marchwicki')).toBe(true);
        expect(isAssignedToPersonOrUnassigned(assignedIssue, 'jacek')).toBe(true);
        expect(isAssignedToPersonOrUnassigned(assignedIssue, 'Alex Lead')).toBe(false);
      });

      it('returns true when issue matches person accountId', () => {
        const assignedIssue: JiraIssue = {
          ...mockBaseIssue,
          assignee: { displayName: 'Jacek M.', accountId: 'usr-jacek-123' },
        };
        expect(
          isAssignedToPersonOrUnassigned(assignedIssue, 'Other Name', 'usr-jacek-123')
        ).toBe(true);
        expect(
          isAssignedToPersonOrUnassigned(assignedIssue, 'Other Name', 'usr-alex-456')
        ).toBe(false);
      });
    });

    describe('getAssigneesFromBoard', () => {
      it('aggregates unique assignees and puts currentUser first', () => {
        const issues: JiraIssue[] = [
          {
            ...mockBaseIssue,
            key: 'ISSUE-1',
            assignee: { displayName: 'Zoe Designer', accountId: 'usr-zoe' },
          },
          {
            ...mockBaseIssue,
            key: 'ISSUE-2',
            assignee: { displayName: 'Alex Lead', accountId: 'usr-alex' },
          },
          {
            ...mockBaseIssue,
            key: 'ISSUE-3',
            assignee: null, // unassigned
          },
        ];

        const availableUsers = [
          { displayName: 'Bob Backend', accountId: 'usr-bob' },
          { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
          { displayName: 'Alex Lead', accountId: 'usr-alex' }, // duplicate
        ];

        const result = getAssigneesFromBoard(issues, availableUsers, 'Jacek Marchwicki');

        // Current user must be first
        expect(result[0].displayName).toBe('Jacek Marchwicki');

        // Subsequent people sorted alphabetically
        const others = result.slice(1).map((p) => p.displayName);
        expect(others).toEqual(['Alex Lead', 'Bob Backend', 'Zoe Designer']);
      });

      it('handles empty issues and users by returning currentUser only', () => {
        const result = getAssigneesFromBoard([], [], 'Jacek Marchwicki');
        expect(result.length).toBe(1);
        expect(result[0].displayName).toBe('Jacek Marchwicki');
      });

      it('deduplicates a renamed user by accountId and keeps the canonical displayName from availableUsers', () => {
        const issues: JiraIssue[] = [
          {
            ...mockBaseIssue,
            key: 'ISSUE-1',
            assignee: {
              displayName: 'Old Name',
              accountId: 'acc-1',
              avatarUrl: 'https://old.example/avatar.png',
            },
          },
        ];
        const availableUsers = [
          {
            displayName: 'New Name',
            accountId: 'acc-1',
            avatarUrl: 'https://new.example/avatar.png',
          },
          {
            displayName: 'Bob Backend',
            accountId: 'acc-2',
          },
        ];

        const result = getAssigneesFromBoard(issues, availableUsers, 'New Name');

        expect(result).toHaveLength(2);
        expect(result.map((p) => p.displayName)).toEqual(['New Name', 'Bob Backend']);
        expect(result[0].accountId).toBe('acc-1');
        expect(result[0].avatarUrl).toBe('https://new.example/avatar.png');
      });

      it('does not fabricate a removed currentUser when availableUsers is populated', () => {
        const availableUsers = [
          { displayName: 'Replacement User', accountId: 'acc-new' },
          { displayName: 'Bob Backend', accountId: 'acc-bob' },
        ];

        const result = getAssigneesFromBoard([], availableUsers, 'Removed User');

        expect(result.map((p) => p.displayName)).toEqual(['Bob Backend', 'Replacement User']);
        expect(result.some((p) => p.displayName === 'Removed User')).toBe(false);
      });

      it('does not resurrect a removed user who only has Done issues when availableUsers is populated', () => {
        const issues: JiraIssue[] = [
          {
            ...mockBaseIssue,
            key: 'ISSUE-DONE',
            status: { id: 'col-done', name: 'Done', category: 'done' },
            assignee: { displayName: 'Removed User', accountId: 'acc-old' },
          },
        ];
        const availableUsers = [{ displayName: 'Replacement User', accountId: 'acc-new' }];

        const result = getAssigneesFromBoard(issues, availableUsers, 'Replacement User');

        expect(result.map((p) => p.displayName)).toEqual(['Replacement User']);
      });

      it('matches currentUser by accountId when currentUser still holds the pre-rename name', () => {
        const availableUsers = [
          { displayName: 'Bob Backend', accountId: 'acc-2' },
          { displayName: 'New Name', accountId: 'acc-1' },
        ];

        const result = getAssigneesFromBoard([], availableUsers, 'Old Name', 'acc-1');

        expect(result.map((p) => p.displayName)).toEqual(['New Name', 'Bob Backend']);
      });
    });

    describe('splitReadyAndDoneIssues', () => {
      it('separates issues into Overdue, Expedited, In Progress, Other, and Done', () => {
        const overdueIssue: JiraIssue = {
          ...mockBaseIssue,
          key: 'OVERDUE-1',
          due_date: '2026-10-01', // strictly before 2026-10-05
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
        };
        const expeditedIssue: JiraIssue = {
          ...mockBaseIssue,
          key: 'EXPEDITED-1',
          priority: 'highest',
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
        };
        const inProgressIssue: JiraIssue = {
          ...mockBaseIssue,
          key: 'INPROGRESS-1',
          status: { id: 'col-in-progress', name: 'In Progress', category: 'inprogress' },
        };
        const homeAsUsualIssue: JiraIssue = {
          ...mockBaseIssue,
          key: 'HOME-1',
          recreate_after: '1d',
          start_date: '2026-10-01',
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
        };
        const otherIssue: JiraIssue = {
          ...mockBaseIssue,
          key: 'OTHER-1',
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
        };
        const recentDoneIssue: JiraIssue = {
          ...mockBaseIssue,
          key: 'DONE-RECENT',
          status: { id: 'col-done', name: 'Done', category: 'done' },
          updated_at: '2026-10-05T10:00:00Z', // 2 hours ago
        };
        const oldDoneIssue: JiraIssue = {
          ...mockBaseIssue,
          key: 'DONE-OLD',
          status: { id: 'col-done', name: 'Done', category: 'done' },
          updated_at: '2026-10-02T10:00:00Z', // 3 days ago (>24h)
        };

        const issues = [
          overdueIssue,
          expeditedIssue,
          inProgressIssue,
          homeAsUsualIssue,
          otherIssue,
          recentDoneIssue,
          oldDoneIssue,
        ];

        const sections = splitReadyAndDoneIssues(issues, fixedNow, homeColumns, 1);

        expect(sections.overdue.map((i) => i.key)).toEqual(['OVERDUE-1']);
        expect(sections.expedited.map((i) => i.key)).toEqual(['EXPEDITED-1']);
        expect(sections.inProgress.map((i) => i.key)).toEqual(['INPROGRESS-1']);
        expect(sections.other.map((i) => i.key)).toEqual(['HOME-1', 'OTHER-1']);
        // Only recent Done is included; old Done (>24h) is excluded
        expect(sections.done.map((i) => i.key)).toEqual(['DONE-RECENT']);
      });
    });

    describe('filterIssuesForPeopleColumn', () => {
      it('includes tasks assigned to target person AND unassigned tasks, with all statuses represented', () => {
        const personTask: JiraIssue = {
          ...mockBaseIssue,
          key: 'P1-TASK',
          assignee: { displayName: 'Person 1', accountId: 'usr-p1' },
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
        };
        const otherPersonTask: JiraIssue = {
          ...mockBaseIssue,
          key: 'P2-TASK',
          assignee: { displayName: 'Person 2', accountId: 'usr-p2' },
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
        };
        const unassignedTask: JiraIssue = {
          ...mockBaseIssue,
          key: 'UNASSIGNED-TASK',
          assignee: null,
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
        };
        const personDoneTask: JiraIssue = {
          ...mockBaseIssue,
          key: 'P1-DONE',
          assignee: { displayName: 'Person 1', accountId: 'usr-p1' },
          status: { id: 'col-done', name: 'Done', category: 'done' },
          updated_at: '2026-10-05T10:00:00Z',
        };
        const personOldDoneTask: JiraIssue = {
          ...mockBaseIssue,
          key: 'P1-OLD-DONE',
          assignee: { displayName: 'Person 1', accountId: 'usr-p1' },
          status: { id: 'col-done', name: 'Done', category: 'done' },
          updated_at: '2026-10-01T10:00:00Z', // > 24h
        };

        const issues = [
          personTask,
          otherPersonTask,
          unassignedTask,
          personDoneTask,
          personOldDoneTask,
        ];

        const p1Issues = filterIssuesForPeopleColumn(
          issues,
          { displayName: 'Person 1', accountId: 'usr-p1' },
          { now: fixedNow }
        );

        expect(p1Issues.map((i) => i.key)).toEqual([
          'P1-TASK',
          'UNASSIGNED-TASK',
          'P1-DONE',
        ]);
      });
    });

    describe('extractIssueKey', () => {
      it('extracts raw issue key without colon prefix', () => {
        expect(extractIssueKey('DEV-999')).toBe('DEV-999');
      });

      it('extracts raw issue key from column-scoped id', () => {
        expect(extractIssueKey('col-1:DEV-999')).toBe('DEV-999');
        expect(extractIssueKey('usr-jacek:DEV-999')).toBe('DEV-999');
      });
    });

    describe('handlePeopleDragEnd', () => {
      it('reassigns issue when dragged from one column to another using scoped IDs', () => {
        const task: JiraIssue = {
          ...mockBaseIssue,
          key: 'TASK-1',
          assignee: null,
        };
        const issues = [task];
        const updateIssueOptimistic = vi.fn();
        const rankIssueOptimistic = vi.fn();
        const moveToBacklog = vi.fn();
        const moveToBoard = vi.fn();

        const people = [
          { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
          { displayName: 'Alex Lead', accountId: 'usr-alex' },
        ];

        handlePeopleDragEnd(
          {
            active: {
              id: 'usr-jacek:TASK-1',
              data: {
                current: {
                  type: 'Issue',
                  issue: task,
                  sourceColumnId: 'usr-jacek',
                },
              },
            },
            over: {
              id: 'people-column-usr-alex',
              data: {
                current: {
                  type: 'PeopleColumn',
                  columnId: 'usr-alex',
                  personName: 'Alex Lead',
                  accountId: 'usr-alex',
                },
              },
            },
          } as any,
          {
            issues,
            backlogIssues: [],
            people,
            updateIssueOptimistic,
            rankIssueOptimistic,
            moveToBacklog,
            moveToBoard,
          }
        );

        expect(updateIssueOptimistic).toHaveBeenCalledWith('TASK-1', {
          assignee_name: 'Alex Lead',
          assignee_account_id: 'usr-alex',
        });
      });

      it('reorders issue to top of the column when dropped over the first card', () => {
        const taskA: JiraIssue = {
          ...mockBaseIssue,
          key: 'TASK-A',
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
          rank: '0|i00001:',
          assignee: { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
        };
        const taskB: JiraIssue = {
          ...mockBaseIssue,
          key: 'TASK-B',
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
          rank: '0|i00002:',
          assignee: { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
        };
        const taskC: JiraIssue = {
          ...mockBaseIssue,
          key: 'TASK-C',
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
          rank: '0|i00003:',
          assignee: { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
        };
        const issues = [taskA, taskB, taskC];
        const updateIssueOptimistic = vi.fn();
        const rankIssueOptimistic = vi.fn();
        const moveToBacklog = vi.fn();
        const moveToBoard = vi.fn();

        const people = [
          { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
        ];

        // Drag TASK-C over TASK-A
        handlePeopleDragEnd(
          {
            active: {
              id: 'usr-jacek:TASK-C',
              data: {
                current: {
                  type: 'Issue',
                  issue: taskC,
                  sourceColumnId: 'usr-jacek',
                },
              },
            },
            over: {
              id: 'usr-jacek:TASK-A',
              data: {
                current: {
                  type: 'Issue',
                  issue: taskA,
                  sourceColumnId: 'usr-jacek',
                  columnPersonName: 'Jacek Marchwicki',
                },
              },
            },
          } as any,
          {
            issues,
            backlogIssues: [],
            people,
            updateIssueOptimistic,
            rankIssueOptimistic,
            moveToBacklog,
            moveToBoard,
          }
        );

        expect(rankIssueOptimistic).toHaveBeenCalledWith(
          'TASK-C',
          'TASK-A',
          undefined,
          expect.stringMatching(/.+/)
        );
        const targetRank = rankIssueOptimistic.mock.calls[0][3];
        expect(targetRank < '0|i00001:').toBe(true);
      });

      it('moves second task before first task with complex real-world Jira LexoRanks', () => {
        const taskA: JiraIssue = {
          ...mockBaseIssue,
          key: 'HOME-15222',
          status: { id: 'col-inprogress', name: 'In Progress', category: 'inprogress' },
          rank: '0|i000f3:000x',
          assignee: { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
        };
        const taskB: JiraIssue = {
          ...mockBaseIssue,
          key: 'HOME-15212',
          status: { id: 'col-todo', name: 'Ready', category: 'todo' },
          rank: '0|i000f3:000xi',
          assignee: { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
        };
        const taskC: JiraIssue = {
          ...mockBaseIssue,
          key: 'HOME-14917',
          status: { id: 'col-todo', name: 'Ready', category: 'todo' },
          rank: '0|i000f3:000y',
          assignee: { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
        };
        const issues = [taskA, taskB, taskC];
        const updateIssueOptimistic = vi.fn();
        const rankIssueOptimistic = vi.fn();
        const moveToBacklog = vi.fn();
        const moveToBoard = vi.fn();

        const people = [
          { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
        ];

        // Drag taskC (HOME-14917) over taskB (HOME-15212)
        handlePeopleDragEnd(
          {
            active: {
              id: 'usr-jacek:HOME-14917',
              data: {
                current: {
                  type: 'Issue',
                  issue: taskC,
                  sourceColumnId: 'usr-jacek',
                },
              },
            },
            over: {
              id: 'usr-jacek:HOME-15212',
              data: {
                current: {
                  type: 'Issue',
                  issue: taskB,
                  sourceColumnId: 'usr-jacek',
                  columnPersonName: 'Jacek Marchwicki',
                },
              },
            },
          } as any,
          {
            issues,
            backlogIssues: [],
            people,
            updateIssueOptimistic,
            rankIssueOptimistic,
            moveToBacklog,
            moveToBoard,
          }
        );

        expect(rankIssueOptimistic).toHaveBeenCalledWith(
          'HOME-14917',
          'HOME-15212',
          'HOME-15222',
          expect.stringMatching(/.+/)
        );
        const targetRank = rankIssueOptimistic.mock.calls[0][3];
        expect(targetRank > '0|i000f3:000x').toBe(true);
        expect(targetRank < '0|i000f3:000xi').toBe(true);
      });

      it('moves issue to top of column when dropped onto the column container/header', () => {
        const taskA: JiraIssue = {
          ...mockBaseIssue,
          key: 'TASK-A',
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
          rank: '0|i00001:',
          assignee: { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
        };
        const taskB: JiraIssue = {
          ...mockBaseIssue,
          key: 'TASK-B',
          status: { id: 'col-todo', name: 'To Do', category: 'todo' },
          rank: '0|i00002:',
          assignee: { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
        };
        const issues = [taskA, taskB];
        const updateIssueOptimistic = vi.fn();
        const rankIssueOptimistic = vi.fn();
        const moveToBacklog = vi.fn();
        const moveToBoard = vi.fn();

        const people = [
          { displayName: 'Jacek Marchwicki', accountId: 'usr-jacek' },
        ];

        // Drag TASK-B over column container
        handlePeopleDragEnd(
          {
            active: {
              id: 'usr-jacek:TASK-B',
              data: {
                current: {
                  type: 'Issue',
                  issue: taskB,
                  sourceColumnId: 'usr-jacek',
                },
              },
            },
            over: {
              id: 'people-column-usr-jacek',
              data: {
                current: {
                  type: 'PeopleColumn',
                  columnId: 'usr-jacek',
                  personName: 'Jacek Marchwicki',
                  accountId: 'usr-jacek',
                },
              },
            },
          } as any,
          {
            issues,
            backlogIssues: [],
            people,
            updateIssueOptimistic,
            rankIssueOptimistic,
            moveToBacklog,
            moveToBoard,
          }
        );

        expect(rankIssueOptimistic).toHaveBeenCalledWith(
          'TASK-B',
          'TASK-A',
          undefined,
          expect.stringMatching(/.+/)
        );
        const targetRank = rankIssueOptimistic.mock.calls[0][3];
        expect(targetRank < '0|i00001:').toBe(true);
      });
    });
  });
});





describe('child accounts', () => {
  const mk = (key: string, assignee?: string): JiraIssue => ({
    id: key,
    key,
    summary: key,
    priority: 'medium',
    status: { id: '1', name: 'To Do', category: 'todo' },
    assignee: assignee ? { displayName: assignee } : undefined,
  });
  const issues = [mk('P-1', 'Parent Pat'), mk('P-2'), mk('P-3', 'Kid Kim'), mk('P-4', 'Other Olly')];
  const accountTypes = { 'kid kim': 'child' as const };
  const keys = (list: JiraIssue[]) => list.map((i) => i.key);

  it('defaults to parent account type', () => {
    expect(getAccountType({}, 'Anyone')).toBe('parent');
    expect(getAccountType(accountTypes, ' Kid Kim ')).toBe('child');
  });

  it('parent "my" filter keeps own and unassigned, hides child tasks by default', () => {
    const res = filterIssues(issues, {
      activeFilters: ['my'],
      currentUser: 'Parent Pat',
      accountTypes,
    });
    expect(keys(res)).toEqual(['P-1', 'P-2']);
  });

  it('parent "my" filter includes child tasks when showChildren is on', () => {
    const res = filterIssues(issues, {
      activeFilters: ['my'],
      currentUser: 'Parent Pat',
      accountTypes,
      showChildren: true,
    });
    expect(keys(res)).toEqual(['P-1', 'P-2', 'P-3']);
  });

  it('child "my" filter excludes unassigned issues', () => {
    const res = filterIssues(issues, {
      activeFilters: ['my'],
      currentUser: 'Kid Kim',
      accountTypes,
      showChildren: true,
    });
    expect(keys(res)).toEqual(['P-3']);
  });

  it('child people column excludes unassigned issues', () => {
    const res = filterIssuesForPeopleColumn(
      issues,
      { displayName: 'Kid Kim' },
      { activeFilters: [], accountTypes }
    );
    expect(keys(res)).toEqual(['P-3']);
  });

  it('parent people column keeps unassigned and optionally shows child tasks', () => {
    const person = { displayName: 'Parent Pat' };
    expect(
      keys(filterIssuesForPeopleColumn(issues, person, { activeFilters: [], accountTypes }))
    ).toEqual(['P-1', 'P-2']);
    expect(
      keys(
        filterIssuesForPeopleColumn(issues, person, {
          activeFilters: [],
          accountTypes,
          showChildren: true,
        })
      )
    ).toEqual(['P-1', 'P-2', 'P-3']);
  });
});

describe('Local ISO date helpers (today & tomorrow)', () => {
  it('formats local year/month/day into padded YYYY-MM-DD', () => {
    expect(formatLocalIsoDate(2026, 0, 5)).toBe('2026-01-05');
    expect(formatLocalIsoDate(2026, 11, 31)).toBe('2026-12-31');
  });

  it('computes today and tomorrow for a normal day', () => {
    const now = new Date(2026, 9, 5, 14, 30, 0); // 2026-10-05 local
    expect(getTodayIsoDate(now)).toBe('2026-10-05');
    expect(getTomorrowIsoDate(now)).toBe('2026-10-06');
  });

  it('computes tomorrow across month-end boundaries', () => {
    expect(getTomorrowIsoDate(new Date(2026, 0, 31, 9, 0, 0))).toBe('2026-02-01');
    expect(getTomorrowIsoDate(new Date(2026, 3, 30, 23, 59, 0))).toBe('2026-05-01');
  });

  it('computes tomorrow across leap year Feb 28 -> Feb 29 -> Mar 1 and non-leap Feb 28 -> Mar 1', () => {
    expect(getTomorrowIsoDate(new Date(2024, 1, 28, 12, 0, 0))).toBe('2024-02-29');
    expect(getTomorrowIsoDate(new Date(2024, 1, 29, 12, 0, 0))).toBe('2024-03-01');
    expect(getTomorrowIsoDate(new Date(2026, 1, 28, 12, 0, 0))).toBe('2026-03-01');
  });

  it('computes tomorrow across year-end Dec 31 -> Jan 1', () => {
    expect(getTomorrowIsoDate(new Date(2026, 11, 31, 23, 59, 59))).toBe('2027-01-01');
  });

  it('handles DST spring-forward and fall-back transitions without drifting a day', () => {
    // EU/US DST transition days at early morning and late evening local times
    expect(getTomorrowIsoDate(new Date(2026, 2, 29, 0, 15, 0))).toBe('2026-03-30');
    expect(getTomorrowIsoDate(new Date(2026, 2, 29, 23, 45, 0))).toBe('2026-03-30');
    expect(getTomorrowIsoDate(new Date(2026, 9, 25, 0, 15, 0))).toBe('2026-10-26');
    expect(getTomorrowIsoDate(new Date(2026, 9, 25, 23, 45, 0))).toBe('2026-10-26');
    expect(getTomorrowIsoDate(new Date(2026, 10, 1, 1, 30, 0))).toBe('2026-11-02');
  });

  it('supports arbitrary day offsets via getLocalIsoDateWithOffset', () => {
    const base = new Date(2026, 9, 5, 12, 0, 0);
    expect(getLocalIsoDateWithOffset(0, base)).toBe('2026-10-05');
    expect(getLocalIsoDateWithOffset(1, base)).toBe('2026-10-06');
    expect(getLocalIsoDateWithOffset(-1, base)).toBe('2026-10-04');
  });
});

describe('All-tasks-done detection helpers (HOME-15784)', () => {
  const now = new Date('2026-10-05T12:00:00Z');
  const accountTypes = { tommy: 'child' as const };

  it('isPersonAllDoneForDay returns true only when active sections are empty and done has at least one task', () => {
    const doneIssue: JiraIssue = {
      id: '1',
      key: 'HOME-1',
      summary: 'Done task',
      priority: 'medium',
      status: { id: '10004', name: 'Done', category: 'done' },
      assignee: { displayName: 'Tommy' },
      updated_at: '2026-10-05T11:00:00Z',
    };
    const todoIssue: JiraIssue = {
      id: '2',
      key: 'HOME-2',
      summary: 'Active task',
      priority: 'medium',
      status: { id: '10003', name: 'Ready', category: 'todo' },
      assignee: { displayName: 'Tommy' },
    };

    expect(
      isPersonAllDoneForDay({ overdue: [], expedited: [], inProgress: [], other: [], done: [doneIssue] })
    ).toBe(true);
    expect(
      isPersonAllDoneForDay({ overdue: [], expedited: [], inProgress: [], other: [], done: [] })
    ).toBe(false);
    expect(
      isPersonAllDoneForDay({ overdue: [], expedited: [], inProgress: [], other: [todoIssue], done: [doneIssue] })
    ).toBe(false);
    expect(
      isPersonAllDoneForDay({ overdue: [todoIssue], expedited: [], inProgress: [], other: [], done: [doneIssue] })
    ).toBe(false);
  });

  it('isLastActiveTaskForPerson detects when a child is completing their last active task for the day', () => {
    const lastActive: JiraIssue = {
      id: '1',
      key: 'HOME-10',
      summary: 'Tidy room',
      priority: 'medium',
      status: { id: '10003', name: 'Ready', category: 'todo' },
      assignee: { displayName: 'Tommy' },
    };
    const alreadyDone: JiraIssue = {
      id: '2',
      key: 'HOME-11',
      summary: 'Brush teeth',
      priority: 'medium',
      status: { id: '10004', name: 'Done', category: 'done' },
      assignee: { displayName: 'Tommy' },
      updated_at: '2026-10-05T10:00:00Z',
    };
    const futureTask: JiraIssue = {
      id: '3',
      key: 'HOME-12',
      summary: 'Tomorrow task',
      priority: 'medium',
      status: { id: '10003', name: 'Ready', category: 'todo' },
      assignee: { displayName: 'Tommy' },
      start_date: '2026-10-06',
    };
    const backlogTask: JiraIssue = {
      id: '4',
      key: 'HOME-13',
      summary: 'Backlog task',
      priority: 'medium',
      status: { id: '10002', name: 'Backlog', category: 'todo' },
      assignee: { displayName: 'Tommy' },
    };
    const secondActive: JiraIssue = {
      id: '5',
      key: 'HOME-14',
      summary: 'Read book',
      priority: 'medium',
      status: { id: '10003', name: 'Ready', category: 'todo' },
      assignee: { displayName: 'Tommy' },
    };

    const filterOpts = { activeFilters: ['active', 'hide_epics'], now, accountTypes };

    // Only one active task today (future, done, and backlog tasks do not block all-done)
    expect(
      isLastActiveTaskForPerson(lastActive, [lastActive, alreadyDone, futureTask, backlogTask], homeColumns, filterOpts)
    ).toBe(true);

    // Two active tasks -> NOT last task
    expect(
      isLastActiveTaskForPerson(lastActive, [lastActive, secondActive, alreadyDone], homeColumns, filterOpts)
    ).toBe(false);

    // Already done issue -> false
    expect(
      isLastActiveTaskForPerson(alreadyDone, [alreadyDone], homeColumns, filterOpts)
    ).toBe(false);
  });

  it('getLatestCompletedAtMs extracts the latest valid completion timestamp across updated_at / updatedAt', () => {
    expect(getLatestCompletedAtMs([])).toBeNull();
    expect(
      getLatestCompletedAtMs([
        {
          id: '1',
          key: 'HOME-20',
          summary: 'No timestamp',
          priority: 'medium',
          status: { id: '10004', name: 'Done', category: 'done' },
        },
        {
          id: '2',
          key: 'HOME-21',
          summary: 'Invalid timestamp',
          priority: 'medium',
          status: { id: '10004', name: 'Done', category: 'done' },
          updated_at: 'not-a-date',
        },
      ])
    ).toBeNull();

    const earlier = '2026-10-05T11:55:00.000Z';
    const latest = '2026-10-05T11:59:30.000Z';
    expect(
      getLatestCompletedAtMs([
        {
          id: '3',
          key: 'HOME-22',
          summary: 'First done',
          priority: 'medium',
          status: { id: '10004', name: 'Done', category: 'done' },
          updated_at: earlier,
        },
        {
          id: '4',
          key: 'HOME-23',
          summary: 'Second done',
          priority: 'medium',
          status: { id: '10004', name: 'Done', category: 'done' },
          updatedAt: latest,
        },
      ])
    ).toBe(Date.parse(latest));
  });

  it('getRemainingCelebrationAnimationMs bounds celebration animations to 2 minutes', () => {
    expect(ALL_DONE_ANIMATION_DURATION_MS).toBe(2 * 60 * 1000);

    const nowMs = Date.parse('2026-10-05T12:00:00.000Z');

    // Missing timestamp defaults to full 2-minute window
    expect(getRemainingCelebrationAnimationMs(null, nowMs)).toBe(120_000);
    expect(getRemainingCelebrationAnimationMs(undefined, nowMs)).toBe(120_000);

    // Completed 30s ago -> 90s left
    expect(getRemainingCelebrationAnimationMs(nowMs - 30_000, nowMs)).toBe(90_000);

    // Completed exactly 2 minutes ago or earlier -> 0ms left
    expect(getRemainingCelebrationAnimationMs(nowMs - 120_000, nowMs)).toBe(0);
    expect(getRemainingCelebrationAnimationMs(nowMs - 5 * 60 * 1000, nowMs)).toBe(0);

    // Clock skew (timestamp slightly in the future) clamps to full duration, never exceeding 2 minutes
    expect(getRemainingCelebrationAnimationMs(nowMs + 15_000, nowMs)).toBe(120_000);
  });

  it('isTempIssueKey and generateTempIssueKey handle TMP- and TEMP- prefixes', () => {
    expect(isTempIssueKey('TMP-a8f3k29d1c4e')).toBe(true);
    expect(isTempIssueKey('TEMP-12345')).toBe(true);
    expect(isTempIssueKey('HOME-TEMP-12345')).toBe(true);
    expect(isTempIssueKey('HOME-TMP-12345')).toBe(true);
    expect(isTempIssueKey('HOME-1234')).toBe(false);
    expect(isTempIssueKey('')).toBe(false);
    expect(isTempIssueKey(null)).toBe(false);
    expect(isTempIssueKey(undefined)).toBe(false);

    const k1 = generateTempIssueKey();
    const k2 = generateTempIssueKey();
    expect(k1).toMatch(/^TMP-[a-z0-9]{12,}$/i);
    expect(k2).toMatch(/^TMP-[a-z0-9]{12,}$/i);
    expect(k1).not.toBe(k2);
    expect(isTempIssueKey(k1)).toBe(true);
  });
});
