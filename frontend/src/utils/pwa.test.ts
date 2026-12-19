import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  registerServiceWorker,
  setupServiceWorkerUpdateChecks,
  checkForPwaUpdate,
  setPwaReloadGuard,
  applyPendingPwaUpdate,
  resetPwaStateForTests,
  isRunningStandalone,
  isAndroidDevice,
  isIOSDevice,
} from './pwa.ts';

describe('PWA Utilities', () => {
  const originalNavigator = window.navigator;

  beforeEach(() => {
    vi.restoreAllMocks();
    resetPwaStateForTests();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    resetPwaStateForTests();
    Object.defineProperty(window, 'navigator', {
      value: originalNavigator,
      writable: true,
      configurable: true,
    });
  });

  describe('registerServiceWorker', () => {
    it('registers sw.js with relative scope and updateViaCache: none when supported', async () => {
      const mockRegister = vi.fn().mockResolvedValue({
        scope: './',
        update: vi.fn().mockResolvedValue(undefined),
      } as unknown as ServiceWorkerRegistration);

      Object.defineProperty(window, 'navigator', {
        value: {
          ...originalNavigator,
          serviceWorker: {
            register: mockRegister,
          },
        },
        writable: true,
        configurable: true,
      });

      const reg = await registerServiceWorker();
      expect(mockRegister).toHaveBeenCalledWith('./sw.js', {
        scope: './',
        updateViaCache: 'none',
      });
      expect(reg?.scope).toBe('./');
    });

    it('returns undefined gracefully when serviceWorker is not in navigator', async () => {
      Object.defineProperty(window, 'navigator', {
        value: {},
        writable: true,
        configurable: true,
      });

      const reg = await registerServiceWorker();
      expect(reg).toBeUndefined();
    });

    it('handles registration failure gracefully without throwing', async () => {
      const mockRegister = vi.fn().mockRejectedValue(new Error('SW failed'));

      Object.defineProperty(window, 'navigator', {
        value: {
          ...originalNavigator,
          serviceWorker: {
            register: mockRegister,
          },
        },
        writable: true,
        configurable: true,
      });

      const reg = await registerServiceWorker();
      expect(reg).toBeUndefined();
    });

    it('does not reload on initial first-time controllerclaim, but auto-reloads on subsequent update', async () => {
      const swListeners: Record<string, Array<() => void>> = {};
      const mockReload = vi.fn();

      const swContainer = {
        controller: null as unknown as ServiceWorker | null,
        register: vi.fn().mockResolvedValue({
          scope: './',
          update: vi.fn().mockResolvedValue(undefined),
        } as unknown as ServiceWorkerRegistration),
        addEventListener: vi.fn((type: string, cb: () => void) => {
          swListeners[type] = swListeners[type] || [];
          swListeners[type].push(cb);
        }),
        removeEventListener: vi.fn(),
      };

      Object.defineProperty(window, 'navigator', {
        value: {
          ...originalNavigator,
          onLine: true,
          serviceWorker: swContainer,
        },
        writable: true,
        configurable: true,
      });

      await registerServiceWorker({ reload: mockReload });

      // First controllerchange (initial install claiming page) must NOT reload
      swContainer.controller = {} as ServiceWorker;
      swListeners['controllerchange']?.forEach((fn) => fn());
      expect(mockReload).not.toHaveBeenCalled();

      // Second controllerchange (actual update to new version) MUST reload
      swListeners['controllerchange']?.forEach((fn) => fn());
      expect(mockReload).toHaveBeenCalledTimes(1);
    });

    it('auto-reloads immediately on controllerchange when page was already controlled by an older SW', async () => {
      const swListeners: Record<string, Array<() => void>> = {};
      const mockReload = vi.fn();

      const swContainer = {
        controller: {} as ServiceWorker,
        register: vi.fn().mockResolvedValue({
          scope: './',
          update: vi.fn().mockResolvedValue(undefined),
        } as unknown as ServiceWorkerRegistration),
        addEventListener: vi.fn((type: string, cb: () => void) => {
          swListeners[type] = swListeners[type] || [];
          swListeners[type].push(cb);
        }),
        removeEventListener: vi.fn(),
      };

      Object.defineProperty(window, 'navigator', {
        value: {
          ...originalNavigator,
          onLine: true,
          serviceWorker: swContainer,
        },
        writable: true,
        configurable: true,
      });

      await registerServiceWorker({ reload: mockReload });

      swListeners['controllerchange']?.forEach((fn) => fn());
      expect(mockReload).toHaveBeenCalledTimes(1);

      // Duplicate controllerchange in same page lifecycle must not trigger reload loop
      swListeners['controllerchange']?.forEach((fn) => fn());
      expect(mockReload).toHaveBeenCalledTimes(1);
    });

    it('defers reload while reload guard returns false (e.g. open modal) and reloads once cleared', async () => {
      const swListeners: Record<string, Array<() => void>> = {};
      const mockReload = vi.fn();
      let isModalOpen = true;

      setPwaReloadGuard(() => !isModalOpen);

      const swContainer = {
        controller: {} as ServiceWorker,
        register: vi.fn().mockResolvedValue({
          scope: './',
          update: vi.fn().mockResolvedValue(undefined),
        } as unknown as ServiceWorkerRegistration),
        addEventListener: vi.fn((type: string, cb: () => void) => {
          swListeners[type] = swListeners[type] || [];
          swListeners[type].push(cb);
        }),
        removeEventListener: vi.fn(),
      };

      Object.defineProperty(window, 'navigator', {
        value: {
          ...originalNavigator,
          onLine: true,
          serviceWorker: swContainer,
        },
        writable: true,
        configurable: true,
      });

      await registerServiceWorker({ reload: mockReload });

      // Update arrives while modal is open -> must wait
      swListeners['controllerchange']?.forEach((fn) => fn());
      expect(mockReload).not.toHaveBeenCalled();

      // Calling applyPendingPwaUpdate while still open still waits
      applyPendingPwaUpdate();
      expect(mockReload).not.toHaveBeenCalled();

      // Modal closes -> pending reload executes immediately
      isModalOpen = false;
      applyPendingPwaUpdate();
      expect(mockReload).toHaveBeenCalledTimes(1);
    });

    it('sends SKIP_WAITING to waiting worker and newly installed updatefound worker', async () => {
      const waitingPostMessage = vi.fn();
      const installingPostMessage = vi.fn();
      const regListeners: Record<string, Array<() => void>> = {};
      const stateChangeHandlers: Array<() => void> = [];

      const installingWorker = {
        state: 'installing',
        postMessage: installingPostMessage,
        addEventListener: vi.fn((type: string, cb: () => void) => {
          if (type === 'statechange') stateChangeHandlers.push(cb);
        }),
      };

      const registration = {
        scope: './',
        waiting: { postMessage: waitingPostMessage },
        installing: installingWorker,
        update: vi.fn().mockResolvedValue(undefined),
        addEventListener: vi.fn((type: string, cb: () => void) => {
          regListeners[type] = regListeners[type] || [];
          regListeners[type].push(cb);
        }),
      } as unknown as ServiceWorkerRegistration;

      Object.defineProperty(window, 'navigator', {
        value: {
          ...originalNavigator,
          onLine: true,
          serviceWorker: {
            controller: {} as ServiceWorker,
            register: vi.fn().mockResolvedValue(registration),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          },
        },
        writable: true,
        configurable: true,
      });

      await registerServiceWorker();

      // Waiting worker gets SKIP_WAITING immediately
      expect(waitingPostMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });

      // New updatefound worker gets SKIP_WAITING once it finishes installing
      regListeners['updatefound']?.forEach((fn) => fn());
      installingWorker.state = 'installed';
      stateChangeHandlers.forEach((fn) => fn());
      expect(installingPostMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    });

    it('prevents infinite reload loop within session cooldown window', async () => {
      const swListeners: Record<string, Array<() => void>> = {};
      const mockReload = vi.fn();

      // Simulate a reload that already happened 1 second ago
      window.sessionStorage.setItem('ha_jira_pwa_last_reload_at', String(Date.now() - 1000));

      const swContainer = {
        controller: {} as ServiceWorker,
        register: vi.fn().mockResolvedValue({
          scope: './',
          update: vi.fn().mockResolvedValue(undefined),
        } as unknown as ServiceWorkerRegistration),
        addEventListener: vi.fn((type: string, cb: () => void) => {
          swListeners[type] = swListeners[type] || [];
          swListeners[type].push(cb);
        }),
        removeEventListener: vi.fn(),
      };

      Object.defineProperty(window, 'navigator', {
        value: {
          ...originalNavigator,
          onLine: true,
          serviceWorker: swContainer,
        },
        writable: true,
        configurable: true,
      });

      await registerServiceWorker({ reload: mockReload });
      swListeners['controllerchange']?.forEach((fn) => fn());
      expect(mockReload).not.toHaveBeenCalled();
    });
  });

  describe('setupServiceWorkerUpdateChecks & checkForPwaUpdate', () => {
    it('calls registration.update on visibilitychange when document is visible and online', () => {
      const mockUpdate = vi.fn().mockResolvedValue(undefined);
      const registration = { update: mockUpdate } as unknown as ServiceWorkerRegistration;

      const cleanup = setupServiceWorkerUpdateChecks(registration, 60000);

      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));

      expect(mockUpdate).toHaveBeenCalledTimes(1);
      cleanup();
    });

    it('does not call registration.update on visibilitychange when document is hidden', () => {
      const mockUpdate = vi.fn().mockResolvedValue(undefined);
      const registration = { update: mockUpdate } as unknown as ServiceWorkerRegistration;

      const cleanup = setupServiceWorkerUpdateChecks(registration, 60000);

      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));

      expect(mockUpdate).not.toHaveBeenCalled();
      cleanup();
    });

    it('calls registration.update when network reconnects (online event) and on window focus', () => {
      const mockUpdate = vi.fn().mockResolvedValue(undefined);
      const registration = { update: mockUpdate } as unknown as ServiceWorkerRegistration;

      const cleanup = setupServiceWorkerUpdateChecks(registration, 60000);

      window.dispatchEvent(new Event('online'));
      expect(mockUpdate).toHaveBeenCalledTimes(1);

      window.dispatchEvent(new Event('focus'));
      expect(mockUpdate).toHaveBeenCalledTimes(2);

      cleanup();
    });

    it('skips registration.update while offline (navigator.onLine === false) to keep offline version', () => {
      const mockUpdate = vi.fn().mockResolvedValue(undefined);
      const registration = { update: mockUpdate } as unknown as ServiceWorkerRegistration;

      Object.defineProperty(window, 'navigator', {
        value: {
          ...originalNavigator,
          onLine: false,
        },
        writable: true,
        configurable: true,
      });

      const cleanup = setupServiceWorkerUpdateChecks(registration, 60000);

      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));

      expect(mockUpdate).not.toHaveBeenCalled();
      cleanup();
    });

    it('periodically calls registration.update via timer', () => {
      vi.useFakeTimers();
      const mockUpdate = vi.fn().mockResolvedValue(undefined);
      const registration = { update: mockUpdate } as unknown as ServiceWorkerRegistration;

      const cleanup = setupServiceWorkerUpdateChecks(registration, 5000);

      vi.advanceTimersByTime(5000);
      expect(mockUpdate).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(5000);
      expect(mockUpdate).toHaveBeenCalledTimes(2);

      cleanup();
      vi.useRealTimers();
    });

    it('checkForPwaUpdate triggers update on active registration when online and skips when offline', async () => {
      const mockUpdate = vi.fn().mockResolvedValue(undefined);
      const mockRegister = vi.fn().mockResolvedValue({
        scope: './',
        update: mockUpdate,
      } as unknown as ServiceWorkerRegistration);

      Object.defineProperty(window, 'navigator', {
        value: {
          ...originalNavigator,
          onLine: true,
          serviceWorker: {
            register: mockRegister,
          },
        },
        writable: true,
        configurable: true,
      });

      await registerServiceWorker();
      await checkForPwaUpdate();
      expect(mockUpdate).toHaveBeenCalledTimes(1);

      Object.defineProperty(window, 'navigator', {
        value: {
          ...originalNavigator,
          onLine: false,
          serviceWorker: {
            register: mockRegister,
          },
        },
        writable: true,
        configurable: true,
      });

      await checkForPwaUpdate();
      expect(mockUpdate).toHaveBeenCalledTimes(1);
    });
  });

  describe('isRunningStandalone', () => {
    it('returns true when display-mode: standalone matches', () => {
      vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
        matches: query === '(display-mode: standalone)',
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));

      expect(isRunningStandalone()).toBe(true);
    });

    it('returns true when iOS navigator.standalone is true', () => {
      vi.spyOn(window, 'matchMedia').mockImplementation(() => ({
        matches: false,
        media: '',
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));

      Object.defineProperty(window, 'navigator', {
        value: {
          ...originalNavigator,
          standalone: true,
        },
        writable: true,
        configurable: true,
      });

      expect(isRunningStandalone()).toBe(true);
    });

    it('returns false for regular browser mode', () => {
      vi.spyOn(window, 'matchMedia').mockImplementation(() => ({
        matches: false,
        media: '',
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));

      Object.defineProperty(window, 'navigator', {
        value: {
          ...originalNavigator,
          standalone: false,
        },
        writable: true,
        configurable: true,
      });

      expect(isRunningStandalone()).toBe(false);
    });
  });

  describe('Device Detection', () => {
    it('detects Android devices correctly', () => {
      Object.defineProperty(window.navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36',
        configurable: true,
      });

      expect(isAndroidDevice()).toBe(true);
      expect(isIOSDevice()).toBe(false);
    });

    it('detects iOS devices correctly', () => {
      Object.defineProperty(window.navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
        configurable: true,
      });

      expect(isIOSDevice()).toBe(true);
      expect(isAndroidDevice()).toBe(false);
    });

    it('detects desktop devices correctly', () => {
      Object.defineProperty(window.navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
        configurable: true,
      });

      expect(isAndroidDevice()).toBe(false);
      expect(isIOSDevice()).toBe(false);
    });
  });
});
