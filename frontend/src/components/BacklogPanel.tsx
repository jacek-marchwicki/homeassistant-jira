import { ChevronDown, ChevronUp, ExternalLink, ListTodo } from 'lucide-react';
import { useBoardStore } from '../store/boardStore.ts';
import { JiraIssue } from '../types/jira.ts';
import { BacklogList } from './BacklogList.tsx';
import { buildHref, shouldHandleNavigation } from '../utils/navigation.ts';
import { useTranslation } from '../i18n/index.ts';

interface BacklogPanelProps {
  issues: JiraIssue[];
  isHighlighted?: boolean;
  now?: Date;
}

export function BacklogPanel({ issues, isHighlighted = false, now }: BacklogPanelProps) {
  const { isBacklogExpandedOnBoard, toggleBacklogExpandedOnBoard, setCurrentView } =
    useBoardStore();
  const { t, tp } = useTranslation();

  return (
    <section
      data-testid="backlog-panel"
      className="mt-6 rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)]/80 backdrop-blur shadow-sm overflow-hidden"
    >
      {/* Panel Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[var(--jira-border-subtle)] bg-[var(--jira-surface-elevated)]/50">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-[var(--jira-primary)]/15 text-[var(--jira-primary)]">
            <ListTodo className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-[var(--jira-text-primary)]">{t('header.backlog')}</h2>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-[var(--jira-canvas)] border border-[var(--jira-border-subtle)] text-[var(--jira-text-secondary)]">
                {tp('plural.issue', issues.length)}
              </span>
            </div>
            <p className="text-2xs text-[var(--jira-text-muted)]">
              {t('backlog.panelSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Switch to Dedicated Backlog View */}
          <a
            href={buildHref({ kind: 'view', view: 'backlog' })}
            role="button"
            onClick={(e) => {
              if (shouldHandleNavigation(e)) {
                e.preventDefault();
                setCurrentView('backlog');
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)] border border-[var(--jira-border)] transition-colors min-h-[36px] cursor-pointer select-none no-underline"
            title={t('backlog.openFullViewTitle')}
            aria-label={t('backlog.openFullViewAria')}
          >
            <span>{t('backlog.openBacklogView')}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          {/* Toggle Expand / Collapse */}
          <button
            onClick={toggleBacklogExpandedOnBoard}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--jira-primary)]/10 text-[var(--jira-primary)] hover:bg-[var(--jira-primary)]/20 border border-[var(--jira-primary)]/25 transition-colors min-h-[36px] cursor-pointer"
            aria-expanded={isBacklogExpandedOnBoard}
            aria-label={isBacklogExpandedOnBoard ? t('backlog.collapseListAria') : t('backlog.expandListAria')}
          >
            {isBacklogExpandedOnBoard ? (
              <>
                <span>{t('backlog.hideList')}</span>
                <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                <span>{t('backlog.showList', { count: issues.length })}</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Expanded Backlog Issue List */}
      {isBacklogExpandedOnBoard && (
        <div className="p-3">
          <BacklogList
            id="panel-backlog-list"
            type="backlog"
            issues={issues}
            now={now}
            emptyMessage={t('backlog.panelEmpty')}
            isHighlighted={isHighlighted}
          />
        </div>
      )}
    </section>
  );
}
