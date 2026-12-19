import type { DragEndEvent } from '@dnd-kit/core';
import { arrayMove } from '@dnd-kit/sortable';
import {
  BoardColumn,
  JiraIssue,
  JiraStatus,
  JiraStatusCategory,
  JiraTransition,
  JiraUser,
} from '../types/jira.ts';

const CATEGORY_COLORS: Record<JiraStatusCategory, string> = {
  todo: 'var(--jira-status-todo)',
  inprogress: 'var(--jira-status-inprogress)',
  inreview: 'var(--jira-status-inreview)',
  done: 'var(--jira-status-done)',
  blocked: 'var(--jira-status-blocked)',
};

/**
 * Returns the CSS variable corresponding to a status category.
 */
export function getCategoryColorVar(category: JiraStatusCategory): string {
  return CATEGORY_COLORS[category] || 'var(--jira-status-todo)';
}

/**
 * Maps an issue to its appropriate BoardColumn.
 *
 * Priority order:
 * 1. Match by status ID (col.status_ids contains issue.status.id).
 * 2. Match by status name (col.name matches issue.status.name case-insensitively).
 * 3. Match by category (col.category matches issue.status.category).
 * 4. Fallback to the first column.
 */
export function getColumnForIssue(
  issue: JiraIssue,
  columns: BoardColumn[]
): BoardColumn | undefined {
  if (!columns || columns.length === 0) return undefined;

  // 1. Match by status ID
  if (issue.status?.id) {
    const matchById = columns.find(
      (c) => c.status_ids && c.status_ids.includes(String(issue.status.id))
    );
    if (matchById) return matchById;
  }

  // 2. Match by status name
  if (issue.status?.name) {
    const statusNameLower = issue.status.name.trim().toLowerCase();
    const matchByName = columns.find(
      (c) => c.name.trim().toLowerCase() === statusNameLower
    );
    if (matchByName) return matchByName;
  }

  // 3. Fallback: match by status category
  if (issue.status?.category) {
    const matchByCategory = columns.find((c) => c.category === issue.status.category);
    if (matchByCategory) return matchByCategory;
  }

  // 4. Default to first column if no other match
  return columns[0];
}

/**
 * Returns true if the given issue key is a temporary/unsynced key (TMP-/TEMP-).
 */
export function isTempIssueKey(key?: string | null): boolean {
  if (!key) return false;
  return (
    key.startsWith('TMP-') ||
    key.startsWith('TEMP-') ||
    key.includes('-TEMP-') ||
    key.includes('-TMP-')
  );
}

/**
 * Generates a collision-resistant client-side temporary issue key (e.g. `TMP-a8f3k29d1c4e`).
 */
export function generateTempIssueKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `TMP-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `TMP-${hex}`;
  }
  const part1 = Math.random().toString(36).slice(2, 10);
  const part2 = Math.random().toString(36).slice(2, 10);
  return `TMP-${(part1 + part2).slice(0, 12).padEnd(12, '0')}`;
}

/**
 * Extracts raw Jira issue key from an item ID or scoped sortable ID (e.g. "usr-123:TASK-1" -> "TASK-1").
 */
export function extractIssueKey(id: string | number): string {
  const str = String(id);
  const colonIdx = str.lastIndexOf(':');
  if (colonIdx !== -1) {
    return str.slice(colonIdx + 1);
  }
  return str;
}

/**
 * Resolves the target BoardColumn from a dnd-kit `over` target.
 * Supports droppable Column containers, Sortable Issue items, and ID fallbacks.
 */
export function getColumnFromOver(
  over: { id: string | number; data?: { current?: Record<string, unknown> } } | null | undefined,
  columns: BoardColumn[],
  issues: JiraIssue[]
): BoardColumn | undefined {
  if (!over || !columns || columns.length === 0) return undefined;
  const overData = over.data?.current;

  // InProgress drop target at top of Ready list
  if (
    over.id === 'ready-drop-target-inprogress' ||
    overData?.type === 'InProgressDropTarget' ||
    overData?.targetType === 'inprogress'
  ) {
    const inProgressCol = columns.find((c) => isInProgressColumn(c));
    if (inProgressCol) return inProgressCol;
  }

  // 1. Direct Column droppable
  if (overData?.type === 'Column' && typeof overData.columnId === 'string') {
    const found = columns.find((c) => c.id === overData.columnId);
    if (found) return found;
  }

  // 2. Issue sortable item
  if (overData?.type === 'Issue' && overData.issue) {
    const found = getColumnForIssue(overData.issue as JiraIssue, columns);
    if (found) return found;
  }

  // 3. Fallback: match by column ID
  const colById = columns.find((c) => c.id === String(over.id));
  if (colById) return colById;

  // 4. Fallback: match by issue key
  const issueKey = extractIssueKey(over.id);
  const issueById = issues.find((i) => i.key === issueKey);
  if (issueById) {
    return getColumnForIssue(issueById, columns);
  }

  return undefined;
}

/**
 * Checks whether an issue belongs to the Backlog.
 */
export function isBacklogIssue(issue: JiraIssue, columns?: BoardColumn[]): boolean {
  if (!issue) return false;

  const raw = issue as unknown as Record<string, unknown>;
  if (raw.in_backlog === true || raw.inBacklog === true) {
    return true;
  }

  // Done issues or in-progress issues never belong to the Backlog
  const category = issue.status?.category?.trim().toLowerCase();
  if (category === 'done' || category === 'inprogress' || category === 'inreview') {
    return false;
  }

  const statusName = issue.status?.name?.trim().toLowerCase();
  if (statusName === 'backlog') {
    return true;
  }

  const statusId = String(issue.status?.id || '').trim().toLowerCase();
  if (statusId === 'backlog' || statusId === 'col-backlog') {
    return true;
  }

  if (columns && columns.length > 0) {
    const backlogCol = columns.find((c) => c.name.trim().toLowerCase() === 'backlog');
    if (backlogCol) {
      if (
        backlogCol.status_ids &&
        issue.status?.id &&
        backlogCol.status_ids.includes(String(issue.status.id))
      ) {
        // If an active (non-backlog) column also matches this status name or ID,
        // prefer the active board column
        const activeMatch = columns.find(
          (c) =>
            c.name.trim().toLowerCase() !== 'backlog' &&
            ((c.status_ids && issue.status?.id && c.status_ids.includes(String(issue.status.id))) ||
              (statusName && c.name.trim().toLowerCase() === statusName))
        );
        if (activeMatch && statusName && statusName !== 'backlog') {
          return false;
        }
        return true;
      }
    }
  }

  return false;
}

/**
 * Returns board columns excluding any Backlog column,
 * ensuring Backlog is never rendered as a column on the active board.
 */
export function getActiveBoardColumns(columns: BoardColumn[]): BoardColumn[] {
  if (!columns) return [];
  return columns.filter((col) => col.name.trim().toLowerCase() !== 'backlog');
}

/**
 * Checks whether an issue in the Done category was updated within the specified number of days (default: 2 days).
 *
 * Rules:
 * - If the issue is not in the Done category (category !== 'done' and status name !== 'done'), returns true.
 * - If the issue is in the Done category:
 *   - If updated_at (or updatedAt) is missing or cannot be parsed, returns true (so optimistic or untracked issues are shown).
 *   - If updated_at is within the last `days` days (<= days * 24h ago or on/after the calendar start of `days` days ago), returns true.
 *   - Otherwise returns false (hides completed issues older than `days` days).
 */
export function isDoneIssueWithinDays(
  issue: JiraIssue,
  days: number = 2,
  now: Date = new Date()
): boolean {
  const category = issue.status?.category;
  const statusName = (issue.status?.name || '').trim().toLowerCase();
  const isDone = category === 'done' || statusName === 'done';
  if (!isDone) return true;

  const dateStr = issue.updated_at ?? issue.updatedAt;
  if (!dateStr) return true;

  const updatedDate = parseDate(dateStr);
  if (!updatedDate) return true;

  const maxAgeMs = days * 24 * 60 * 60 * 1000;
  const ageMs = now.getTime() - updatedDate.getTime();
  const calendarCutoff = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - days,
    0,
    0,
    0,
    0
  );

  return ageMs <= maxAgeMs || updatedDate >= calendarCutoff;
}

/**
 * Splits issues into Active Board issues and Backlog issues.
 * For the active board, issues in the Done category older than doneMaxDays (default: 2 days)
 * are filtered out so the DONE column displays only recently completed issues.
 */
export function splitIssuesByBacklog(
  issues: JiraIssue[],
  columns?: BoardColumn[],
  doneMaxDays: number = 2,
  now: Date = new Date()
): { boardIssues: JiraIssue[]; backlogIssues: JiraIssue[] } {
  const backlogIssues: JiraIssue[] = [];
  const boardIssues: JiraIssue[] = [];

  for (const issue of issues) {
    if (isBacklogIssue(issue, columns)) {
      backlogIssues.push(issue);
    } else {
      if (isDoneIssueWithinDays(issue, doneMaxDays, now)) {
        boardIssues.push(issue);
      }
    }
  }

  return { boardIssues, backlogIssues };
}

/**
 * Checks whether a board column is the Ready/To Do column.
 */
export function isReadyColumn(column: BoardColumn): boolean {
  if (!column) return false;
  const name = column.name.trim().toLowerCase();
  const id = column.id.trim().toLowerCase();
  return (
    name === 'ready' ||
    id === 'col-ready' ||
    name === 'to do' ||
    id === 'col-todo' ||
    column.category === 'todo'
  );
}

/**
 * Checks whether a board column is the Done column.
 */
export function isDoneColumn(column: BoardColumn): boolean {
  if (!column) return false;
  const name = column.name.trim().toLowerCase();
  const id = column.id.trim().toLowerCase();
  return column.category === 'done' || name === 'done' || id === 'col-done';
}

/**
 * Checks whether a board column is an intermediate/workflow column
 * (i.e. neither Ready/To Do nor Done, such as In Progress, In Review, Testing).
 */
export function isIntermediateColumn(column: BoardColumn): boolean {
  if (!column) return false;
  return !isReadyColumn(column) && !isDoneColumn(column);
}

/**
 * Checks whether a board column is the In Progress or intermediate column.
 */
export function isInProgressColumn(column: BoardColumn): boolean {
  if (!column) return false;
  const name = column.name.trim().toLowerCase();
  const id = column.id.trim().toLowerCase();
  return (
    column.category === 'inprogress' ||
    name === 'in progress' ||
    name === 'in-progress' ||
    name === 'inprogress' ||
    id === 'col-inprogress' ||
    id === 'col-in-progress' ||
    isIntermediateColumn(column)
  );
}

/**
 * Filters an array of issues for a specific column.
 * - Ready column receives all unfinished board issues (both Ready and merged In Progress / intermediate).
 * - Intermediate columns act as drop targets during drag (returns empty list so issues aren't duplicated).
 * - Done column displays issues updated within the specified days (default: 2).
 */
export function filterIssuesForColumn(
  issues: JiraIssue[],
  column: BoardColumn,
  allColumns: BoardColumn[],
  doneMaxDays: number = 2,
  now: Date = new Date()
): JiraIssue[] {
  const isDone = isDoneColumn(column);
  const isReady = isReadyColumn(column);
  const isIntermediate = isIntermediateColumn(column);

  if (isDone) {
    return issues.filter((issue) => {
      const col = getColumnForIssue(issue, allColumns);
      if (col?.id !== column.id && !(col && isDoneColumn(col))) return false;
      return isDoneIssueWithinDays(issue, doneMaxDays, now);
    });
  }

  if (isReady) {
    return issues.filter((issue) => {
      const col = getColumnForIssue(issue, allColumns);
      const isIssueDone = (col && isDoneColumn(col)) || issue.status?.category === 'done';
      return !isIssueDone;
    });
  }

  if (isIntermediate) {
    return [];
  }

  return issues.filter((issue) => {
    const col = getColumnForIssue(issue, allColumns);
    return col?.id === column.id;
  });
}

export interface StatusOption {
  id: string;
  statusId?: string;
  name: string;
  category: JiraStatusCategory;
  transitionId?: string;
}

/**
 * Returns all available statuses for issue status selectors,
 * ensuring Backlog is always an available option and preserving real Jira status IDs.
 */
export function getAvailableStatuses(columns: BoardColumn[]): StatusOption[] {
  const options: StatusOption[] = (columns || []).map((c) => ({
    id: c.id,
    statusId: c.status_ids?.[0],
    name: c.name,
    category: c.category,
  }));

  const hasBacklog = options.some((o) => o.name.trim().toLowerCase() === 'backlog');
  if (!hasBacklog) {
    options.unshift({
      id: 'col-backlog',
      name: 'Backlog',
      category: 'todo',
    });
  }

  return options;
}

/**
 * Converts per-issue Jira workflow transitions into StatusOption items,
 * prepending the issue's current status if it is not already listed.
 */
export function transitionsToStatusOptions(
  transitions: JiraTransition[],
  currentStatus?: JiraStatus | null
): StatusOption[] {
  const options: StatusOption[] = [];
  const seenNames = new Set<string>();

  if (currentStatus?.name) {
    const norm = currentStatus.name.trim().toLowerCase();
    seenNames.add(norm);
    options.push({
      id: currentStatus.id || `status-${norm}`,
      statusId: currentStatus.id,
      name: currentStatus.name,
      category: currentStatus.category,
    });
  }

  for (const tr of transitions || []) {
    const target = tr.to_status || tr.toStatus;
    if (!target?.name) continue;
    const norm = target.name.trim().toLowerCase();
    const existingIdx = options.findIndex((o) => o.name.trim().toLowerCase() === norm);
    const opt: StatusOption = {
      id: `tr-${tr.id}`,
      statusId: target.id,
      name: target.name,
      category: target.category,
      transitionId: tr.id,
    };
    if (existingIdx !== -1) {
      // Preserve transitionId if current status also has a self-transition
      options[existingIdx] = { ...options[existingIdx], ...opt };
    } else if (!seenNames.has(norm)) {
      seenNames.add(norm);
      options.push(opt);
    }
  }

  return options;
}

/**
 * Formats a local calendar year, 0-based month index, and day into YYYY-MM-DD.
 */
export function formatLocalIsoDate(year: number, monthIndex: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes a local calendar date offset by `offsetDays` from `now` as YYYY-MM-DD.
 * Uses local noon to safely handle month-end, leap year, year-end, and DST transitions.
 */
export function getLocalIsoDateWithOffset(offsetDays: number, now: Date = new Date()): string {
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + offsetDays,
    12,
    0,
    0,
    0
  );
  return formatLocalIsoDate(target.getFullYear(), target.getMonth(), target.getDate());
}

/**
 * Returns today's local calendar date as YYYY-MM-DD.
 */
export function getTodayIsoDate(now: Date = new Date()): string {
  return getLocalIsoDateWithOffset(0, now);
}

/**
 * Returns tomorrow's local calendar date as YYYY-MM-DD.
 */
export function getTomorrowIsoDate(now: Date = new Date()): string {
  return getLocalIsoDateWithOffset(1, now);
}

/**
 * Parses a date string (YYYY-MM-DD or ISO timestamp) into a Date object in local time.
 */
export function parseDate(dateStr?: string | null): Date | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  // Handle YYYY-MM-DD format explicitly in local time to avoid UTC shift
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    return new Date(year, month, day);
  }

  const d = new Date(trimmed);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Returns true if an issue is Overdue (has a due date strictly before today).
 */
export function isIssueOverdue(issue: JiraIssue, now: Date = new Date()): boolean {
  const dueDateStr = issue.due_date ?? issue.dueDate;
  if (!dueDateStr) return false;
  const dueDate = parseDate(dueDateStr);
  if (!dueDate) return false;

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  return dueDate < startOfToday;
}

/**
 * Returns true if an issue is Expedited according to:
 * priority = Highest AND ("Start date" is EMPTY OR "Start date" <= now()) OR duedate <= endOfDay()
 */
export function isIssueExpedited(issue: JiraIssue, now: Date = new Date()): boolean {
  if (isIssueOverdue(issue, now)) return false;

  const priorityLower = (issue.priority || '').trim().toLowerCase();
  const startDateStr = issue.start_date ?? issue.startDate;
  const startDate = parseDate(startDateStr);
  const hasNoStartDate = !startDateStr || !startDate;
  const isStarted = hasNoStartDate || startDate <= now;
  const matchesHighestPriority = priorityLower === 'highest' && isStarted;

  const dueDateStr = issue.due_date ?? issue.dueDate;
  const dueDate = parseDate(dueDateStr);
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const matchesDueTodayOrEarlier = dueDate !== null && dueDate <= endOfToday;

  return matchesHighestPriority || matchesDueTodayOrEarlier;
}

/**
 * Returns true if an issue has in-progress status category, name, or belongs to an intermediate column.
 */
export function isIssueInProgress(issue: JiraIssue, columns?: BoardColumn[]): boolean {
  if (!issue) return false;
  const category = (issue.status?.category || '').trim().toLowerCase();
  if (
    category === 'inprogress' ||
    category === 'in_progress' ||
    category === 'inreview' ||
    category === 'in_review' ||
    category === 'indeterminate'
  ) {
    return true;
  }
  const name = (issue.status?.name || '').trim().toLowerCase();
  if (
    name === 'in progress' ||
    name === 'in-progress' ||
    name === 'inprogress' ||
    name === 'in review' ||
    name === 'in-review' ||
    name === 'under review' ||
    name === 'code review'
  ) {
    return true;
  }
  if (columns && columns.length > 0) {
    const col = getColumnForIssue(issue, columns);
    if (col && isIntermediateColumn(col)) return true;
    if (issue.status?.id) {
      const match = columns.find(
        (c) => isIntermediateColumn(c) && c.status_ids?.includes(String(issue.status.id))
      );
      if (match) return true;
    }
  }
  return false;
}

/**
 * Returns true if an issue type is Epic.
 */
export function isEpicIssue(issue: JiraIssue): boolean {
  if (!issue) return false;
  const type = (issue.issue_type || issue.issueType || '').trim().toLowerCase();
  return type === 'epic';
}

export interface ReadySections {
  overdue: JiraIssue[];
  expedited: JiraIssue[];
  inProgress: JiraIssue[];
  other: JiraIssue[];
}

/**
 * Splits an array of issues into Overdue, Expedited, In Progress, and Other groups.
 * Precedence:
 * 1. Overdue (due date strictly before today - takes highest priority)
 * 2. Expedited (highest priority or due today)
 * 3. In Progress (status is inprogress, not overdue/expedited)
 * 4. Other (standard Ready / To Do issues, including daily routine tasks)
 */
export function splitReadyIssues(
  issues: JiraIssue[],
  now: Date = new Date(),
  columns?: BoardColumn[]
): ReadySections {
  const overdue: JiraIssue[] = [];
  const expedited: JiraIssue[] = [];
  const inProgress: JiraIssue[] = [];
  const other: JiraIssue[] = [];

  for (const issue of issues) {
    if (isIssueOverdue(issue, now)) {
      overdue.push(issue);
    } else if (isIssueExpedited(issue, now)) {
      expedited.push(issue);
    } else if (isIssueInProgress(issue, columns)) {
      inProgress.push(issue);
    } else {
      other.push(issue);
    }
  }

  return { overdue, expedited, inProgress, other };
}

/**
 * Returns true if an issue is assigned to the specified user ('me') or not assigned to anyone.
 */
export function isAssignedToMeOrUnassigned(
  issue: JiraIssue,
  currentUser: string = 'Jacek'
): boolean {
  if (!issue.assignee) return true;
  const name = issue.assignee.displayName || issue.assignee.display_name || '';
  if (!name.trim()) return true;
  return name.toLowerCase().includes(currentUser.toLowerCase());
}

/**
 * Returns true if an issue is Active.
 * An issue is active if it has no Start date OR its Start date is not in the future (Start date <= Now date).
 */
export function isIssueActive(issue: JiraIssue, now: Date = new Date()): boolean {
  const startDateStr = issue.start_date ?? issue.startDate;
  if (!startDateStr) return true;
  const startDate = parseDate(startDateStr);
  if (!startDate) return true;

  const startOfStartDate = new Date(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate(),
    0,
    0,
    0,
    0
  );
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  );
  return startOfStartDate <= startOfToday;
}

export interface FilterIssuesOptions {
  activeFilters?: string[];
  activeFilter?: string;
  searchQuery?: string;
  now?: Date;
  currentUser?: string;
  /** Account types keyed by lower-cased display name (missing = parent). */
  accountTypes?: AccountTypes;
  /** When true, parents also see tasks assigned to child accounts. */
  showChildren?: boolean;
}

export type AccountType = 'parent' | 'child';
export type AccountTypes = Record<string, AccountType>;

/**
 * Returns the account type for a person (defaults to 'parent').
 */
export function getAccountType(
  accountTypes: AccountTypes | undefined,
  displayName: string
): AccountType {
  return accountTypes?.[displayName.trim().toLowerCase()] === 'child' ? 'child' : 'parent';
}

function getAssigneeName(issue: JiraIssue): string {
  return (issue.assignee?.displayName || issue.assignee?.display_name || '').trim();
}

/**
 * Returns true if the issue is assigned to someone with the 'child' account type.
 */
export function isAssignedToChild(issue: JiraIssue, accountTypes?: AccountTypes): boolean {
  const name = getAssigneeName(issue);
  return name !== '' && getAccountType(accountTypes, name) === 'child';
}

/**
 * Filters an array of issues by search query and quick filters (e.g. 'my', 'active').
 */
export function filterIssues(
  issues: JiraIssue[],
  options: FilterIssuesOptions = {}
): JiraIssue[] {
  const { searchQuery = '', now = new Date(), currentUser = 'Jacek' } = options;

  let filters: Set<string>;
  if (options.activeFilter === 'all') {
    filters = new Set();
  } else if (options.activeFilters !== undefined) {
    filters = new Set(options.activeFilters);
  } else if (options.activeFilter) {
    filters = new Set(
      options.activeFilter
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
  } else {
    filters = new Set(['my', 'active', 'hide_epics']);
  }

  return issues.filter((issue) => {
    // 1. Text Search Filter (matches Issue Key, Summary, or Description)
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchesKey = (issue.key || '').toLowerCase().includes(q);
      const matchesSummary = (issue.summary || '').toLowerCase().includes(q);
      const matchesDescription = (issue.description || '').toLowerCase().includes(q);
      if (!matchesKey && !matchesSummary && !matchesDescription) return false;
    }

    // 2. Assigned to Me / Unassigned Filter
    if (filters.has('my')) {
      const isChildUser = getAccountType(options.accountTypes, currentUser) === 'child';
      if (isChildUser) {
        // Children never see unassigned tasks.
        const name = getAssigneeName(issue);
        if (!name || !name.toLowerCase().includes(currentUser.toLowerCase())) {
          return false;
        }
      } else if (
        !isAssignedToMeOrUnassigned(issue, currentUser) &&
        !(options.showChildren && isAssignedToChild(issue, options.accountTypes))
      ) {
        return false;
      }
    }

    // 3. Active Filter (Start date not in future: empty or <= now)
    if (filters.has('active')) {
      if (!isIssueActive(issue, now)) {
        return false;
      }
    }

    // 4. Hide Epics Filter (excludes issues where issue_type === 'epic')
    if (filters.has('hide_epics')) {
      if (isEpicIssue(issue)) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Constructs the canonical Jira issue URL to open in Jira.
 * Guarantees a browser-friendly URL in the format https://<domain>/browse/<KEY>
 * (e.g. https://marchwicki.atlassian.net/browse/HOME-15103).
 * Sanitizes against Atlassian API Gateway base URLs (api.atlassian.com) or duplicate /browse paths.
 */
export function getJiraIssueUrl(issue: JiraIssue, jiraBaseUrl?: string): string {
  const isBrowseUrl = (url?: string | null): boolean => {
    if (!url || !url.trim()) return false;
    const trimmed = url.trim();
    if (trimmed.includes('api.atlassian.com')) return false;
    if (trimmed.includes('/rest/api/')) return false;
    return trimmed.startsWith('http://') || trimmed.startsWith('https://');
  };

  const cleanBase = (jiraBaseUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/browse\/?$/, '');

  // If a valid custom Jira base URL is configured, prioritize canonical /browse/<KEY>
  if (
    cleanBase &&
    !cleanBase.includes('api.atlassian.com') &&
    cleanBase !== 'https://jira.example.com'
  ) {
    return `${cleanBase}/browse/${issue.key}`;
  }

  // Fallback to issue.url if it is an existing valid browse link
  if (isBrowseUrl(issue.url)) {
    return issue.url!.trim();
  }

  const fallback = cleanBase || 'https://jira.example.com';
  return `${fallback}/browse/${issue.key}`;
}

/**
 * Sorts issues ascending by rank (LexoRank).
 * Issues with defined rank are sorted lexicographically by rank first.
 * Issues without rank are placed after ranked issues, sorted descending by updated_at,
 * or ascending by key.
 */
export function sortIssuesByRank(issues: JiraIssue[]): JiraIssue[] {
  return [...issues].sort((a, b) => {
    if (a.rank && b.rank) {
      if (a.rank < b.rank) return -1;
      if (a.rank > b.rank) return 1;
      return a.key.localeCompare(b.key);
    }
    if (a.rank && !b.rank) return -1;
    if (!a.rank && b.rank) return 1;

    // Both unranked: sort by updated_at descending, then key ascending
    const aDate = a.updated_at || a.updatedAt || '';
    const bDate = b.updated_at || b.updatedAt || '';
    if (aDate && bDate && aDate !== bDate) {
      return bDate.localeCompare(aDate);
    }
    return a.key.localeCompare(b.key);
  });
}

function rankBefore(b: string): string {
  const pipeIdx = b.indexOf('|');
  let i = b.length - 1;
  while (i > pipeIdx && (b[i] === ':' || b[i] === '0')) {
    i--;
  }
  if (i <= pipeIdx) {
    const colIdx = b.lastIndexOf(':');
    if (colIdx !== -1) {
      return b.slice(0, colIdx) + '0:' + b.slice(colIdx + 1);
    }
    return b + '0';
  }

  const c = b[i];
  let decChar: string;
  if (c >= '1' && c <= '9') {
    decChar = String.fromCharCode(c.charCodeAt(0) - 1);
  } else if (c === 'a') {
    decChar = '9';
  } else {
    decChar = String.fromCharCode(c.charCodeAt(0) - 1);
  }

  const prefix = b.slice(0, i) + decChar;
  const colIdx = b.indexOf(':', i);
  if (colIdx !== -1) {
    const trailingZerosCount = colIdx - (i + 1);
    return prefix + 'z'.repeat(trailingZerosCount) + b.slice(colIdx);
  } else {
    const trailingZerosCount = b.length - (i + 1);
    return prefix + 'z'.repeat(trailingZerosCount);
  }
}

function rankAfter(a: string): string {
  if (a.endsWith(':')) {
    return a.slice(0, -1) + 'i:';
  }
  return a + 'i';
}

function betweenRanks(a: string, b: string): string {
  if (a >= b) {
    return rankAfter(a);
  }
  let k = 0;
  while (k < a.length && k < b.length && a[k] === b[k]) k++;

  if (k === a.length) {
    let j = k;
    while (j < b.length && (b[j] === '0' || b[j] === ':')) j++;
    if (j < b.length) {
      const codeB = b.charCodeAt(j);
      const midCode = Math.floor((48 + codeB) / 2);
      let midChar = String.fromCharCode(midCode);
      if (!/[0-9a-z]/.test(midChar)) midChar = '8';
      return b.slice(0, j) + midChar;
    }
    return a.endsWith(':') ? a.slice(0, -1) + '0i:' : a + '0i';
  }

  const cA = a.charCodeAt(k);
  const cB = b.charCodeAt(k);

  if (cB - cA > 1) {
    let midChar = '';
    for (let c = cA + 1; c < cB; c++) {
      const ch = String.fromCharCode(c);
      if (/[0-9a-z]/.test(ch)) {
        midChar = ch;
        break;
      }
    }
    if (midChar) {
      return a.slice(0, k) + midChar;
    }
  }

  if (a.endsWith(':')) {
    return a.slice(0, -1) + 'i:';
  }
  return a + 'i';
}

/**
 * Calculates a lexicographically intermediate rank between prevRank and nextRank.
 * If prevRank is missing, generates a rank strictly smaller than nextRank.
 * If nextRank is missing, generates a rank strictly greater than prevRank.
 * If both are missing, defaults to '0|i00001:'.
 */
export function calculateRankBetween(
  prevRank?: string | null,
  nextRank?: string | null
): string {
  if (!prevRank && !nextRank) {
    return '0|i00001:';
  }
  if (!prevRank && nextRank) {
    return rankBefore(nextRank);
  }
  if (prevRank && !nextRank) {
    return rankAfter(prevRank);
  }

  const res = betweenRanks(prevRank!, nextRank!);
  if (!(prevRank! < res && res < nextRank!)) {
    const fb = prevRank!.endsWith(':')
      ? prevRank!.slice(0, -1) + '8:'
      : prevRank! + '8';
    if (prevRank! < fb && fb < nextRank!) return fb;
    return prevRank! + 'i';
  }
  return res;
}

export interface TransitionOptions {
  targetStatusId?: string;
  transitionId?: string;
  allowCategoryFallback?: boolean;
}

export interface KanbanDragEndParams {
  issues: JiraIssue[];
  columns: BoardColumn[];
  displayedColumns: BoardColumn[];
  activeColumns: BoardColumn[];
  boardIssues: JiraIssue[];
  backlogIssues: JiraIssue[];
  transitionIssueOptimistic: (
    issueKey: string,
    category: JiraStatusCategory,
    targetStatus?: string,
    options?: TransitionOptions
  ) => Promise<void> | void;
  rankIssueOptimistic: (
    issueKey: string,
    rankBeforeKey?: string,
    rankAfterKey?: string,
    targetRank?: string
  ) => Promise<void> | void;
  moveToBacklog: (issueKey: string) => Promise<void> | void;
}

export function handleKanbanDragEnd(
  event: DragEndEvent,
  params: KanbanDragEndParams
): void {
  const { active, over } = event;
  if (!over) return;

  const activeKey = String(active.id);
  const activeItem = params.issues.find((i) => i.key === activeKey);
  if (!activeItem) return;

  const overKey = String(over.id);
  const overData = over.data?.current;

  // 1. Dropped onto Backlog slide-out / panel
  if (
    overKey === 'panel-backlog-list' ||
    overData?.targetType === 'backlog' ||
    params.backlogIssues.some((i) => i.key === overKey)
  ) {
    params.moveToBacklog(activeKey);
    const overItem = params.backlogIssues.find((i) => i.key === overKey);
    if (overItem) {
      const targetIndex = params.backlogIssues.findIndex((i) => i.key === overKey);
      const prevItem = targetIndex > 0 ? params.backlogIssues[targetIndex - 1] : null;
      const nextItem = params.backlogIssues[targetIndex];
      const targetRank = calculateRankBetween(prevItem?.rank, nextItem?.rank);
      params.rankIssueOptimistic(activeKey, nextItem?.key, prevItem?.key, targetRank);
    }
    return;
  }

  // 2. Dropped onto In Progress drop target
  if (
    overKey === 'ready-drop-target-inprogress' ||
    overData?.type === 'InProgressDropTarget' ||
    overData?.targetType === 'inprogress'
  ) {
    const inProgressCol = params.columns.find((c) => isInProgressColumn(c));
    const category = inProgressCol?.category ?? 'inprogress';
    const statusName = inProgressCol?.name ?? 'In Progress';
    if (activeItem.status?.category !== category) {
      params.transitionIssueOptimistic(activeKey, category, statusName);
    }
    return;
  }

  // 3. Dropped onto a column or an issue within a column
  const currentColumn = getColumnForIssue(activeItem, params.activeColumns);
  const targetCol = getColumnFromOver(over, params.displayedColumns, params.issues);
  if (!targetCol) return;

  const isChangingColumn =
    currentColumn?.id !== targetCol.id || isBacklogIssue(activeItem, params.columns);
  if (isChangingColumn) {
    params.transitionIssueOptimistic(activeKey, targetCol.category, targetCol.name);
  }

  const colIssues = filterIssuesForColumn(params.boardIssues, targetCol, params.activeColumns);
  const overItem = params.issues.find((i) => i.key === overKey);

  if (overItem && overKey !== activeKey) {
    // Dropped over an issue card in targetCol
    if (!isChangingColumn) {
      // Intra-column reorder
      const oldIndex = colIssues.findIndex((i) => i.key === activeKey);
      const newIndex = colIssues.findIndex((i) => i.key === overKey);
      if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
        const reordered = arrayMove(colIssues, oldIndex, newIndex);
        const prevItem = newIndex > 0 ? reordered[newIndex - 1] : null;
        const nextItem = newIndex < reordered.length - 1 ? reordered[newIndex + 1] : null;
        const targetRank = calculateRankBetween(prevItem?.rank, nextItem?.rank);
        params.rankIssueOptimistic(activeKey, nextItem?.key, prevItem?.key, targetRank);
      }
    } else {
      // Inter-column drop over a specific card
      const targetIndex = colIssues.findIndex((i) => i.key === overKey);
      if (targetIndex !== -1) {
        const prevItem = targetIndex > 0 ? colIssues[targetIndex - 1] : null;
        const nextItem = colIssues[targetIndex];
        const targetRank = calculateRankBetween(prevItem?.rank, nextItem?.rank);
        params.rankIssueOptimistic(activeKey, nextItem?.key, prevItem?.key, targetRank);
      }
    }
  } else if (!overItem && isChangingColumn) {
    // Dropped onto column container itself (e.g. empty column or bottom of column)
    const lastItem = colIssues[colIssues.length - 1];
    if (lastItem && lastItem.key !== activeKey) {
      const targetRank = calculateRankBetween(lastItem.rank, null);
      params.rankIssueOptimistic(activeKey, undefined, lastItem.key, targetRank);
    }
  }
}

export interface BacklogDragEndParams {
  issues: JiraIssue[];
  boardIssues: JiraIssue[];
  backlogIssues: JiraIssue[];
  moveToBoard: (issueKey: string) => Promise<void> | void;
  moveToBacklog: (issueKey: string) => Promise<void> | void;
  rankIssueOptimistic: (
    issueKey: string,
    rankBeforeKey?: string,
    rankAfterKey?: string,
    targetRank?: string
  ) => Promise<void> | void;
}

export function handleBacklogDragEnd(
  event: DragEndEvent,
  params: BacklogDragEndParams
): void {
  const { active, over } = event;
  if (!over) return;

  const activeKey = String(active.id);
  const activeItem = params.issues.find((i) => i.key === activeKey);
  if (!activeItem) return;

  const overKey = String(over.id);
  const overItem = params.issues.find((i) => i.key === overKey);

  // Resolve target section
  let targetType: 'board' | 'backlog' | null = null;
  const overData = over.data?.current;
  if (overData?.targetType) {
    targetType = overData.targetType as 'board' | 'backlog';
  } else if (overKey === 'backlog-view-sprint-list') {
    targetType = 'board';
  } else if (overKey === 'backlog-view-backlog-list') {
    targetType = 'backlog';
  } else if (overItem) {
    if (params.boardIssues.some((i) => i.key === overKey)) {
      targetType = 'board';
    } else if (params.backlogIssues.some((i) => i.key === overKey)) {
      targetType = 'backlog';
    }
  }

  if (!targetType) return;

  const isCurrentlyBacklog = params.backlogIssues.some((i) => i.key === activeKey);

  // Moving across sections
  if (targetType === 'board' && isCurrentlyBacklog) {
    params.moveToBoard(activeKey);
    if (overItem && params.boardIssues.some((i) => i.key === overKey)) {
      const targetIndex = params.boardIssues.findIndex((i) => i.key === overKey);
      const prevItem = targetIndex > 0 ? params.boardIssues[targetIndex - 1] : null;
      const nextItem = params.boardIssues[targetIndex];
      const targetRank = calculateRankBetween(prevItem?.rank, nextItem?.rank);
      params.rankIssueOptimistic(activeKey, nextItem?.key, prevItem?.key, targetRank);
    } else {
      const remainingBoard = params.boardIssues.filter((i) => i.key !== activeKey);
      if (remainingBoard.length > 0) {
        const firstItem = remainingBoard[0];
        const targetRank = calculateRankBetween(null, firstItem.rank);
        params.rankIssueOptimistic(activeKey, firstItem.key, undefined, targetRank);
      } else {
        params.rankIssueOptimistic(activeKey, undefined, undefined, '0|i00001:');
      }
    }
  } else if (targetType === 'backlog' && !isCurrentlyBacklog) {
    params.moveToBacklog(activeKey);
    if (overItem && params.backlogIssues.some((i) => i.key === overKey)) {
      const targetIndex = params.backlogIssues.findIndex((i) => i.key === overKey);
      const prevItem = targetIndex > 0 ? params.backlogIssues[targetIndex - 1] : null;
      const nextItem = params.backlogIssues[targetIndex];
      const targetRank = calculateRankBetween(prevItem?.rank, nextItem?.rank);
      params.rankIssueOptimistic(activeKey, nextItem?.key, prevItem?.key, targetRank);
    } else {
      const remainingBacklog = params.backlogIssues.filter((i) => i.key !== activeKey);
      if (remainingBacklog.length > 0) {
        const firstItem = remainingBacklog[0];
        const targetRank = calculateRankBetween(null, firstItem.rank);
        params.rankIssueOptimistic(activeKey, firstItem.key, undefined, targetRank);
      } else {
        params.rankIssueOptimistic(activeKey, undefined, undefined, '0|i00001:');
      }
    }
  } else {
    // Intra-list reordering (same section)
    const currentList = isCurrentlyBacklog ? params.backlogIssues : params.boardIssues;
    if (overItem && overKey !== activeKey) {
      const oldIndex = currentList.findIndex((i) => i.key === activeKey);
      const newIndex = currentList.findIndex((i) => i.key === overKey);
      if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
        const reordered = arrayMove(currentList, oldIndex, newIndex);
        const prevItem = newIndex > 0 ? reordered[newIndex - 1] : null;
        const nextItem = newIndex < reordered.length - 1 ? reordered[newIndex + 1] : null;
        const targetRank = calculateRankBetween(prevItem?.rank, nextItem?.rank);
        params.rankIssueOptimistic(activeKey, nextItem?.key, prevItem?.key, targetRank);
      }
    } else if (!overItem) {
      // Dropped onto section container/header -> move to top of the current section
      const remaining = currentList.filter((i) => i.key !== activeKey);
      if (remaining.length > 0) {
        const firstItem = remaining[0];
        const targetRank = calculateRankBetween(null, firstItem.rank);
        params.rankIssueOptimistic(activeKey, firstItem.key, undefined, targetRank);
      }
    }
  }
}

export interface AssigneePerson {
  displayName: string;
  accountId?: string;
  avatarUrl?: string;
}

/**
 * Returns true if an issue is assigned to the specified person or unassigned.
 */
export function isAssignedToPersonOrUnassigned(
  issue: JiraIssue,
  personName: string,
  personAccountId?: string
): boolean {
  if (!issue.assignee) return true;
  const name = issue.assignee.displayName || issue.assignee.display_name || '';
  if (!name.trim()) return true;

  if (personAccountId && (issue.assignee.accountId || issue.assignee.account_id)) {
    const accId = issue.assignee.accountId || issue.assignee.account_id;
    if (accId === personAccountId) return true;
  }

  const pName = personName.trim().toLowerCase();
  const aName = name.trim().toLowerCase();
  return aName.includes(pName) || pName.includes(aName);
}

/**
 * Extracts unique assignees from availableUsers, active issues, and (fallback) currentUser.
 * Deduplicates by accountId first (so renamed users never appear twice), preferring canonical
 * names/avatars from availableUsers. When availableUsers is populated, stale/removed users
 * from localStorage currentUser or Done issues are not fabricated.
 * currentUser is placed first, followed by remaining team members sorted alphabetically.
 */
export function getAssigneesFromBoard(
  issues: JiraIssue[],
  availableUsers: JiraUser[] = [],
  currentUser: string = 'Jacek Marchwicki',
  currentUserAccountId?: string | null
): AssigneePerson[] {
  const people: AssigneePerson[] = [];
  const byAccountId = new Map<string, AssigneePerson>();
  const byName = new Map<string, AssigneePerson>();

  const addPerson = (
    name: string,
    accountId?: string,
    avatarUrl?: string,
    preferCanonical: boolean = false
  ) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const normAccId = accountId?.trim() || undefined;
    const nameKey = trimmed.toLowerCase();

    const existingById = normAccId ? byAccountId.get(normAccId) : undefined;
    const existingByName = byName.get(nameKey);
    const existing = existingById ?? existingByName;

    if (!existing) {
      const person: AssigneePerson = {
        displayName: trimmed,
        accountId: normAccId,
        avatarUrl: avatarUrl || undefined,
      };
      people.push(person);
      if (normAccId) byAccountId.set(normAccId, person);
      byName.set(nameKey, person);
      return;
    }

    if (preferCanonical) {
      const oldNameKey = existing.displayName.toLowerCase();
      if (oldNameKey !== nameKey) {
        if (byName.get(oldNameKey) === existing) {
          byName.delete(oldNameKey);
        }
        existing.displayName = trimmed;
        byName.set(nameKey, existing);
      }
      if (avatarUrl) existing.avatarUrl = avatarUrl;
    } else {
      if (!existing.avatarUrl && avatarUrl) existing.avatarUrl = avatarUrl;
    }

    if (!existing.accountId && normAccId) {
      existing.accountId = normAccId;
      byAccountId.set(normAccId, existing);
    }
  };

  const hasAuthoritativeUsers = availableUsers.length > 0;

  // 1. Authoritative available users from backend (canonical displayName + avatarUrl)
  for (const u of availableUsers) {
    const name = u.displayName || u.display_name;
    if (name) {
      addPerson(name, u.accountId || u.account_id, u.avatarUrl || u.avatar_url, true);
    }
  }

  // 2. Assignees in issues (when availableUsers is populated, skip Done issues so removed users
  //    with only historical completed tasks are not resurrected)
  for (const issue of issues) {
    if (!issue.assignee) continue;
    if (hasAuthoritativeUsers) {
      const isDone =
        issue.status?.category === 'done' ||
        (issue.status?.name || '').trim().toLowerCase() === 'done';
      if (isDone) continue;
    }
    const name = issue.assignee.displayName || issue.assignee.display_name;
    if (name) {
      addPerson(
        name,
        issue.assignee.accountId || issue.assignee.account_id,
        issue.assignee.avatarUrl || issue.assignee.avatar_url,
        false
      );
    }
  }

  // 3. Fallback: include currentUser only when availableUsers has not loaded yet
  const normCurrentAccId = currentUserAccountId?.trim() || undefined;
  if (!hasAuthoritativeUsers && currentUser && currentUser.trim()) {
    addPerson(currentUser.trim(), normCurrentAccId);
  }

  const curKey = (currentUser || '').trim().toLowerCase();
  const currentPerson =
    (normCurrentAccId ? people.find((p) => p.accountId === normCurrentAccId) : undefined) ??
    people.find((p) => p.displayName.toLowerCase() === curKey);

  const otherPeople = people.filter((p) => p !== currentPerson);
  otherPeople.sort((a, b) => a.displayName.localeCompare(b.displayName));

  if (currentPerson) {
    return [currentPerson, ...otherPeople];
  }
  return otherPeople;
}

export interface ReadyAndDoneSections extends ReadySections {
  done: JiraIssue[];
}

/**
 * Splits issues into Overdue, Expedited, In Progress, Other, and Done sections.
 * Done issues updated within doneMaxDays (default: 1 day / 24 hours) are retained in the done section.
 */
export function splitReadyAndDoneIssues(
  issues: JiraIssue[],
  now: Date = new Date(),
  columns?: BoardColumn[],
  doneMaxDays: number = 1
): ReadyAndDoneSections {
  const overdue: JiraIssue[] = [];
  const expedited: JiraIssue[] = [];
  const inProgress: JiraIssue[] = [];
  const other: JiraIssue[] = [];
  const done: JiraIssue[] = [];

  for (const issue of issues) {
    const isDone =
      issue.status?.category === 'done' ||
      (issue.status?.name || '').trim().toLowerCase() === 'done';

    if (isDone) {
      if (isDoneIssueWithinDays(issue, doneMaxDays, now)) {
        done.push(issue);
      }
      continue;
    }

    if (isIssueOverdue(issue, now)) {
      overdue.push(issue);
    } else if (isIssueExpedited(issue, now)) {
      expedited.push(issue);
    } else if (isIssueInProgress(issue, columns)) {
      inProgress.push(issue);
    } else {
      other.push(issue);
    }
  }

  return { overdue, expedited, inProgress, other, done };
}

/**
 * Duration (2 minutes) that continuous all-tasks-done celebration animations
 * remain active before automatically stopping to keep always-on screens calm.
 */
export const ALL_DONE_ANIMATION_DURATION_MS = 2 * 60 * 1000;

/**
 * Returns true when a person has zero active tasks (Overdue, Expedited, In Progress, or To Do)
 * and at least one task completed within the last 24 hours.
 */
export function isPersonAllDoneForDay(sections: ReadyAndDoneSections): boolean {
  return (
    sections.overdue.length === 0 &&
    sections.expedited.length === 0 &&
    sections.inProgress.length === 0 &&
    sections.other.length === 0 &&
    sections.done.length > 0
  );
}

/**
 * Extracts the latest valid completion timestamp (epoch ms) from a list of done issues.
 * Returns null if no issue contains a valid `updated_at` / `updatedAt` timestamp.
 */
export function getLatestCompletedAtMs(doneIssues: JiraIssue[]): number | null {
  let latestMs: number | null = null;
  for (const issue of doneIssues) {
    const raw = issue.updated_at ?? issue.updatedAt;
    if (!raw) continue;
    const parsed = Date.parse(raw);
    if (!Number.isFinite(parsed)) continue;
    if (latestMs === null || parsed > latestMs) {
      latestMs = parsed;
    }
  }
  return latestMs;
}

/**
 * Computes how many milliseconds of continuous celebration animation remain
 * given the latest task completion timestamp and the current clock time.
 *
 * - Missing/invalid completion timestamps default to the full `durationMs` window.
 * - Future timestamps (minor server/client clock skew) clamp to `durationMs`.
 * - Once `durationMs` has elapsed, returns `0`.
 */
export function getRemainingCelebrationAnimationMs(
  completedAtMs: number | null | undefined,
  nowMs: number,
  durationMs: number = ALL_DONE_ANIMATION_DURATION_MS
): number {
  const safeDuration = Math.max(0, durationMs);
  if (completedAtMs == null || !Number.isFinite(completedAtMs)) {
    return safeDuration;
  }
  const elapsedMs = Math.max(0, nowMs - completedAtMs);
  return Math.max(0, safeDuration - elapsedMs);
}

/**
 * Returns true if marking `issue` as Done will complete the final remaining active
 * board task for its assignee under the current filters.
 */
export function isLastActiveTaskForPerson(
  issue: JiraIssue,
  allIssues: JiraIssue[],
  columns: BoardColumn[],
  options: FilterIssuesOptions = {}
): boolean {
  const isAlreadyDone =
    issue.status?.category === 'done' ||
    (issue.status?.name || '').trim().toLowerCase() === 'done';
  if (isAlreadyDone) return false;

  const assigneeName = getAssigneeName(issue);
  if (!assigneeName) return false;

  const now = options.now ?? new Date();
  const { boardIssues } = splitIssuesByBacklog(allIssues, columns, 1, now);
  const person: AssigneePerson = {
    displayName: assigneeName,
    accountId: issue.assignee?.accountId || issue.assignee?.account_id,
    avatarUrl: issue.assignee?.avatarUrl || issue.assignee?.avatar_url,
  };

  const personIssues = filterIssuesForPeopleColumn(boardIssues, person, {
    ...options,
    now,
  });
  const sections = splitReadyAndDoneIssues(personIssues, now, columns, 1);
  const remainingActive = [
    ...sections.overdue,
    ...sections.expedited,
    ...sections.inProgress,
    ...sections.other,
  ];

  return remainingActive.length === 1 && remainingActive[0].key === issue.key;
}

/**
 * Filters issues for a specific person's column on the People board.
 * Includes issues assigned to that person OR unassigned issues.
 * Preserves all statuses, retaining Done issues updated within 24 hours (1 day).
 */
export function filterIssuesForPeopleColumn(
  issues: JiraIssue[],
  person: AssigneePerson,
  options: FilterIssuesOptions = {}
): JiraIssue[] {
  const { searchQuery = '', now = new Date() } = options;

  let filters: Set<string>;
  if (options.activeFilter === 'all') {
    filters = new Set();
  } else if (options.activeFilters !== undefined) {
    filters = new Set(options.activeFilters);
  } else if (options.activeFilter) {
    filters = new Set(
      options.activeFilter
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
  } else {
    filters = new Set(['active', 'hide_epics']);
  }

  return issues.filter((issue) => {
    // 1. Text Search Filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchesKey = (issue.key || '').toLowerCase().includes(q);
      const matchesSummary = (issue.summary || '').toLowerCase().includes(q);
      const matchesDescription = (issue.description || '').toLowerCase().includes(q);
      if (!matchesKey && !matchesSummary && !matchesDescription) return false;
    }

    // 2. Assignee match for this Person (assigned to person OR unassigned)
    const isChildPerson = getAccountType(options.accountTypes, person.displayName) === 'child';
    if (isChildPerson) {
      // Children's columns never list unassigned tasks.
      if (
        !getAssigneeName(issue) ||
        !isAssignedToPersonOrUnassigned(issue, person.displayName, person.accountId)
      ) {
        return false;
      }
    } else if (
      !isAssignedToPersonOrUnassigned(issue, person.displayName, person.accountId) &&
      !(options.showChildren && isAssignedToChild(issue, options.accountTypes))
    ) {
      return false;
    }

    // 3. Active Filter (Start date not in future: empty or <= now)
    if (filters.has('active')) {
      if (!isIssueActive(issue, now)) {
        return false;
      }
    }

    // 4. Hide Epics Filter
    if (filters.has('hide_epics')) {
      if (isEpicIssue(issue)) {
        return false;
      }
    }

    // 5. Done issues: must be within 24 hours (1 day)
    const isDone =
      issue.status?.category === 'done' ||
      (issue.status?.name || '').trim().toLowerCase() === 'done';
    if (isDone && !isDoneIssueWithinDays(issue, 1, now)) {
      return false;
    }

    return true;
  });
}

export interface PeopleDragEndParams {
  issues: JiraIssue[];
  backlogIssues: JiraIssue[];
  people: AssigneePerson[];
  updateIssueOptimistic: (
    issueKey: string,
    updates: { assignee_name?: string; assignee_account_id?: string | null }
  ) => Promise<void> | void;
  rankIssueOptimistic: (
    issueKey: string,
    rankBeforeKey?: string,
    rankAfterKey?: string,
    targetRank?: string
  ) => Promise<void> | void;
  moveToBacklog: (issueKey: string) => Promise<void> | void;
  moveToBoard: (issueKey: string) => Promise<void> | void;
}

export function handlePeopleDragEnd(
  event: DragEndEvent,
  params: PeopleDragEndParams
): void {
  const { active, over } = event;
  if (!over) return;

  const activeKey = active.data?.current?.issue?.key || extractIssueKey(active.id);
  const activeItem = params.issues.find((i) => i.key === activeKey);
  if (!activeItem) return;

  const overKey = extractIssueKey(over.id);
  const overData = over.data?.current;
  const activeData = active.data?.current;
  const sourceColumnId = activeData?.sourceColumnId as string | undefined;

  // 1. Dropped onto Backlog slide-out / panel
  if (
    over.id === 'panel-backlog-list' ||
    overData?.targetType === 'backlog' ||
    params.backlogIssues.some((i) => i.key === overKey)
  ) {
    params.moveToBacklog(activeKey);
    const overItem = params.backlogIssues.find((i) => i.key === overKey);
    if (overItem) {
      const targetIndex = params.backlogIssues.findIndex((i) => i.key === overKey);
      const prevItem = targetIndex > 0 ? params.backlogIssues[targetIndex - 1] : null;
      const nextItem = params.backlogIssues[targetIndex];
      const targetRank = calculateRankBetween(prevItem?.rank, nextItem?.rank);
      params.rankIssueOptimistic(activeKey, nextItem?.key, prevItem?.key, targetRank);
    }
    return;
  }

  // 2. Identify target person & column
  let targetPerson: AssigneePerson | undefined;
  let targetColId: string | undefined;

  if (overData?.type === 'PeopleColumn') {
    targetColId = (overData.columnId || overData.accountId || overData.personName) as string | undefined;
    if (typeof overData.personName === 'string') {
      targetPerson = params.people.find(
        (p) =>
          p.displayName === overData.personName ||
          (overData.accountId && p.accountId === overData.accountId)
      );
    } else if (targetColId) {
      targetPerson = params.people.find(
        (p) => (p.accountId && p.accountId === targetColId) || p.displayName === targetColId
      );
    }
  } else if (String(over.id).startsWith('people-column-')) {
    targetColId = String(over.id).replace('people-column-', '');
    targetPerson = params.people.find(
      (p) => (p.accountId && p.accountId === targetColId) || p.displayName === targetColId
    );
  } else if (overData?.sourceColumnId) {
    targetColId = overData.sourceColumnId as string;
    targetPerson = params.people.find(
      (p) => (p.accountId && p.accountId === targetColId) || p.displayName === targetColId
    );
  } else if (String(over.id).includes(':')) {
    targetColId = String(over.id).split(':')[0];
    targetPerson = params.people.find(
      (p) => (p.accountId && p.accountId === targetColId) || p.displayName === targetColId
    );
  } else if (overData?.type === 'Issue' && overData.issue) {
    const overIssue = overData.issue as JiraIssue;
    if (overData.columnPersonName) {
      targetPerson = params.people.find(
        (p) => p.displayName === overData.columnPersonName
      );
    } else if (overIssue.assignee) {
      targetPerson = params.people.find(
        (p) =>
          p.displayName === overIssue.assignee?.displayName ||
          (p.accountId && p.accountId === overIssue.assignee?.accountId)
      );
    }
  }

  // If issue was in backlog and dropped on people column, move to board first
  if (isBacklogIssue(activeItem)) {
    params.moveToBoard(activeKey);
  }

  // Reassignment logic:
  if (targetPerson) {
    const currentAssigneeName =
      activeItem.assignee?.displayName || activeItem.assignee?.display_name || '';
    const currentAssigneeId =
      activeItem.assignee?.accountId || activeItem.assignee?.account_id;
    const isDifferentAssignee =
      currentAssigneeName.toLowerCase() !== targetPerson.displayName.toLowerCase() ||
      Boolean(targetPerson.accountId && currentAssigneeId !== targetPerson.accountId);

    const isExplicitColumnDrop =
      overData?.type === 'PeopleColumn' || String(over.id).startsWith('people-column-');
    const isDifferentColumn = Boolean(
      sourceColumnId && targetColId && sourceColumnId !== targetColId
    );

    if (isDifferentColumn || isExplicitColumnDrop || (isDifferentAssignee && !sourceColumnId)) {
      params.updateIssueOptimistic(activeKey, {
        assignee_name: targetPerson.displayName,
        assignee_account_id: targetPerson.accountId,
      });
    }
  }

  // Rank reordering within or across people columns
  if (targetPerson) {
    const targetColIssues = sortIssuesByRank(
      params.issues.filter(
        (i) =>
          isAssignedToPersonOrUnassigned(i, targetPerson!.displayName, targetPerson!.accountId) &&
          !isBacklogIssue(i)
      )
    );
    const overItem = params.issues.find((i) => i.key === overKey);

    if (overItem && overKey !== activeKey) {
      const isAlreadyInCol = targetColIssues.some((i) => i.key === activeKey);
      if (isAlreadyInCol) {
        // Intra-column reorder
        const oldIndex = targetColIssues.findIndex((i) => i.key === activeKey);
        const newIndex = targetColIssues.findIndex((i) => i.key === overKey);
        if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
          const reordered = arrayMove(targetColIssues, oldIndex, newIndex);
          const prevItem = newIndex > 0 ? reordered[newIndex - 1] : null;
          const nextItem = newIndex < reordered.length - 1 ? reordered[newIndex + 1] : null;
          const targetRank = calculateRankBetween(prevItem?.rank, nextItem?.rank);
          params.rankIssueOptimistic(activeKey, nextItem?.key, prevItem?.key, targetRank);
        }
      } else {
        // Inter-column drop over a card
        const targetIndex = targetColIssues.findIndex((i) => i.key === overKey);
        if (targetIndex !== -1) {
          const prevItem = targetIndex > 0 ? targetColIssues[targetIndex - 1] : null;
          const nextItem = targetColIssues[targetIndex];
          const targetRank = calculateRankBetween(prevItem?.rank, nextItem?.rank);
          params.rankIssueOptimistic(activeKey, nextItem?.key, prevItem?.key, targetRank);
        }
      }
    } else if (!overItem) {
      // Dropped onto the column container / header -> rank at the TOP of the column
      const remainingIssues = targetColIssues.filter((i) => i.key !== activeKey);
      if (remainingIssues.length > 0) {
        const firstItem = remainingIssues[0];
        const targetRank = calculateRankBetween(null, firstItem.rank);
        params.rankIssueOptimistic(activeKey, firstItem.key, undefined, targetRank);
      } else {
        const targetRank = calculateRankBetween(null, null);
        params.rankIssueOptimistic(activeKey, undefined, undefined, targetRank);
      }
    }
  }
}




