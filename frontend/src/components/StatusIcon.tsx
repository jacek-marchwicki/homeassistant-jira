import { Circle, Clock, Eye, CheckCircle2, AlertCircle, Inbox } from 'lucide-react';
import { JiraStatusCategory } from '../types/jira.ts';
import { useTranslation } from '../i18n/index.ts';

export interface StatusIconProps {
  category?: JiraStatusCategory | string;
  statusName?: string;
  className?: string;
}

export function StatusIcon({ category, statusName, className }: StatusIconProps) {
  const { t } = useTranslation();
  const normCat = (category || '').toLowerCase();
  const normName = (statusName || '').toLowerCase();

  if (
    normCat === 'done' ||
    ((!normCat || normCat === 'unknown') &&
      (normName.includes('done') ||
        normName.includes('complete') ||
        normName.includes('closed') ||
        normName === 'gotowe' ||
        normName.includes('ukończ') ||
        normName.includes('zrobione')))
  ) {
    const label = t('status.iconLabel', { status: t('status.done') });
    return (
      <span title={label} className="inline-flex items-center shrink-0">
        <CheckCircle2
          className={className || 'w-3.5 h-3.5 text-[var(--jira-status-done)] shrink-0'}
          aria-label={label}
        />
      </span>
    );
  }

  if (
    normCat === 'in_review' ||
    normCat === 'inreview' ||
    normName.includes('review') ||
    normName.includes('przegląd') ||
    normName.includes('przeglad') ||
    normName.includes('qa')
  ) {
    const label = t('status.iconLabel', { status: t('status.inReview') });
    return (
      <span title={label} className="inline-flex items-center shrink-0">
        <Eye
          className={className || 'w-3.5 h-3.5 text-[var(--jira-status-inreview)] shrink-0'}
          aria-label={label}
        />
      </span>
    );
  }

  if (
    normCat === 'inprogress' ||
    normName.includes('progress') ||
    normName.includes('working') ||
    normName.includes('doing') ||
    normName.includes('w toku') ||
    normName.includes('w trakcie')
  ) {
    const label = t('status.iconLabel', { status: t('status.inProgress') });
    return (
      <span title={label} className="inline-flex items-center shrink-0">
        <Clock
          className={className || 'w-3.5 h-3.5 text-[var(--jira-status-inprogress)] shrink-0'}
          aria-label={label}
        />
      </span>
    );
  }

  if (
    normCat === 'blocked' ||
    normName.includes('blocked') ||
    normName.includes('halted') ||
    normName.includes('zablok') ||
    normName.includes('blokad')
  ) {
    const label = t('status.iconLabel', { status: t('status.blocked') });
    return (
      <span title={label} className="inline-flex items-center shrink-0">
        <AlertCircle
          className={className || 'w-3.5 h-3.5 text-[var(--jira-status-blocked)] shrink-0'}
          aria-label={label}
        />
      </span>
    );
  }

  if (normName.includes('backlog')) {
    const label = t('status.iconLabel', { status: t('status.backlog') });
    return (
      <span title={label} className="inline-flex items-center shrink-0">
        <Inbox
          className={className || 'w-3.5 h-3.5 text-[var(--jira-status-todo)] shrink-0'}
          aria-label={label}
        />
      </span>
    );
  }

  const label = t('status.iconLabel', { status: t('status.todo') });
  return (
    <span title={label} className="inline-flex items-center shrink-0">
      <Circle
        className={className || 'w-3.5 h-3.5 text-[var(--jira-status-todo)] shrink-0'}
        aria-label={label}
      />
    </span>
  );
}
