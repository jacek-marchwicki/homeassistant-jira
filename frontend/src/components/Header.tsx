import { useState, useRef, useEffect, useMemo } from 'react';
import {
  BarChart3,
  Check,
  ChevronDown,
  CloudOff,
  Download,
  Layers,
  ListTodo,
  Loader2,
  Moon,
  Plus,
  Settings,
  Sun,
  Tv,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useBoardStore } from '../store/boardStore.ts';
import { isDoneIssueWithinDays, splitIssuesByBacklog } from '../utils/boardUtils.ts';
import { buildHref, shouldHandleNavigation } from '../utils/navigation.ts';
import { useTranslation } from '../i18n/index.ts';

export interface HeaderProps {
  canInstall?: boolean;
  onInstall?: () => void;
}

export function Header({ canInstall = false, onInstall }: HeaderProps) {
  const {
    boardName,
    sprintName,
    wsConnected,
    isSyncing,
    syncStatus,
    pendingSyncCount,
    theme,
    setTheme,
    currentView,
    setCurrentView,
    isStatsOpen,
    openStats,
    openSettings,
    issues,
    columns,
    currentDateKey,
    setCreateModalOpen,
    setConnectionModalOpen,
  } = useBoardStore();
  const { t } = useTranslation();

  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const [themeMenuPos, setThemeMenuPos] = useState<{ top: number; left: number } | null>(null);
  const themeMenuRef = useRef<HTMLDivElement>(null);

  const toggleThemeMenu = () => {
    if (!isThemeMenuOpen && themeMenuRef.current) {
      const rect = themeMenuRef.current.getBoundingClientRect();
      setThemeMenuPos({
        top: rect.bottom + 6,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - 180)),
      });
    }
    setIsThemeMenuOpen((prev) => !prev);
  };

  useEffect(() => {
    if (!isThemeMenuOpen) return;
    const updatePos = () => {
      if (themeMenuRef.current) {
        const rect = themeMenuRef.current.getBoundingClientRect();
        setThemeMenuPos({
          top: rect.bottom + 6,
          left: Math.max(8, Math.min(rect.left, window.innerWidth - 180)),
        });
      }
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [isThemeMenuOpen]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setIsThemeMenuOpen(false);
      }
    };
    if (isThemeMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isThemeMenuOpen]);

  const effectiveNow = useMemo(() => new Date(), [currentDateKey]);
  const { boardIssues, backlogIssues } = useMemo(
    () => splitIssuesByBacklog(issues, columns, 2, effectiveNow),
    [issues, columns, effectiveNow]
  );
  const peopleIssuesCount = useMemo(() => {
    return boardIssues.filter((i) => isDoneIssueWithinDays(i, 1, effectiveNow)).length;
  }, [boardIssues, effectiveNow]);

  return (
    <header className="flex flex-nowrap items-center justify-between gap-2 sm:gap-3 px-3 sm:px-4 pb-2 sm:pb-3 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] sm:pt-3 border-b border-[var(--jira-border)] bg-[var(--jira-surface)] sticky top-0 z-30">
      {/* Left scrollable navigation, status & metadata */}
      <div className="flex items-center gap-2 sm:gap-3 overflow-x-auto no-scrollbar min-w-0 py-0.5">
        {/* Title & Board Metadata - Board name hidden on mobile in favor of sprint */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          <div className="p-1.5 sm:p-2 rounded-lg bg-[var(--jira-primary)]/20 text-[var(--jira-primary)] shrink-0">
            <Layers className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="hidden sm:block min-w-0">
            <h1 className="text-sm sm:text-base md:text-lg font-bold tracking-tight text-[var(--jira-text-primary)] truncate max-w-[140px] xs:max-w-[180px] sm:max-w-none">
              {boardName}
            </h1>
            <p className="text-xs font-normal text-[var(--jira-text-secondary)] truncate max-w-[140px] xs:max-w-[180px] sm:max-w-none">
              {sprintName}
            </p>
          </div>
        </div>

        {/* View Switcher: People, Backlog, Stats - Text hidden on mobile in favor of icons */}
        <div
          className="flex items-center p-0.5 sm:p-1 rounded-lg border border-[var(--jira-border)] bg-[var(--jira-canvas)] shrink-0"
          data-testid="board-view-switcher"
        >
          <a
            href={buildHref({ kind: 'view', view: 'people' })}
            role="button"
            onClick={(e) => {
              if (shouldHandleNavigation(e)) {
                e.preventDefault();
                setCurrentView('people');
              }
            }}
            className={`flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 rounded-md text-xs transition-colors cursor-pointer select-none no-underline min-h-[44px] min-w-[44px] ${
              !isStatsOpen && currentView === 'people'
                ? 'bg-[var(--jira-primary)] text-white shadow-xs font-semibold'
                : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
            }`}
            title={t('header.peopleTitle')}
            aria-label={t('header.peopleAria')}
            aria-current={!isStatsOpen && currentView === 'people' ? 'page' : undefined}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{t('header.people')}</span>
            <span
              className={`ml-0.5 px-1.5 py-0.5 rounded-full text-2xs font-bold ${
                !isStatsOpen && currentView === 'people'
                  ? 'bg-black/20 text-white'
                  : 'bg-[var(--jira-surface)] text-[var(--jira-text-secondary)]'
              }`}
            >
              {peopleIssuesCount}
            </span>
          </a>

          <a
            href={buildHref({ kind: 'view', view: 'backlog' })}
            role="button"
            onClick={(e) => {
              if (shouldHandleNavigation(e)) {
                e.preventDefault();
                setCurrentView('backlog');
              }
            }}
            className={`flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 rounded-md text-xs transition-colors cursor-pointer select-none no-underline min-h-[44px] min-w-[44px] ${
              !isStatsOpen && currentView === 'backlog'
                ? 'bg-[var(--jira-primary)] text-white shadow-xs font-semibold'
                : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
            }`}
            title={t('header.backlogTitle')}
            aria-label={t('header.backlogAria')}
            aria-current={!isStatsOpen && currentView === 'backlog' ? 'page' : undefined}
          >
            <ListTodo className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{t('header.backlog')}</span>
            <span
              className={`ml-0.5 px-1.5 py-0.5 rounded-full text-2xs font-bold ${
                !isStatsOpen && currentView === 'backlog'
                  ? 'bg-black/20 text-white'
                  : 'bg-[var(--jira-surface)] text-[var(--jira-text-secondary)]'
              }`}
            >
              {backlogIssues.length}
            </span>
          </a>

          <a
            href={buildHref({ kind: 'stats' })}
            role="button"
            onClick={(e) => {
              if (shouldHandleNavigation(e)) {
                e.preventDefault();
                openStats();
              }
            }}
            className={`flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 rounded-md text-xs transition-colors cursor-pointer select-none no-underline min-h-[44px] min-w-[44px] ${
              isStatsOpen
                ? 'bg-[var(--jira-primary)] text-white shadow-xs font-semibold'
                : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
            }`}
            title={t('header.statsTitle')}
            aria-label={t('header.statsAria')}
            aria-current={isStatsOpen ? 'page' : undefined}
            data-testid="stats-nav-button"
          >
            <BarChart3 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{t('header.stats')}</span>
          </a>
        </div>

        {/* Sync & Live WebSocket Status */}
        <a
          href={buildHref({ kind: 'status' })}
          role="button"
          onClick={(e) => {
            if (shouldHandleNavigation(e)) {
              e.preventDefault();
              setConnectionModalOpen(true);
            }
          }}
          className="flex items-center shrink-0 cursor-pointer rounded-full select-none no-underline"
          title={t('header.connectionTitle')}
          aria-haspopup="dialog"
          data-testid="connection-status-button"
        >
          {syncStatus === 'offline' && (
            <span
              className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-full text-xs font-medium text-amber-500 bg-amber-500/10 border border-amber-500/25 shrink-0 mr-1.5"
              title={t('header.offlineTitle')}
              aria-label={t('header.offlineAria')}
              data-testid="offline-sync-badge"
            >
              <CloudOff className="w-3.5 h-3.5 shrink-0" />
              <span className="text-2xs font-semibold">
                {pendingSyncCount > 0
                  ? t('header.offlinePending', { count: pendingSyncCount })
                  : t('header.offline')}
              </span>
            </span>
          )}

          {(syncStatus === 'syncing' || isSyncing) && syncStatus !== 'offline' && (
            <span
              className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-full text-xs font-medium text-[var(--jira-text-secondary)] bg-[var(--jira-canvas)] border border-[var(--jira-border)] shrink-0 mr-1.5"
              title={t('header.syncingTitle')}
              aria-label={t('header.syncingAria')}
              data-testid="syncing-badge"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--jira-primary)]" />
              <span className="hidden md:inline text-2xs">{t('header.syncing')}</span>
            </span>
          )}

          <span
            className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-full text-xs font-medium border shrink-0 ${
              wsConnected
                ? 'text-[var(--jira-live-badge-text)] bg-[var(--jira-live-badge-bg)] border-[var(--jira-live-badge-border)]'
                : 'text-amber-500 bg-amber-500/10 border-amber-500/25'
            }`}
            title={wsConnected ? t('header.liveWsTitle') : t('header.reconnectingTitle')}
            aria-label={wsConnected ? t('header.liveWs') : t('header.reconnecting')}
          >
            {wsConnected ? (
              <>
                <Wifi className="w-3.5 h-3.5 animate-pulse shrink-0" />
                <span className="hidden sm:inline whitespace-nowrap">{t('header.liveWs')}</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span className="whitespace-nowrap">{t('header.reconnecting')}</span>
              </>
            )}
          </span>
        </a>

        {/* Settings: icon-only link that opens the full-screen Settings page */}
        <a
          href={buildHref({ kind: 'settings' })}
          role="button"
          onClick={(e) => {
            if (shouldHandleNavigation(e)) {
              e.preventDefault();
              openSettings();
            }
          }}
          className="flex items-center justify-center min-h-[32px] sm:min-h-[36px] min-w-[32px] sm:min-w-[36px] rounded-lg text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)] cursor-pointer shrink-0 select-none no-underline"
          title={t('header.settings')}
          aria-label={t('header.settings')}
        >
          <Settings className="w-4 h-4" />
        </a>

        {/* Dark/Light/Kiosk Theme Switcher: Dropdown on Mobile */}
        <div className="sm:hidden relative shrink-0" ref={themeMenuRef}>
          <button
            type="button"
            onClick={toggleThemeMenu}
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--jira-border)] bg-[var(--jira-surface)] text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)] min-h-[32px] cursor-pointer"
            title={t('header.themeSelection')}
            aria-label={t('header.themeSelection')}
            aria-expanded={isThemeMenuOpen}
          >
            {theme === 'dark' && <Moon className="w-3.5 h-3.5" />}
            {theme === 'light' && <Sun className="w-3.5 h-3.5" />}
            {theme === 'kiosk' && <Tv className="w-3.5 h-3.5" />}
            <ChevronDown className={`w-3 h-3 transition-transform ${isThemeMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {isThemeMenuOpen && (
            <div
              role="listbox"
              aria-label={t('header.selectTheme')}
              style={
                themeMenuPos && themeMenuPos.top > 0
                  ? { top: `${themeMenuPos.top}px`, left: `${themeMenuPos.left}px` }
                  : undefined
              }
              className={`z-50 min-w-[170px] bg-[var(--jira-surface)] border border-[var(--jira-border)] rounded-xl shadow-2xl py-1 overflow-hidden animate-in fade-in zoom-in-95 duration-100 ${
                themeMenuPos && themeMenuPos.top > 0 ? 'fixed' : 'absolute left-0 top-full mt-1.5'
              }`}
            >
              <button
                role="option"
                aria-selected={theme === 'dark'}
                onClick={() => {
                  setTheme('dark');
                  setIsThemeMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors cursor-pointer ${
                  theme === 'dark'
                    ? 'bg-[var(--jira-primary)]/15 text-[var(--jira-primary)] font-semibold'
                    : 'text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Moon className="w-3.5 h-3.5" />
                  <span>{t('header.themeDark')}</span>
                </div>
                {theme === 'dark' && <Check className="w-3.5 h-3.5 text-[var(--jira-primary)]" />}
              </button>
              <button
                role="option"
                aria-selected={theme === 'light'}
                onClick={() => {
                  setTheme('light');
                  setIsThemeMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors cursor-pointer ${
                  theme === 'light'
                    ? 'bg-[var(--jira-primary)]/15 text-[var(--jira-primary)] font-semibold'
                    : 'text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Sun className="w-3.5 h-3.5" />
                  <span>{t('header.themeLight')}</span>
                </div>
                {theme === 'light' && <Check className="w-3.5 h-3.5 text-[var(--jira-primary)]" />}
              </button>
              <button
                role="option"
                aria-selected={theme === 'kiosk'}
                onClick={() => {
                  setTheme('kiosk');
                  setIsThemeMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors cursor-pointer ${
                  theme === 'kiosk'
                    ? 'bg-[var(--jira-primary)]/15 text-[var(--jira-primary)] font-semibold'
                    : 'text-[var(--jira-text-primary)] hover:bg-[var(--jira-surface-hover)]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Tv className="w-3.5 h-3.5" />
                  <span>{t('header.themeKiosk')}</span>
                </div>
                {theme === 'kiosk' && <Check className="w-3.5 h-3.5 text-[var(--jira-primary)]" />}
              </button>
            </div>
          )}
        </div>

        {/* Desktop Theme Control */}
        <div className="hidden sm:flex items-center p-0.5 sm:p-1 rounded-lg border border-[var(--jira-border)] bg-[var(--jira-surface)] shrink-0">
          <button
            onClick={() => setTheme('dark')}
            className={`p-1 sm:p-1.5 rounded-md text-xs transition-colors min-w-[28px] sm:min-w-[32px] min-h-[28px] sm:min-h-[32px] flex items-center justify-center cursor-pointer ${
              theme === 'dark'
                ? 'bg-[var(--jira-primary)] text-white shadow-xs font-semibold'
                : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
            }`}
            title={t('header.themeDark')}
            aria-label={t('header.themeDark')}
          >
            <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
          <button
            onClick={() => setTheme('light')}
            className={`p-1 sm:p-1.5 rounded-md text-xs transition-colors min-w-[28px] sm:min-w-[32px] min-h-[28px] sm:min-h-[32px] flex items-center justify-center cursor-pointer ${
              theme === 'light'
                ? 'bg-[var(--jira-primary)] text-white shadow-xs font-semibold'
                : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
            }`}
            title={t('header.themeLight')}
            aria-label={t('header.themeLight')}
          >
            <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
          <button
            onClick={() => setTheme('kiosk')}
            className={`p-1 sm:p-1.5 rounded-md text-xs transition-colors min-w-[28px] sm:min-w-[32px] min-h-[28px] sm:min-h-[32px] flex items-center justify-center cursor-pointer ${
              theme === 'kiosk'
                ? 'bg-[var(--jira-primary)] text-white shadow-xs font-semibold'
                : 'text-[var(--jira-text-secondary)] hover:text-[var(--jira-text-primary)]'
            }`}
            title={t('header.themeKioskTitle')}
            aria-label={t('header.themeKiosk')}
          >
            <Tv className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>
      </div>

      {/* Right side stuck to top right corner (like search) */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
        {/* PWA Install Button */}
        {canInstall && onInstall && (
          <button
            onClick={onInstall}
            className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg border border-[var(--jira-primary)]/40 bg-[var(--jira-primary)]/10 text-[var(--jira-primary)] hover:bg-[var(--jira-primary)] hover:text-white transition-colors text-xs font-semibold cursor-pointer min-h-[32px] sm:min-h-[36px] shrink-0"
            title={t('header.installTitle')}
            aria-label={t('header.installAria')}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('header.install')}</span>
          </button>
        )}

        {/* Create Issue Button - stuck to top right corner */}
        <a
          href={buildHref({ kind: 'create' })}
          role="button"
          onClick={(e) => {
            if (shouldHandleNavigation(e)) {
              e.preventDefault();
              setCreateModalOpen(true);
            }
          }}
          className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg bg-[var(--jira-primary)] text-white hover:bg-[var(--jira-primary-hover)] transition-colors text-xs font-semibold shadow-xs cursor-pointer min-h-[32px] sm:min-h-[36px] shrink-0 select-none no-underline"
          title={t('header.createIssue')}
          aria-label={t('header.createIssue')}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{t('common.create')}</span>
        </a>
      </div>
    </header>
  );
}
