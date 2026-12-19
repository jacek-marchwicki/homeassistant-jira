/**
 * Progressive Web App (PWA) utilities and lifecycle handlers.
 * Supports standalone web app installation, Service Worker registration,
 * automatic online updates with safe reload guards, offline preservation,
 * and Android/mobile installation prompts.
 */

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export interface RegisterServiceWorkerOptions {
  /** Custom page reload implementation (defaults to `window.location.reload()`). */
  reload?: () => void;
  /** Periodic update check interval in milliseconds (default: 15 minutes). */
  updateIntervalMs?: number;
}

const DEFAULT_UPDATE_INTERVAL_MS = 15 * 60 * 1000;
const RELOAD_COOLDOWN_KEY = 'ha_jira_pwa_last_reload_at';
const RELOAD_COOLDOWN_MS = 10_000;

let activeRegistration: ServiceWorkerRegistration | null = null;
let cleanupUpdateChecks: (() => void) | null = null;
let cleanupControllerListener: (() => void) | null = null;
let reloadGuard: () => boolean = () => true;
let reloadFn: () => void = () => {
  if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
    window.location.reload();
  }
};
let pendingUpdateReload = false;
let hasReloadedThisSession = false;

function isNavigatorOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isWithinReloadCooldown(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage?.getItem(RELOAD_COOLDOWN_KEY);
    if (!raw) return false;
    const lastReloadAt = Number(raw);
    return Number.isFinite(lastReloadAt) && Date.now() - lastReloadAt < RELOAD_COOLDOWN_MS;
  } catch {
    return false;
  }
}

function recordReloadTimestamp(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.setItem(RELOAD_COOLDOWN_KEY, String(Date.now()));
  } catch {
    // Ignore restricted sessionStorage environments
  }
}

function performSafeReload(): void {
  if (hasReloadedThisSession || isWithinReloadCooldown()) {
    return;
  }
  hasReloadedThisSession = true;
  pendingUpdateReload = false;
  recordReloadTimestamp();
  reloadFn();
}

function scheduleAutoReload(): void {
  if (hasReloadedThisSession || isWithinReloadCooldown()) {
    return;
  }
  if (!reloadGuard()) {
    pendingUpdateReload = true;
    return;
  }
  performSafeReload();
}

/**
 * Registers a guard predicate that controls whether an automatic PWA update reload
 * can run immediately (e.g. defer reload while a Create/Edit modal is open).
 */
export function setPwaReloadGuard(guard: () => boolean): void {
  reloadGuard = guard;
}

/**
 * Executes a deferred PWA update reload once the reload guard allows it
 * (e.g. immediately after an open Create/Edit modal closes).
 */
export function applyPendingPwaUpdate(): void {
  if (!pendingUpdateReload) {
    return;
  }
  if (reloadGuard()) {
    performSafeReload();
  }
}

/**
 * Triggers a Service Worker update check on the active registration if online.
 * Safe no-op when offline or when no Service Worker is registered.
 */
export async function checkForPwaUpdate(): Promise<void> {
  if (!activeRegistration || isNavigatorOffline()) {
    return;
  }
  try {
    await activeRegistration.update();
  } catch (err) {
    console.warn('[PWA] Service Worker update check failed:', err);
  }
}

/**
 * Resets module-level PWA lifecycle state. Intended exclusively for unit tests.
 */
export function resetPwaStateForTests(): void {
  cleanupUpdateChecks?.();
  cleanupUpdateChecks = null;
  cleanupControllerListener?.();
  cleanupControllerListener = null;
  activeRegistration = null;
  reloadGuard = () => true;
  reloadFn = () => {
    if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
      window.location.reload();
    }
  };
  pendingUpdateReload = false;
  hasReloadedThisSession = false;
}

/**
 * Sets up periodic, visibility, focus, and network-reconnection background checks
 * for Service Worker updates. Skips checks while offline so the cached offline
 * version remains undisturbed.
 */
export function setupServiceWorkerUpdateChecks(
  registration: ServiceWorkerRegistration,
  intervalMs = DEFAULT_UPDATE_INTERVAL_MS
): () => void {
  if (typeof window === 'undefined') return () => {};

  const checkUpdate = () => {
    if (isNavigatorOffline()) {
      return;
    }
    try {
      registration.update().catch((err) => {
        console.warn('[PWA] Service Worker update check failed:', err);
      });
    } catch {
      // Ignore synchronous registration errors
    }
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      checkUpdate();
    }
  };

  const handleOnline = () => {
    checkUpdate();
  };

  const handleFocus = () => {
    checkUpdate();
  };

  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('online', handleOnline);
  window.addEventListener('focus', handleFocus);
  const intervalId = setInterval(checkUpdate, intervalMs);

  return () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('focus', handleFocus);
    clearInterval(intervalId);
  };
}

function promptWorkerToActivate(worker: ServiceWorker | null | undefined): void {
  if (worker && typeof worker.postMessage === 'function') {
    try {
      worker.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      // Ignore postMessage failures
    }
  }
}

/**
 * Registers the PWA Service Worker relative to the current base path
 * (supporting both standalone deployment and Home Assistant Ingress dynamic proxying),
 * and wires automatic seamless reloading when a newer frontend version activates.
 */
export async function registerServiceWorker(
  options: RegisterServiceWorkerOptions = {}
): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return undefined;
  }

  if (options.reload) {
    reloadFn = options.reload;
  }

  const swContainer = navigator.serviceWorker;
  let hadController = Boolean(swContainer.controller);

  cleanupControllerListener?.();
  if (typeof swContainer.addEventListener === 'function') {
    const handleControllerChange = () => {
      if (!hadController) {
        // First-ever Service Worker claiming a freshly loaded page: do not reload.
        hadController = true;
        return;
      }
      scheduleAutoReload();
    };
    swContainer.addEventListener('controllerchange', handleControllerChange);
    cleanupControllerListener = () => {
      swContainer.removeEventListener?.('controllerchange', handleControllerChange);
    };
  }

  try {
    const registration = await swContainer.register('./sw.js', {
      scope: './',
      updateViaCache: 'none',
    });
    activeRegistration = registration;

    // If a newer worker is already waiting to activate, promote it immediately
    if (registration.waiting) {
      promptWorkerToActivate(registration.waiting);
    }

    // When a new worker is discovered and finishes installing, ensure it activates promptly
    if (typeof registration.addEventListener === 'function') {
      registration.addEventListener('updatefound', () => {
        const installingWorker = registration.installing;
        if (!installingWorker || typeof installingWorker.addEventListener !== 'function') {
          return;
        }
        installingWorker.addEventListener('statechange', () => {
          if (installingWorker.state === 'installed' && swContainer.controller) {
            promptWorkerToActivate(installingWorker);
          }
        });
      });
    }

    cleanupUpdateChecks?.();
    cleanupUpdateChecks = setupServiceWorkerUpdateChecks(
      registration,
      options.updateIntervalMs ?? DEFAULT_UPDATE_INTERVAL_MS
    );

    return registration;
  } catch (err) {
    console.warn('[PWA] Service Worker registration failed:', err);
    return undefined;
  }
}

/**
 * Detects whether the app is currently running as an installed standalone PWA.
 */
export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;

  const isStandaloneMedia =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches;

  const isIOSStandalone = (navigator as unknown as { standalone?: boolean }).standalone === true;

  return Boolean(isStandaloneMedia || isIOSStandalone);
}

/**
 * Checks if the current browser client is running on an Android device.
 */
export function isAndroidDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
}

/**
 * Checks if the current browser client is running on iOS (Safari/WebKit).
 */
export function isIOSDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}
