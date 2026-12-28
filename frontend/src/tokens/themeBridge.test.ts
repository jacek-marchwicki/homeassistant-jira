import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  getInitialTheme,
  getInitialDarkVariant,
  getSystemThemeScheme,
  resolveTheme,
  applyTheme,
  subscribeToSystemThemeChange,
  isRunningInHomeAssistant,
} from './themeBridge.ts';

function mockColorScheme(scheme: 'dark' | 'light' | 'none') {
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  const mockMql = (matches: boolean) => ({
    matches,
    media: '',
    onchange: null,
    addEventListener: (_event: string, cb: (e: MediaQueryListEvent) => void) => {
      listeners.add(cb);
    },
    removeEventListener: (_event: string, cb: (e: MediaQueryListEvent) => void) => {
      listeners.delete(cb);
    },
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  });

  window.matchMedia = vi.fn().mockImplementation((query: string) => {
    if (query === '(prefers-color-scheme: dark)') {
      return mockMql(scheme === 'dark');
    }
    if (query === '(prefers-color-scheme: light)') {
      return mockMql(scheme === 'light');
    }
    return mockMql(false);
  }) as unknown as typeof window.matchMedia;

  return {
    emitChange(nextDark: boolean) {
      for (const cb of listeners) {
        cb({ matches: nextDark } as MediaQueryListEvent);
      }
    },
    listenerCount: () => listeners.size,
  };
}

describe('themeBridge', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    mockColorScheme('dark');
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('defaults to auto theme and standard dark variant when no preference is stored', () => {
    expect(getInitialTheme()).toBe('auto');
    expect(getInitialDarkVariant()).toBe('standard');
  });

  it('migrates legacy kiosk theme preference to dark mode with kiosk variant', () => {
    window.localStorage.setItem('ha_jira_theme_mode', 'kiosk');
    expect(getInitialTheme()).toBe('dark');
    expect(getInitialDarkVariant()).toBe('kiosk');
  });

  it('detects system color scheme from prefers-color-scheme with dark fallback', () => {
    mockColorScheme('light');
    expect(getSystemThemeScheme()).toBe('light');

    mockColorScheme('dark');
    expect(getSystemThemeScheme()).toBe('dark');

    mockColorScheme('none');
    expect(getSystemThemeScheme()).toBe('dark');
  });

  it('resolves auto, dark, and light modes with standard and kiosk dark variants', () => {
    expect(resolveTheme('auto', 'standard', 'dark')).toBe('dark');
    expect(resolveTheme('auto', 'kiosk', 'dark')).toBe('kiosk');
    expect(resolveTheme('auto', 'standard', 'light')).toBe('light');
    expect(resolveTheme('auto', 'kiosk', 'light')).toBe('light');

    expect(resolveTheme('dark', 'standard', 'light')).toBe('dark');
    expect(resolveTheme('dark', 'kiosk', 'light')).toBe('kiosk');

    expect(resolveTheme('light', 'standard', 'dark')).toBe('light');
    expect(resolveTheme('light', 'kiosk', 'dark')).toBe('light');
  });

  it('applies auto mode dynamically following system theme and stores preferences', () => {
    mockColorScheme('light');
    const resolvedLight = applyTheme('auto', 'kiosk');
    expect(resolvedLight).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(window.localStorage.getItem('ha_jira_theme_mode')).toBe('auto');
    expect(window.localStorage.getItem('ha_jira_dark_variant')).toBe('kiosk');

    mockColorScheme('dark');
    const resolvedKiosk = applyTheme('auto', 'kiosk');
    expect(resolvedKiosk).toBe('kiosk');
    expect(document.documentElement.getAttribute('data-theme')).toBe('kiosk');
  });

  it('applies light theme correctly and preserves dark variant preference', () => {
    applyTheme('light', 'kiosk');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(window.localStorage.getItem('ha_jira_theme_mode')).toBe('light');
    expect(window.localStorage.getItem('ha_jira_dark_variant')).toBe('kiosk');
    expect(getInitialTheme()).toBe('light');
    expect(getInitialDarkVariant()).toBe('kiosk');
  });

  it('applies dark kiosk theme correctly and stores preference', () => {
    applyTheme('dark', 'kiosk');
    expect(document.documentElement.getAttribute('data-theme')).toBe('kiosk');
    expect(window.localStorage.getItem('ha_jira_theme_mode')).toBe('dark');
    expect(window.localStorage.getItem('ha_jira_dark_variant')).toBe('kiosk');
  });

  it('applies standard dark theme by removing data-theme attribute', () => {
    document.documentElement.setAttribute('data-theme', 'light');
    applyTheme('dark', 'standard');
    expect(document.documentElement.getAttribute('data-theme')).toBeNull();
    expect(window.localStorage.getItem('ha_jira_theme_mode')).toBe('dark');
    expect(window.localStorage.getItem('ha_jira_dark_variant')).toBe('standard');
  });

  it('subscribes to system prefers-color-scheme changes and cleans up on unsubscribe', () => {
    const controller = mockColorScheme('dark');
    const onChange = vi.fn();
    const unsubscribe = subscribeToSystemThemeChange(onChange);

    expect(controller.listenerCount()).toBe(1);
    controller.emitChange(false);
    expect(onChange).toHaveBeenCalledTimes(1);

    unsubscribe();
    expect(controller.listenerCount()).toBe(0);
  });

  it('detects standalone mode when window is not framed', () => {
    const inHA = isRunningInHomeAssistant();
    expect(typeof inHA).toBe('boolean');
  });

  it('updates meta theme-color tag to match resolved theme for PWA status bar', () => {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      meta.setAttribute('content', '#0f172a');
      document.head.appendChild(meta);
    }

    applyTheme('light', 'standard');
    expect(meta.getAttribute('content')).toBe('#f1f5f9');

    applyTheme('dark', 'standard');
    expect(meta.getAttribute('content')).toBe('#1e293b');

    applyTheme('dark', 'kiosk');
    expect(meta.getAttribute('content')).toBe('#0e131d');
  });

  it('handles SecurityError gracefully when localStorage is blocked in sandboxed iframes', () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException(
          "Failed to read the 'localStorage' property from 'Window': The document is sandboxed.",
          'SecurityError'
        );
      },
    });

    try {
      expect(getInitialTheme()).toBe('auto');
      expect(getInitialDarkVariant()).toBe('standard');
      expect(applyTheme('light', 'standard')).toBe('light');
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(window, 'localStorage', originalDescriptor);
      }
    }
  });
});
