import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  X,
  Save,
  AlertCircle,
  ExternalLink,
  Calendar,
  Clock,
  Copy,
  Link2,
  Check,
  Trash2,
  Loader2,
  SearchX,
} from 'lucide-react';
import clsx from 'clsx';
import { useBoardStore } from '../store/boardStore.ts';
import { JiraIssue, JiraIssueType, JiraPriority, JiraTransition } from '../types/jira.ts';
import {
  getAvailableStatuses,
  getJiraIssueUrl,
  isTempIssueKey,
  transitionsToStatusOptions,
} from '../utils/boardUtils.ts';
import { getApiUrl } from '../utils/paths.ts';
import { buildTaskUrl } from '../utils/navigation.ts';
import { copyToClipboard } from '../utils/clipboard.ts';
import { IssueTypeIcon } from './IssueTypeIcon.tsx';
import { AssigneeSelect } from './AssigneeSelect.tsx';
import { IssueTypeSelect } from './IssueTypeSelect.tsx';
import { PrioritySelect } from './PrioritySelect.tsx';
import { StatusSelect, StatusOption } from './StatusSelect.tsx';
import { CommentsSection } from './CommentsSection.tsx';
import { RichTextEditor } from './RichTextEditor.tsx';
import { DatePicker } from './DatePicker.tsx';
import { LinkedIssuesSection } from './LinkedIssuesSection.tsx';
import { useTaskBackground, getCardBackgroundStyle } from '../utils/useTaskBackground.ts';
import { useMobileViewport, getMobileModalStyles } from '../utils/useMobileViewport.ts';
import { useTranslation } from '../i18n/index.ts';

function formatDateTime(isoString: string | null | undefined, intlLocale: string): string | null {
  if (!isoString) return null;
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    return d.toLocaleDateString(intlLocale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
}

interface EditIssueModalProps {
  issue: JiraIssue | null;
  taskKey?: string | null;
  isOpen: boolean;
  onClose: () => void;
}

export function EditIssueModal({ issue, taskKey, isOpen, onClose }: EditIssueModalProps) {
  const {
    issues,
    columns,
    jiraUrl,
    updateIssueOptimistic,
    deleteIssueOptimistic,
    openCreateModal,
    setEditingIssue,
    openIssueByKey,
    routeTaskKey,
    routeTaskStatus,
    routeTaskError,
    errorMessage,
    loadBoard,
  } = useBoardStore();
  const { t, intlLocale } = useTranslation();


  const { backgroundUrl, hasBackground } = useTaskBackground(issue?.key);
  const modalBannerStyle = getCardBackgroundStyle(backgroundUrl);

  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [issueType, setIssueType] = useState<JiraIssueType>('task');
  const [priority, setPriority] = useState<JiraPriority>('medium');
  const [statusName, setStatusName] = useState('');
  const [selectedStatusOption, setSelectedStatusOption] = useState<StatusOption | null>(null);
  const [issueTransitions, setIssueTransitions] = useState<JiraTransition[] | null>(null);
  const [assigneeName, setAssigneeName] = useState('');
  const [assigneeAccountId, setAssigneeAccountId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [startDate, setStartDate] = useState('');
  const [recreateAfter, setRecreateAfter] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isLinkCopied, setIsLinkCopied] = useState(false);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { isMobile, viewportHeight, viewportOffsetTop } = useMobileViewport(isOpen);

  const { outerStyle, dialogStyle } = React.useMemo(
    () => getMobileModalStyles(isMobile, viewportHeight, viewportOffsetTop),
    [isMobile, viewportHeight, viewportOffsetTop]
  );

  const handleFormFocus = (e: React.FocusEvent) => {
    if (!isMobile) return;
    const target = e.target as HTMLElement;
    setTimeout(() => {
      target.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    }, 120);
  };

  const statusOptions =
    issue && issueTransitions && issueTransitions.length > 0
      ? transitionsToStatusOptions(issueTransitions, issue.status)
      : getAvailableStatuses(columns);
  const issueUrl = issue ? getJiraIssueUrl(issue, jiraUrl) : '#';

  const createdDate = issue?.created_at ?? issue?.createdAt;
  const updatedDate = issue?.updated_at ?? issue?.updatedAt;
  const createdFormatted = formatDateTime(createdDate, intlLocale);
  const updatedFormatted = formatDateTime(updatedDate, intlLocale);

  useEffect(() => {
    if (issue) {
      setSummary(issue.summary || '');
      setDescription(issue.description || '');
      setIssueType(issue.issue_type || issue.issueType || 'task');
      setPriority(issue.priority || 'medium');
      setStatusName(issue.status?.name || '');
      setSelectedStatusOption(null);
      setIssueTransitions(null);
      setAssigneeName(
        issue.assignee?.displayName || issue.assignee?.display_name || ''
      );
      setAssigneeAccountId(issue.assignee?.accountId || issue.assignee?.account_id || '');
      setDueDate(issue.due_date ?? issue.dueDate ?? '');
      setStartDate(issue.start_date ?? issue.startDate ?? '');
      setRecreateAfter(issue.recreate_after ?? issue.recreateAfter ?? '');
      setValidationError(null);
      setIsConfirmingDelete(false);
      setIsLinkCopied(false);
      if (copyTimeoutRef.current) {
        clearTimeout(copyTimeoutRef.current);
        copyTimeoutRef.current = null;
      }
    }
  }, [issue]);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        clearTimeout(copyTimeoutRef.current);
        copyTimeoutRef.current = null;
      }
    };
  }, []);

  // Fetch per-issue available workflow transitions when modal opens for a real issue
  useEffect(() => {
    if (!isOpen || !issue?.key || isTempIssueKey(issue.key)) {
      return;
    }
    let cancelled = false;
    fetch(getApiUrl(`/api/issues/${encodeURIComponent(issue.key)}/transitions`), {
      credentials: 'include',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data) && data.length > 0) {
          setIssueTransitions(data as JiraTransition[]);
        }
      })
      .catch(() => {
        // Offline or unreachable: silently keep project-level fallback statuses
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, issue?.key]);

  // Handle ESC key to dismiss modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  if (!issue) {
    const currentKey = taskKey || routeTaskKey || t('modal.taskDefault');
    const isError =
      routeTaskStatus === 'error' ||
      (!routeTaskStatus && Boolean(routeTaskError || errorMessage));
    const isNotFound = routeTaskStatus === 'not_found';

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-dialog-title"
        style={outerStyle}
        className={clsx(
          'fixed inset-0 z-50 flex items-center justify-center',
          isMobile ? 'p-0' : 'p-4 bg-black/60 backdrop-blur-xs'
        )}
      >
        <div
          style={dialogStyle}
          className={clsx(
            'flex flex-col bg-[var(--jira-surface)] border border-[var(--jira-border)] shadow-2xl text-[var(--jira-text-primary)]',
            isMobile
              ? 'w-full h-full max-h-full rounded-none border-0'
              : 'w-full max-w-lg rounded-2xl overflow-hidden'
          )}
        >
          {/* Header */}
          <div
            data-testid="edit-issue-modal-header"
            className="flex items-center justify-between px-6 py-4 border-b border-[var(--jira-border)] bg-[var(--jira-surface-elevated)]"
          >
            <div className="flex items-center gap-3">
              {isMobile && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t('common.backToBoard')}
                  className="p-2 -ml-2 text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)] rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              )}
              <h2 id="task-dialog-title" className="text-base font-semibold text-[var(--jira-text-primary)]">
                {isError
                  ? t('modal.syncErrorTitle')
                  : isNotFound
                    ? t('modal.notFoundTitle')
                    : t('modal.taskTitle', { key: currentKey })}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('modal.closeModal')}
              className="p-2 text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)] rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body Content */}
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center min-h-[260px]">
            {isError ? (
              <div data-testid="task-sync-error" className="flex flex-col items-center max-w-sm">
                <AlertCircle className="w-12 h-12 text-red-500 mb-3" />
                <h3 className="text-lg font-bold text-[var(--jira-text-primary)] mb-1">
                  {t('modal.syncErrorHeading')}
                </h3>
                <p className="text-sm text-[var(--jira-text-secondary)] mb-6">
                  {routeTaskError || errorMessage || t('modal.syncErrorFallback')}
                </p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    data-testid="retry-sync-button"
                    onClick={() => {
                      void loadBoard();
                    }}
                    className="px-4 py-2 text-sm font-semibold text-white bg-[var(--jira-primary)] hover:bg-[var(--jira-primary-hover)] rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center transition-colors cursor-pointer shadow-xs active:scale-95"
                  >
                    {t('modal.retrySync')}
                  </button>
                  <button
                    type="button"
                    data-testid="back-to-board-button"
                    onClick={onClose}
                    className="px-4 py-2 text-sm font-semibold text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)] border border-[var(--jira-border)] rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    {t('common.backToBoard')}
                  </button>
                </div>
              </div>
            ) : isNotFound ? (
              <div data-testid="task-not-found" className="flex flex-col items-center max-w-sm">
                <SearchX className="w-12 h-12 text-[var(--jira-text-secondary)] mb-3" />
                <h3 className="text-lg font-bold text-[var(--jira-text-primary)] mb-1">
                  {t('modal.notFoundTitle')}
                </h3>
                <p className="text-sm text-[var(--jira-text-secondary)] mb-6">
                  {t('modal.notFoundBody', { key: currentKey })}
                </p>
                <button
                  type="button"
                  data-testid="back-to-board-button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-semibold text-white bg-[var(--jira-primary)] hover:bg-[var(--jira-primary-hover)] rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center transition-colors cursor-pointer shadow-xs active:scale-95"
                >
                  {t('common.backToBoard')}
                </button>
              </div>
            ) : (
              <div data-testid="task-sync-loading" className="flex flex-col items-center max-w-sm">
                <Loader2 className="w-10 h-10 text-[var(--jira-primary)] animate-spin mb-4" />
                <h3 className="text-base font-semibold text-[var(--jira-text-primary)] mb-1">
                  {t('modal.loadingTask', { key: currentKey })}
                </h3>
                <p className="text-xs text-[var(--jira-text-secondary)]">
                  {t('modal.loadingTaskSubtitle')}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim()) {
      setValidationError(t('modal.summaryRequired'));
      return;
    }

    const chosenStatus =
      selectedStatusOption && selectedStatusOption.name.toLowerCase() === statusName.toLowerCase()
        ? selectedStatusOption
        : statusOptions.find((s) => s.name.toLowerCase() === statusName.toLowerCase());

    updateIssueOptimistic(issue.key, {
      summary: summary.trim(),
      description: description.trim() || null,
      issue_type: issueType,
      priority,
      status_id: chosenStatus?.statusId || chosenStatus?.id,
      status_name: statusName || issue.status.name,
      status_category: chosenStatus?.category || issue.status.category,
      ...(chosenStatus?.transitionId ? { transition_id: chosenStatus.transitionId } : {}),
      assignee_name: assigneeName,
      assignee_account_id: assigneeAccountId.trim() ? assigneeAccountId.trim() : undefined,
      story_points: issue.story_points ?? issue.storyPoints,
      due_date: dueDate.trim() || null,
      start_date: startDate.trim() || null,
      recreate_after: recreateAfter.trim() || null,
    });

    onClose();
  };

  const handleClone = () => {
    openCreateModal({
      summary: summary.trim(),
      description: description.trim() || undefined,
      issue_type: issueType,
      priority,
      status_name: statusName || issue.status?.name || 'To Do',
      status_id: issue.status?.id,
      status_category: issue.status?.category,
      assignee_name: assigneeName.trim() ? assigneeName.trim() : undefined,
      assignee_account_id: assigneeAccountId.trim() ? assigneeAccountId.trim() : undefined,
      due_date: dueDate.trim() || null,
      start_date: startDate.trim() || null,
      recreate_after: recreateAfter.trim() || null,
    });
  };

  const handleSelectLinkedIssue = (linkedKey: string) => {
    const found = issues.find((i) => i.key === linkedKey);
    if (found) {
      setEditingIssue(found);
    } else {
      openIssueByKey(linkedKey);
    }
  };

  const handleConfirmDelete = async () => {
    if (!issue) return;
    setIsConfirmingDelete(false);
    onClose();
    await deleteIssueOptimistic(issue.key);
  };

  const handleCopyTaskLink = async () => {
    if (!issue) return;
    const taskUrl = buildTaskUrl(issue.key);
    const ok = await copyToClipboard(taskUrl);
    if (!ok) return;
    setIsLinkCopied(true);
    if (copyTimeoutRef.current) {
      clearTimeout(copyTimeoutRef.current);
    }
    copyTimeoutRef.current = setTimeout(() => {
      setIsLinkCopied(false);
      copyTimeoutRef.current = null;
    }, 2000);
  };

  const isDirty = Boolean(
    issue && (
      summary !== (issue.summary || '') ||
      description !== (issue.description || '') ||
      issueType !== (issue.issue_type || issue.issueType || 'task') ||
      priority !== (issue.priority || 'medium') ||
      statusName !== (issue.status?.name || '') ||
      assigneeName !== (issue.assignee?.displayName || issue.assignee?.display_name || '') ||
      assigneeAccountId !== (issue.assignee?.accountId || issue.assignee?.account_id || '') ||
      dueDate !== (issue.due_date ?? issue.dueDate ?? '') ||
      startDate !== (issue.start_date ?? issue.startDate ?? '') ||
      recreateAfter !== (issue.recreate_after ?? issue.recreateAfter ?? '')
    )
  );

  return (
    <div
      style={outerStyle}
      className="fixed inset-0 z-50 flex sm:items-center sm:justify-center sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('modal.editAria', { key: issue.key })}
    >
      <div
        style={dialogStyle}
        className="w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-lg bg-[var(--jira-surface)] border-0 sm:border border-[var(--jira-border)] rounded-none sm:rounded-xl shadow-none sm:shadow-2xl relative flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header / Banner */}
        <div
          data-testid="edit-issue-modal-header"
          style={modalBannerStyle}
          className={`shrink-0 sticky top-0 z-10 flex items-center justify-between gap-3 p-4 sm:px-6 sm:py-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] sm:pt-4 border-b border-[var(--jira-border)] bg-[var(--jira-surface)] transition-all ${
            hasBackground ? 'shadow-inner' : ''
          }`}
        >
          {/* Far-left: Close (back arrow) / Cancel (X) button + Stacked Eyebrow Key & Title */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {isDirty ? (
              <button
                key="cancel-changes-button"
                type="button"
                onClick={onClose}
                className="w-9 h-9 flex items-center justify-center rounded-full bg-red-500/20 text-red-600 dark:text-red-400 hover:bg-red-500/30 hover:text-red-700 dark:hover:text-red-300 transition-colors cursor-pointer shrink-0"
                aria-label={t('modal.cancelChanges')}
                title={t('modal.cancelChanges')}
              >
                <X className="w-5 h-5" />
              </button>
            ) : (
              <button
                key="close-dialog-button"
                type="button"
                onClick={onClose}
                className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--jira-text-muted)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)] transition-colors cursor-pointer shrink-0"
                aria-label={t('modal.closeEdit')}
                title={t('common.close')}
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <IssueTypeIcon type={issueType} className="w-5 h-5 shrink-0" />
            <div className="flex flex-col min-w-0 gap-0.5">
              <span
                data-testid="edit-issue-key"
                className={clsx(
                  'font-mono text-2xs sm:text-xs font-semibold tracking-wide leading-none truncate',
                  hasBackground
                    ? 'text-[var(--jira-text-secondary)]'
                    : 'text-[var(--jira-text-muted)]'
                )}
              >
                {issue.key}
              </span>
              <h2
                id="edit-issue-title"
                className={clsx(
                  'text-base sm:text-lg font-bold text-[var(--jira-text-primary)] leading-tight truncate',
                  hasBackground && 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]'
                )}
              >
                {t('modal.editTitle')}
              </h2>
            </div>
          </div>

          {/* Far-right: Equal-height Copy link & Save buttons */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                void handleCopyTaskLink();
              }}
              data-testid="copy-task-link-button"
              data-copied={isLinkCopied ? 'true' : undefined}
              className={clsx(
                'h-9 inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer shrink-0',
                isLinkCopied
                  ? 'px-2.5 sm:px-3 bg-emerald-500/15 text-emerald-500 border border-emerald-500/35'
                  : 'w-9 sm:w-auto sm:px-3 bg-[var(--jira-canvas)]/90 hover:bg-[var(--jira-surface-hover)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] border border-[var(--jira-border)]'
              )}
              title={isLinkCopied ? t('modal.taskLinkCopied') : t('modal.copyTaskLink')}
              aria-label={isLinkCopied ? t('modal.taskLinkCopied') : t('modal.copyTaskLink')}
            >
              {isLinkCopied ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{t('modal.copiedShort')}</span>
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{t('modal.copyLinkShort')}</span>
                </>
              )}
            </button>
            <button
              type="submit"
              form="edit-issue-form"
              className="h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-semibold rounded-lg bg-[var(--jira-primary)] hover:bg-[var(--jira-primary-hover)] text-white shadow-xs transition-colors cursor-pointer shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{t('common.save')}</span>
            </button>
          </div>
        </div>

        {/* Modal Scrollable Content */}
        <div
          data-testid="edit-issue-modal-content"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] sm:pb-6"
        >
          {/* Validation Error Banner */}
          {validationError && (
            <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-red-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Edit Form */}
          <form id="edit-issue-form" onSubmit={handleSubmit} onFocusCapture={handleFormFocus} className="space-y-4">
          {/* Summary Input */}
          <div>
            <label
              htmlFor="edit-summary"
              className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
            >
              {t('common.summary')} <span className="text-red-400">*</span>
            </label>
            <input
              id="edit-summary"
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full h-10 px-3 text-sm rounded-lg bg-[var(--jira-canvas)] border border-[var(--jira-border)] text-[var(--jira-text-primary)] focus:outline-none focus:border-[var(--jira-primary)]"
              placeholder={t('modal.summaryPlaceholder')}
            />
          </div>

          {/* Description Input */}
          <div>
            <label
              htmlFor="edit-description"
              className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
            >
              {t('common.description')}
            </label>
            <RichTextEditor
              key={issue.key}
              id="edit-description"
              value={description}
              onChange={setDescription}
              placeholder={t('modal.descriptionPlaceholderEdit')}
              rows={3}
              defaultTab="preview"
            />
          </div>

          {/* Assignee (directly after Description) */}
          <div>
            <label
              htmlFor="edit-assignee"
              className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
            >
              {t('common.assignee')}
            </label>
            <AssigneeSelect
              id="edit-assignee"
              value={assigneeName}
              onChange={setAssigneeName}
              onSelectOption={(opt) => {
                setAssigneeName(opt?.displayName || '');
                setAssigneeAccountId(opt?.accountId || '');
              }}
            />
          </div>

          {/* Status & Priority Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="edit-status"
                className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
              >
                {t('common.status')}
              </label>
              <StatusSelect
                id="edit-status"
                value={statusName}
                onChange={(name) => setStatusName(name)}
                onSelectOption={(opt) => setSelectedStatusOption(opt)}
                options={statusOptions}
                size="md"
              />
            </div>

            <div>
              <label
                htmlFor="edit-priority"
                className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
              >
                {t('common.priority')}
              </label>
              <PrioritySelect
                id="edit-priority"
                value={priority}
                onChange={setPriority}
              />
            </div>
          </div>

          {/* Dates */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="edit-start-date"
                className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
              >
                {t('common.startDate')}
              </label>
              <DatePicker
                id="edit-start-date"
                value={startDate}
                onChange={setStartDate}
              />
            </div>

            <div>
              <label
                htmlFor="edit-due-date"
                className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
              >
                {t('common.dueDate')}
              </label>
              <DatePicker
                id="edit-due-date"
                value={dueDate}
                onChange={setDueDate}
              />
            </div>
          </div>

          {/* Recreate after */}
          <div>
            <label
              htmlFor="edit-recreate-after"
              className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
            >
              {t('common.recreateAfter')}
            </label>
            <input
              id="edit-recreate-after"
              type="text"
              value={recreateAfter}
              onChange={(e) => setRecreateAfter(e.target.value)}
              placeholder={t('modal.recreatePlaceholder')}
              className="w-full h-10 px-3 text-sm rounded-lg bg-[var(--jira-canvas)] border border-[var(--jira-border)] text-[var(--jira-text-primary)] focus:outline-none focus:border-[var(--jira-primary)]"
            />
            <div className="mt-1 flex items-center flex-wrap gap-1.5 text-2xs text-[var(--jira-text-muted)]">
              <span>{t('modal.recreateHint')}</span>
              {(['1d', '1w', '1y', '2y!'] as const).map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setRecreateAfter(val)}
                  className="px-1.5 py-0.5 rounded bg-[var(--jira-canvas)] border border-[var(--jira-border)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-primary)] hover:border-[var(--jira-primary)]/50 transition-colors font-mono cursor-pointer"
                  title={t('modal.recreateSetTitle', { value: val })}
                >
                  {val}
                </button>
              ))}
            </div>
          </div>

          {/* Issue Type (last field) */}
          <div>
            <label
              htmlFor="edit-type"
              className="block text-xs font-semibold text-[var(--jira-text-secondary)] mb-1"
            >
              {t('common.issueType')}
            </label>
            <IssueTypeSelect
              id="edit-type"
              value={issueType}
              onChange={setIssueType}
            />
          </div>

          {/* Secondary Actions: Clone task & Delete task */}
          <div className="pt-2 flex flex-wrap items-center justify-start gap-2">
            <button
              type="button"
              onClick={handleClone}
              data-testid="clone-issue-button"
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg bg-[var(--jira-canvas)] hover:bg-[var(--jira-surface-hover)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] border border-[var(--jira-border)] transition-colors cursor-pointer min-h-[44px]"
              title={t('modal.cloneTaskTitle')}
              aria-label={t('modal.cloneTaskTitle')}
            >
              <Copy className="w-4 h-4 text-[var(--jira-text-muted)]" />
              <span>{t('modal.cloneTask')}</span>
            </button>

            {isConfirmingDelete ? (
              <div
                className="inline-flex items-center gap-2 p-1 rounded-lg bg-red-500/10 border border-red-500/30 min-h-[44px]"
                data-testid="delete-confirm-container"
              >
                <span className="text-xs font-medium text-red-300 pl-2">{t('modal.deleteConfirmPrompt')}</span>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  data-testid="confirm-delete-button"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-red-600 hover:bg-red-500 text-white transition-colors cursor-pointer min-h-[36px]"
                  title={t('modal.confirmDeleteTitle')}
                  aria-label={t('modal.confirmDeleteTitle')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('common.delete')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsConfirmingDelete(false)}
                  data-testid="cancel-delete-button"
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--jira-canvas)] hover:bg-[var(--jira-surface-hover)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] border border-[var(--jira-border)] transition-colors cursor-pointer min-h-[36px]"
                  title={t('modal.cancelDeleteTitle')}
                  aria-label={t('modal.cancelDeleteTitle')}
                >
                  <span>{t('common.cancel')}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsConfirmingDelete(true)}
                data-testid="delete-issue-button"
                className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg bg-[var(--jira-canvas)] hover:bg-red-500/10 text-red-400 hover:text-red-300 border border-red-500/30 hover:border-red-500/50 transition-colors cursor-pointer min-h-[44px]"
                title={t('modal.deleteTaskTitle')}
                aria-label={t('modal.deleteTaskTitle')}
              >
                <Trash2 className="w-4 h-4 text-red-400" />
                <span>{t('modal.deleteTask')}</span>
              </button>
            )}

            <a
              href={issueUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="open-in-jira-link"
              className="inline-flex items-center justify-center gap-2 min-w-[128px] min-h-[44px] px-3 py-2 text-xs font-medium rounded-lg bg-[var(--jira-canvas)] hover:bg-[var(--jira-surface-hover)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-primary)] border border-[var(--jira-border)] transition-colors cursor-pointer"
              title={t('issue.openInJira', { key: issue.key })}
              aria-label={t('issue.openInJira', { key: issue.key })}
            >
              <ExternalLink className="w-4 h-4 text-[var(--jira-text-muted)] shrink-0" />
              <span>{t('modal.openInJira')}</span>
            </a>
          </div>
        </form>

        {/* Divider below Save and Cancel with vertical spacing */}
        <div className="mt-6 pt-5 border-t border-[var(--jira-border)] space-y-4">
          {/* Linked Tasks Section (Cloned, Blocked, etc.) */}
          <LinkedIssuesSection
            issue={issue}
            onSelectIssue={handleSelectLinkedIssue}
          />

          {/* Issue Metadata Dates (Created & Updated) */}
          {(createdFormatted || updatedFormatted) && (
            <div
              className="flex flex-wrap items-center gap-4 py-2 px-3 rounded-lg bg-[var(--jira-canvas)] border border-[var(--jira-border)] text-2xs text-[var(--jira-text-muted)]"
              data-testid="edit-issue-dates"
            >
              {createdFormatted && (
                <div className="flex items-center gap-1.5" title={t('modal.createdTitle', { date: createdDate ?? '' })}>
                  <Calendar className="w-3.5 h-3.5 text-[var(--jira-text-muted)] shrink-0" />
                  <span>
                    {t('modal.createdLabel')} <strong className="text-[var(--jira-text-secondary)] font-medium">{createdFormatted}</strong>
                  </span>
                </div>
              )}
              {updatedFormatted && (
                <div className="flex items-center gap-1.5" title={t('modal.updatedTitle', { date: updatedDate ?? '' })}>
                  <Clock className="w-3.5 h-3.5 text-[var(--jira-text-muted)] shrink-0" />
                  <span>
                    {t('modal.updatedLabel')} <strong className="text-[var(--jira-text-secondary)] font-medium">{updatedFormatted}</strong>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Discussion / Comments Section */}
          <CommentsSection issueKey={issue.key} hideBorderTop={true} />
        </div>
        </div>
      </div>
    </div>
  );
}
