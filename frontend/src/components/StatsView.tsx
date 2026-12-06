import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  Repeat,
  UserX,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { AssigneeAvatar } from './AssigneeAvatar.tsx';
import { JiraUser, StatsPeriod, TaskStatsResponse } from '../types/jira.ts';
import { getApiUrl } from '../utils/paths.ts';
import {
  canNavigateNext,
  clampAnchorDateToPresent,
  computeLocalPeriodRange,
  computeSharePercent,
  formatAnchorDate,
  isCurrentPeriod,
  shiftAnchorDate,
} from '../utils/statsUtils.ts';
import { useTranslation } from '../i18n/index.ts';

export interface StatsViewProps {
  /** Optional initial anchor date (YYYY-MM-DD), useful for deterministic testing. */
  initialDate?: string;
  /** Optional reference 'today' Date for deterministic current/future boundary checks in tests. */
  today?: Date;
}

export function StatsView({ initialDate, today }: StatsViewProps = {}) {
  const { t, tp, locale } = useTranslation();
  const getToday = useCallback(() => today ?? new Date(), [today]);

  const [period, setPeriod] = useState<StatsPeriod>('month');
  const [anchorDate, setAnchorDate] = useState<string>(() =>
    clampAnchorDateToPresent('month', initialDate || formatAnchorDate(today ?? new Date()), today ?? new Date())
  );
  const [selectedAssigneeId, setSelectedAssigneeId] = useState<string | null>(null);
  const [recurringOnly, setRecurringOnly] = useState<boolean>(false);

  const [stats, setStats] = useState<TaskStatsResponse | null>(null);
  const [availableAssignees, setAvailableAssignees] = useState<JiraUser[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [retryCounter, setRetryCounter] = useState<number>(0);
  const requestIdRef = useRef<number>(0);

  // Track browser online/offline transitions live (feature is strictly online-only)
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setRetryCounter((c) => c + 1);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const fetchStats = useCallback(
    async (signal: AbortSignal, requestId: number) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setIsOnline(false);
        setIsLoading(false);
        setError(t('stats.offlineError'));
        return;
      }

      setIsLoading(true);
      setError(null);

      const params = new URLSearchParams();
      params.set('period', period);
      params.set('date', anchorDate);
      if (selectedAssigneeId) {
        params.set('assignee_id', selectedAssigneeId);
      }

      try {
        const res = await fetch(getApiUrl(`/api/stats?${params.toString()}`), {
          credentials: 'include',
          signal,
        });
        if (!res.ok) {
          let detail = t('stats.httpError', { status: res.status });
          try {
            const body = await res.json();
            if (body && typeof body.detail === 'string' && body.detail.trim()) {
              detail = body.detail;
            }
          } catch {
            // ignore non-json body
          }
          throw new Error(detail);
        }
        const data = (await res.json()) as TaskStatsResponse;
        if (!signal.aborted && requestId === requestIdRef.current) {
          setStats(data);
          if (Array.isArray(data.available_assignees)) {
            setAvailableAssignees(data.available_assignees);
          }
          setIsLoading(false);
          setError(null);
        }
      } catch (err) {
        if (signal.aborted || requestId !== requestIdRef.current) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : t('stats.connectError');
        setError(msg);
        setIsLoading(false);
      }
    },
    [period, anchorDate, selectedAssigneeId, t]
  );

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    if (!isOnline) {
      setIsLoading(false);
      return;
    }
    const controller = new AbortController();
    void fetchStats(controller.signal, requestId);
    return () => controller.abort();
  }, [fetchStats, isOnline, retryCounter]);

  const localPeriod = useMemo(
    () => computeLocalPeriodRange(period, anchorDate, locale),
    [period, anchorDate, locale]
  );

  const referenceNow = getToday();
  const onCurrentPeriod = isCurrentPeriod(anchorDate, period, referenceNow);
  const canGoNext = canNavigateNext(period, anchorDate, referenceNow);

  const handlePeriodChange = (nextPeriod: StatsPeriod) => {
    setPeriod(nextPeriod);
    setAnchorDate((current) => clampAnchorDateToPresent(nextPeriod, current, getToday()));
  };

  const handlePrevPeriod = () => {
    setAnchorDate((current) => shiftAnchorDate(current, period, -1));
  };

  const handleNextPeriod = () => {
    setAnchorDate((current) => {
      const now = getToday();
      if (!canNavigateNext(period, current, now)) {
        return current;
      }
      const shifted = shiftAnchorDate(current, period, 1);
      return clampAnchorDateToPresent(period, shifted, now);
    });
  };

  const handleCurrentPeriod = () => {
    setAnchorDate(formatAnchorDate(getToday()));
  };

  const visibleTasks = useMemo(() => {
    if (!stats) return [];
    if (!recurringOnly) return stats.task_counts;
    return stats.task_counts.filter((t) => t.is_recurring);
  }, [stats, recurringOnly]);

  const visiblePeople = useMemo(() => {
    if (!stats) return [];
    if (!recurringOnly) return stats.by_assignee;
    return stats.by_assignee
      .filter((p) => p.recurring_completed > 0)
      .sort((a, b) => b.recurring_completed - a.recurring_completed);
  }, [stats, recurringOnly]);

  const maxPersonCount = useMemo(() => {
    if (visiblePeople.length === 0) return 1;
    return Math.max(
      1,
      ...visiblePeople.map((p) => (recurringOnly ? p.recurring_completed : p.total_completed))
    );
  }, [visiblePeople, recurringOnly]);

  const handleRetry = () => {
    if (typeof navigator !== 'undefined') {
      setIsOnline(navigator.onLine !== false);
    }
    setRetryCounter((c) => c + 1);
  };

  const recurringShare = stats
    ? computeSharePercent(stats.recurring_completed, stats.total_completed)
    : 0;
  const oneOffShare = stats
    ? computeSharePercent(stats.one_off_completed, stats.total_completed)
    : 0;

  const showOfflineOrError = !isOnline || Boolean(error);

  return (
    <main
      className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-[calc(2rem+env(safe-area-inset-bottom,0px))]"
      aria-label={t('stats.title')}
      data-testid="stats-view"
    >
      {/* Top Controls Card */}
      <section className="rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] p-3 sm:p-4 shadow-sm">
        {/* Title Row + Period Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-[var(--jira-primary)]/15 text-[var(--jira-primary)] shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg sm:text-xl font-bold text-[var(--jira-text-primary)] tracking-tight">
                  {t('stats.title')}
                </h2>
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-2xs font-medium border border-[var(--jira-border)] bg-[var(--jira-canvas)] text-[var(--jira-text-secondary)]"
                  title={t('stats.onlineOnlyTitle')}
                >
                  <Wifi className="w-3 h-3 text-[var(--jira-primary)]" />
                  <span>{t('stats.onlineOnly')}</span>
                </span>
              </div>
              <p className="text-xs text-[var(--jira-text-secondary)] mt-0.5">
                {t('stats.subtitle')}
              </p>
            </div>
          </div>

          {/* Period Toggle: Week vs Month */}
          <div
            className="inline-flex items-center p-1 rounded-lg border border-[var(--jira-border)] bg-[var(--jira-canvas)] shrink-0"
            role="group"
            aria-label={t('stats.periodGroupAria')}
          >
            <button
              type="button"
              onClick={() => handlePeriodChange('week')}
              aria-pressed={period === 'week'}
              data-testid="stats-period-week"
              className={`min-h-[44px] px-4 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                period === 'week'
                  ? 'bg-[var(--jira-primary)] text-white shadow-xs'
                  : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
              }`}
            >
              {t('stats.week')}
            </button>
            <button
              type="button"
              onClick={() => handlePeriodChange('month')}
              aria-pressed={period === 'month'}
              data-testid="stats-period-month"
              className={`min-h-[44px] px-4 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                period === 'month'
                  ? 'bg-[var(--jira-primary)] text-white shadow-xs'
                  : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
              }`}
            >
              {t('stats.month')}
            </button>
          </div>
        </div>

        {/* Date Range Navigation */}
        <div className="mt-3 pt-3 border-t border-[var(--jira-border)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handlePrevPeriod}
              aria-label={period === 'week' ? t('stats.prevWeek') : t('stats.prevMonth')}
              title={period === 'week' ? t('stats.prevWeek') : t('stats.prevMonth')}
              data-testid="stats-prev-period"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-[var(--jira-border)] bg-[var(--jira-canvas)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)] transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 px-3 min-h-[44px] rounded-lg bg-[var(--jira-canvas)] border border-[var(--jira-border)]">
              <Calendar className="w-4 h-4 text-[var(--jira-primary)] shrink-0" />
              <span
                className="text-sm font-semibold text-[var(--jira-text-primary)] whitespace-nowrap"
                data-testid="stats-period-label"
              >
                {localPeriod.label}
              </span>
            </div>

            <button
              type="button"
              onClick={handleNextPeriod}
              disabled={!canGoNext}
              aria-label={period === 'week' ? t('stats.nextWeek') : t('stats.nextMonth')}
              title={
                canGoNext
                  ? period === 'week'
                    ? t('stats.nextWeek')
                    : t('stats.nextMonth')
                  : period === 'week'
                    ? t('stats.cannotNextWeek')
                    : t('stats.cannotNextMonth')
              }
              data-testid="stats-next-period"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-[var(--jira-border)] bg-[var(--jira-canvas)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[var(--jira-canvas)] disabled:hover:text-[var(--jira-text-secondary)]"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            {!onCurrentPeriod && (
              <button
                type="button"
                onClick={handleCurrentPeriod}
                data-testid="stats-current-period"
                className="min-h-[44px] px-3 rounded-lg border border-[var(--jira-primary)]/40 bg-[var(--jira-primary)]/10 text-[var(--jira-primary)] hover:bg-[var(--jira-primary)] hover:text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                {t('stats.current')}
              </button>
            )}
          </div>

          {/* All Tasks vs Recurring Only Toggle */}
          <div
            className="inline-flex items-center p-1 rounded-lg border border-[var(--jira-border)] bg-[var(--jira-canvas)]"
            role="group"
            aria-label={t('stats.recurrenceGroupAria')}
          >
            <button
              type="button"
              onClick={() => setRecurringOnly(false)}
              aria-pressed={!recurringOnly}
              data-testid="stats-filter-all-tasks"
              className={`min-h-[44px] px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                !recurringOnly
                  ? 'bg-[var(--jira-surface-elevated)] text-[var(--jira-text-primary)] shadow-xs'
                  : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
              }`}
            >
              {t('stats.allTasks')}
            </button>
            <button
              type="button"
              onClick={() => setRecurringOnly(true)}
              aria-pressed={recurringOnly}
              data-testid="stats-filter-recurring-only"
              className={`min-h-[44px] px-3 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                recurringOnly
                  ? 'bg-[var(--jira-primary)] text-white shadow-xs'
                  : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
              <span>{t('stats.recurringOnly')}</span>
            </button>
          </div>
        </div>

        {/* Person Selector Bar */}
        <div
          className="mt-3 pt-3 border-t border-[var(--jira-border)] flex items-center gap-2 overflow-x-auto no-scrollbar"
          role="group"
          aria-label={t('stats.filterByPersonAria')}
        >
          <button
            type="button"
            onClick={() => setSelectedAssigneeId(null)}
            aria-pressed={selectedAssigneeId === null}
            data-testid="stats-person-all"
            className={`min-h-[44px] px-3.5 rounded-full border text-xs font-semibold inline-flex items-center gap-2 shrink-0 transition-colors cursor-pointer ${
              selectedAssigneeId === null
                ? 'bg-[var(--jira-primary)] border-[var(--jira-primary)] text-white shadow-xs'
                : 'bg-[var(--jira-canvas)] border-[var(--jira-border)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>{t('stats.allPeople')}</span>
          </button>

          {availableAssignees.map((person) => {
            const accId = person.account_id || person.accountId || '';
            const name = person.display_name || person.displayName || t('common.unknown');
            if (!accId) return null;
            const isSelected = selectedAssigneeId === accId;
            return (
              <button
                key={accId}
                type="button"
                onClick={() => setSelectedAssigneeId(accId)}
                aria-pressed={isSelected}
                data-testid={`stats-person-${accId}`}
                className={`min-h-[44px] pl-2 pr-3.5 rounded-full border text-xs font-semibold inline-flex items-center gap-2 shrink-0 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--jira-primary)] border-[var(--jira-primary)] text-white shadow-xs'
                    : 'bg-[var(--jira-canvas)] border-[var(--jira-border)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)]'
                }`}
              >
                <AssigneeAvatar assignee={person} sizeClassName="w-6 h-6 shrink-0" />
                <span className="whitespace-nowrap">{name}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setSelectedAssigneeId('unassigned')}
            aria-pressed={selectedAssigneeId === 'unassigned'}
            data-testid="stats-person-unassigned"
            className={`min-h-[44px] px-3.5 rounded-full border text-xs font-semibold inline-flex items-center gap-2 shrink-0 transition-colors cursor-pointer ${
              selectedAssigneeId === 'unassigned'
                ? 'bg-[var(--jira-primary)] border-[var(--jira-primary)] text-white shadow-xs'
                : 'bg-[var(--jira-canvas)] border-[var(--jira-border)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)]'
            }`}
          >
            <UserX className="w-4 h-4" />
            <span>{t('common.unassigned')}</span>
          </button>
        </div>
      </section>

      {/* Main Content Area */}
      {showOfflineOrError ? (
        <section
          role="alert"
          data-testid="stats-offline-state"
          className="mt-6 rounded-xl border border-amber-500/30 bg-[var(--jira-surface)] p-6 sm:p-8 flex flex-col items-center text-center gap-3 shadow-sm"
        >
          <div className="p-3 rounded-2xl bg-amber-500/15 text-amber-400">
            <WifiOff className="w-8 h-8" />
          </div>
          <h3 className="text-base sm:text-lg font-bold text-[var(--jira-text-primary)]">
            {t('stats.offlineTitle')}
          </h3>
          <p className="text-xs sm:text-sm text-[var(--jira-text-secondary)] max-w-md">
            {t('stats.offlineDescription')}
          </p>
          {error && isOnline && (
            <p className="text-xs text-red-400 max-w-md" data-testid="stats-error-detail">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={handleRetry}
            aria-label={t('stats.retryAria')}
            data-testid="stats-retry-button"
            className="mt-2 min-h-[44px] px-5 rounded-lg bg-[var(--jira-primary)] hover:bg-[var(--jira-primary-hover)] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer shadow-sm"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{t('common.retry')}</span>
          </button>
        </section>
      ) : isLoading ? (
        <section
          role="status"
          aria-live="polite"
          data-testid="stats-loading"
          className="mt-6 rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] p-10 flex flex-col items-center justify-center gap-3 text-center"
        >
          <Loader2 className="w-8 h-8 animate-spin text-[var(--jira-primary)]" />
          <p className="text-sm font-medium text-[var(--jira-text-secondary)]">
            {t('stats.loading')}
          </p>
        </section>
      ) : stats ? (
        <div className="mt-5 space-y-5 relative">
          {/* Summary KPI Cards */}
          <section
            aria-label={t('stats.summaryMetricsAria')}
            className="grid grid-cols-1 sm:grid-cols-3 gap-3"
          >
            <div
              className="rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] p-4 shadow-sm"
              data-testid="kpi-total-done"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--jira-text-secondary)]">
                  {t('stats.totalDone')}
                </span>
                <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              </div>
              <div className="mt-2 text-2xl sm:text-3xl font-bold text-[var(--jira-text-primary)] tabular-nums">
                {stats.total_completed}
              </div>
              <p className="mt-1 text-xs text-[var(--jira-text-muted)]">
                {localPeriod.startDate} – {localPeriod.endDate}
              </p>
            </div>

            <div
              className={`rounded-xl border p-4 shadow-sm transition-colors ${
                recurringOnly
                  ? 'border-[var(--jira-primary)] bg-[var(--jira-primary)]/10'
                  : 'border-[var(--jira-border)] bg-[var(--jira-surface)]'
              }`}
              data-testid="kpi-recurring-done"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--jira-text-secondary)]">
                  {t('stats.recurringDone')}
                </span>
                <Repeat className="w-5 h-5 text-[var(--jira-primary)]" />
              </div>
              <div className="mt-2 text-2xl sm:text-3xl font-bold text-[var(--jira-text-primary)] tabular-nums">
                {stats.recurring_completed}
              </div>
              <p className="mt-1 text-xs text-[var(--jira-text-secondary)]">
                {t('stats.percentOfCompleted', { percent: recurringShare })}
              </p>
            </div>

            <div
              className="rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] p-4 shadow-sm"
              data-testid="kpi-oneoff-done"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--jira-text-secondary)]">
                  {t('stats.oneOffDone')}
                </span>
                <CheckSquare className="w-5 h-5 text-purple-400" />
              </div>
              <div className="mt-2 text-2xl sm:text-3xl font-bold text-[var(--jira-text-primary)] tabular-nums">
                {stats.one_off_completed}
              </div>
              <p className="mt-1 text-xs text-[var(--jira-text-secondary)]">
                {t('stats.percentOfCompleted', { percent: oneOffShare })}
              </p>
            </div>
          </section>

          {/* Person Comparison (when viewing All People) */}
          {selectedAssigneeId === null && visiblePeople.length > 0 && (
            <section
              aria-labelledby="stats-by-person-heading"
              className="rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] p-4 shadow-sm"
              data-testid="stats-by-person"
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3
                  id="stats-by-person-heading"
                  className="text-sm sm:text-base font-bold text-[var(--jira-text-primary)]"
                >
                  {t('stats.completedByPerson')}
                </h3>
                <span className="text-xs text-[var(--jira-text-secondary)]">
                  {t('stats.tapToFilter')}
                </span>
              </div>

              <div className="space-y-2.5">
                {visiblePeople.map((person) => {
                  const shownCount = recurringOnly
                    ? person.recurring_completed
                    : person.total_completed;
                  const barWidth = Math.max(4, Math.round((shownCount / maxPersonCount) * 100));
                  const recWidth =
                    shownCount > 0
                      ? Math.round((person.recurring_completed / shownCount) * 100)
                      : 0;
                  const targetFilter = person.account_id || 'unassigned';

                  return (
                    <button
                      key={person.account_id || person.display_name}
                      type="button"
                      onClick={() => setSelectedAssigneeId(targetFilter)}
                      className="w-full text-left rounded-lg border border-[var(--jira-border)] bg-[var(--jira-canvas)] hover:bg-[var(--jira-surface-hover)] p-3 transition-colors cursor-pointer min-h-[44px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <AssigneeAvatar
                            assignee={
                              person.account_id
                                ? {
                                    account_id: person.account_id,
                                    display_name: person.display_name,
                                    avatar_url: person.avatar_url || undefined,
                                  }
                                : null
                            }
                            sizeClassName="w-7 h-7 shrink-0"
                          />
                          <span className="text-sm font-semibold text-[var(--jira-text-primary)] truncate">
                            {person.display_name}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-xs tabular-nums">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--jira-primary)]/15 text-[var(--jira-primary)] font-semibold">
                            <Repeat className="w-3 h-3" />
                            <span>{person.recurring_completed}</span>
                          </span>
                          {!recurringOnly && (
                            <span className="text-[var(--jira-text-secondary)] font-medium">
                              {t('stats.oneOffCount', { count: person.one_off_completed })}
                            </span>
                          )}
                          <span className="text-sm font-bold text-[var(--jira-text-primary)] min-w-[2.25rem] text-right">
                            {shownCount}×
                          </span>
                        </div>
                      </div>

                      {/* Horizontal comparison bar */}
                      <div className="mt-2 h-2 w-full rounded-full bg-[var(--jira-surface)] overflow-hidden">
                        <div
                          className="h-full rounded-full flex overflow-hidden transition-all duration-300"
                          style={{ width: `${barWidth}%` }}
                        >
                          <div
                            className="h-full bg-[var(--jira-primary)]"
                            style={{ width: `${recurringOnly ? 100 : recWidth}%` }}
                          />
                          {!recurringOnly && recWidth < 100 && (
                            <div
                              className="h-full bg-purple-400/80"
                              style={{ width: `${100 - recWidth}%` }}
                            />
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Ranked Completed Tasks List */}
          <section
            aria-labelledby="stats-task-counts-heading"
            className="rounded-xl border border-[var(--jira-border)] bg-[var(--jira-surface)] p-4 shadow-sm"
            data-testid="stats-task-list"
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3
                id="stats-task-counts-heading"
                className="text-sm sm:text-base font-bold text-[var(--jira-text-primary)]"
              >
                {recurringOnly
                  ? t('stats.recurringTasksCompleted')
                  : t('stats.completedTasksBreakdown')}
              </h3>
              <span className="text-xs font-medium text-[var(--jira-text-secondary)] tabular-nums">
                {tp('plural.task', visibleTasks.length)}
              </span>
            </div>

            {visibleTasks.length === 0 ? (
              <div
                data-testid="stats-empty-state"
                className="py-10 px-4 text-center rounded-lg border border-dashed border-[var(--jira-border)] bg-[var(--jira-canvas)]"
              >
                <CheckCircle2 className="w-8 h-8 mx-auto text-[var(--jira-text-muted)]" />
                <p className="mt-2 text-sm font-semibold text-[var(--jira-text-primary)]">
                  {recurringOnly ? t('stats.emptyRecurring') : t('stats.emptyAll')}
                </p>
                <p className="mt-1 text-xs text-[var(--jira-text-secondary)]">
                  {period === 'week' ? t('stats.emptyHintWeek') : t('stats.emptyHintMonth')}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--jira-border)]">
                {visibleTasks.map((task) => (
                  <li
                    key={task.summary}
                    data-testid="stats-task-row"
                    className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm sm:text-base font-semibold text-[var(--jira-text-primary)] break-words">
                          {task.summary}
                        </span>
                        {task.is_recurring ? (
                          <span
                            data-testid="recurring-badge"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-2xs font-semibold bg-[var(--jira-primary)]/15 text-[var(--jira-primary)] border border-[var(--jira-primary)]/30 shrink-0"
                          >
                            <Repeat className="w-3 h-3" />
                            <span>
                              {t('stats.recurringBadge')}
                              {task.recreate_after ? ` · ${task.recreate_after}` : ''}
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-2xs font-medium bg-[var(--jira-canvas)] text-[var(--jira-text-secondary)] border border-[var(--jira-border)] shrink-0">
                            {t('stats.oneOffBadge')}
                          </span>
                        )}
                      </div>

                      {/* Per-assignee breakdown for this task */}
                      {selectedAssigneeId === null && task.assignees.length > 0 && (
                        <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                          {task.assignees.map((assignee) => (
                            <span
                              key={`${task.summary}-${assignee.account_id || assignee.display_name}`}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs bg-[var(--jira-canvas)] border border-[var(--jira-border)] text-[var(--jira-text-secondary)]"
                            >
                              <AssigneeAvatar
                                assignee={
                                  assignee.account_id
                                    ? {
                                        account_id: assignee.account_id,
                                        display_name: assignee.display_name,
                                        avatar_url: assignee.avatar_url || undefined,
                                      }
                                    : null
                                }
                                sizeClassName="w-4 h-4 shrink-0"
                              />
                              <span className="truncate max-w-[140px]">{assignee.display_name}</span>
                              <span className="font-bold text-[var(--jira-text-primary)] tabular-nums">
                                {assignee.count}×
                              </span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Completion Count Badge */}
                    <div
                      data-testid="task-count-badge"
                      className={`shrink-0 px-3 py-1.5 rounded-lg text-sm sm:text-base font-bold tabular-nums ${
                        task.is_recurring
                          ? 'bg-[var(--jira-primary)] text-white shadow-xs'
                          : 'bg-[var(--jira-surface-elevated)] text-[var(--jira-text-primary)]'
                      }`}
                      aria-label={tp('plural.completedTime', task.count)}
                    >
                      {task.count}×
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </main>
  );
}
