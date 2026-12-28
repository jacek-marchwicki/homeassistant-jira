import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageSquare,
  RotateCw,
  Save,
  Send,
} from 'lucide-react';
import { AssigneeAvatar } from '../components/AssigneeAvatar.tsx';
import { AssigneeOption, AssigneeSelect } from '../components/AssigneeSelect.tsx';
import { DatePicker } from '../components/DatePicker.tsx';
import { IssueTypeIcon } from '../components/IssueTypeIcon.tsx';
import { IssueTypeSelect } from '../components/IssueTypeSelect.tsx';
import { PriorityIcon } from '../components/PriorityIcon.tsx';
import { PrioritySelect } from '../components/PrioritySelect.tsx';
import { RichTextEditor, renderRichText } from '../components/RichTextEditor.tsx';
import { StatusIcon } from '../components/StatusIcon.tsx';
import { StatusOption, StatusSelect } from '../components/StatusSelect.tsx';
import { useTranslation } from '../i18n/index.ts';
import {
  JiraIssueType,
  JiraPriority,
  JiraStatusCategory,
} from '../types/jira.ts';

export interface McpKnownUser {
  display_name: string;
  account_id: string;
  account_type?: string;
}

export interface McpKnownStatus {
  id: string;
  name: string;
  category: string;
}

export interface McpTaskComment {
  id: string;
  author?: {
    display_name?: string;
    displayName?: string;
    account_id?: string;
    accountId?: string;
    avatar_url?: string;
    avatarUrl?: string;
  } | null;
  body: string;
  created: string;
}

export interface McpTaskPayload {
  key: string;
  summary: string;
  description?: string | null;
  url?: string | null;
  task_url?: string | null;
  dashboard_url?: string | null;
  status?: {
    name?: string;
    category?: string;
  };
  status_name?: string;
  status_category?: string;
  priority?: string;
  issue_type?: string;
  assignee?: string | null;
  assignee_account_id?: string | null;
  start_date?: string | null;
  due_date?: string | null;
  end_date?: string | null;
  recreate_after?: string | null;
  available_users?: McpKnownUser[];
  available_statuses?: McpKnownStatus[];
  comments?: McpTaskComment[];
  recreated_task?: McpTaskPayload | null;
}

export interface ToolCallResult {
  isError?: boolean;
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
}

export interface TaskCardAppProps {
  taskPayload: McpTaskPayload | null;
  onCallTool: (name: string, args: Record<string, unknown>) => Promise<ToolCallResult>;
  onUpdateModelContext?: (summaryText: string) => Promise<void>;
  onOpenLink?: (url: string) => Promise<void>;
  initialError?: string | null;
}

function normalizeCategory(raw?: string): JiraStatusCategory {
  const clean = (raw || 'todo').toLowerCase().replace(/[^a-z]/g, '');
  if (clean === 'inprogress') return 'inprogress';
  if (clean === 'inreview') return 'inreview';
  if (clean === 'done') return 'done';
  if (clean === 'blocked') return 'blocked';
  return 'todo';
}

function normalizePriority(raw?: string): JiraPriority {
  const clean = (raw || 'medium').toLowerCase();
  if (
    clean === 'highest' ||
    clean === 'high' ||
    clean === 'medium' ||
    clean === 'low' ||
    clean === 'lowest'
  ) {
    return clean;
  }
  return 'medium';
}

function normalizeIssueType(raw?: string): JiraIssueType {
  const clean = (raw || 'task').toLowerCase();
  if (
    clean === 'story' ||
    clean === 'bug' ||
    clean === 'task' ||
    clean === 'subtask' ||
    clean === 'epic'
  ) {
    return clean;
  }
  return 'task';
}

function extractErrorMessage(result: ToolCallResult, fallback: string): string {
  const textPart = result.content?.find((c) => c.type === 'text' && c.text)?.text;
  if (!textPart) return fallback;
  return textPart.replace(/^Error:\s*/i, '').trim() || fallback;
}

function parseStructuredTask(result: ToolCallResult): McpTaskPayload | null {
  if (result.structuredContent && typeof result.structuredContent.key === 'string') {
    return result.structuredContent as unknown as McpTaskPayload;
  }
  const textPart = result.content?.find((c) => c.type === 'text' && c.text)?.text;
  if (textPart) {
    try {
      const parsed = JSON.parse(textPart) as Record<string, unknown>;
      if (typeof parsed.key === 'string') {
        return parsed as unknown as McpTaskPayload;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function TaskCardApp({
  taskPayload,
  onCallTool,
  onUpdateModelContext,
  onOpenLink,
  initialError = null,
}: TaskCardAppProps) {
  const { t, translatePriority, translateStatus } = useTranslation();

  const [currentTask, setCurrentTask] = useState<McpTaskPayload | null>(taskPayload);
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [issueType, setIssueType] = useState<JiraIssueType>('task');
  const [priority, setPriority] = useState<JiraPriority>('medium');
  const [statusName, setStatusName] = useState('Ready');
  const [statusCategory, setStatusCategory] = useState<JiraStatusCategory>('todo');
  const [assigneeName, setAssigneeName] = useState('');
  const [assigneeAccountId, setAssigneeAccountId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [recreateAfter, setRecreateAfter] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [savedIndicator, setSavedIndicator] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(initialError);

  const [commentBody, setCommentBody] = useState('');
  const [isCommenting, setIsCommenting] = useState(false);

  const syncFormFromTask = (task: McpTaskPayload) => {
    setSummary(task.summary || '');
    setDescription(task.description || '');
    setIssueType(normalizeIssueType(task.issue_type));
    setPriority(normalizePriority(task.priority));
    const resolvedStatusName = task.status?.name || task.status_name || 'Ready';
    const resolvedStatusCat = normalizeCategory(task.status?.category || task.status_category);
    setStatusName(resolvedStatusName);
    setStatusCategory(resolvedStatusCat);
    const rawAssignee = task.assignee && task.assignee !== 'Unassigned' ? task.assignee : '';
    setAssigneeName(rawAssignee);
    setAssigneeAccountId(task.assignee_account_id || '');
    setStartDate(task.start_date || '');
    setDueDate(task.due_date || task.end_date || '');
    setRecreateAfter(task.recreate_after || '');
  };

  useEffect(() => {
    if (taskPayload) {
      setCurrentTask(taskPayload);
      syncFormFromTask(taskPayload);
      setErrorBanner(null);
    }
  }, [taskPayload]);

  useEffect(() => {
    if (initialError) {
      setErrorBanner(initialError);
    }
  }, [initialError]);

  const assigneeOptions: AssigneeOption[] = useMemo(() => {
    const users = currentTask?.available_users || [];
    return users.map((u) => ({
      displayName: u.display_name,
      accountId: u.account_id,
    }));
  }, [currentTask?.available_users]);

  const statusOptions: StatusOption[] = useMemo(() => {
    const raw = currentTask?.available_statuses;
    if (raw && raw.length > 0) {
      const mapped = raw.map((s) => ({
        id: s.id,
        name: s.name,
        category: normalizeCategory(s.category),
      }));
      if (
        statusName &&
        !mapped.some((opt) => opt.name.toLowerCase() === statusName.toLowerCase())
      ) {
        mapped.unshift({ id: statusName, name: statusName, category: statusCategory });
      }
      return mapped;
    }
    return [
      { id: 'todo', name: 'Ready', category: 'todo' },
      { id: 'inprogress', name: 'In Progress', category: 'inprogress' },
      { id: 'done', name: 'Done', category: 'done' },
    ];
  }, [currentTask?.available_statuses, statusCategory, statusName]);

  if (!currentTask) {
    return (
      <div
        data-testid="mcp-task-loading"
        className="p-4 rounded-xl bg-[var(--jira-surface)] border border-[var(--jira-border)] text-[var(--jira-text-secondary)] flex items-center gap-2.5 text-sm"
      >
        <Loader2 className="w-4 h-4 animate-spin text-[var(--jira-primary)]" />
        <span>Loading Home Tasks Manager card...</span>
      </div>
    );
  }

  const isDone = statusCategory === 'done';
  const dashboardUrl = currentTask.dashboard_url || currentTask.task_url || currentTask.url || '';
  const comments = currentTask.comments || [];

  const isDirty =
    summary !== (currentTask.summary || '') ||
    description !== (currentTask.description || '') ||
    issueType !== normalizeIssueType(currentTask.issue_type) ||
    priority !== normalizePriority(currentTask.priority) ||
    statusName !== (currentTask.status?.name || currentTask.status_name || 'Ready') ||
    assigneeName !==
      (currentTask.assignee && currentTask.assignee !== 'Unassigned'
        ? currentTask.assignee
        : '') ||
    startDate !== (currentTask.start_date || '') ||
    dueDate !== (currentTask.due_date || currentTask.end_date || '') ||
    recreateAfter !== (currentTask.recreate_after || '');

  const buildEditArguments = (): Record<string, unknown> => ({
    task_key: currentTask.key,
    summary: summary.trim(),
    description,
    task_type: issueType.charAt(0).toUpperCase() + issueType.slice(1),
    priority: priority.charAt(0).toUpperCase() + priority.slice(1),
    status: statusName,
    assignee: assigneeAccountId || assigneeName.trim() || 'unassigned',
    start_date: startDate.trim(),
    due_date: dueDate.trim(),
    recreate_after: recreateAfter.trim(),
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim()) {
      setErrorBanner(t('modal.summaryRequired'));
      return;
    }

    const previousTask = currentTask;
    const optimisticTask: McpTaskPayload = {
      ...currentTask,
      summary: summary.trim(),
      description,
      issue_type: issueType,
      priority,
      status: { name: statusName, category: statusCategory },
      status_name: statusName,
      status_category: statusCategory,
      assignee: assigneeName.trim() || 'Unassigned',
      assignee_account_id: assigneeAccountId || null,
      start_date: startDate.trim() || null,
      due_date: dueDate.trim() || null,
      recreate_after: recreateAfter.trim() || null,
    };

    setCurrentTask(optimisticTask);
    setErrorBanner(null);
    setSavedIndicator(false);
    setIsSaving(true);

    try {
      const res = await onCallTool('home_tasks_edit_task', buildEditArguments());
      if (res.isError) {
        setCurrentTask(previousTask);
        syncFormFromTask(previousTask);
        setErrorBanner(extractErrorMessage(res, 'Failed to save task changes'));
        return;
      }
      const nextTask = parseStructuredTask(res);
      if (nextTask) {
        const merged: McpTaskPayload = {
          ...previousTask,
          ...nextTask,
          available_users: nextTask.available_users ?? previousTask.available_users,
          available_statuses: nextTask.available_statuses ?? previousTask.available_statuses,
          comments: nextTask.comments ?? previousTask.comments,
        };
        setCurrentTask(merged);
        syncFormFromTask(merged);
      }
      setSavedIndicator(true);
      if (onUpdateModelContext) {
        await onUpdateModelContext(
          `User updated task ${currentTask.key} in the UI: summary="${summary.trim()}", status="${statusName}", priority="${priority}", assignee="${assigneeName.trim() || 'Unassigned'}", due_date="${dueDate.trim() || 'none'}", recreate_after="${recreateAfter.trim() || 'none'}".`
        );
      }
    } catch (err: unknown) {
      setCurrentTask(previousTask);
      syncFormFromTask(previousTask);
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save task changes');
    } finally {
      setIsSaving(false);
    }
  };

  const handleMarkDone = async () => {
    const previousTask = currentTask;
    const optimisticDone: McpTaskPayload = {
      ...currentTask,
      status: { name: 'Done', category: 'done' },
      status_name: 'Done',
      status_category: 'done',
    };
    setCurrentTask(optimisticDone);
    setStatusName('Done');
    setStatusCategory('done');
    setErrorBanner(null);
    setIsTransitioning(true);

    try {
      const res = await onCallTool('home_tasks_transition_task', {
        task_key: currentTask.key,
        target_category: 'done',
      });
      if (res.isError) {
        setCurrentTask(previousTask);
        syncFormFromTask(previousTask);
        setErrorBanner(extractErrorMessage(res, 'Failed to mark task done'));
        return;
      }
      const nextTask = parseStructuredTask(res);
      if (nextTask) {
        const merged: McpTaskPayload = {
          ...previousTask,
          ...nextTask,
          available_users: nextTask.available_users ?? previousTask.available_users,
          available_statuses: nextTask.available_statuses ?? previousTask.available_statuses,
          comments: nextTask.comments ?? previousTask.comments,
        };
        setCurrentTask(merged);
        syncFormFromTask(merged);
      }
      if (onUpdateModelContext) {
        await onUpdateModelContext(`User marked task ${currentTask.key} as Done.`);
      }
    } catch (err: unknown) {
      setCurrentTask(previousTask);
      syncFormFromTask(previousTask);
      setErrorBanner(err instanceof Error ? err.message : 'Failed to mark task done');
    } finally {
      setIsTransitioning(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentBody.trim();
    if (!trimmed) return;

    setIsCommenting(true);
    setErrorBanner(null);
    try {
      const res = await onCallTool('home_tasks_add_comment', {
        task_key: currentTask.key,
        body: trimmed,
      });
      if (res.isError) {
        setErrorBanner(extractErrorMessage(res, t('comments.addFailed')));
        return;
      }
      const nextTask = parseStructuredTask(res);
      if (nextTask) {
        setCurrentTask((prev) => ({
          ...(prev || currentTask),
          ...nextTask,
          available_users: nextTask.available_users ?? prev?.available_users,
          available_statuses: nextTask.available_statuses ?? prev?.available_statuses,
        }));
      }
      setCommentBody('');
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : t('comments.addFailed'));
    } finally {
      setIsCommenting(false);
    }
  };

  const handleOpenDashboard = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onOpenLink && dashboardUrl) {
      e.preventDefault();
      void onOpenLink(dashboardUrl);
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto rounded-xl bg-[var(--jira-surface)] border border-[var(--jira-border)] text-[var(--jira-text-primary)] overflow-hidden shadow-lg font-sans">
      {/* 1. Familiar IssueCard-style Live Preview Header */}
      <div
        data-testid="mcp-task-preview-card"
        className="p-4 bg-[var(--jira-surface-elevated)] border-b border-[var(--jira-border)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center flex-wrap gap-2">
              <IssueTypeIcon type={issueType} className="w-4 h-4 shrink-0" />
              <span
                data-testid="mcp-task-key"
                className="font-mono text-xs font-semibold text-[var(--jira-text-secondary)]"
              >
                {currentTask.key}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-[var(--jira-canvas)] border border-[var(--jira-border)] text-[var(--jira-text-secondary)]">
                <StatusIcon category={statusCategory} className="w-3.5 h-3.5" />
                <span>{translateStatus(statusName)}</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-[var(--jira-canvas)] border border-[var(--jira-border)] text-[var(--jira-text-secondary)]">
                <PriorityIcon priority={priority} className="w-3.5 h-3.5" />
                <span>{translatePriority(priority)}</span>
              </span>
              {recreateAfter && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono bg-[var(--jira-primary)]/15 text-[var(--jira-primary)] border border-[var(--jira-primary)]/30">
                  <RotateCw className="w-3 h-3" />
                  <span>{recreateAfter}</span>
                </span>
              )}
            </div>

            <h2 className="text-base font-bold text-[var(--jira-text-primary)] leading-snug">
              {summary || currentTask.summary}
            </h2>

            <div className="flex items-center flex-wrap gap-3 text-xs text-[var(--jira-text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <AssigneeAvatar
                  assignee={assigneeName ? { displayName: assigneeName } : null}
                  sizeClassName="w-5 h-5"
                />
                <span>{assigneeName || t('common.unassigned')}</span>
              </span>
              {dueDate && (
                <span className="inline-flex items-center gap-1 text-[var(--jira-text-muted)]">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>{dueDate}</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isDirty && (
              <button
                type="submit"
                form="mcp-task-edit-form"
                disabled={isSaving}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[var(--jira-primary)] hover:bg-[var(--jira-primary-hover)] text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60"
              >
                {isSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>{t('common.save')}</span>
              </button>
            )}
            {!isDone && (
              <button
                type="button"
                data-testid="mcp-mark-done-btn"
                onClick={handleMarkDone}
                disabled={isTransitioning}
                title={t('issue.quickDoneTitle')}
                aria-label={t('issue.quickDoneAria', { key: currentTask.key })}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[var(--jira-action-done-bg)] hover:bg-[var(--jira-action-done-hover)] text-[var(--jira-action-done-text)] border border-[var(--jira-action-done-border)] transition-colors cursor-pointer disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{t('common.done')}</span>
              </button>
            )}
            {dashboardUrl && (
              <a
                href={dashboardUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleOpenDashboard}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-2.5 rounded-lg bg-[var(--jira-canvas)] hover:bg-[var(--jira-surface-hover)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-primary)] border border-[var(--jira-border)] transition-colors"
                title={t('modal.openInJira')}
                aria-label={t('modal.openInJira')}
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
          </div>
        </div>

        {currentTask.recreated_task && (
          <div
            data-testid="mcp-recreated-task-banner"
            className="mt-3 p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2"
          >
            <RotateCw className="w-4 h-4 shrink-0" />
            <span>
              Next recurring task created: <strong>{currentTask.recreated_task.key}</strong> —{' '}
              {currentTask.recreated_task.summary}
            </span>
          </div>
        )}
      </div>

      {/* 2. Error / Saved Feedback */}
      {errorBanner && (
        <div
          data-testid="mcp-task-error"
          className="mx-4 mt-4 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorBanner}</span>
        </div>
      )}

      {savedIndicator && !isDirty && (
        <div
          data-testid="mcp-task-saved-badge"
          className="mx-4 mt-4 p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2"
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>Saved to Home Tasks Manager</span>
        </div>
      )}

      {/* 3. Familiar Inline Adjustment Form */}
      <form id="mcp-task-edit-form" onSubmit={handleSave} className="p-4 space-y-4">
        <div>
          <label
            htmlFor="mcp-edit-summary"
            className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
          >
            {t('common.summary')}
          </label>
          <input
            id="mcp-edit-summary"
            type="text"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            className="w-full h-10 px-3 text-sm rounded-lg bg-[var(--jira-canvas)] border border-[var(--jira-border)] text-[var(--jira-text-primary)] focus:outline-none focus:border-[var(--jira-primary)]"
            placeholder={t('modal.summaryPlaceholder')}
          />
        </div>

        <div>
          <label
            htmlFor="mcp-edit-description"
            className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
          >
            {t('common.description')}
          </label>
          <RichTextEditor
            key={currentTask.key}
            id="mcp-edit-description"
            value={description}
            onChange={setDescription}
            placeholder={t('modal.descriptionPlaceholderEdit')}
            rows={3}
            defaultTab="preview"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="mcp-edit-assignee"
              className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
            >
              {t('common.assignee')}
            </label>
            <AssigneeSelect
              id="mcp-edit-assignee"
              value={assigneeName}
              options={assigneeOptions}
              onChange={setAssigneeName}
              onSelectOption={(opt) => {
                setAssigneeName(opt?.displayName || '');
                setAssigneeAccountId(opt?.accountId || '');
              }}
            />
          </div>

          <div>
            <label
              htmlFor="mcp-edit-type"
              className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
            >
              {t('common.issueType')}
            </label>
            <IssueTypeSelect id="mcp-edit-type" value={issueType} onChange={setIssueType} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="mcp-edit-status"
              className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
            >
              {t('common.status')}
            </label>
            <StatusSelect
              id="mcp-edit-status"
              value={statusName}
              options={statusOptions}
              onChange={(name, cat) => {
                setStatusName(name);
                if (cat) setStatusCategory(cat);
              }}
              onSelectOption={(opt) => {
                setStatusName(opt.name);
                if (opt.category) setStatusCategory(opt.category);
              }}
            />
          </div>

          <div>
            <label
              htmlFor="mcp-edit-priority"
              className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
            >
              {t('common.priority')}
            </label>
            <PrioritySelect id="mcp-edit-priority" value={priority} onChange={setPriority} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="mcp-edit-start-date"
              className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
            >
              {t('common.startDate')}
            </label>
            <DatePicker id="mcp-edit-start-date" value={startDate} onChange={setStartDate} />
          </div>

          <div>
            <label
              htmlFor="mcp-edit-due-date"
              className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
            >
              {t('common.dueDate')}
            </label>
            <DatePicker id="mcp-edit-due-date" value={dueDate} onChange={setDueDate} />
          </div>
        </div>

        <div>
          <label
            htmlFor="mcp-edit-recreate-after"
            className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
          >
            {t('common.recreateAfter')}
          </label>
          <input
            id="mcp-edit-recreate-after"
            type="text"
            value={recreateAfter}
            onChange={(e) => setRecreateAfter(e.target.value)}
            placeholder={t('modal.recreatePlaceholder')}
            className="w-full h-10 px-3 text-sm rounded-lg bg-[var(--jira-canvas)] border border-[var(--jira-border)] text-[var(--jira-text-primary)] focus:outline-none focus:border-[var(--jira-primary)]"
          />
          <div className="mt-1.5 flex items-center flex-wrap gap-1.5 text-2xs text-[var(--jira-text-muted)]">
            <span>{t('modal.recreateHint')}</span>
            {(['1d', '1w', '1y', '2y!'] as const).map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setRecreateAfter(val)}
                className="px-2 py-1 rounded bg-[var(--jira-canvas)] border border-[var(--jira-border)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-primary)] hover:border-[var(--jira-primary)]/50 transition-colors font-mono cursor-pointer"
              >
                {val}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="submit"
            data-testid="mcp-task-save-btn"
            disabled={isSaving}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[var(--jira-primary)] hover:bg-[var(--jira-primary-hover)] text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{t('common.save')}</span>
          </button>
        </div>
      </form>

      {/* 4. Comments Section */}
      <div className="px-4 pb-4 pt-3 border-t border-[var(--jira-border)] space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--jira-text-secondary)]">
          <MessageSquare className="w-4 h-4 text-[var(--jira-text-muted)]" />
          <span>{t('comments.heading', { count: comments.length })}</span>
        </div>

        {comments.length > 0 && (
          <div className="space-y-2">
            {comments.map((comment) => {
              const authorName =
                comment.author?.displayName ||
                comment.author?.display_name ||
                t('common.unassigned');
              return (
                <div
                  key={comment.id}
                  className="p-2.5 rounded-lg bg-[var(--jira-canvas)] border border-[var(--jira-border)] space-y-1"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--jira-text-primary)]">
                      {authorName}
                    </span>
                    <span className="text-[var(--jira-text-muted)]">{comment.created}</span>
                  </div>
                  <div className="text-xs text-[var(--jira-text-secondary)]">
                    {renderRichText(comment.body)}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <form onSubmit={handleAddComment} className="flex items-end gap-2">
          <textarea
            data-testid="mcp-add-comment-input"
            value={commentBody}
            onChange={(e) => setCommentBody(e.target.value)}
            placeholder={t('comments.addPlaceholder')}
            rows={2}
            className="flex-1 p-2.5 text-xs rounded-lg bg-[var(--jira-canvas)] border border-[var(--jira-border)] text-[var(--jira-text-primary)] placeholder-[var(--jira-text-muted)] focus:outline-none focus:border-[var(--jira-primary)] resize-none"
          />
          <button
            type="submit"
            data-testid="mcp-add-comment-submit"
            disabled={isCommenting || !commentBody.trim()}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-3 rounded-lg bg-[var(--jira-surface-elevated)] hover:bg-[var(--jira-surface-hover)] text-[var(--jira-text-primary)] border border-[var(--jira-border)] transition-colors cursor-pointer disabled:opacity-50"
            aria-label={t('comments.post')}
            title={t('comments.post')}
          >
            {isCommenting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
