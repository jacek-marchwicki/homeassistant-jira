import { useEffect, useState } from 'react';
import { CloudOff, RefreshCw, RotateCcw, Trash2, Wifi, WifiOff, X } from 'lucide-react';
import { useBoardStore } from '../store/boardStore.ts';
import type { OfflineOutboxItem } from '../store/boardStore.ts';
import type { JiraUser } from '../types/jira.ts';
import { TranslationKey, useTranslation, UseTranslationResult } from '../i18n/index.ts';

interface ConnectionStatusModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ACTION_LABEL_KEYS: Record<OfflineOutboxItem['action'], TranslationKey> = {
  create_issue: 'connection.actionCreate',
  update_issue: 'connection.actionUpdate',
  transition_issue: 'connection.actionTransition',
  rank_issue: 'connection.actionRank',
  delete_issue: 'connection.actionDelete',
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 text-xs py-1.5">
      <dt className="text-[var(--jira-text-secondary)]">{label}</dt>
      <dd className="text-right font-medium break-words min-w-0">{value}</dd>
    </div>
  );
}

function renderTransactionDetails(
  item: OfflineOutboxItem,
  users: JiraUser[],
  i18n: Pick<UseTranslationResult, 't' | 'translatePriority' | 'translateIssueType' | 'translateStatus'>
) {
  const { t, translatePriority, translateIssueType, translateStatus } = i18n;
  const p = item.payload || {};
  const details: string[] = [];

  if (item.action === 'transition_issue') {
    const target = p.target_status || p.target_category;
    if (target) {
      details.push(t('connection.detailStatus', { value: translateStatus(String(target)) }));
    }
  } else if (item.action === 'update_issue') {
    if (p.summary) details.push(t('connection.detailSummary', { value: String(p.summary) }));
    if (p.status_name || p.status_category) {
      details.push(
        t('connection.detailStatus', {
          value: translateStatus(String(p.status_name || p.status_category)),
        })
      );
    }
    if (p.priority) {
      details.push(t('connection.detailPriority', { value: translatePriority(String(p.priority)) }));
    }
    if (p.issue_type) {
      details.push(t('connection.detailType', { value: translateIssueType(String(p.issue_type)) }));
    }
    if (p.assignee_id !== undefined) {
      const user = users.find((u) => u.accountId === p.assignee_id);
      details.push(
        t('connection.detailAssignee', {
          value: user?.displayName || user?.display_name || String(p.assignee_id || t('common.unassigned')),
        })
      );
    }
    if (p.description !== undefined) details.push(t('connection.detailDescriptionUpdated'));
    if (p.start_date !== undefined) {
      details.push(t('connection.detailStartDate', { value: p.start_date || t('common.none') }));
    }
    if (p.due_date !== undefined) {
      details.push(t('connection.detailDueDate', { value: p.due_date || t('common.none') }));
    }
  } else if (item.action === 'create_issue') {
    if (p.summary) details.push(t('connection.detailSummary', { value: String(p.summary) }));
    if (p.issue_type) {
      details.push(t('connection.detailType', { value: translateIssueType(String(p.issue_type)) }));
    }
    if (p.priority) {
      details.push(t('connection.detailPriority', { value: translatePriority(String(p.priority)) }));
    }
    if (p.assignee_id) {
      const user = users.find((u) => u.accountId === p.assignee_id);
      details.push(
        t('connection.detailAssignee', {
          value: user?.displayName || user?.display_name || String(p.assignee_id),
        })
      );
    }
  } else if (item.action === 'rank_issue') {
    if (p.rank_before_key && p.rank_after_key) {
      details.push(
        t('connection.detailReorderBetween', {
          after: String(p.rank_after_key),
          before: String(p.rank_before_key),
        })
      );
    } else if (p.rank_before_key) {
      details.push(t('connection.detailMoveBefore', { key: String(p.rank_before_key) }));
    } else if (p.rank_after_key) {
      details.push(t('connection.detailMoveAfter', { key: String(p.rank_after_key) }));
    } else {
      details.push(t('connection.detailReorderPosition'));
    }
  } else if (item.action === 'delete_issue') {
    details.push(t('connection.detailDeleteTask', { key: item.issueKey || '' }).trim());
  }

  if (details.length === 0) {
    return null;
  }

  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] text-[var(--jira-text-secondary)]">
      {details.map((d, i) => (
        <span
          key={i}
          className="inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--jira-surface)] border border-[var(--jira-border)]"
        >
          {d}
        </span>
      ))}
    </div>
  );
}

export function ConnectionStatusModal({ isOpen, onClose }: ConnectionStatusModalProps) {
  const wsConnected = useBoardStore((s) => s.wsConnected);
  const syncStatus = useBoardStore((s) => s.syncStatus);
  const syncError = useBoardStore((s) => s.syncError);
  const outbox = useBoardStore((s) => s.offlineOutbox);
  const details = useBoardStore((s) => s.connectionDetails);
  const availableUsers = useBoardStore((s) => s.availableUsers);
  const removePendingTransaction = useBoardStore((s) => s.removePendingTransaction);
  const clearLocalDataAndRefetch = useBoardStore((s) => s.clearLocalDataAndRefetch);
  const flushOfflineQueue = useBoardStore((s) => s.flushOfflineQueue);
  const i18n = useTranslation();
  const { t, formatTime: formatLocalizedTime } = i18n;

  const formatTime = (ts: number | null): string =>
    ts ? formatLocalizedTime(new Date(ts)) : '—';

  const [now, setNow] = useState(() => Date.now());
  const [isClearing, setIsClearing] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isOpen]);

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

  const retrySeconds =
    !wsConnected && details.nextRetryAt
      ? Math.max(0, Math.ceil((details.nextRetryAt - now) / 1000))
      : null;
  const StatusIcon = wsConnected ? Wifi : WifiOff;

  const handleClearLocalData = async () => {
    setIsClearing(true);
    try {
      await clearLocalDataAndRefetch();
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="connection-modal-title"
      className="fixed inset-0 z-50 flex sm:items-center sm:justify-center sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-md bg-[var(--jira-surface)] border-0 sm:border border-[var(--jira-border)] rounded-none sm:rounded-xl shadow-none sm:shadow-2xl p-4 sm:p-6 pt-[calc(1rem+env(safe-area-inset-top,0px))] sm:pt-6 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] sm:pb-6 relative overflow-y-auto overscroll-contain text-[var(--jira-text-primary)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 sm:pb-4 border-b border-[var(--jira-border)]">
          <div className="flex items-center gap-2.5">
            <div
              className={`p-2 rounded-lg ${
                wsConnected
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : 'bg-amber-500/15 text-amber-500'
              }`}
            >
              <StatusIcon className="w-5 h-5" />
            </div>
            <h2 id="connection-modal-title" className="text-base sm:text-lg font-bold">
              {wsConnected ? t('connection.connected') : t('connection.reconnecting')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-1.5 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <section className="mt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--jira-text-secondary)]">
            {t('connection.liveHeading')}
          </h3>
          <p className="text-xs mt-1.5 text-[var(--jira-text-secondary)]">
            {wsConnected
              ? t('connection.liveOnlineDesc')
              : t('connection.liveOfflineDesc')}
          </p>
          <dl className="mt-2 divide-y divide-[var(--jira-border)]">
            {!wsConnected && (
              <Row
                label={t('connection.nextAttempt')}
                value={
                  retrySeconds === null
                    ? t('connection.connecting')
                    : retrySeconds === 0
                      ? t('connection.retryingNow')
                      : t('connection.retryingIn', { seconds: retrySeconds })
                }
              />
            )}
            {!wsConnected && details.retryAttempt > 0 && (
              <Row label={t('connection.failedAttempts')} value={String(details.retryAttempt)} />
            )}
            {!wsConnected && (
              <Row label={t('connection.cause')} value={details.lastError ?? t('common.unknown')} />
            )}
            <Row label={t('connection.lastConnected')} value={formatTime(details.lastConnectedAt)} />
            <Row label={t('connection.lastDisconnected')} value={formatTime(details.lastDisconnectedAt)} />
          </dl>
        </section>

        <section className="mt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--jira-text-secondary)] flex items-center gap-1.5">
            {syncStatus === 'syncing' ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : syncStatus === 'offline' ? (
              <CloudOff className="w-3.5 h-3.5 text-amber-500" />
            ) : null}
            {t('connection.pendingHeading', { count: outbox.length })}
          </h3>
          {syncError && (
            <p className="text-xs mt-1.5 text-amber-500">
              {t('connection.lastSyncError', { error: syncError })}
            </p>
          )}
          {outbox.length > 0 && (
            <button
              type="button"
              data-testid="retry-sync-button"
              onClick={() => void flushOfflineQueue()}
              disabled={syncStatus === 'syncing'}
              className="mt-2 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-semibold bg-[var(--jira-surface-hover)] border border-[var(--jira-border)] hover:bg-[var(--jira-border)] transition-colors cursor-pointer disabled:opacity-50 min-h-[36px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
              <span>
                {syncStatus === 'syncing'
                  ? t('connection.syncingEllipsis')
                  : t('connection.syncNow')}
              </span>
            </button>
          )}
          {outbox.length === 0 ? (
            <p className="text-xs mt-1.5 text-[var(--jira-text-secondary)]">
              {t('connection.nothingPending')}
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {outbox.map((item) => (
                <li
                  key={item.id}
                  className="p-2.5 rounded-lg bg-[var(--jira-canvas)] border border-[var(--jira-border)]"
                >
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold">{t(ACTION_LABEL_KEYS[item.action])}</span>
                        <span className="text-[var(--jira-text-secondary)]">
                          {item.issueKey ?? t('connection.newIssue')} · {formatTime(item.createdAt)}
                        </span>
                      </div>
                      {renderTransactionDetails(item, availableUsers, i18n)}
                    </div>
                    <button
                      type="button"
                      onClick={() => removePendingTransaction(item.id)}
                      aria-label={t('connection.removeTxAria', { id: item.id })}
                      title={t('connection.removeTxTitle')}
                      className="p-1.5 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md text-[var(--jira-text-secondary)] hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-6 pt-4 border-t border-[var(--jira-border)]">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--jira-text-secondary)]">
            {t('connection.resetHeading')}
          </h3>
          <p className="text-xs mt-1 text-[var(--jira-text-secondary)]">
            {t('connection.resetDescription')}
          </p>
          <button
            type="button"
            data-testid="clear-local-data-button"
            onClick={handleClearLocalData}
            disabled={isClearing}
            className="w-full mt-3 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/30 transition-colors cursor-pointer disabled:opacity-50 min-h-[44px]"
          >
            {isClearing ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <RotateCcw className="w-4 h-4" />
            )}
            <span>
              {isClearing ? t('connection.clearing') : t('connection.clearAndRefetch')}
            </span>
          </button>
        </section>
      </div>
    </div>
  );
}
