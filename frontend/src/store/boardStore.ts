import { create } from 'zustand';
import {
  BoardColumn,
  GeminiUsageStats,
  IssueCreatePayload,
  IssueUpdatePayload,
  JiraIssue,
  JiraStatusCategory,
  JiraUser,
} from '../types/jira.ts';
import {
  applyTheme,
  DarkThemeVariant,
  getInitialDarkVariant,
  getInitialTheme,
  ResolvedTheme,
  resolveTheme,
  ThemeMode,
} from '../tokens/themeBridge.ts';
import { getApiUrl } from '../utils/paths.ts';
import {
  AccountType,
  AccountTypes,
  calculateRankBetween,
  generateTempIssueKey,
  isTempIssueKey,
  sortIssuesByRank,
} from '../utils/boardUtils.ts';
import {
  Route,
  closeOverlayRoute,
  getCurrentRoute,
  pushRoute,
  replaceRoute,
} from '../utils/navigation.ts';
import { getLocalDateKey } from '../utils/useMidnightRefresh.ts';
import { t } from '../i18n/index.ts';
import {
  isValidMascotSelection,
  MascotId,
  MascotSelection,
  resolveMascotId,
} from '../utils/celebrationMascots.ts';

const CATEGORY_TITLES: Record<JiraStatusCategory, string> = {
  todo: 'To Do',
  inprogress: 'In Progress',
  inreview: 'In Review',
  done: 'Done',
  blocked: 'Blocked',
};

export const DEFAULT_COLUMNS: BoardColumn[] = [
  { id: 'col-todo', name: 'To Do', category: 'todo', status_ids: ['1'] },
  { id: 'col-inprogress', name: 'In Progress', category: 'inprogress', status_ids: ['2'] },
  { id: 'col-done', name: 'Done', category: 'done', status_ids: ['3'] },
];

export const LOCAL_STORAGE_BOARD_CACHE_KEY = 'ha_jira_board_cache_v1';
export const LOCAL_STORAGE_OUTBOX_KEY = 'ha_jira_offline_outbox_v1';
export const LOCAL_STORAGE_CURRENT_VIEW_KEY = 'ha_jira_current_view';
export const LOCAL_STORAGE_CURRENT_USER_KEY = 'ha_jira_current_user';
export const LOCAL_STORAGE_CURRENT_USER_ACCOUNT_ID_KEY = 'ha_jira_current_user_account_id';
export const LOCAL_STORAGE_ACCOUNT_TYPES_KEY = 'ha_jira_account_types';
export const LOCAL_STORAGE_HIDE_IMAGES_KEY = 'ha_jira_hide_images';
export const LOCAL_STORAGE_CELEBRATION_SOUND_KEY = 'ha_jira_celebration_sound_v1';
export const LOCAL_STORAGE_CELEBRATION_MASCOT_KEY = 'ha_jira_celebration_mascot_v1';

export interface ActiveAllDoneCelebration {
  personName: string;
  issueKey: string;
  mascotId: MascotId;
  triggeredAt: number;
}

export interface ScheduleAllDoneCelebrationPayload {
  personName: string;
  issueKey: string;
  mascotId?: MascotId;
  delayMs?: number;
}

let pendingAllDoneCelebrationTimer: ReturnType<typeof setTimeout> | null = null;
let pendingAllDoneCelebrationIssueKey: string | null = null;

function clearScheduledAllDoneCelebration(): void {
  if (pendingAllDoneCelebrationTimer !== null) {
    clearTimeout(pendingAllDoneCelebrationTimer);
    pendingAllDoneCelebrationTimer = null;
  }
  pendingAllDoneCelebrationIssueKey = null;
}

export class ServerRejectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServerRejectionError';
    Object.setPrototypeOf(this, ServerRejectionError.prototype);
  }
}

export function isServerRejectionError(err: unknown): err is ServerRejectionError {
  return (
    err instanceof ServerRejectionError ||
    (typeof err === 'object' && err !== null && (err as any).name === 'ServerRejectionError')
  );
}


function generateMutationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mut-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export interface OfflineOutboxItem {
  id: string;
  action: 'create_issue' | 'update_issue' | 'transition_issue' | 'rank_issue' | 'delete_issue';
  issueKey?: string;
  payload: Record<string, any>;
  createdAt: number;
}

export interface TransitionMutationOptions {
  targetStatusId?: string;
  transitionId?: string;
  allowCategoryFallback?: boolean;
}

export interface PendingQuickDone {
  issueKey: string;
  originalIssue: JiraIssue;
  timeoutId: ReturnType<typeof setTimeout>;
  targetCategory: JiraStatusCategory;
  targetStatus?: string;
  options?: TransitionMutationOptions;
  startTime: number;
  durationMs: number;
}

export interface ConnectionDetails {
  lastError: string | null;
  lastConnectedAt: number | null;
  lastDisconnectedAt: number | null;
  nextRetryAt: number | null;
  retryAttempt: number;
}

export interface AuthUser {
  email: string;
  name: string;
  picture: string;
}

export interface AuthStatus {
  authMode: 'none' | 'homeassistant' | 'gcp_oauth' | string;
  googleClientId: string | null;
  authenticated: boolean;
  user: AuthUser | null;
}

export interface CachedBoardData {
  boardId?: string;
  boardName: string;
  sprintName: string;
  jiraUrl: string;
  columns: BoardColumn[];
  issues: JiraIssue[];
  availableUsers?: JiraUser[];
  geminiConfigured?: boolean;
  geminiStats?: GeminiUsageStats | null;
  lastSeenSeq?: number | null;
}

export function loadCachedView(): DashboardView {
  if (typeof window === 'undefined' || !window.localStorage) return 'people';
  try {
    const saved = window.localStorage.getItem(LOCAL_STORAGE_CURRENT_VIEW_KEY);
    if (saved === 'backlog' || saved === 'people') {
      return saved;
    }
  } catch {
    // Ignore error
  }
  return 'people';
}

export function saveCachedView(view: DashboardView): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_CURRENT_VIEW_KEY, view);
  } catch {
    // Ignore error
  }
}

export function loadCachedUser(): string {
  if (typeof window === 'undefined' || !window.localStorage) return 'Jacek Marchwicki';
  try {
    const saved = window.localStorage.getItem(LOCAL_STORAGE_CURRENT_USER_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // Ignore error
  }
  return 'Jacek Marchwicki';
}

export function loadCachedUserAccountId(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const saved = window.localStorage.getItem(LOCAL_STORAGE_CURRENT_USER_ACCOUNT_ID_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // Ignore error
  }
  return null;
}

export function saveCachedUserAccountId(accountId: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (accountId && accountId.trim()) {
      window.localStorage.setItem(LOCAL_STORAGE_CURRENT_USER_ACCOUNT_ID_KEY, accountId.trim());
    } else {
      window.localStorage.removeItem(LOCAL_STORAGE_CURRENT_USER_ACCOUNT_ID_KEY);
    }
  } catch {
    // Ignore error
  }
}

function getUserAccountId(user?: JiraUser | null): string | undefined {
  const id = user?.accountId || user?.account_id;
  return id && id.trim() ? id.trim() : undefined;
}

function getUserDisplayName(user?: JiraUser | null): string | undefined {
  const name = user?.displayName || user?.display_name;
  return name && name.trim() ? name.trim() : undefined;
}

function getUserAvatarUrl(user?: JiraUser | null): string | undefined {
  const url = user?.avatarUrl || user?.avatar_url;
  return url && url.trim() ? url.trim() : undefined;
}

function upsertUserInList(users: JiraUser[], assignee?: JiraUser | null): JiraUser[] {
  if (!assignee) return users;
  const accId = getUserAccountId(assignee);
  const dispName = getUserDisplayName(assignee);
  if (!accId && !dispName) return users;
  const avatarUrl = getUserAvatarUrl(assignee);

  const byIdIndex = accId ? users.findIndex((u) => getUserAccountId(u) === accId) : -1;
  if (byIdIndex !== -1) {
    const existing = users[byIdIndex];
    const nextName = dispName || getUserDisplayName(existing);
    const nextAvatar = avatarUrl || getUserAvatarUrl(existing);
    if (
      nextName === getUserDisplayName(existing) &&
      nextAvatar === getUserAvatarUrl(existing)
    ) {
      return users;
    }
    const updated = [...users];
    updated[byIdIndex] = {
      ...existing,
      accountId: accId,
      account_id: accId,
      displayName: nextName,
      display_name: nextName,
      avatarUrl: nextAvatar,
      avatar_url: nextAvatar,
    };
    return updated;
  }

  const byNameIndex = dispName
    ? users.findIndex((u) => getUserDisplayName(u)?.toLowerCase() === dispName.toLowerCase())
    : -1;
  if (byNameIndex !== -1) {
    const existing = users[byNameIndex];
    if (!accId && !avatarUrl) return users;
    const updated = [...users];
    updated[byNameIndex] = {
      ...existing,
      accountId: getUserAccountId(existing) || accId,
      account_id: getUserAccountId(existing) || accId,
      avatarUrl: getUserAvatarUrl(existing) || avatarUrl,
      avatar_url: getUserAvatarUrl(existing) || avatarUrl,
    };
    return updated;
  }

  return [...users, assignee];
}

export function loadCachedAccountTypes(): AccountTypes {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_ACCOUNT_TYPES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const result: AccountTypes = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (v === 'child') result[k] = 'child';
      }
      return result;
    }
  } catch {
    // Ignore error
  }
  return {};
}

export function saveCachedAccountTypes(types: AccountTypes): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_ACCOUNT_TYPES_KEY, JSON.stringify(types));
  } catch {
    // Ignore error
  }
}

export function saveCachedUser(userName: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_CURRENT_USER_KEY, userName.trim());
  } catch {
    // Ignore error
  }
}

export function loadCachedHideImages(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(LOCAL_STORAGE_HIDE_IMAGES_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveCachedHideImages(hide: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_HIDE_IMAGES_KEY, String(hide));
  } catch {
    // Ignore error
  }
}

export function loadCelebrationSoundEnabled(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(LOCAL_STORAGE_CELEBRATION_SOUND_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveCelebrationSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_CELEBRATION_SOUND_KEY, String(enabled));
  } catch {
    // Ignore error
  }
}

export function loadCelebrationMascot(): MascotSelection {
  if (typeof window === 'undefined' || !window.localStorage) return 'random';
  try {
    const saved = window.localStorage.getItem(LOCAL_STORAGE_CELEBRATION_MASCOT_KEY);
    if (isValidMascotSelection(saved)) {
      return saved;
    }
  } catch {
    // Ignore error
  }
  return 'random';
}

export function saveCelebrationMascot(selection: MascotSelection): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_CELEBRATION_MASCOT_KEY, selection);
  } catch {
    // Ignore error
  }
}

export function loadCachedBoard(): CachedBoardData | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_BOARD_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.issues) && (parsed.issues.length > 0 || Boolean(parsed.boardName))) {
      // Discard legacy example/seeded tasks if present from earlier test/development runs
      const hasExampleIssues =
        parsed.issues.some((issue: any) => issue.url?.includes('example.com')) ||
        (parsed.boardName === 'Engineering Sprint Board' &&
          parsed.issues.some((issue: any) => issue.key && issue.key.startsWith('PROJ-')));

      if (hasExampleIssues) {
        window.localStorage.removeItem(LOCAL_STORAGE_BOARD_CACHE_KEY);
        return null;
      }
      return {
        ...parsed,
        issues: sortIssuesByRank(parsed.issues),
        availableUsers: Array.isArray(parsed.availableUsers) ? parsed.availableUsers : [],
      };
    }
  } catch {
    // Ignore corrupt local cache
  }
  return null;
}

export function saveCachedBoard(data: CachedBoardData): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_BOARD_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Ignore quota issues
  }
}

export function loadCachedOutbox(): OfflineOutboxItem[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_OUTBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // Ignore corrupt local cache
  }
  return [];
}

export function saveCachedOutbox(items: OfflineOutboxItem[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_OUTBOX_KEY, JSON.stringify(items));
  } catch {
    // Ignore quota issues
  }
}

export type DashboardView = 'people' | 'backlog';

export interface BoardStoreState {
  theme: ThemeMode;
  darkVariant: DarkThemeVariant;
  resolvedTheme: ResolvedTheme;
  isLoading: boolean;
  isSyncing: boolean;
  issues: JiraIssue[];
  columns: BoardColumn[];
  boardId: string;
  boardName: string;
  sprintName: string;
  jiraUrl: string;
  lastSeenSeq: number | null;
  wsConnected: boolean;
  activeFilters: string[];
  activeFilter: string;
  searchQuery: string;
  currentUser: string;
  currentUserAccountId: string | null;
  accountTypes: AccountTypes;
  showChildren: boolean;
  hideImages: boolean;
  /** Per-device toggle for synthesized victory sound on all-tasks-done celebration. */
  celebrationSoundEnabled: boolean;
  /** Per-device mascot choice ('random' selects a daily mascot, or an explicit MascotId). */
  celebrationMascot: MascotSelection;
  /** Ephemeral active grand celebration overlay state when a child completes their last task. */
  activeAllDoneCelebration: ActiveAllDoneCelebration | null;
  geminiConfigured: boolean;
  geminiStats: GeminiUsageStats | null;
  isSettingsOpen: boolean;
  isStatsOpen: boolean;
  errorMessage: string | null;
  rollbackQueue: Record<string, JiraIssue>;
  currentView: DashboardView;
  isBacklogExpandedOnBoard: boolean;
  editingIssue: JiraIssue | null;
  isCreateModalOpen: boolean;
  createInitialValues: Partial<IssueCreatePayload> | null;
  isConnectionModalOpen: boolean;
  pendingQuickDone: PendingQuickDone | null;
  /** Task key requested by the URL (/task/KEY) that is not yet resolved to an issue. */
  routeTaskKey: string | null;
  /** Status of resolving a direct task route: loading, not_found, error, or null when resolved/inactive. */
  routeTaskStatus: 'loading' | 'not_found' | 'error' | null;
  /** Error message if direct task sync/fetch failed. */
  routeTaskError: string | null;
  /** Whether the initial board sync has finished (either ok or error). */
  initialSyncCompleted: boolean;
  offlineOutbox: OfflineOutboxItem[];
  syncStatus: 'synced' | 'syncing' | 'offline';
  pendingSyncCount: number;
  syncError: string | null;
  connectionDetails: ConnectionDetails;
  setConnectionDetails: (details: Partial<ConnectionDetails>) => void;
  availableUsers: JiraUser[];
  authStatus: AuthStatus | null;
  isAuthRequired: boolean;
  /** Current local calendar date key (YYYY-MM-DD), updated reactively on midnight rollover. */
  currentDateKey: string;
  /** True when a midnight rollover occurred while offline/queued and still needs a background board refresh. */
  pendingRolloverRefresh: boolean;

  // Actions
  setTheme: (theme: ThemeMode) => void;
  setDarkVariant: (darkVariant: DarkThemeVariant) => void;
  syncSystemTheme: () => void;
  setWsConnected: (connected: boolean) => void;
  setCurrentDateKey: (dateKey: string) => void;
  handleDateRollover: (newDateKey?: string) => Promise<void>;
  checkAuthStatus: () => Promise<AuthStatus | null>;
  logout: () => Promise<void>;
  setActiveFilters: (filters: string[]) => void;
  toggleFilter: (filter: string) => void;
  setActiveFilter: (filter: string) => void;
  setSearchQuery: (query: string) => void;
  setCurrentUser: (userName: string, accountId?: string | null) => void;
  setAccountType: (userName: string, type: AccountType) => Promise<void>;
  fetchAccountTypes: () => Promise<void>;
  openSettings: () => void;
  closeSettings: () => void;
  openStats: () => void;
  closeStats: () => void;
  toggleShowChildren: () => void;
  toggleHideImages: () => void;
  setHideImages: (hide: boolean) => void;
  setCelebrationSoundEnabled: (enabled: boolean) => void;
  setCelebrationMascot: (selection: MascotSelection) => void;
  scheduleAllDoneCelebration: (payload: ScheduleAllDoneCelebrationPayload) => void;
  dismissAllDoneCelebration: () => void;
  setErrorMessage: (msg: string | null) => void;
  setCurrentView: (view: DashboardView) => void;
  toggleBacklogExpandedOnBoard: () => void;
  setEditingIssue: (issue: JiraIssue | null) => void;
  openIssueByKey: (key: string) => Promise<void>;
  setCreateModalOpen: (open: boolean) => void;
  openCreateModal: (initialValues?: Partial<IssueCreatePayload>) => void;
  setConnectionModalOpen: (open: boolean) => void;
  /** Applies a URL route to UI state without touching browser history. */
  applyRoute: (route: Route) => void;
  /** Resolves a pending /task/KEY route once issues are available. */
  resolveRouteTask: () => void;
  moveToBacklog: (issueKey: string) => Promise<void>;
  moveToBoard: (issueKey: string) => Promise<void>;
  loadBoard: (options?: { silent?: boolean; refresh?: boolean }) => Promise<void>;
  fetchUsers: () => Promise<void>;
  fetchGeminiStats: () => Promise<void>;
  transitionIssueOptimistic: (
    issueKey: string,
    targetCategory: JiraStatusCategory,
    targetStatus?: string,
    options?: TransitionMutationOptions
  ) => Promise<void>;
  markIssueDoneWithUndo: (
    issueKey: string,
    targetCategory?: JiraStatusCategory,
    targetStatus?: string,
    delayMs?: number,
    options?: TransitionMutationOptions
  ) => void;
  undoQuickDone: () => void;
  flushPendingQuickDone: () => Promise<void>;
  updateIssueOptimistic: (issueKey: string, updates: IssueUpdatePayload) => Promise<void>;
  createIssueOptimistic: (payload: IssueCreatePayload) => Promise<JiraIssue | null>;
  deleteIssueOptimistic: (issueKey: string) => Promise<void>;
  rankIssueOptimistic: (
    issueKey: string,
    rankBeforeKey?: string,
    rankAfterKey?: string,
    targetRank?: string
  ) => Promise<void>;
  flushOfflineQueue: () => Promise<void>;
  removePendingTransaction: (id: string) => void;
  clearLocalDataAndRefetch: () => Promise<void>;
  setLastSeenSeq: (seq: number) => void;
  handleWsMessage: (data: unknown) => void;
}

const initialCache = loadCachedBoard();
const initialOutbox = loadCachedOutbox();
const initialRoute = getCurrentRoute();

function reconcileIssueMutationResponse(
  issues: JiraIssue[],
  requestedKey: string,
  returnedIssue: JiraIssue,
  options?: { sort?: boolean; fallbackRank?: string; mergeExisting?: boolean }
): JiraIssue[] {
  const rankOverride =
    options?.fallbackRank && !returnedIssue.rank ? { rank: options.fallbackRank } : {};
  const syncedIssue: JiraIssue = {
    ...returnedIssue,
    ...rankOverride,
    _optimisticState: 'synced',
  };

  if (returnedIssue.key !== requestedKey) {
    const withoutOld = issues.filter((item) => item.key !== requestedKey);
    const alreadyHasUpdated = withoutOld.some((item) => item.key === returnedIssue.key);
    const nextIssues = alreadyHasUpdated
      ? withoutOld.map((item) =>
          item.key === returnedIssue.key
            ? options?.mergeExisting
              ? { ...item, ...syncedIssue }
              : syncedIssue
            : item
        )
      : [syncedIssue, ...withoutOld];
    return sortIssuesByRank(nextIssues);
  }

  const mapped = issues.map((item) =>
    item.key === requestedKey
      ? options?.mergeExisting
        ? { ...item, ...syncedIssue }
        : syncedIssue
      : item
  );
  return options?.sort ? sortIssuesByRank(mapped) : mapped;
}

function scheduleTempIssueFallbackRefresh(
  stuckKey: string,
  get: () => BoardStoreState
): void {
  setTimeout(() => {
    const currentState = get();
    if (
      currentState.issues.some((i) => i.key === stuckKey) &&
      currentState.offlineOutbox.length === 0
    ) {
      void currentState.loadBoard({ silent: true });
    }
  }, 5000);
}

async function syncTransitionToBackend(
  issueKey: string,
  originalIssue: JiraIssue,
  targetCategory: JiraStatusCategory,
  targetStatus: string | undefined,
  get: () => BoardStoreState,
  set: (fn: ((state: BoardStoreState) => Partial<BoardStoreState>) | Partial<BoardStoreState>) => void,
  options?: TransitionMutationOptions
) {
  try {
    const payload: {
      target_category: string;
      target_status?: string;
      target_status_id?: string;
      transition_id?: string;
      allow_category_fallback?: boolean;
    } = {
      target_category: targetCategory,
    };
    if (targetStatus) {
      payload.target_status = targetStatus;
    }
    if (options?.targetStatusId) {
      payload.target_status_id = options.targetStatusId;
    }
    if (options?.transitionId) {
      payload.transition_id = options.transitionId;
    }
    if (options?.allowCategoryFallback) {
      payload.allow_category_fallback = true;
    }

    const res = await fetch(getApiUrl(`/api/issues/${issueKey}/transition`), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      throw new ServerRejectionError(`Server returned ${res.status}`);
    }

    const updated: JiraIssue = await res.json();
    let shouldReplaceRoute = false;
    set((state) => {
      const nextIssues = reconcileIssueMutationResponse(state.issues, issueKey, updated, {
        fallbackRank: originalIssue.rank ?? undefined,
      });
      const editingWasOld = updated.key !== issueKey && state.editingIssue?.key === issueKey;
      const routeWasOld = updated.key !== issueKey && state.routeTaskKey === issueKey;
      if (editingWasOld || routeWasOld) {
        shouldReplaceRoute = true;
      }
      return {
        issues: nextIssues,
        editingIssue: editingWasOld
          ? { ...updated, _optimisticState: 'synced' as const }
          : state.editingIssue,
        routeTaskKey: routeWasOld ? updated.key : state.routeTaskKey,
      };
    });
    if (shouldReplaceRoute) {
      replaceRoute({ kind: 'task', key: updated.key });
    }
    persistCurrentBoardState(get);
  } catch (err) {
    if (isServerRejectionError(err)) {
      set((state) => {
        const rollbackIssue = state.rollbackQueue[issueKey] || originalIssue;
        return {
          issues: state.issues.map((item) =>
            item.key === issueKey ? { ...rollbackIssue, _optimisticState: 'failed' } : item
          ),
          errorMessage: t('error.transitionFailed', { key: issueKey }),
        };
      });

      setTimeout(() => {
        if (get().errorMessage?.includes(issueKey)) {
          set({ errorMessage: null });
        }
      }, 5000);
    } else {
      // Network failure / offline: keep optimistic state and queue mutation
      const offlinePayload: Record<string, unknown> = { target_category: targetCategory };
      if (targetStatus) {
        offlinePayload.target_status = targetStatus;
      }
      if (options?.targetStatusId) {
        offlinePayload.target_status_id = options.targetStatusId;
      }
      if (options?.transitionId) {
        offlinePayload.transition_id = options.transitionId;
      }
      if (options?.allowCategoryFallback) {
        offlinePayload.allow_category_fallback = true;
      }
      const outboxItem: OfflineOutboxItem = {
        id: `outbox-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        action: 'transition_issue',
        issueKey,
        payload: offlinePayload,
        createdAt: Date.now(),
      };
      const updatedOutbox = [...get().offlineOutbox, outboxItem];
      saveCachedOutbox(updatedOutbox);
      set({
        offlineOutbox: updatedOutbox,
        pendingSyncCount: updatedOutbox.length,
        syncStatus: 'offline',
      });
      persistCurrentBoardState(get);
    }
  }
}

export const useBoardStore = create<BoardStoreState>((set, get) => ({
  theme: getInitialTheme(),
  darkVariant: getInitialDarkVariant(),
  resolvedTheme: resolveTheme(getInitialTheme(), getInitialDarkVariant()),
  isLoading: !initialCache,
  isSyncing: false,
  issues: initialCache?.issues || [],
  columns:
    initialCache?.columns && initialCache.columns.length > 0
      ? initialCache.columns
      : DEFAULT_COLUMNS,
  boardId: initialCache?.boardId || '',
  boardName: initialCache?.boardName || '',
  sprintName: initialCache?.sprintName || '',
  jiraUrl: initialCache?.jiraUrl || 'https://jira.example.com',
  lastSeenSeq: initialCache?.lastSeenSeq ?? null,
  wsConnected: false,
  activeFilters: ['my', 'active', 'hide_epics'],
  activeFilter: 'my,active,hide_epics',
  searchQuery: '',
  currentUser: loadCachedUser(),
  currentUserAccountId: loadCachedUserAccountId(),
  accountTypes: loadCachedAccountTypes(),
  showChildren: false,
  hideImages: loadCachedHideImages(),
  celebrationSoundEnabled: loadCelebrationSoundEnabled(),
  celebrationMascot: loadCelebrationMascot(),
  activeAllDoneCelebration: null,
  geminiConfigured: initialCache?.geminiConfigured ?? false,
  geminiStats: initialCache?.geminiStats ?? null,
  isSettingsOpen: initialRoute.kind === 'settings',
  isStatsOpen: initialRoute.kind === 'stats',
  errorMessage: null,
  rollbackQueue: {},
  currentView: initialRoute.kind === 'view' ? initialRoute.view : loadCachedView(),
  isBacklogExpandedOnBoard: false,
  editingIssue:
    initialRoute.kind === 'task'
      ? initialCache?.issues?.find((i) => i.key === initialRoute.key) || null
      : null,
  isCreateModalOpen: initialRoute.kind === 'create',
  createInitialValues: null,
  isConnectionModalOpen: initialRoute.kind === 'status',
  pendingQuickDone: null,
  routeTaskKey: initialRoute.kind === 'task' ? initialRoute.key : null,
  routeTaskStatus:
    initialRoute.kind === 'task'
      ? initialCache?.issues?.some((i) => i.key === initialRoute.key)
        ? null
        : 'loading'
      : null,
  routeTaskError: null,
  initialSyncCompleted: false,
  offlineOutbox: initialOutbox,
  syncStatus: initialOutbox.length > 0 ? 'offline' : 'synced',
  pendingSyncCount: initialOutbox.length,
  syncError: null,
  connectionDetails: {
    lastError: null,
    lastConnectedAt: null,
    lastDisconnectedAt: null,
    nextRetryAt: null,
    retryAttempt: 0,
  },
  availableUsers: initialCache?.availableUsers || [],
  authStatus: null,
  isAuthRequired: false,
  currentDateKey: getLocalDateKey(),
  pendingRolloverRefresh: false,

  checkAuthStatus: async () => {
    try {
      const res = await fetch(getApiUrl('/api/auth/config'), { credentials: 'include' });
      if (res.ok) {
        const data = (await res.json()) as AuthStatus;
        const isAuthRequired = data.authMode === 'gcp_oauth' && !data.authenticated;
        set({ authStatus: data, isAuthRequired });
        return data;
      }
    } catch {
      // offline or network error
    }
    return null;
  },

  logout: async () => {
    try {
      await fetch(getApiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // ignore
    }
    set({
      authStatus: {
        authMode: 'gcp_oauth',
        googleClientId: get().authStatus?.googleClientId || null,
        authenticated: false,
        user: null,
      },
      isAuthRequired: true,
      issues: [],
    });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  },

  setCurrentUser: (userName: string, accountId?: string | null) => {
    const trimmed = userName.trim();
    let resolvedAccountId: string | null = accountId?.trim() || null;
    if (!resolvedAccountId && trimmed) {
      const lower = trimmed.toLowerCase();
      const matchedUser = get().availableUsers.find(
        (u) => getUserDisplayName(u)?.toLowerCase() === lower
      );
      resolvedAccountId = getUserAccountId(matchedUser) || null;
      if (!resolvedAccountId) {
        const matchedIssue = get().issues.find(
          (i) => getUserDisplayName(i.assignee)?.toLowerCase() === lower
        );
        resolvedAccountId = getUserAccountId(matchedIssue?.assignee) || null;
      }
    }
    saveCachedUser(trimmed);
    saveCachedUserAccountId(resolvedAccountId);
    set({ currentUser: trimmed, currentUserAccountId: resolvedAccountId });
  },

  setAccountType: async (userName: string, type: AccountType) => {
    const key = userName.trim().toLowerCase();
    if (!key) return;
    const previous = get().accountTypes;
    const next = { ...previous };
    if (type === 'child') next[key] = 'child';
    else delete next[key];
    // Optimistic update; the backend (shared SQL storage) is the source of truth.
    saveCachedAccountTypes(next);
    set({ accountTypes: next });
    try {
      const res = await fetch(getApiUrl('/api/account-types'), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ display_name: userName.trim(), account_type: type }),
      });
      if (!res.ok) throw new Error(t('error.httpStatus', { status: res.status }));
    } catch (err) {
      const reason = err instanceof Error ? err.message : t('error.networkError');
      saveCachedAccountTypes(previous);
      set({
        accountTypes: previous,
        errorMessage: t('error.accountTypeSaveFailed', { name: userName.trim(), reason }),
      });
    }
  },

  fetchAccountTypes: async () => {
    try {
      const res = await fetch(getApiUrl('/api/account-types'), { credentials: 'include' });
      if (res.ok) {
        const data = (await res.json()) as { account_types?: Record<string, string> };
        if (data && data.account_types && typeof data.account_types === 'object') {
          const types: AccountTypes = {};
          for (const [k, v] of Object.entries(data.account_types)) {
            if (v === 'child') types[k] = 'child';
          }
          saveCachedAccountTypes(types);
          set({ accountTypes: types });
        }
      }
    } catch {
      // offline: keep locally cached account types
    }
  },

  openSettings: () => {
    pushRoute({ kind: 'settings' });
    set({
      isSettingsOpen: true,
      isStatsOpen: false,
      editingIssue: null,
      routeTaskKey: null,
      routeTaskStatus: null,
      routeTaskError: null,
      isCreateModalOpen: false,
    });
  },

  closeSettings: () => {
    const wasOpen = get().isSettingsOpen;
    set({ isSettingsOpen: false });
    if (wasOpen) closeOverlayRoute({ kind: 'view', view: get().currentView });
  },

  openStats: () => {
    pushRoute({ kind: 'stats' });
    set({
      isStatsOpen: true,
      isSettingsOpen: false,
      editingIssue: null,
      routeTaskKey: null,
      routeTaskStatus: null,
      routeTaskError: null,
      isCreateModalOpen: false,
      isConnectionModalOpen: false,
    });
  },

  closeStats: () => {
    const wasOpen = get().isStatsOpen;
    set({ isStatsOpen: false });
    if (wasOpen) closeOverlayRoute({ kind: 'view', view: get().currentView });
  },

  toggleShowChildren: () => {
    set((state) => ({ showChildren: !state.showChildren }));
  },

  toggleHideImages: () => {
    set((state) => {
      const next = !state.hideImages;
      saveCachedHideImages(next);
      return { hideImages: next };
    });
  },

  setHideImages: (hide: boolean) => {
    saveCachedHideImages(hide);
    set({ hideImages: hide });
  },

  setCelebrationSoundEnabled: (enabled: boolean) => {
    saveCelebrationSoundEnabled(enabled);
    set({ celebrationSoundEnabled: enabled });
  },

  setCelebrationMascot: (selection: MascotSelection) => {
    const validSelection: MascotSelection = isValidMascotSelection(selection)
      ? selection
      : 'random';
    saveCelebrationMascot(validSelection);
    set({ celebrationMascot: validSelection });
  },

  scheduleAllDoneCelebration: ({
    personName,
    issueKey,
    mascotId,
    delayMs = 450,
  }: ScheduleAllDoneCelebrationPayload) => {
    clearScheduledAllDoneCelebration();
    pendingAllDoneCelebrationIssueKey = issueKey;

    const triggerNow = () => {
      pendingAllDoneCelebrationTimer = null;
      pendingAllDoneCelebrationIssueKey = null;
      const state = get();
      const resolvedMascot =
        mascotId ?? resolveMascotId(state.celebrationMascot, state.currentDateKey);
      set({
        activeAllDoneCelebration: {
          personName,
          issueKey,
          mascotId: resolvedMascot,
          triggeredAt: Date.now(),
        },
      });
    };

    if (delayMs <= 0) {
      triggerNow();
    } else {
      pendingAllDoneCelebrationTimer = setTimeout(triggerNow, delayMs);
    }
  },

  dismissAllDoneCelebration: () => {
    clearScheduledAllDoneCelebration();
    set({ activeAllDoneCelebration: null });
  },

  setEditingIssue: (issue: JiraIssue | null) => {
    if (issue) {
      pushRoute({ kind: 'task', key: issue.key });
      set({
        editingIssue: issue,
        routeTaskKey: issue.key,
        routeTaskStatus: null,
        routeTaskError: null,
        isCreateModalOpen: false,
        isConnectionModalOpen: false,
      });
    } else {
      const wasOpen = Boolean(get().editingIssue) || get().routeTaskKey !== null;
      set({
        editingIssue: null,
        routeTaskKey: null,
        routeTaskStatus: null,
        routeTaskError: null,
      });
      if (wasOpen) closeOverlayRoute({ kind: 'view', view: get().currentView });
    }
  },

  openIssueByKey: async (key: string) => {
    const { issues } = get();
    const existing = issues.find((i) => i.key === key);
    if (existing) {
      get().setEditingIssue(existing);
      return;
    }
    pushRoute({ kind: 'task', key });
    set({
      routeTaskKey: key,
      editingIssue: null,
      routeTaskStatus: 'loading',
      routeTaskError: null,
      isCreateModalOpen: false,
      isConnectionModalOpen: false,
      isSettingsOpen: false,
      isStatsOpen: false,
    });
    try {
      const res = await fetch(getApiUrl(`/api/issues/${encodeURIComponent(key)}`), {
        credentials: 'include',
      });
      if (res.ok) {
        const fetched: JiraIssue = await res.json();
        set((state) => {
          const filtered =
            fetched.key !== key ? state.issues.filter((i) => i.key !== key) : state.issues;
          const exists = filtered.some((i) => i.key === fetched.key);
          const nextIssues = exists
            ? filtered.map((i) => (i.key === fetched.key ? fetched : i))
            : sortIssuesByRank([fetched, ...filtered]);
          return {
            issues: nextIssues,
            editingIssue: fetched,
            routeTaskKey: fetched.key,
            routeTaskStatus: null,
            routeTaskError: null,
          };
        });
        if (fetched.key !== key) {
          replaceRoute({ kind: 'task', key: fetched.key });
        }
      } else if (res.status === 404) {
        set({ routeTaskStatus: 'not_found', routeTaskError: null });
      } else {
        const err = await res.json().catch(() => ({}));
        set({
          routeTaskStatus: 'error',
          routeTaskError: err.detail || `Failed to fetch issue (HTTP ${res.status})`,
        });
      }
    } catch (err) {
      set({
        routeTaskStatus: 'error',
        routeTaskError:
          err instanceof Error ? err.message : 'Unable to connect to Jira backend server.',
      });
    }
  },

  openCreateModal: (initialValues?: Partial<IssueCreatePayload>) => {
    pushRoute({ kind: 'create' });
    set({
      isCreateModalOpen: true,
      createInitialValues: initialValues || null,
      editingIssue: null,
      routeTaskKey: null,
      routeTaskStatus: null,
      routeTaskError: null,
      isConnectionModalOpen: false,
    });
  },

  setCreateModalOpen: (open: boolean) => {
    if (open) {
      pushRoute({ kind: 'create' });
      set({
        isCreateModalOpen: true,
        createInitialValues: null,
        editingIssue: null,
        routeTaskKey: null,
        routeTaskStatus: null,
        routeTaskError: null,
        isConnectionModalOpen: false,
      });
    } else {
      const wasOpen = get().isCreateModalOpen;
      set({ isCreateModalOpen: false, createInitialValues: null });
      if (wasOpen) closeOverlayRoute({ kind: 'view', view: get().currentView });
    }
  },

  setConnectionModalOpen: (open: boolean) => {
    if (open) {
      pushRoute({ kind: 'status' });
      set({
        isConnectionModalOpen: true,
        editingIssue: null,
        routeTaskKey: null,
        routeTaskStatus: null,
        routeTaskError: null,
        isCreateModalOpen: false,
      });
    } else {
      const wasOpen = get().isConnectionModalOpen;
      set({ isConnectionModalOpen: false });
      if (wasOpen) closeOverlayRoute({ kind: 'view', view: get().currentView });
    }
  },

  setCurrentView: (view: DashboardView) => {
    saveCachedView(view);
    pushRoute({ kind: 'view', view });
    set({
      currentView: view,
      editingIssue: null,
      routeTaskKey: null,
      routeTaskStatus: null,
      routeTaskError: null,
      isCreateModalOpen: false,
      isConnectionModalOpen: false,
      isSettingsOpen: false,
      isStatsOpen: false,
    });
  },

  applyRoute: (route: Route) => {
    if (route.kind === 'settings') {
      set({
        isSettingsOpen: true,
        isStatsOpen: false,
        isConnectionModalOpen: false,
        editingIssue: null,
        routeTaskKey: null,
        routeTaskStatus: null,
        routeTaskError: null,
        isCreateModalOpen: false,
      });
    } else if (route.kind === 'stats') {
      set({
        isStatsOpen: true,
        isSettingsOpen: false,
        isConnectionModalOpen: false,
        editingIssue: null,
        routeTaskKey: null,
        routeTaskStatus: null,
        routeTaskError: null,
        isCreateModalOpen: false,
      });
    } else if (route.kind === 'status') {
      set({
        isConnectionModalOpen: true,
        isSettingsOpen: false,
        isStatsOpen: false,
        isCreateModalOpen: false,
        editingIssue: null,
        routeTaskKey: null,
        routeTaskStatus: null,
        routeTaskError: null,
      });
    } else if (route.kind === 'task') {
      const existing = get().issues.find((i) => i.key === route.key);
      set({
        routeTaskKey: route.key,
        routeTaskStatus: existing ? null : 'loading',
        routeTaskError: null,
        isCreateModalOpen: false,
        isConnectionModalOpen: false,
        isSettingsOpen: false,
        isStatsOpen: false,
        editingIssue: existing || null,
      });
      void get().resolveRouteTask();
    } else if (route.kind === 'create') {
      set({
        isCreateModalOpen: true,
        isConnectionModalOpen: false,
        isSettingsOpen: false,
        isStatsOpen: false,
        editingIssue: null,
        routeTaskKey: null,
        routeTaskStatus: null,
        routeTaskError: null,
      });
    } else if (route.kind === 'view') {
      saveCachedView(route.view);
      set({
        currentView: route.view,
        editingIssue: null,
        routeTaskKey: null,
        routeTaskStatus: null,
        routeTaskError: null,
        isCreateModalOpen: false,
        isConnectionModalOpen: false,
        isSettingsOpen: false,
        isStatsOpen: false,
      });
    } else {
      // Root: show the last used view, with no overlays.
      const view = loadCachedView();
      replaceRoute({ kind: 'view', view });
      set({
        currentView: view,
        editingIssue: null,
        routeTaskKey: null,
        routeTaskStatus: null,
        routeTaskError: null,
        isCreateModalOpen: false,
        isConnectionModalOpen: false,
        isSettingsOpen: false,
        isStatsOpen: false,
      });
    }
  },

  resolveRouteTask: async () => {
    const {
      routeTaskKey,
      editingIssue,
      issues,
      isLoading,
      isSyncing,
      initialSyncCompleted,
      errorMessage,
    } = get();
    if (!routeTaskKey) return;
    if (editingIssue?.key === routeTaskKey) {
      if (get().routeTaskStatus !== null) {
        set({ routeTaskStatus: null, routeTaskError: null });
      }
      return;
    }
    const found = issues.find((i) => i.key === routeTaskKey);
    if (found) {
      set({ editingIssue: found, routeTaskStatus: null, routeTaskError: null });
      return;
    }

    // Still in the process of initial board sync or background sync
    if (!initialSyncCompleted || isLoading || isSyncing) {
      if (get().routeTaskStatus !== 'loading') {
        set({ routeTaskStatus: 'loading', routeTaskError: null });
      }
      return;
    }

    // Initial sync ended in a failure
    if (errorMessage) {
      set({
        routeTaskStatus: 'error',
        routeTaskError: errorMessage,
      });
      return;
    }

    // Initial sync is completed and the task was not in the board list.
    // Query single issue endpoint to verify if it exists outside board or was freshly created.
    try {
      const res = await fetch(getApiUrl(`/api/issues/${encodeURIComponent(routeTaskKey)}`), {
        credentials: 'include',
      });
      if (res.ok) {
        const fetched: JiraIssue = await res.json();
        set((state) => {
          const filtered =
            fetched.key !== routeTaskKey
              ? state.issues.filter((i) => i.key !== routeTaskKey)
              : state.issues;
          const exists = filtered.some((i) => i.key === fetched.key);
          const nextIssues = exists
            ? filtered.map((i) => (i.key === fetched.key ? fetched : i))
            : sortIssuesByRank([fetched, ...filtered]);
          return {
            issues: nextIssues,
            editingIssue: fetched,
            routeTaskKey: fetched.key,
            routeTaskStatus: null,
            routeTaskError: null,
          };
        });
        if (fetched.key !== routeTaskKey) {
          replaceRoute({ kind: 'task', key: fetched.key });
        }
      } else if (res.status === 404) {
        set({ routeTaskStatus: 'not_found', routeTaskError: null });
      } else {
        const err = await res.json().catch(() => ({}));
        set({
          routeTaskStatus: 'error',
          routeTaskError: err.detail || `Failed to fetch issue (HTTP ${res.status})`,
        });
      }
    } catch (err) {
      set({
        routeTaskStatus: 'error',
        routeTaskError:
          err instanceof Error ? err.message : 'Unable to connect to Jira backend server.',
      });
    }
  },

  toggleBacklogExpandedOnBoard: () => {
    set((state) => ({ isBacklogExpandedOnBoard: !state.isBacklogExpandedOnBoard }));
  },

  moveToBacklog: async (issueKey: string) => {
    await get().transitionIssueOptimistic(issueKey, 'todo', 'Backlog');
  },

  moveToBoard: async (issueKey: string) => {
    const { columns } = get();
    const activeCols = columns.filter((c) => c.name.trim().toLowerCase() !== 'backlog');
    const firstActiveCol = activeCols[0] || { category: 'todo' as const, name: 'To Do' };
    await get().transitionIssueOptimistic(
      issueKey,
      firstActiveCol.category,
      firstActiveCol.name
    );
  },

  setTheme: (newTheme: ThemeMode) => {
    const { darkVariant } = get();
    const resolvedTheme = applyTheme(newTheme, darkVariant);
    set({ theme: newTheme, resolvedTheme });
  },

  setDarkVariant: (newDarkVariant: DarkThemeVariant) => {
    const { theme } = get();
    const resolvedTheme = applyTheme(theme, newDarkVariant);
    set({ darkVariant: newDarkVariant, resolvedTheme });
  },

  syncSystemTheme: () => {
    const { theme, darkVariant } = get();
    if (theme === 'auto') {
      const resolvedTheme = applyTheme(theme, darkVariant);
      set({ resolvedTheme });
    }
  },

  setWsConnected: (connected: boolean) => {
    set({ wsConnected: connected });
    if (connected) {
      if (get().offlineOutbox.length > 0) {
        if (typeof window === 'undefined' || !(window as any).__DISABLE_AUTO_FLUSH__) {
          void get().flushOfflineQueue();
        }
      } else if (get().syncStatus === 'offline') {
        set({ syncStatus: 'synced', syncError: null });
      }
    }
  },

  setConnectionDetails: (details: Partial<ConnectionDetails>) => {
    set((state) => ({ connectionDetails: { ...state.connectionDetails, ...details } }));
  },

  setActiveFilters: (filters: string[]) => {
    set({
      activeFilters: filters,
      activeFilter: filters.length === 0 ? 'all' : filters.join(','),
    });
  },

  toggleFilter: (filter: string) => {
    set((state) => {
      if (filter === 'all') {
        return { activeFilters: [], activeFilter: 'all' };
      }
      const exists = state.activeFilters.includes(filter);
      const updated = exists
        ? state.activeFilters.filter((f) => f !== filter)
        : [...state.activeFilters, filter];
      return {
        activeFilters: updated,
        activeFilter: updated.length === 0 ? 'all' : updated.join(','),
      };
    });
  },

  setActiveFilter: (filter: string) => {
    if (filter === 'all') {
      set({ activeFilters: [], activeFilter: 'all' });
    } else {
      set({ activeFilters: [filter], activeFilter: filter });
    }
  },

  setSearchQuery: (query: string) => {
    set({ searchQuery: query });
  },

  setErrorMessage: (msg: string | null) => {
    set({ errorMessage: msg });
  },

  setCurrentDateKey: (dateKey: string) => {
    if (dateKey && dateKey !== get().currentDateKey) {
      set({ currentDateKey: dateKey });
    }
  },

  handleDateRollover: async (newDateKey?: string) => {
    const resolvedKey = newDateKey || getLocalDateKey();
    if (resolvedKey !== get().currentDateKey) {
      set({ currentDateKey: resolvedKey });
    }

    if (get().isAuthRequired) {
      return;
    }

    // If explicitly offline or local offline mutations are queued, defer network refresh
    if (
      (typeof navigator !== 'undefined' && navigator.onLine === false) ||
      get().offlineOutbox.length > 0
    ) {
      set({ pendingRolloverRefresh: true });
      return;
    }

    await get().loadBoard({ silent: true });
    if (get().syncStatus === 'offline') {
      set({ pendingRolloverRefresh: true });
    }
  },

  loadBoard: async (options?: { silent?: boolean; refresh?: boolean }) => {
    const silent = Boolean(options?.silent);
    const forceRefresh = Boolean(options?.refresh);
    const hasExistingData = get().issues.length > 0 || Boolean(get().boardName);
    if (!hasExistingData) {
      set({ isLoading: true });
    } else {
      set({ isSyncing: true });
    }
    if (!forceRefresh) {
      // Fetch users and account types in parallel during normal startup/background sync
      get().fetchUsers().catch(() => {});
      get().fetchAccountTypes().catch(() => {});
    }
    try {
      const boardEndpoint = forceRefresh ? '/api/board?refresh=true' : '/api/board';
      const res = await fetch(getApiUrl(boardEndpoint), { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        const nextState: CachedBoardData = {
          boardId: data.board_id || get().boardId || '',
          boardName: data.board_name || 'Engineering Sprint Board',
          sprintName: data.sprint_name || '',
          jiraUrl: data.jira_url || 'https://jira.example.com',
          columns: data.columns && data.columns.length > 0 ? data.columns : DEFAULT_COLUMNS,
          issues: sortIssuesByRank(data.issues || []),
          availableUsers: get().availableUsers,
          geminiConfigured: Boolean(data.gemini_configured),
          geminiStats: data.gemini_stats ?? null,
          lastSeenSeq: get().lastSeenSeq,
        };
        saveCachedBoard(nextState);
        set({
          ...nextState,
          boardId: data.board_id || get().boardId || '',
          geminiConfigured: Boolean(data.gemini_configured),
          geminiStats: data.gemini_stats ?? null,
          errorMessage: null,
          isLoading: false,
          isSyncing: false,
          initialSyncCompleted: true,
          isAuthRequired: false,
          pendingRolloverRefresh: false,
          ...(get().offlineOutbox.length === 0 ? { syncStatus: 'synced' as const } : {}),
        });
        if (forceRefresh) {
          // Wait for board refresh to update backend storage before querying /api/users
          await Promise.all([
            get().fetchUsers().catch(() => {}),
            get().fetchAccountTypes().catch(() => {}),
          ]);
        }
        void get().resolveRouteTask();
      } else {
        const err = await res.json().catch(() => ({}));
        if (res.status === 401) {
          set({
            isAuthRequired: true,
            errorMessage: null,
            isLoading: false,
            isSyncing: false,
            initialSyncCompleted: true,
          });
          void get().resolveRouteTask();
          return;
        }
        set({
          errorMessage:
            silent && hasExistingData
              ? get().errorMessage
              : err.detail || t('error.loadBoardHttp', { status: res.status }),
          isLoading: false,
          isSyncing: false,
          initialSyncCompleted: true,
          ...(silent ? { pendingRolloverRefresh: true } : {}),
        });
        void get().resolveRouteTask();
      }
    } catch {
      const hasData = get().issues.length > 0 || Boolean(get().boardName);
      set({
        errorMessage: hasData ? null : t('error.connectBackend'),
        isLoading: false,
        isSyncing: false,
        initialSyncCompleted: true,
        syncStatus: 'offline',
        ...(silent ? { pendingRolloverRefresh: true } : {}),
      });
      void get().resolveRouteTask();
    }
  },

  fetchUsers: async () => {
    try {
      const res = await fetch(getApiUrl('/api/users'), { credentials: 'include' });
      if (res.ok) {
        const rawUsers: JiraUser[] = await res.json();
        if (Array.isArray(rawUsers)) {
          // Deduplicate incoming users by accountId (fallback to lowercase displayName)
          const deduped: JiraUser[] = [];
          const seenIds = new Set<string>();
          const seenNames = new Set<string>();
          const canonicalById = new Map<string, JiraUser>();

          for (const u of rawUsers) {
            const accId = getUserAccountId(u);
            const dispName = getUserDisplayName(u);
            if (!accId && !dispName) continue;
            if (accId) {
              if (seenIds.has(accId)) continue;
              seenIds.add(accId);
              canonicalById.set(accId, u);
            } else if (dispName) {
              const lower = dispName.toLowerCase();
              if (seenNames.has(lower)) continue;
              seenNames.add(lower);
            }
            deduped.push(u);
          }

          const state = get();
          let nextCurrentUser = state.currentUser;
          let nextCurrentUserAccountId = state.currentUserAccountId;

          if (deduped.length > 0) {
            const curNameLower = (state.currentUser || '').trim().toLowerCase();
            let matched: JiraUser | undefined;

            // 1. Match by persisted currentUserAccountId (tracks renames seamlessly)
            if (state.currentUserAccountId) {
              matched = canonicalById.get(state.currentUserAccountId);
            }

            // 2. Match by currentUser displayName
            if (!matched && curNameLower) {
              matched = deduped.find(
                (u) => getUserDisplayName(u)?.toLowerCase() === curNameLower
              );
            }

            // 3. Upgrade path: match pre-rename currentUser displayName to an accountId on
            //    cached issues or prior availableUsers that still exists in the fresh roster
            if (!matched && curNameLower) {
              const priorUser = state.availableUsers.find(
                (u) => getUserDisplayName(u)?.toLowerCase() === curNameLower
              );
              const priorId =
                getUserAccountId(priorUser) ||
                getUserAccountId(
                  state.issues.find(
                    (i) => getUserDisplayName(i.assignee)?.toLowerCase() === curNameLower
                  )?.assignee
                );
              if (priorId) {
                matched = canonicalById.get(priorId);
              }
            }

            // 4. Fallback for removed/stale currentUser: match OAuth profile name, else first active user
            if (!matched) {
              const authName = state.authStatus?.user?.name?.trim().toLowerCase();
              if (authName) {
                matched = deduped.find(
                  (u) => getUserDisplayName(u)?.toLowerCase() === authName
                );
              }
              if (!matched) {
                matched = deduped[0];
              }
            }

            if (matched) {
              const matchedName = getUserDisplayName(matched);
              const matchedId = getUserAccountId(matched) || null;
              if (matchedName) {
                nextCurrentUser = matchedName;
                nextCurrentUserAccountId = matchedId;
                saveCachedUser(matchedName);
                saveCachedUserAccountId(matchedId);
              }
            }
          }

          // Reconcile cached issue assignee display names/avatars with fresh Jira profiles
          let issuesChanged = false;
          const reconciledIssues = state.issues.map((issue) => {
            const accId = getUserAccountId(issue.assignee);
            if (!accId) return issue;
            const fresh = canonicalById.get(accId);
            if (!fresh) return issue;
            const freshName = getUserDisplayName(fresh);
            const freshAvatar = getUserAvatarUrl(fresh);
            const curName = getUserDisplayName(issue.assignee);
            const curAvatar = getUserAvatarUrl(issue.assignee);
            if (freshName && (freshName !== curName || (freshAvatar && freshAvatar !== curAvatar))) {
              issuesChanged = true;
              return {
                ...issue,
                assignee: {
                  ...issue.assignee,
                  accountId: accId,
                  account_id: accId,
                  displayName: freshName,
                  display_name: freshName,
                  avatarUrl: freshAvatar ?? curAvatar,
                  avatar_url: freshAvatar ?? curAvatar,
                },
              };
            }
            return issue;
          });

          set({
            availableUsers: deduped,
            currentUser: nextCurrentUser,
            currentUserAccountId: nextCurrentUserAccountId,
            ...(issuesChanged ? { issues: reconciledIssues } : {}),
          });

          const cached = loadCachedBoard();
          if (cached) {
            saveCachedBoard({
              ...cached,
              availableUsers: deduped,
              ...(issuesChanged ? { issues: reconciledIssues } : {}),
            });
          }
        }
      }
    } catch {
      // offline / quiet ignore
    }
  },

  fetchGeminiStats: async () => {
    try {
      const res = await fetch(getApiUrl('/api/gemini/stats'), { credentials: 'include' });
      if (res.ok) {
        const stats: GeminiUsageStats = await res.json();
        set({ geminiStats: stats });
      }
    } catch {
      // offline / quiet ignore
    }
  },

  transitionIssueOptimistic: async (
    issueKey: string,
    targetCategory: JiraStatusCategory,
    targetStatus?: string,
    options?: TransitionMutationOptions
  ) => {
    // If this issue has a pending quick done, clear it since we are transitioning now
    const pending = get().pendingQuickDone;
    if (pending && pending.issueKey === issueKey) {
      clearTimeout(pending.timeoutId);
      set({ pendingQuickDone: null });
    }

    const { issues, columns, rollbackQueue } = get();
    const originalIssue = issues.find((i) => i.key === issueKey);
    if (!originalIssue) return;
    if (
      originalIssue.status.category === targetCategory &&
      (!targetStatus || originalIssue.status.name === targetStatus)
    ) {
      return;
    }

    // 1. Instant Optimistic State Mutation (< 50ms)
    const exactNameCol = targetStatus
      ? columns.find((c) => c.name.trim().toLowerCase() === targetStatus.trim().toLowerCase())
      : undefined;
    const targetCol = exactNameCol || columns.find((c) => c.category === targetCategory);
    const resolvedStatusId = options?.targetStatusId || exactNameCol?.status_ids?.[0];
    const targetStatusId =
      resolvedStatusId || targetCol?.status_ids?.[0] || targetCol?.id || `col-${targetCategory}`;
    const targetTitle =
      targetStatus || targetCol?.name || CATEGORY_TITLES[targetCategory] || targetCategory;
    const updatedIssues = issues.map((item) => {
      if (item.key !== issueKey) return item;
      return {
        ...item,
        status: {
          id: targetStatusId,
          category: targetCategory,
          name: targetTitle,
        },
        updated_at: new Date().toISOString(),
        _optimisticState: 'pending' as const,
        _pendingTargetStatusId: targetCategory,
      };
    });

    set({
      issues: updatedIssues,
      rollbackQueue: { ...rollbackQueue, [issueKey]: originalIssue },
    });
    persistCurrentBoardState(get);

    // 2. Background Asynchronous Sync to Backend & Jira
    await syncTransitionToBackend(
      issueKey,
      originalIssue,
      targetCategory,
      targetStatus,
      get,
      set,
      options
    );
  },

  markIssueDoneWithUndo: (
    issueKey: string,
    targetCategory: JiraStatusCategory = 'done',
    targetStatus?: string,
    delayMs = 5000,
    options?: TransitionMutationOptions
  ) => {
    // 0. If previous pending exists, flush it immediately to backend
    const existing = get().pendingQuickDone;
    if (existing) {
      clearTimeout(existing.timeoutId);
      void syncTransitionToBackend(
        existing.issueKey,
        existing.originalIssue,
        existing.targetCategory,
        existing.targetStatus,
        get,
        set,
        existing.options
      );
    }

    const { issues, columns, rollbackQueue } = get();
    const originalIssue = issues.find((i) => i.key === issueKey);
    if (!originalIssue) return;
    if (
      originalIssue.status.category === targetCategory &&
      (!targetStatus || originalIssue.status.name === targetStatus)
    ) {
      return;
    }

    // 1. Instant Optimistic State Mutation (< 50ms)
    const exactNameCol = targetStatus
      ? columns.find((c) => c.name.trim().toLowerCase() === targetStatus.trim().toLowerCase())
      : undefined;
    const targetCol = exactNameCol || columns.find((c) => c.category === targetCategory);
    const resolvedStatusId = options?.targetStatusId || exactNameCol?.status_ids?.[0];
    const targetStatusId =
      resolvedStatusId || targetCol?.status_ids?.[0] || targetCol?.id || `col-${targetCategory}`;
    const targetTitle =
      targetStatus || targetCol?.name || CATEGORY_TITLES[targetCategory] || targetCategory;
    const updatedIssues = issues.map((item) => {
      if (item.key !== issueKey) return item;
      return {
        ...item,
        status: {
          id: targetStatusId,
          category: targetCategory,
          name: targetTitle,
        },
        updated_at: new Date().toISOString(),
        _optimisticState: 'pending' as const,
        _pendingTargetStatusId: targetCategory,
      };
    });

    // 2. Schedule delayed backend sync
    const timeoutId = setTimeout(async () => {
      const current = get().pendingQuickDone;
      if (current && current.issueKey === issueKey) {
        set({ pendingQuickDone: null });
        await syncTransitionToBackend(
          issueKey,
          originalIssue,
          targetCategory,
          targetStatus,
          get,
          set,
          options
        );
      }
    }, delayMs);

    set({
      issues: updatedIssues,
      rollbackQueue: { ...rollbackQueue, [issueKey]: originalIssue },
      pendingQuickDone: {
        issueKey,
        originalIssue,
        timeoutId,
        targetCategory,
        targetStatus,
        options,
        startTime: Date.now(),
        durationMs: delayMs,
      },
    });
    persistCurrentBoardState(get);
  },

  undoQuickDone: () => {
    const pending = get().pendingQuickDone;
    if (!pending) return;
    clearTimeout(pending.timeoutId);
    const { issueKey, originalIssue } = pending;
    if (pendingAllDoneCelebrationIssueKey === issueKey) {
      clearScheduledAllDoneCelebration();
    }
    set((state) => ({
      issues: state.issues.map((item) => (item.key === issueKey ? originalIssue : item)),
      pendingQuickDone: null,
      activeAllDoneCelebration:
        state.activeAllDoneCelebration?.issueKey === issueKey
          ? null
          : state.activeAllDoneCelebration,
    }));
    persistCurrentBoardState(get);
  },

  flushPendingQuickDone: async () => {
    const pending = get().pendingQuickDone;
    if (!pending) return;
    clearTimeout(pending.timeoutId);
    set({ pendingQuickDone: null });
    await syncTransitionToBackend(
      pending.issueKey,
      pending.originalIssue,
      pending.targetCategory,
      pending.targetStatus,
      get,
      set
    );
  },

  updateIssueOptimistic: async (issueKey: string, updates: IssueUpdatePayload) => {
    const { issues, columns, rollbackQueue } = get();
    const originalIssue = issues.find((i) => i.key === issueKey);
    if (!originalIssue) return;

    // 1. Instant Optimistic State Mutation (< 50ms)
    let newStatus = originalIssue.status;
    if (updates.status_name || updates.status_category) {
      const targetCategory = updates.status_category || originalIssue.status.category;
      const targetName = updates.status_name || originalIssue.status.name;
      const targetCol = columns.find(
        (c) =>
          (updates.status_name && c.name.trim().toLowerCase() === updates.status_name.trim().toLowerCase()) ||
          c.category === targetCategory
      );
      const targetStatusId = targetCol?.status_ids?.[0] || targetCol?.id || originalIssue.status.id;
      newStatus = {
        id: targetStatusId,
        category: targetCategory,
        name: targetName,
      };
    }

    let newAssignee = originalIssue.assignee;
    if (updates.assignee_name !== undefined) {
      if (!updates.assignee_name || updates.assignee_name.trim() === '') {
        newAssignee = null;
      } else {
        const matchingUser = get().availableUsers?.find(
          (u) =>
            (u.displayName || u.display_name)?.toLowerCase() ===
            updates.assignee_name?.trim().toLowerCase()
        );
        newAssignee = {
          accountId:
            updates.assignee_account_id ??
            matchingUser?.accountId ??
            matchingUser?.account_id ??
            originalIssue.assignee?.accountId,
          displayName: updates.assignee_name.trim(),
          avatarUrl:
            matchingUser?.avatarUrl ||
            matchingUser?.avatar_url ||
            originalIssue.assignee?.avatarUrl,
        };
      }
    } else if (updates.assignee_account_id !== undefined && originalIssue.assignee) {
      newAssignee = {
        ...originalIssue.assignee,
        accountId: updates.assignee_account_id ?? undefined,
      };
    }

    const updatedIssues = issues.map((item) => {
      if (item.key !== issueKey) return item;
      return {
        ...item,
        summary: updates.summary !== undefined ? updates.summary : item.summary,
        description:
          updates.description !== undefined ? updates.description : item.description,
        issue_type:
          updates.issue_type !== undefined
            ? updates.issue_type
            : item.issue_type || item.issueType,
        priority: updates.priority !== undefined ? updates.priority : item.priority,
        status: newStatus,
        assignee: newAssignee,
        story_points:
          updates.story_points !== undefined
            ? updates.story_points
            : item.story_points ?? item.storyPoints,
        due_date:
          updates.due_date !== undefined ? updates.due_date : item.due_date ?? item.dueDate,
        start_date:
          updates.start_date !== undefined ? updates.start_date : item.start_date ?? item.startDate,
        recreate_after:
          updates.recreate_after !== undefined
            ? updates.recreate_after
            : item.recreate_after ?? item.recreateAfter,
        updated_at: new Date().toISOString(),
        _optimisticState: 'pending' as const,
      };
    });

    const wasEditing = Boolean(get().editingIssue) || get().routeTaskKey !== null;
    set({
      issues: updatedIssues,
      rollbackQueue: { ...rollbackQueue, [issueKey]: originalIssue },
      editingIssue: null,
      routeTaskKey: null,
    });
    if (wasEditing) closeOverlayRoute({ kind: 'view', view: get().currentView });
    persistCurrentBoardState(get);

    // Calculate dirty single-field delta
    const delta: Record<string, any> = {};
    for (const [key, val] of Object.entries(updates)) {
      if (val !== undefined) {
        delta[key] = val;
      }
    }

    // 2. Background Asynchronous Sync to Backend
    try {
      const res = await fetch(getApiUrl(`/api/issues/${issueKey}`), {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });

      if (!res.ok) {
        throw new ServerRejectionError(`Server returned ${res.status}`);
      }

      const updated: JiraIssue = await res.json();
      set((state) => ({
        issues: reconcileIssueMutationResponse(state.issues, issueKey, updated, {
          fallbackRank: originalIssue.rank ?? undefined,
        }),
      }));
      persistCurrentBoardState(get);
    } catch (err) {
      if (isServerRejectionError(err)) {
        // 3. Graceful Rollback on Server Rejection
        set((state) => {
          const rollbackIssue = state.rollbackQueue[issueKey] || originalIssue;
          return {
            issues: state.issues.map((item) =>
              item.key === issueKey ? { ...rollbackIssue, _optimisticState: 'failed' } : item
            ),
            errorMessage: t('error.updateFailed', { key: issueKey }),
          };
        });

        setTimeout(() => {
          if (get().errorMessage?.includes(issueKey)) {
            set({ errorMessage: null });
          }
        }, 5000);
      } else {
        // Network failure / offline: keep optimistic state and queue delta
        const outboxItem: OfflineOutboxItem = {
          id: `outbox-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          action: 'update_issue',
          issueKey,
          payload: delta,
          createdAt: Date.now(),
        };
        const updatedOutbox = [...get().offlineOutbox, outboxItem];
        saveCachedOutbox(updatedOutbox);
        set({
          offlineOutbox: updatedOutbox,
          pendingSyncCount: updatedOutbox.length,
          syncStatus: 'offline',
        });
        persistCurrentBoardState(get);
      }
    }
  },

  createIssueOptimistic: async (payload: IssueCreatePayload) => {
    const { columns, issues } = get();

    // 1. Instant Optimistic State Mutation (< 50ms)
    const tempKey = payload.temp_key || generateTempIssueKey();
    const targetCategory = payload.status_category || 'todo';
    const targetStatusName = payload.status_name || CATEGORY_TITLES[targetCategory] || 'To Do';

    const targetCol = columns.find(
      (c) =>
        (payload.status_name && c.name.trim().toLowerCase() === payload.status_name.trim().toLowerCase()) ||
        c.category === targetCategory
    );
    const targetStatusId =
      payload.status_id || targetCol?.status_ids?.[0] || targetCol?.id || `col-${targetCategory}`;

    // Calculate highest rank so new task appears at the top of the list
    const realIssues = issues.filter((i) => !isTempIssueKey(i.key));
    const topReal = realIssues.length > 0 ? realIssues[0] : null;
    let topIssueKey: string | null = topReal?.key || null;

    const rankedIssues = issues.filter((i) => Boolean(i.rank));
    let topRank: string = '0|i00001:';
    if (rankedIssues.length > 0) {
      const sortedRanks = [...rankedIssues].sort((a, b) => (a.rank! < b.rank! ? -1 : 1));
      topRank = calculateRankBetween(null, sortedRanks[0].rank);
      const topRankedReal = sortedRanks.find((i) => !isTempIssueKey(i.key));
      if (topRankedReal) {
        topIssueKey = topRankedReal.key;
      }
    }

    const matchingUser = get().availableUsers?.find(
      (u) =>
        (u.displayName || u.display_name)?.toLowerCase() ===
        payload.assignee_name?.trim().toLowerCase()
    );
    const resolvedAccountId =
      payload.assignee_account_id ||
      matchingUser?.accountId ||
      matchingUser?.account_id ||
      undefined;

    const newAssignee = payload.assignee_name?.trim()
      ? {
          accountId: resolvedAccountId || 'usr-1',
          displayName: payload.assignee_name.trim(),
          avatarUrl: matchingUser?.avatarUrl || matchingUser?.avatar_url,
        }
      : null;

    const tempIssue: JiraIssue = {
      id: tempKey,
      key: tempKey,
      summary: payload.summary,
      description: payload.description || null,
      issue_type: payload.issue_type || 'task',
      priority: payload.priority || 'medium',
      status: {
        id: targetStatusId,
        name: targetStatusName,
        category: targetCategory,
      },
      assignee: newAssignee,
      story_points: payload.story_points,
      due_date: payload.due_date,
      start_date: payload.start_date,
      recreate_after: payload.recreate_after,
      rank: topRank,
      _optimisticState: 'pending',
    };

    const currentBoardId = payload.board_id || get().boardId || undefined;
    const inferredProjectKey =
      payload.project_key ||
      (currentBoardId && !/^\d+$/.test(currentBoardId) ? currentBoardId.split('-')[0].toUpperCase() : undefined) ||
      (realIssues[0]?.key && !isTempIssueKey(realIssues[0].key) ? realIssues[0].key.split('-')[0].toUpperCase() : undefined);

    const clientMutationId = payload.client_mutation_id || generateMutationId();

    const finalPayload: IssueCreatePayload = {
      ...payload,
      board_id: currentBoardId,
      project_key: inferredProjectKey,
      assignee_account_id: resolvedAccountId || payload.assignee_account_id || undefined,
      status_id: targetStatusId,
      rank: topRank,
      target_rank: topRank,
      rank_before_key: payload.rank_before_key || topIssueKey,
      client_mutation_id: clientMutationId,
      temp_key: tempKey,
    };

    const wasCreating = get().isCreateModalOpen;
    set((state) => ({
      issues: sortIssuesByRank([tempIssue, ...state.issues]),
      isCreateModalOpen: false,
      createInitialValues: null,
    }));
    if (wasCreating) closeOverlayRoute({ kind: 'view', view: get().currentView });
    persistCurrentBoardState(get);

    // 2. Background Asynchronous Sync to Backend
    try {
      const res = await fetch(getApiUrl('/api/issues'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': clientMutationId,
        },
        body: JSON.stringify(finalPayload),
      });

      if (!res.ok) {
        throw new ServerRejectionError(`Server returned ${res.status}`);
      }

      const created: JiraIssue = await res.json();
      let createdRank = created.rank;
      if (!createdRank || (topRank && createdRank > topRank)) {
        createdRank = topRank;
      }
      const finalCreated: JiraIssue = {
        ...created,
        rank: createdRank,
        _optimisticState: isTempIssueKey(created.key) ? 'pending' : 'synced',
      };

      let shouldReplaceRoute = false;
      set((state) => {
        const withoutTemp = state.issues.filter((item) => item.key !== tempKey);
        const alreadyHasCreated = withoutTemp.some((item) => item.key === finalCreated.key);
        const nextIssues = alreadyHasCreated
          ? sortIssuesByRank(
              withoutTemp.map((item) =>
                item.key === finalCreated.key ? finalCreated : item
              )
            )
          : sortIssuesByRank(
              state.issues.map((item) =>
                item.key === tempKey ? finalCreated : item
              )
            );
        const editingWasTemp = state.editingIssue?.key === tempKey;
        const routeWasTemp = state.routeTaskKey === tempKey;
        if (finalCreated.key !== tempKey && (editingWasTemp || routeWasTemp)) {
          shouldReplaceRoute = true;
        }
        return {
          issues: nextIssues,
          editingIssue: editingWasTemp ? finalCreated : state.editingIssue,
          routeTaskKey: routeWasTemp ? finalCreated.key : state.routeTaskKey,
        };
      });
      if (shouldReplaceRoute) {
        replaceRoute({ kind: 'task', key: finalCreated.key });
      }
      persistCurrentBoardState(get);
      if (isTempIssueKey(finalCreated.key)) {
        scheduleTempIssueFallbackRefresh(finalCreated.key, get);
      }
      return finalCreated;
    } catch (err) {
      if (isServerRejectionError(err)) {
        // 3. Graceful Rollback on Server Rejection
        const createFailedMsg = t('error.createFailed');
        set((state) => ({
          issues: state.issues.filter((item) => item.key !== tempKey),
          errorMessage: createFailedMsg,
        }));

        setTimeout(() => {
          if (get().errorMessage === createFailedMsg) {
            set({ errorMessage: null });
          }
        }, 5000);
        return null;
      } else {
        // Network failure / offline: keep temp issue in state and queue creation
        const outboxItem: OfflineOutboxItem = {
          id: `outbox-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          action: 'create_issue',
          issueKey: tempKey,
          payload: { ...finalPayload },
          createdAt: Date.now(),
        };
        const updatedOutbox = [...get().offlineOutbox, outboxItem];
        saveCachedOutbox(updatedOutbox);
        set({
          offlineOutbox: updatedOutbox,
          pendingSyncCount: updatedOutbox.length,
          syncStatus: 'offline',
        });
        persistCurrentBoardState(get);
        return tempIssue;
      }
    }
  },

  deleteIssueOptimistic: async (issueKey: string) => {
    const { issues, rollbackQueue } = get();
    const originalIssue = issues.find((i) => i.key === issueKey);
    if (!originalIssue) return;

    // 1. Instant optimistic state removal (< 50ms)
    const nextIssues = issues.filter((i) => i.key !== issueKey);
    const nextEditing = get().editingIssue?.key === issueKey ? null : get().editingIssue;
    const nextRoute = get().routeTaskKey === issueKey ? null : get().routeTaskKey;

    set({
      issues: nextIssues,
      editingIssue: nextEditing,
      routeTaskKey: nextRoute,
      rollbackQueue: { ...rollbackQueue, [issueKey]: originalIssue },
    });
    persistCurrentBoardState(get);

    // 2. Perform async delete request
    try {
      const res = await fetch(getApiUrl(`/api/issues/${issueKey}`), {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        throw new Error(`Server returned ${res.status}`);
      }
      // Success: clear rollback entry
      const currentRollback = { ...get().rollbackQueue };
      delete currentRollback[issueKey];
      set({ rollbackQueue: currentRollback });
    } catch (err: any) {
      // Check if network offline
      const isNetworkError =
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        err.message === 'Failed to fetch' ||
        err.name === 'TypeError' ||
        err.message?.includes('offline') ||
        err.message?.includes('Network');

      if (isNetworkError) {
        const outboxItem: OfflineOutboxItem = {
          id: `del-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          action: 'delete_issue',
          issueKey,
          payload: {},
          createdAt: Date.now(),
        };
        const updatedOutbox = [...get().offlineOutbox, outboxItem];
        saveCachedOutbox(updatedOutbox);
        set({
          offlineOutbox: updatedOutbox,
          pendingSyncCount: updatedOutbox.length,
          syncStatus: 'offline',
        });
        return;
      }

      // Real failure -> rollback
      const currentRollback = { ...get().rollbackQueue };
      const issueToRestore = currentRollback[issueKey];
      delete currentRollback[issueKey];
      if (issueToRestore) {
        set({
          issues: sortIssuesByRank([...get().issues, issueToRestore]),
          rollbackQueue: currentRollback,
          errorMessage: t('error.deleteFailed', {
            key: issueKey,
            reason: err.message || t('error.serverError'),
          }),
        });
        persistCurrentBoardState(get);
      }
    }
  },

  rankIssueOptimistic: async (
    issueKey: string,
    rankBeforeKey?: string,
    rankAfterKey?: string,
    targetRank?: string
  ) => {
    const { issues, rollbackQueue } = get();
    const originalIssue = issues.find((i) => i.key === issueKey);
    if (!originalIssue) return;

    // 1. Instant Optimistic State Mutation (< 50ms)
    const newRank = targetRank || originalIssue.rank || '0|i00001:';

    const updatedIssues = sortIssuesByRank(
      issues.map((item) =>
        item.key === issueKey
          ? {
              ...item,
              rank: newRank,
              _optimisticState: 'pending' as const,
            }
          : item
      )
    );

    set({
      issues: updatedIssues,
      rollbackQueue: { ...rollbackQueue, [issueKey]: originalIssue },
    });
    persistCurrentBoardState(get);

    // 2. Background Asynchronous Sync to Backend & Jira
    try {
      const payload: Record<string, any> = {};
      if (rankBeforeKey !== undefined) payload.rank_before_key = rankBeforeKey;
      if (rankAfterKey !== undefined) payload.rank_after_key = rankAfterKey;
      if (targetRank !== undefined) {
        payload.target_rank = targetRank;
        payload.rank = targetRank;
      }

      const res = await fetch(getApiUrl(`/api/issues/${issueKey}/rank`), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new ServerRejectionError(`Server returned ${res.status}`);
      }

      const updated: JiraIssue = await res.json();
      let shouldReplaceRoute = false;
      set((state) => {
        const nextIssues = reconcileIssueMutationResponse(state.issues, issueKey, updated, {
          sort: true,
          fallbackRank: newRank,
          mergeExisting: true,
        });
        const editingWasOld = updated.key !== issueKey && state.editingIssue?.key === issueKey;
        const routeWasOld = updated.key !== issueKey && state.routeTaskKey === issueKey;
        if (editingWasOld || routeWasOld) {
          shouldReplaceRoute = true;
        }
        return {
          issues: nextIssues,
          editingIssue: editingWasOld
            ? { ...updated, rank: updated.rank || newRank, _optimisticState: 'synced' as const }
            : state.editingIssue,
          routeTaskKey: routeWasOld ? updated.key : state.routeTaskKey,
          rollbackQueue: Object.fromEntries(
            Object.entries(state.rollbackQueue).filter(([k]) => k !== issueKey)
          ),
        };
      });
      if (shouldReplaceRoute) {
        replaceRoute({ kind: 'task', key: updated.key });
      }
      persistCurrentBoardState(get);
    } catch (err) {
      if (isServerRejectionError(err)) {
        // 3. Graceful Rollback on Server Rejection
        set((state) => ({
          issues: sortIssuesByRank(
            state.issues.map((item) => (item.key === issueKey ? originalIssue : item))
          ),
          errorMessage: t('error.rankFailed', { key: issueKey }),
          rollbackQueue: Object.fromEntries(
            Object.entries(state.rollbackQueue).filter(([k]) => k !== issueKey)
          ),
        }));

        setTimeout(() => {
          if (get().errorMessage?.includes(issueKey)) {
            set({ errorMessage: null });
          }
        }, 5000);
      } else {
        // Network failure / offline: keep optimistic state and queue rank action
        const outboxItem: OfflineOutboxItem = {
          id: `outbox-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          action: 'rank_issue',
          issueKey,
          payload: {
            rank_before_key: rankBeforeKey,
            rank_after_key: rankAfterKey,
            target_rank: targetRank,
            rank: targetRank,
          },
          createdAt: Date.now(),
        };
        const updatedOutbox = [...get().offlineOutbox, outboxItem];
        saveCachedOutbox(updatedOutbox);
        set({
          offlineOutbox: updatedOutbox,
          pendingSyncCount: updatedOutbox.length,
          syncStatus: 'offline',
        });
        persistCurrentBoardState(get);
      }
    }
  },

  flushOfflineQueue: async () => {
    if (get().syncStatus === 'syncing') {
      return;
    }
    const currentQueue = [...get().offlineOutbox];
    if (currentQueue.length === 0) {
      set({ syncStatus: 'synced', pendingSyncCount: 0 });
      return;
    }

    set({ syncStatus: 'syncing', syncError: null });

    const keyRemap: Record<string, string> = {};

    for (const item of currentQueue) {
      const effectiveKey = item.issueKey ? keyRemap[item.issueKey] || item.issueKey : undefined;
      try {
        let res: Response;
        if (item.action === 'transition_issue' && effectiveKey) {
          res = await fetch(getApiUrl(`/api/issues/${effectiveKey}/transition`), {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item.payload),
          });
        } else if (item.action === 'update_issue' && effectiveKey) {
          res = await fetch(getApiUrl(`/api/issues/${effectiveKey}`), {
            method: 'PATCH',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item.payload),
          });
        } else if (item.action === 'rank_issue' && effectiveKey) {
          const rankPayload = { ...item.payload };
          if (typeof rankPayload.rank_before_key === 'string' && keyRemap[rankPayload.rank_before_key]) {
            rankPayload.rank_before_key = keyRemap[rankPayload.rank_before_key];
          }
          if (typeof rankPayload.rank_after_key === 'string' && keyRemap[rankPayload.rank_after_key]) {
            rankPayload.rank_after_key = keyRemap[rankPayload.rank_after_key];
          }
          res = await fetch(getApiUrl(`/api/issues/${effectiveKey}/rank`), {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(rankPayload),
          });
        } else if (item.action === 'create_issue') {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (typeof item.payload?.client_mutation_id === 'string' && item.payload.client_mutation_id) {
            headers['Idempotency-Key'] = item.payload.client_mutation_id;
          }
          res = await fetch(getApiUrl('/api/issues'), {
            method: 'POST',
            credentials: 'include',
            headers,
            body: JSON.stringify(item.payload),
          });
        } else if (item.action === 'delete_issue' && effectiveKey) {
          res = await fetch(getApiUrl(`/api/issues/${effectiveKey}`), {
            method: 'DELETE',
            credentials: 'include',
          });
        } else {
          const nextOutbox = get().offlineOutbox.filter((it) => it.id !== item.id);
          saveCachedOutbox(nextOutbox);
          set({
            offlineOutbox: nextOutbox,
            pendingSyncCount: nextOutbox.length,
          });
          continue;
        }

        let remappedOldKey: string | null = null;
        let remappedNewKey: string | null = null;

        if (res.ok) {
          if (item.action === 'delete_issue') {
            set((state) => ({
              issues: state.issues.filter(
                (i) => i.key !== effectiveKey && i.key !== item.issueKey
              ),
              editingIssue:
                state.editingIssue?.key === effectiveKey || state.editingIssue?.key === item.issueKey
                  ? null
                  : state.editingIssue,
            }));
          } else {
            const remoteIssue: JiraIssue = await res.json();
            const createdOptimisticState: 'pending' | 'synced' = isTempIssueKey(remoteIssue.key)
              ? 'pending'
              : 'synced';
            let shouldReplaceRoute = false;
            if (item.action === 'create_issue' && item.issueKey && remoteIssue.key !== item.issueKey) {
              keyRemap[item.issueKey] = remoteIssue.key;
              remappedOldKey = item.issueKey;
              remappedNewKey = remoteIssue.key;
            }
            set((state) => {
              if (item.action === 'create_issue' && item.issueKey) {
                const withoutTemp = state.issues.filter((i) => i.key !== item.issueKey);
                const exists = withoutTemp.some((i) => i.key === remoteIssue.key);
                const nextIssues = exists
                  ? sortIssuesByRank(
                      withoutTemp.map((i) =>
                        i.key === remoteIssue.key
                          ? { ...remoteIssue, _optimisticState: createdOptimisticState }
                          : i
                      )
                    )
                  : sortIssuesByRank(
                      state.issues.map((i) =>
                        i.key === item.issueKey
                          ? { ...remoteIssue, _optimisticState: createdOptimisticState }
                          : i
                      )
                    );
                const editingWasTemp = state.editingIssue?.key === item.issueKey;
                const routeWasTemp = state.routeTaskKey === item.issueKey;
                if (remoteIssue.key !== item.issueKey && (editingWasTemp || routeWasTemp)) {
                  shouldReplaceRoute = true;
                }
                return {
                  issues: nextIssues,
                  editingIssue: editingWasTemp
                    ? { ...remoteIssue, _optimisticState: createdOptimisticState }
                    : state.editingIssue,
                  routeTaskKey: routeWasTemp ? remoteIssue.key : state.routeTaskKey,
                };
              } else {
                const targetKey = effectiveKey || remoteIssue.key;
                const existingIssue = state.issues.find((i) => i.key === targetKey);
                return {
                  issues: reconcileIssueMutationResponse(state.issues, targetKey, remoteIssue, {
                    sort: true,
                    fallbackRank: existingIssue?.rank ?? undefined,
                  }),
                };
              }
            });
            if (shouldReplaceRoute) {
              replaceRoute({ kind: 'task', key: remoteIssue.key });
            }
            if (item.action === 'create_issue' && isTempIssueKey(remoteIssue.key)) {
              scheduleTempIssueFallbackRefresh(remoteIssue.key, get);
            }
          }
        } else {
          // Server rejected or conflict: adopt remote state if returned
          try {
            const body = await res.json();
            if (body && body.key && body.status) {
              set((state) => ({
                issues: sortIssuesByRank(
                  state.issues.map((i) =>
                    i.key === body.key ? { ...body, _optimisticState: 'synced' } : i
                  )
                ),
              }));
            }
          } catch {
            // Response not JSON
          }
        }

        // Successfully drained or skipped conflict: remove from outbox & remap remaining entries
        const nextOutbox = get()
          .offlineOutbox.filter((it) => it.id !== item.id)
          .map((it) => {
            if (!remappedOldKey || !remappedNewKey) return it;
            const nextIssueKey = it.issueKey === remappedOldKey ? remappedNewKey : it.issueKey;
            let nextPayload = it.payload;
            if (
              it.payload &&
              (it.payload.rank_before_key === remappedOldKey ||
                it.payload.rank_after_key === remappedOldKey)
            ) {
              nextPayload = {
                ...it.payload,
                ...(it.payload.rank_before_key === remappedOldKey
                  ? { rank_before_key: remappedNewKey }
                  : {}),
                ...(it.payload.rank_after_key === remappedOldKey
                  ? { rank_after_key: remappedNewKey }
                  : {}),
              };
            }
            if (nextIssueKey !== it.issueKey || nextPayload !== it.payload) {
              return { ...it, issueKey: nextIssueKey, payload: nextPayload };
            }
            return it;
          });
        saveCachedOutbox(nextOutbox);
        set({
          offlineOutbox: nextOutbox,
          pendingSyncCount: nextOutbox.length,
        });
        persistCurrentBoardState(get);
      } catch (err) {
        // Network fetch error: still offline! Stop draining queue.
        set({
          syncError: err instanceof Error ? err.message : 'Network request failed',
          syncStatus: 'offline',
        });
        return;
      }
    }

    const finalOutbox = get().offlineOutbox;
    saveCachedOutbox(finalOutbox);
    set({
      offlineOutbox: finalOutbox,
      pendingSyncCount: finalOutbox.length,
      syncStatus: finalOutbox.length === 0 ? 'synced' : 'offline',
    });
    persistCurrentBoardState(get);
  },

  removePendingTransaction: (id: string) => {
    const currentOutbox = get().offlineOutbox;
    const targetItem = currentOutbox.find((it) => it.id === id);
    if (!targetItem) return;

    const remainingOutbox = currentOutbox.filter((it) => it.id !== id);
    saveCachedOutbox(remainingOutbox);

    const issueKey = targetItem.issueKey;
    const hasOtherPendingForIssue = issueKey
      ? remainingOutbox.some((it) => it.issueKey === issueKey)
      : false;

    set((state) => {
      let nextIssues = state.issues;
      const nextRollbackQueue = { ...state.rollbackQueue };

      if (targetItem.action === 'create_issue' && issueKey) {
        nextIssues = state.issues.filter((i) => i.key !== issueKey);
        delete nextRollbackQueue[issueKey];
      } else if (issueKey && !hasOtherPendingForIssue) {
        if (state.rollbackQueue[issueKey]) {
          const original = state.rollbackQueue[issueKey];
          nextIssues = state.issues.map((i) =>
            i.key === issueKey
              ? { ...original, _optimisticState: 'synced' as const, _pendingTargetStatusId: undefined }
              : i
          );
          delete nextRollbackQueue[issueKey];
        } else {
          nextIssues = state.issues.map((i) =>
            i.key === issueKey
              ? { ...i, _optimisticState: 'synced' as const, _pendingTargetStatusId: undefined }
              : i
          );
        }
      }

      const nextSyncStatus =
        remainingOutbox.length === 0
          ? state.wsConnected
            ? 'synced'
            : 'offline'
          : state.syncStatus;

      return {
        issues: sortIssuesByRank(nextIssues),
        rollbackQueue: nextRollbackQueue,
        offlineOutbox: remainingOutbox,
        pendingSyncCount: remainingOutbox.length,
        syncStatus: nextSyncStatus,
      };
    });

    persistCurrentBoardState(get);
  },

  clearLocalDataAndRefetch: async () => {
    const pending = get().pendingQuickDone;
    if (pending) {
      clearTimeout(pending.timeoutId);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(LOCAL_STORAGE_OUTBOX_KEY);
      window.localStorage.removeItem(LOCAL_STORAGE_BOARD_CACHE_KEY);
      window.localStorage.removeItem(LOCAL_STORAGE_CURRENT_USER_KEY);
      window.localStorage.removeItem(LOCAL_STORAGE_CURRENT_USER_ACCOUNT_ID_KEY);
      window.localStorage.removeItem(LOCAL_STORAGE_ACCOUNT_TYPES_KEY);
    }
    set({
      issues: [],
      columns: DEFAULT_COLUMNS,
      boardName: '',
      sprintName: '',
      availableUsers: [],
      currentUser: '',
      currentUserAccountId: null,
      accountTypes: {},
      activeFilters: [],
      activeFilter: 'all',
      searchQuery: '',
      pendingQuickDone: null,
      offlineOutbox: [],
      pendingSyncCount: 0,
      rollbackQueue: {},
      syncError: null,
      syncStatus: get().wsConnected ? 'synced' : 'offline',
      lastSeenSeq: null,
      geminiStats: null,
    });
    try {
      await fetch(getApiUrl('/api/cache/clear'), {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Best-effort: proceed with forced refresh even if endpoint is unreachable
    }
    await get().loadBoard({ refresh: true });
  },

  setLastSeenSeq: (seq: number) => {
    set((state) => ({
      lastSeenSeq: Math.max(state.lastSeenSeq ?? 0, seq),
    }));
  },

  handleWsMessage: (data: unknown) => {
    if (!data || typeof data !== 'object') return;
    const msg = data as Record<string, unknown>;

    if (msg.event === 'outbox_delta') {
      if (typeof msg.seq === 'number') {
        set((state) => ({
          lastSeenSeq: Math.max(state.lastSeenSeq ?? 0, msg.seq as number),
        }));
      }
      if (msg.payload && typeof msg.payload === 'object') {
        get().handleWsMessage(msg.payload);
      }
      return;
    }

    if (msg.event === 'catchup_complete') {
      if (typeof msg.synced_seq === 'number') {
        set((state) => ({
          lastSeenSeq: Math.max(state.lastSeenSeq ?? 0, msg.synced_seq as number),
        }));
      }
      const currentState = get();
      if (
        currentState.issues.some((i) => isTempIssueKey(i.key)) &&
        currentState.offlineOutbox.length === 0
      ) {
        void currentState.loadBoard({ silent: true });
      }
      return;
    }

    if (msg.event === 'account_types_updated' && msg.account_types) {
      const types: AccountTypes = {};
      for (const [k, v] of Object.entries(msg.account_types as Record<string, unknown>)) {
        if (v === 'child') types[k] = 'child';
      }
      saveCachedAccountTypes(types);
      set({ accountTypes: types });
      return;
    }

    if (msg.event === 'gemini_stats_updated' && msg.gemini_stats) {
      set({ geminiStats: msg.gemini_stats as GeminiUsageStats });
      return;
    }

    if (msg.event === 'issue_background_updated' && msg.issue_key) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('task-background-updated', {
            detail: { issueKey: msg.issue_key },
          })
        );
      }
      return;
    }

    if (msg.event === 'issue_created' && msg.issue) {
      const incomingIssue = msg.issue as JiraIssue;
      const tempKey = typeof msg.temp_key === 'string' ? msg.temp_key : null;
      let shouldReplaceRoute = false;
      set((state) => {
        let tempIndex = -1;
        if (tempKey) {
          tempIndex = state.issues.findIndex((i) => i.key === tempKey);
        }
        if (tempIndex === -1) {
          const incomingSummary = (incomingIssue.summary || '').trim();
          tempIndex = state.issues.findIndex(
            (i) => isTempIssueKey(i.key) && (i.summary || '').trim() === incomingSummary
          );
        }

        // Add or update assignee in availableUsers (deduplicated by accountId)
        const nextUsers = upsertUserInList(state.availableUsers, incomingIssue.assignee);

        let newEditingIssue = state.editingIssue;
        let nextRouteTaskKey = state.routeTaskKey;
        let nextRouteStatus = state.routeTaskStatus;

        const routeMatchesTemp = Boolean(
          state.routeTaskKey &&
            ((tempKey && state.routeTaskKey === tempKey) ||
              (isTempIssueKey(state.routeTaskKey) &&
                tempIndex !== -1 &&
                state.issues[tempIndex].key === state.routeTaskKey))
        );
        const editingMatchesTemp = Boolean(
          state.editingIssue &&
            ((tempKey && state.editingIssue.key === tempKey) ||
              (isTempIssueKey(state.editingIssue.key) &&
                (state.editingIssue.summary || '').trim() === (incomingIssue.summary || '').trim()))
        );

        if (state.routeTaskKey && state.routeTaskKey === incomingIssue.key) {
          newEditingIssue = incomingIssue;
          nextRouteStatus = null;
        } else if (routeMatchesTemp || editingMatchesTemp) {
          newEditingIssue = { ...incomingIssue, _optimisticState: 'synced' };
          nextRouteStatus = null;
          if (routeMatchesTemp || (editingMatchesTemp && state.routeTaskKey !== null)) {
            nextRouteTaskKey = incomingIssue.key;
            if (state.routeTaskKey !== incomingIssue.key) {
              shouldReplaceRoute = true;
            }
          }
        } else if (state.editingIssue && state.editingIssue.key === incomingIssue.key) {
          newEditingIssue = { ...incomingIssue, _optimisticState: 'synced' };
        }

        if (tempIndex !== -1) {
          const tempIssue = state.issues[tempIndex];
          let finalRank = incomingIssue.rank;
          if (!finalRank || (tempIssue.rank && finalRank > tempIssue.rank)) {
            finalRank = tempIssue.rank;
          }
          const updatedList = [...state.issues];
          updatedList[tempIndex] = {
            ...incomingIssue,
            rank: finalRank,
            _optimisticState: 'synced',
          };
          const deduped = updatedList.filter(
            (item, idx) => idx === tempIndex || item.key !== incomingIssue.key
          );
          return {
            issues: sortIssuesByRank(deduped),
            availableUsers: nextUsers,
            editingIssue: newEditingIssue,
            routeTaskKey: nextRouteTaskKey,
            routeTaskStatus: nextRouteStatus,
          };
        }

        const exists = state.issues.some((i) => i.key === incomingIssue.key);
        if (exists) {
          return {
            issues: sortIssuesByRank(
              state.issues.map((item) =>
                item.key === incomingIssue.key ? { ...incomingIssue, _optimisticState: 'synced' } : item
              )
            ),
            availableUsers: nextUsers,
            editingIssue: newEditingIssue,
            routeTaskKey: nextRouteTaskKey,
            routeTaskStatus: nextRouteStatus,
          };
        }
        return {
          issues: sortIssuesByRank([incomingIssue, ...state.issues]),
          availableUsers: nextUsers,
          editingIssue: newEditingIssue,
          routeTaskKey: nextRouteTaskKey,
          routeTaskStatus: nextRouteStatus,
        };
      });
      if (shouldReplaceRoute) {
        replaceRoute({ kind: 'task', key: incomingIssue.key });
      }
      persistCurrentBoardState(get);
    } else if (
      (msg.event === 'issue_transitioned' ||
        msg.event === 'issue_updated' ||
        msg.event === 'issue_ranked') &&
      msg.issue
    ) {
      const incomingIssue = msg.issue as JiraIssue;
      set((state) => {
        const nextUsers = upsertUserInList(state.availableUsers, incomingIssue.assignee);
        let nextCurrentUser = state.currentUser;
        const incomingAccId = getUserAccountId(incomingIssue.assignee);
        const incomingName = getUserDisplayName(incomingIssue.assignee);
        if (
          state.currentUserAccountId &&
          incomingAccId === state.currentUserAccountId &&
          incomingName &&
          incomingName !== state.currentUser
        ) {
          nextCurrentUser = incomingName;
          saveCachedUser(incomingName);
        }

        let newEditing = state.editingIssue;
        let nextRouteStatus = state.routeTaskStatus;
        if (state.routeTaskKey && state.routeTaskKey === incomingIssue.key) {
          newEditing = incomingIssue;
          nextRouteStatus = null;
        } else if (state.editingIssue?.key === incomingIssue.key) {
          newEditing = { ...incomingIssue, _optimisticState: 'synced' };
        }

        const exists = state.issues.some((item) => item.key === incomingIssue.key);
        if (!exists) {
          return {
            issues: sortIssuesByRank([incomingIssue, ...state.issues]),
            availableUsers: nextUsers,
            currentUser: nextCurrentUser,
            editingIssue: newEditing,
            routeTaskStatus: nextRouteStatus,
          };
        }
        return {
          issues: sortIssuesByRank(
            state.issues.map((item) => {
              if (item.key !== incomingIssue.key) return item;
              const preservedRank = !incomingIssue.rank && item.rank ? { rank: item.rank } : {};
              return { ...incomingIssue, ...preservedRank, _optimisticState: 'synced' as const };
            })
          ),
          availableUsers: nextUsers,
          currentUser: nextCurrentUser,
          editingIssue: newEditing,
          routeTaskStatus: nextRouteStatus,
        };
      });
      persistCurrentBoardState(get);
    } else if (msg.event === 'issue_deleted' && msg.issue_key) {
      set((state) => ({
        issues: state.issues.filter((item) => item.key !== msg.issue_key),
        editingIssue: state.editingIssue?.key === msg.issue_key ? null : state.editingIssue,
        routeTaskKey: state.routeTaskKey === msg.issue_key ? null : state.routeTaskKey,
        routeTaskStatus: state.routeTaskKey === msg.issue_key ? null : state.routeTaskStatus,
      }));
      persistCurrentBoardState(get);
    } else if (msg.event === 'board_synced' && Array.isArray(msg.issues)) {
      const nextIssues = sortIssuesByRank(msg.issues as JiraIssue[]);
      set((state) => {
        let newEditing = state.editingIssue;
        let nextRouteStatus = state.routeTaskStatus;
        if (state.routeTaskKey && (!newEditing || newEditing.key !== state.routeTaskKey)) {
          const found = nextIssues.find((i) => i.key === state.routeTaskKey);
          if (found) {
            newEditing = found;
            nextRouteStatus = null;
          }
        }
        return {
          issues: nextIssues,
          editingIssue: newEditing,
          routeTaskStatus: nextRouteStatus,
        };
      });
      persistCurrentBoardState(get);
    }
  },
}));

function persistCurrentBoardState(get: () => BoardStoreState): void {
  const state = get();
  saveCachedBoard({
    boardId: state.boardId,
    boardName: state.boardName,
    sprintName: state.sprintName,
    jiraUrl: state.jiraUrl,
    columns: state.columns,
    issues: state.issues,
    availableUsers: state.availableUsers,
    lastSeenSeq: state.lastSeenSeq,
  });
}

if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('online', () => {
    const state = useBoardStore.getState();
    const refreshIfRolloverPending = () => {
      const after = useBoardStore.getState();
      if (
        after.pendingRolloverRefresh &&
        after.offlineOutbox.length === 0 &&
        !after.isAuthRequired
      ) {
        void after.loadBoard({ silent: true });
      }
    };
    if (!(window as any).__DISABLE_AUTO_FLUSH__) {
      void Promise.resolve(state.flushOfflineQueue()).then(refreshIfRolloverPending);
    } else {
      refreshIfRolloverPending();
    }
  });
}
