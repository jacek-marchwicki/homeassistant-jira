/**
 * Domain entity types for Jira issues, statuses, and boards.
 */

export type JiraStatusCategory = 'todo' | 'inprogress' | 'inreview' | 'done' | 'blocked';

export type JiraPriority = 'highest' | 'high' | 'medium' | 'low' | 'lowest';

export type JiraIssueType = 'story' | 'bug' | 'task' | 'subtask' | 'epic';

export interface JiraUser {
  accountId?: string;
  account_id?: string;
  displayName?: string;
  display_name?: string;
  avatarUrl?: string;
  avatar_url?: string;
}

export interface JiraStatus {
  id: string;
  name: string;
  category: JiraStatusCategory;
  color?: string;
}

export interface JiraComment {
  id: string;
  author?: JiraUser | null;
  body: string;
  created: string;
  updated?: string | null;
}


export interface JiraTransition {
  id: string;
  name: string;
  toStatus?: JiraStatus;
  to_status?: JiraStatus;
}

export interface JiraLinkedIssue {
  id: string;
  key: string;
  summary: string;
  status?: JiraStatus | null;
  priority?: JiraPriority | null;
  issueType?: JiraIssueType | null;
  issue_type?: JiraIssueType | null;
  url?: string | null;
}

export interface JiraIssueLink {
  id: string;
  relationship: string;
  issue: JiraLinkedIssue;
  direction?: 'inward' | 'outward' | string;
}

export interface JiraIssue {
  id: string;
  key: string;
  summary: string;
  description?: string | null;
  url?: string | null;
  issueType?: JiraIssueType;
  issue_type?: JiraIssueType;
  priority: JiraPriority;
  status: JiraStatus;
  assignee?: JiraUser | null;
  storyPoints?: number;
  story_points?: number;
  dueDate?: string | null;
  due_date?: string | null;
  startDate?: string | null;
  start_date?: string | null;
  recreateAfter?: string | null;
  recreate_after?: string | null;
  createdAt?: string;
  created_at?: string;
  updatedAt?: string;
  updated_at?: string;
  rank?: string | null;
  issueLinks?: JiraIssueLink[];
  issue_links?: JiraIssueLink[];
  // Optimistic tracking state
  _optimisticState?: 'synced' | 'pending' | 'failed';
  _pendingTargetStatusId?: string;
  _lastError?: string;
}

export interface BoardColumn {
  id: string;
  name: string;
  category: JiraStatusCategory;
  status_ids?: string[];
}

export interface KanbanColumnData {
  id: string;
  title: string;
  category: JiraStatusCategory;
  statuses: JiraStatus[];
  issues: JiraIssue[];
  wipLimit?: number;
}

export interface BoardState {
  boardId: string;
  boardName: string;
  sprintName?: string;
  columns: KanbanColumnData[];
  lastSyncedAt: string;
}

export type ConnectionState = 'connected' | 'connecting' | 'disconnected' | 'error';

export interface IssueUpdatePayload {
  summary?: string;
  description?: string | null;
  issue_type?: JiraIssueType;
  priority?: JiraPriority;
  status_id?: string;
  status_category?: JiraStatusCategory;
  status_name?: string;
  transition_id?: string;
  assignee_name?: string | null;
  assignee_account_id?: string | null;
  story_points?: number;
  due_date?: string | null;
  start_date?: string | null;
  recreate_after?: string | null;
  rank?: string;
  target_rank?: string;
}

export interface IssueCreatePayload {
  summary: string;
  description?: string | null;
  issue_type?: JiraIssueType;
  priority?: JiraPriority;
  status_id?: string;
  status_category?: JiraStatusCategory;
  status_name?: string;
  transition_id?: string;
  assignee_name?: string | null;
  assignee_account_id?: string | null;
  story_points?: number;
  due_date?: string | null;
  start_date?: string | null;
  recreate_after?: string | null;
  board_id?: string;
  project_key?: string;
  rank?: string;
  target_rank?: string;
  rank_before_key?: string | null;
  client_mutation_id?: string;
  temp_key?: string;
}

export interface GeminiUsageStats {
  enabled: boolean;
  daily_count: number;
  daily_limit: number;
  model?: string | null;
}

export interface BoardResponse {
  board_id: string;
  board_name: string;
  sprint_name?: string | null;
  jira_url?: string | null;
  columns?: BoardColumn[];
  issues: JiraIssue[];
  gemini_configured?: boolean;
  gemini_stats?: GeminiUsageStats | null;
}

export type StatsPeriod = 'week' | 'month';

export interface AssigneeStats {
  account_id?: string | null;
  display_name: string;
  avatar_url?: string | null;
  total_completed: number;
  recurring_completed: number;
  one_off_completed: number;
}

export interface TaskAssigneeCount {
  account_id?: string | null;
  display_name: string;
  avatar_url?: string | null;
  count: number;
}

export interface TaskCountItem {
  summary: string;
  count: number;
  is_recurring: boolean;
  recreate_after?: string | null;
  assignees: TaskAssigneeCount[];
  last_completed_at?: string | null;
  sample_issue_key?: string | null;
  sample_issue_url?: string | null;
}

export interface TaskStatsResponse {
  period: StatsPeriod;
  start_date: string;
  end_date: string;
  label: string;
  assignee_id?: string | null;
  total_completed: number;
  recurring_completed: number;
  one_off_completed: number;
  by_assignee: AssigneeStats[];
  task_counts: TaskCountItem[];
  available_assignees: JiraUser[];
}



