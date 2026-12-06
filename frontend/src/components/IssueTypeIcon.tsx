import { Bookmark, CheckSquare, CircleDot, CornerDownRight, Zap } from 'lucide-react';
import { JiraIssueType } from '../types/jira.ts';
import { useTranslation } from '../i18n/index.ts';

interface IssueTypeIconProps {
  type?: JiraIssueType | string;
  className?: string;
}

export function IssueTypeIcon({ type = 'task', className = 'w-4 h-4' }: IssueTypeIconProps) {
  const { t } = useTranslation();
  const normalized = (type || 'task').toLowerCase();

  if (normalized === 'epic') {
    const label = t('issueType.epic');
    return (
      <span
        title={label}
        aria-label={label}
        className="inline-flex items-center justify-center text-purple-500"
      >
        <Zap className={className} />
      </span>
    );
  }

  if (normalized === 'story') {
    const label = t('issueType.story');
    return (
      <span
        title={label}
        aria-label={label}
        className="inline-flex items-center justify-center text-emerald-500"
      >
        <Bookmark className={className} />
      </span>
    );
  }

  if (normalized === 'bug') {
    const label = t('issueType.bug');
    return (
      <span
        title={label}
        aria-label={label}
        className="inline-flex items-center justify-center text-red-500"
      >
        <CircleDot className={className} />
      </span>
    );
  }

  if (normalized === 'subtask' || normalized === 'sub-task') {
    const label = t('issueType.subtaskHyphenated');
    return (
      <span
        title={label}
        aria-label={label}
        className="inline-flex items-center justify-center text-cyan-400"
      >
        <CornerDownRight className={className} />
      </span>
    );
  }

  // Default: Task
  const label = t('issueType.task');
  return (
    <span
      title={label}
      aria-label={label}
      className="inline-flex items-center justify-center text-blue-500"
    >
      <CheckSquare className={className} />
    </span>
  );
}
