import React, { useMemo } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Calendar,
  CheckCircle2,
  RotateCw,
} from 'lucide-react';
import { useBoardStore } from '../store/boardStore.ts';
import { JiraIssue } from '../types/jira.ts';
import { AssigneeAvatar } from './AssigneeAvatar.tsx';
import { IssueTypeIcon } from './IssueTypeIcon.tsx';
import { PriorityIcon } from './PriorityIcon.tsx';
import {
  getColumnForIssue,
  isAssignedToChild,
  isIssueExpedited,
  isIssueOverdue,
  isLastActiveTaskForPerson,
} from '../utils/boardUtils.ts';
import { triggerDoneCelebration } from '../utils/celebrationEffects.ts';
import { useTaskBackground, getCardBackgroundStyle } from '../utils/useTaskBackground.ts';
import { getViewTransitionName, runWithViewTransition } from '../utils/viewTransition.ts';
import { buildHref, shouldHandleNavigation } from '../utils/navigation.ts';
import { useTranslation } from '../i18n/index.ts';

interface IssueCardProps {
  issue: JiraIssue;
  isDragOverlay?: boolean;
  sortableId?: string;
  sourceColumnId?: string;
  now?: Date;
}

export function IssueCard({
  issue,
  isDragOverlay = false,
  sortableId,
  sourceColumnId,
  now,
}: IssueCardProps) {
  const {
    issues,
    columns,
    markIssueDoneWithUndo,
    scheduleAllDoneCelebration,
    setEditingIssue,
    accountTypes,
    activeFilters,
    activeFilter,
    searchQuery,
    showChildren,
    currentDateKey,
  } = useBoardStore();
  const { t, formatTime, translatePriority } = useTranslation();
  const effectiveNow = useMemo(() => now ?? new Date(), [now, currentDateKey]);
  const currentColumn = getColumnForIssue(issue, columns);
  const isDone = (currentColumn?.category || issue.status.category) === 'done';
  const dueDateStr = issue.due_date ?? issue.dueDate;
  const isOverdue = isIssueOverdue(issue, effectiveNow);
  const isExpedited = isIssueExpedited(issue, effectiveNow);
  const itemId = sortableId || issue.key;

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: itemId,
    disabled: isDragOverlay,
    data: {
      type: 'Issue',
      issue,
      sortableId: itemId,
      sourceColumnId,
    },
  });

  const { backgroundUrl, hasBackground } = useTaskBackground(issue.key);
  const cardBackgroundStyle = getCardBackgroundStyle(backgroundUrl);
  const viewTransitionName = isDragOverlay ? undefined : getViewTransitionName(issue.key, isDone, sourceColumnId);
  const taskHref = buildHref({ kind: 'task', key: issue.key });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
    viewTransitionName,
    ...cardBackgroundStyle,
  };

  const handleCardClick = () => {
    if (isDragging) return;
    setEditingIssue(issue);
  };

  const handleQuickDone = (e: React.MouseEvent) => {
    e.stopPropagation();
    const isChildTask = isAssignedToChild(issue, accountTypes);
    const isLastChildTask =
      isChildTask &&
      isLastActiveTaskForPerson(issue, issues, columns, {
        activeFilters,
        activeFilter,
        searchQuery,
        now: effectiveNow,
        accountTypes,
        showChildren,
      });

    // Zero-collision choreography:
    // - Regular child task: play immediate per-task confetti.
    // - Last active child task for the day: skip per-task confetti and launch the
    //   grand cartoon celebration once the 420ms CSS View Transition settles.
    if (isChildTask && !isLastChildTask) {
      triggerDoneCelebration();
    }

    const doneCol = columns.find((c) => c.category === 'done');
    runWithViewTransition(() => {
      markIssueDoneWithUndo(issue.key, 'done', doneCol?.name, undefined, {
        targetStatusId: doneCol?.status_ids?.[0],
        allowCategoryFallback: true,
      });
    });

    if (isLastChildTask) {
      const assigneeName = (
        issue.assignee?.displayName ||
        issue.assignee?.display_name ||
        ''
      ).trim();
      if (assigneeName) {
        scheduleAllDoneCelebration({
          personName: assigneeName,
          issueKey: issue.key,
          delayMs: 450,
        });
      }
    }
  };

  return (
    <article
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={handleCardClick}
      data-testid={`issue-card-${issue.key}`}
      data-sortable-id={itemId}
      className={`group relative p-3 rounded-lg bg-[var(--jira-surface-elevated)] border transition-all shadow-sm cursor-pointer select-none touch-manipulation min-w-0 ${
        issue._optimisticState === 'pending'
          ? 'border-[var(--jira-primary)] ring-2 ring-[var(--jira-primary)]/30 animate-pulse'
          : 'border-[var(--jira-border)] hover:border-[var(--jira-primary)]/50'
      } ${isDragOverlay ? 'shadow-xl ring-2 ring-[var(--jira-primary)] cursor-grabbing' : ''}`}
    >
      <div className="flex items-center justify-between gap-2 min-w-0 mb-1.5 pointer-events-auto">
        <a
          href={taskHref}
          onClick={(e) => {
            if (shouldHandleNavigation(e)) {
              e.preventDefault();
              e.stopPropagation();
              if (!isDragging) setEditingIssue(issue);
            }
          }}
          className="flex items-center gap-1.5 shrink-0 no-underline cursor-pointer group-hover:underline"
          title={t('issue.openKey', { key: issue.key })}
        >
          <IssueTypeIcon type={issue.issue_type || issue.issueType} className="w-3.5 h-3.5 shrink-0" />
          <span
            className={`text-xs font-bold whitespace-nowrap text-[var(--jira-text-secondary)] hover:text-[var(--jira-primary)] ${
              hasBackground ? 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]' : ''
            }`}
          >
            {issue.key}
          </span>
        </a>

        <div className="flex items-center gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
          {/* Direct One-Tap Quick Action: Mark as Done */}
          {!isDone && (
            <button
              onClick={handleQuickDone}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold text-[var(--jira-action-done-text)] bg-[var(--jira-action-done-bg)] hover:bg-[var(--jira-action-done-hover)] border border-[var(--jira-action-done-border)] shadow-xs transition-all min-h-[38px] cursor-pointer touch-manipulation active:scale-95"
              title={t('issue.quickDoneTitle')}
              aria-label={t('issue.quickDoneAria', { key: issue.key })}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{t('common.done')}</span>
            </button>
          )}
        </div>
      </div>

      <p
        title={t('issue.clickToEdit', { key: issue.key })}
        className={`text-sm font-medium mb-3 line-clamp-2 break-words ${
          hasBackground ? 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]' : ''
        } ${
          isDone
            ? 'line-through text-[var(--jira-text-secondary)] opacity-75'
            : 'text-[var(--jira-text-primary)]'
        }`}
      >
        <a
          href={taskHref}
          onClick={(e) => {
            if (shouldHandleNavigation(e)) {
              e.preventDefault();
              e.stopPropagation();
              if (!isDragging) setEditingIssue(issue);
            }
          }}
          className="hover:underline no-underline text-inherit cursor-pointer"
        >
          {issue.summary}
        </a>
      </p>

      <div
        data-testid="issue-card-footer"
        className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 min-w-0 text-xs text-[var(--jira-text-secondary)]"
      >
        <div className="flex items-center gap-1.5 shrink-0">
          <PriorityIcon priority={issue.priority} />
          <span className="text-2xs font-bold uppercase whitespace-nowrap text-[var(--jira-text-secondary)]">
            {translatePriority(issue.priority)}
          </span>
        </div>

        <div
          data-testid="issue-card-metadata"
          className="flex flex-wrap items-center justify-end gap-1.5 min-w-0 ml-auto"
        >
          {dueDateStr && (
            <span
              className={`flex items-center gap-1 text-2xs font-semibold px-1.5 py-0.5 rounded border whitespace-nowrap shrink-0 ${
                isOverdue
                  ? 'bg-rose-500/15 text-rose-400 border-rose-500/30 font-bold'
                  : isExpedited
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/30 font-bold'
                  : 'bg-[var(--jira-canvas)] text-[var(--jira-text-secondary)] border-[var(--jira-border-subtle)]'
              }`}
              title={t('issue.dueDateTitle', {
                date: dueDateStr,
                suffix: isOverdue
                  ? t('issue.dueDateOverdueSuffix')
                  : isExpedited
                    ? t('issue.dueDateExpeditedSuffix')
                    : '',
              })}
            >
              <Calendar className="w-3 h-3 shrink-0" />
              <span>{dueDateStr}</span>
            </span>
          )}

          {(issue.recreate_after ?? issue.recreateAfter) && (
            <span
              className="flex items-center gap-1 text-2xs font-semibold px-1.5 py-0.5 rounded border whitespace-nowrap shrink-0 bg-[var(--jira-canvas)] text-[var(--jira-text-secondary)] border-[var(--jira-border-subtle)]"
              title={t('issue.recreateAfterTitle', {
                value: issue.recreate_after ?? issue.recreateAfter ?? '',
              })}
            >
              <RotateCw className="w-3 h-3 shrink-0" />
              <span>{issue.recreate_after ?? issue.recreateAfter}</span>
            </span>
          )}

          {isDone && (issue.updated_at || issue.updatedAt) && (() => {
            const dateStr = issue.updated_at ?? issue.updatedAt;
            try {
              const d = new Date(dateStr!);
              const timeStr = !isNaN(d.getTime())
                ? formatTime(d, { hour: '2-digit', minute: '2-digit' })
                : dateStr;
              return (
                <span
                  className="flex items-center gap-1 text-2xs font-semibold px-1.5 py-0.5 rounded border whitespace-nowrap shrink-0 bg-emerald-500/10 text-emerald-400 border-emerald-500/25"
                  title={t('issue.doneUpdatedAt', { date: dateStr ?? '' })}
                >
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  <span>{timeStr}</span>
                </span>
              );
            } catch {
              return null;
            }
          })()}
          <AssigneeAvatar assignee={issue.assignee} />
        </div>
      </div>
    </article>
  );
}
