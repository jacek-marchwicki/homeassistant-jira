import {
  ChevronsUp,
  ChevronUp,
  ArrowRight,
  ArrowDown,
  ChevronsDown,
} from 'lucide-react';
import { JiraPriority } from '../types/jira.ts';
import { useTranslation } from '../i18n/index.ts';

export interface PriorityIconProps {
  priority: JiraPriority | string;
  className?: string;
}

export function PriorityIcon({ priority, className }: PriorityIconProps) {
  const { t } = useTranslation();
  const norm = (priority || 'medium').toLowerCase();

  switch (norm) {
    case 'highest':
      return (
        <span title={t('issue.priorityLabel', { priority: t('priority.highest') })} className="inline-flex items-center shrink-0">
          <ChevronsUp
            className={className || 'w-4 h-4 text-[var(--jira-priority-highest)] shrink-0'}
            aria-label={t('priority.highestAria')}
          />
        </span>
      );
    case 'high':
      return (
        <span title={t('issue.priorityLabel', { priority: t('priority.high') })} className="inline-flex items-center shrink-0">
          <ChevronUp
            className={className || 'w-4 h-4 text-[var(--jira-priority-high)] shrink-0'}
            aria-label={t('priority.highAria')}
          />
        </span>
      );
    case 'medium':
      return (
        <span title={t('issue.priorityLabel', { priority: t('priority.medium') })} className="inline-flex items-center shrink-0">
          <ArrowRight
            className={className || 'w-4 h-4 text-[var(--jira-priority-medium)] shrink-0'}
            aria-label={t('priority.mediumAria')}
          />
        </span>
      );
    case 'lowest':
      return (
        <span title={t('issue.priorityLabel', { priority: t('priority.lowest') })} className="inline-flex items-center shrink-0">
          <ChevronsDown
            className={className || 'w-4 h-4 text-[var(--jira-priority-lowest)] shrink-0'}
            aria-label={t('priority.lowestAria')}
          />
        </span>
      );
    case 'low':
    default:
      return (
        <span title={t('issue.priorityLabel', { priority: t('priority.low') })} className="inline-flex items-center shrink-0">
          <ArrowDown
            className={className || 'w-4 h-4 text-[var(--jira-priority-low)] shrink-0'}
            aria-label={t('priority.lowAria')}
          />
        </span>
      );
  }
}
