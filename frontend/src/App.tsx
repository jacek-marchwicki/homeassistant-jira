import { useEffect, useRef } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { BacklogView } from './components/BacklogView.tsx';
import { ConnectionStatusModal } from './components/ConnectionStatusModal.tsx';
import { CreateIssueModal } from './components/CreateIssueModal.tsx';
import { EditIssueModal } from './components/EditIssueModal.tsx';
import { FilterBar } from './components/FilterBar.tsx';
import { Header } from './components/Header.tsx';
import { InstallHelpModal } from './components/InstallHelpModal.tsx';
import { LoginView } from './components/LoginView.tsx';
import { MobileInstallBanner } from './components/MobileInstallBanner.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { StatsView } from './components/StatsView.tsx';
import { PeopleBoard } from './components/PeopleBoard.tsx';
import { AllDoneApplauseOverlay } from './components/AllDoneApplauseOverlay.tsx';
import { UndoSnackbar } from './components/UndoSnackbar.tsx';
import { useBoardStore } from './store/boardStore.ts';
import { getCurrentRoute } from './utils/navigation.ts';
import { getWsUrl } from './utils/paths.ts';
import { getLocalDateKey, useMidnightRefresh } from './utils/useMidnightRefresh.ts';
import { subscribeToSystemThemeChange } from './tokens/themeBridge.ts';
import { usePwaInstall } from './utils/usePwaInstall.ts';
import { applyPendingPwaUpdate, checkForPwaUpdate, setPwaReloadGuard } from './utils/pwa.ts';
import { t as translateImperative, useTranslation } from './i18n/index.ts';

const RECONNECT_DELAY_MS = 3000;

export default function App() {
  const {
    loadBoard,
    handleWsMessage,
    setWsConnected,
    errorMessage,
    currentView,
    isSettingsOpen,
    isStatsOpen,
    isLoading,
    boardName,
    issues,
    editingIssue,
    setEditingIssue,
    isCreateModalOpen,
    setCreateModalOpen,
    isConnectionModalOpen,
    setConnectionModalOpen,
    applyRoute,
    resolveRouteTask,
    routeTaskKey,
    isAuthRequired,
    checkAuthStatus,
    boardId,
    setCurrentDateKey,
    handleDateRollover,
  } = useBoardStore();
  const {
    canInstall,
    triggerInstall,
    showHelpModal,
    closeHelpModal,
    isAndroid,
    isIOS,
  } = usePwaInstall();
  const { t } = useTranslation();
  const wsRef = useRef<WebSocket | null>(null);

  // 0. URL is the source of truth for navigation: sync on back/forward and normalize root URL
  useEffect(() => {
    const initial = getCurrentRoute();
    if (initial.kind === 'root') applyRoute(initial);
    const onPopState = () => applyRoute(getCurrentRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applyRoute]);

  // Resolve /task/KEY deep links once the issue list (cache, load or websocket) is available
  useEffect(() => {
    void resolveRouteTask();
  }, [resolveRouteTask, routeTaskKey, issues, isLoading]);

  // 1. Check Authentication Status & Initial Load of Board State
  useEffect(() => {
    setCurrentDateKey(getLocalDateKey());
    checkAuthStatus();
    loadBoard();
  }, [checkAuthStatus, loadBoard, setCurrentDateKey]);

  // 1a. Reactively update Auto theme when system prefers-color-scheme changes
  useEffect(() => {
    return subscribeToSystemThemeChange(() => {
      useBoardStore.getState().syncSystemTheme();
    });
  }, []);

  // 1b. Auto-refresh UI and board data on local midnight date rollover (24/7 wallboards & kiosks)
  useMidnightRefresh({
    onDateRollover: (newDateKey) => {
      void handleDateRollover(newDateKey);
    },
  });

  // 1c. Defer automatic PWA update reloads while user is editing or creating an issue,
  // and apply any pending update reload as soon as modals close.
  useEffect(() => {
    setPwaReloadGuard(() => {
      const state = useBoardStore.getState();
      return !state.isCreateModalOpen && !state.editingIssue;
    });
    return () => {
      setPwaReloadGuard(() => true);
    };
  }, []);

  useEffect(() => {
    if (!isCreateModalOpen && !editingIssue) {
      applyPendingPwaUpdate();
    }
  }, [isCreateModalOpen, editingIssue]);

  // 2. Establish Resilient WebSocket Connection for Real-Time State Sync
  useEffect(() => {
    let reconnectTimer: ReturnType<typeof setTimeout>;

    const connectWs = () => {
      const state = useBoardStore.getState();
      const currentBoardId = boardId || state.boardId;
      const lastSeq = state.lastSeenSeq ?? 0;
      const queryParams: string[] = [];
      if (currentBoardId) {
        queryParams.push(`board_id=${encodeURIComponent(currentBoardId)}`);
      }
      queryParams.push(`last_seq=${lastSeq}`);
      const wsUrl = getWsUrl(queryParams.join('&'));

      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onopen = () => {
        setWsConnected(true);
        useBoardStore.getState().setConnectionDetails({
          lastConnectedAt: Date.now(),
          lastError: null,
          nextRetryAt: null,
          retryAttempt: 0,
        });
        if (typeof window === 'undefined' || !(window as any).__DISABLE_AUTO_FLUSH__) {
          void useBoardStore.getState().flushOfflineQueue();
        }
        // Check for a newly deployed frontend PWA version whenever WS connects/reconnects
        void checkForPwaUpdate();
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          handleWsMessage(msg);
        } catch {
          // ignore non-json messages (e.g. heartbeat pong)
        }
      };

      socket.onclose = (event) => {
        setWsConnected(false);
        const details = useBoardStore.getState().connectionDetails;
        useBoardStore.getState().setConnectionDetails({
          lastDisconnectedAt: Date.now(),
          lastError:
            details.lastError ??
            translateImperative('app.wsClosed', {
              code: event?.code ?? translateImperative('common.unknown').toLowerCase(),
              reason: event?.reason ? `: ${event.reason}` : '',
            }),
          nextRetryAt: Date.now() + RECONNECT_DELAY_MS,
          retryAttempt: details.retryAttempt + 1,
        });
        // Periodic reconnect attempt
        reconnectTimer = setTimeout(connectWs, RECONNECT_DELAY_MS);
      };

      socket.onerror = () => {
        useBoardStore.getState().setConnectionDetails({
          lastError: translateImperative('app.wsFailed'),
        });
        socket.close();
      };
    };

    connectWs();

    return () => {
      clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [boardId, handleWsMessage, setWsConnected]);

  if (isAuthRequired) {
    return <LoginView />;
  }

  if (isLoading && issues.length === 0 && !routeTaskKey && !isStatsOpen) {
    return (
      <div
        className="flex flex-col items-center justify-center min-h-screen bg-[var(--jira-canvas)] text-[var(--jira-text-primary)]"
        role="status"
        aria-live="polite"
        data-testid="loading-indicator"
      >
        <div className="flex flex-col items-center gap-4 text-center p-6">
          <div className="p-3 rounded-2xl bg-[var(--jira-primary)]/10 text-[var(--jira-primary)] shadow-inner">
            <Loader2 className="w-10 h-10 animate-spin text-[var(--jira-primary)]" />
          </div>
          <div>
            <h2 className="text-lg font-bold tracking-tight text-[var(--jira-text-primary)]">
              {t('app.loadingTitle')}
            </h2>
            <p className="text-xs text-[var(--jira-text-secondary)] mt-1">
              {t('app.loadingSubtitle')}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (errorMessage && !boardName && issues.length === 0 && !routeTaskKey && !isStatsOpen) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-[var(--jira-canvas)] text-[var(--jira-text-primary)] p-6">
        <div className="flex flex-col items-center gap-4 text-center max-w-md">
          <div className="p-3 rounded-2xl bg-red-500/10 text-red-400">
            <AlertCircle className="w-10 h-10" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[var(--jira-text-primary)]">{t('app.loadErrorTitle')}</h2>
            <p className="text-xs text-red-400 mt-1">{errorMessage}</p>
          </div>
          <button
            onClick={() => loadBoard()}
            className="mt-2 px-4 py-2 bg-[var(--jira-primary)] hover:bg-[var(--jira-primary-hover)] text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            {t('common.retry')}
          </button>
        </div>
      </div>
    );
  }

  if (isSettingsOpen) {
    return <SettingsView />;
  }

  return (
    <div className="flex flex-col min-h-screen bg-[var(--jira-canvas)] text-[var(--jira-text-primary)]">
      {/* Header with Board & Backlog Navigation + PWA Install */}
      <Header canInstall={canInstall} onInstall={triggerInstall} />

      {/* Touch-Friendly Mobile PWA Install Banner */}
      <MobileInstallBanner canInstall={canInstall} onInstall={triggerInstall} />

      {/* Error / Rollback Toast Banner */}
      {errorMessage && (
        <div className="bg-red-500/10 border-b border-red-500/20 text-red-400 px-4 py-2 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Quick Filters & Search (hidden on online-only Statistics view) */}
      {!isStatsOpen && <FilterBar />}

      {/* Main View: Statistics, People Board, or Dedicated Backlog List View */}
      {isStatsOpen ? (
        <StatsView />
      ) : currentView === 'people' ? (
        <PeopleBoard />
      ) : (
        <BacklogView />
      )}

      {/* PWA Installation Guidance Modal */}
      <InstallHelpModal
        isOpen={showHelpModal}
        onClose={closeHelpModal}
        isAndroid={isAndroid}
        isIOS={isIOS}
      />

      {/* Edit Issue Modal */}
      <EditIssueModal
        issue={editingIssue}
        taskKey={routeTaskKey}
        isOpen={Boolean(editingIssue || routeTaskKey)}
        onClose={() => setEditingIssue(null)}
      />

      {/* Create Issue Modal */}
      <CreateIssueModal
        isOpen={isCreateModalOpen}
        onClose={() => setCreateModalOpen(false)}
      />

      {/* Connection Status Modal */}
      <ConnectionStatusModal
        isOpen={isConnectionModalOpen}
        onClose={() => setConnectionModalOpen(false)}
      />

      {/* Grand Celebration Overlay when Child Completes Last Daily Task */}
      <AllDoneApplauseOverlay />

      {/* Delayed Mark Done Undo Snackbar */}
      <UndoSnackbar />
    </div>
  );
}
