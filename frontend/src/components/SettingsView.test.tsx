import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SettingsView } from './SettingsView.tsx';
import { useBoardStore } from '../store/boardStore.ts';
import { JiraIssue } from '../types/jira.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const issues: JiraIssue[] = [
  {
    id: '2',
    key: 'PROJ-2',
    summary: 'Task 2',
    priority: 'medium',
    status: { id: 'col-todo', name: 'To Do', category: 'todo' },
    assignee: { displayName: 'Sarah Connor' },
  },
];

describe('SettingsView', () => {
  beforeEach(() => {
    act(() => {
      useBoardStore.setState({
        issues,
        accountTypes: {},
        currentUser: 'Jacek Marchwicki',
        errorMessage: null,
        isSettingsOpen: true,
      });
    });
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
  });

  it('closes via the back button and provides an anchor href to return to board', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SettingsView />);
    });
    const backLink = container.querySelector('[aria-label="Back to board"]') as HTMLAnchorElement;
    expect(backLink).not.toBeNull();
    expect(backLink.tagName.toLowerCase()).toBe('a');
    expect(backLink.getAttribute('href')).toBe('/people');

    await act(async () => {
      backLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(useBoardStore.getState().isSettingsOpen).toBe(false);
    act(() => root.unmount());
  });

  it('rolls back and shows an error when the backend rejects the change', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SettingsView />);
    });
    await act(async () => {
      (container.querySelector('[aria-label="Sarah Connor Child"]') as HTMLElement).click();
    });
    expect(useBoardStore.getState().accountTypes['sarah connor']).toBeUndefined();
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
    act(() => root.unmount());
  });

  it('lists accounts as Parent by default and switches one to Child', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SettingsView />);
    });
    const parentBtn = container.querySelector('[aria-label="Sarah Connor Parent"]') as HTMLElement;
    const childBtn = container.querySelector('[aria-label="Sarah Connor Child"]') as HTMLElement;
    expect(parentBtn.getAttribute('aria-checked')).toBe('true');
    expect(childBtn.getAttribute('aria-checked')).toBe('false');
    await act(async () => {
      childBtn.click();
    });
    expect(useBoardStore.getState().accountTypes['sarah connor']).toBe('child');
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/account-types'),
      expect.objectContaining({ method: 'PUT' })
    );
    expect(childBtn.getAttribute('aria-checked')).toBe('true');
    await act(async () => {
      parentBtn.click();
    });
    expect(useBoardStore.getState().accountTypes['sarah connor']).toBeUndefined();
    act(() => root.unmount());
  });

  it('displays the installed app version in the About section', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/health')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ status: 'ok', app: 'homeassistant-jira', version: '0.15.0' }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SettingsView />);
    });

    const aboutHeading = container.querySelector('#settings-about-heading');
    expect(aboutHeading).toBeTruthy();
    expect(aboutHeading?.textContent).toBe('About');

    const versionBadge = container.querySelector('[data-testid="app-version"]');
    expect(versionBadge).toBeTruthy();
    expect(versionBadge?.textContent).toContain('0.15.0');

    act(() => root.unmount());
  });

  it('displays the installed app version even when offline (health check rejects)', async () => {
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch (offline)'));

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SettingsView />);
    });

    const versionBadge = container.querySelector('[data-testid="app-version"]');
    expect(versionBadge).toBeTruthy();
    expect(versionBadge?.textContent).toContain('0.15.0');

    // No error message displayed in alert
    expect(container.querySelector('[role="alert"]')).toBeNull();

    act(() => root.unmount());
  });

  it('displays backend version when different from client version', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/health')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ status: 'ok', app: 'homeassistant-jira', version: '1.0.0' }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SettingsView />);
    });

    // Wait for microtask / state update
    await act(async () => {
      await Promise.resolve();
    });

    const backendBadge = container.querySelector('[data-testid="backend-version"]');
    expect(backendBadge).toBeTruthy();
    expect(backendBadge?.textContent).toContain('1.0.0');

    act(() => root.unmount());
  });

  it('applies safe-area insets at top for status bar and bottom for navigation buttons', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SettingsView />);
    });

    const main = container.querySelector('main');
    expect(main).not.toBeNull();
    expect(main?.className).toContain('pt-[calc(1rem+env(safe-area-inset-top,0px))]');
    expect(main?.className).toContain('pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]');

    act(() => root.unmount());
  });

  it('renders Gemini image generation stats when configured', async () => {
    act(() => {
      useBoardStore.setState({
        geminiConfigured: true,
        geminiStats: {
          enabled: true,
          daily_count: 12,
          daily_limit: 50,
          model: 'gemini-3.1-flash-lite-image',
        },
      });
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SettingsView />);
    });

    const statusEl = container.querySelector('[data-testid="gemini-status"]');
    const usageEl = container.querySelector('[data-testid="gemini-daily-usage"]');
    const modelEl = container.querySelector('[data-testid="gemini-model"]');

    expect(statusEl?.textContent).toBe('Enabled');
    expect(usageEl?.textContent).toContain('12 / 50 images generated today');
    expect(modelEl?.textContent).toBe('gemini-3.1-flash-lite-image');

    act(() => root.unmount());
  });

  it('renders Gemini status as Not configured when disabled', async () => {
    act(() => {
      useBoardStore.setState({
        geminiConfigured: false,
        geminiStats: null,
      });
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SettingsView />);
    });

    const statusEl = container.querySelector('[data-testid="gemini-status"]');
    expect(statusEl?.textContent).toBe('Not configured');

    act(() => root.unmount());
  });

  it('renders Language selector and switches UI to Polish (including Celebrations section) and back to System default', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SettingsView />);
    });

    const langGroup = container.querySelector('[data-testid="language-selector"]');
    expect(langGroup).not.toBeNull();

    const polishBtn = container.querySelector('[data-testid="language-option-pl"]') as HTMLButtonElement;
    const systemBtn = container.querySelector('[data-testid="language-option-system"]') as HTMLButtonElement;
    expect(polishBtn).not.toBeNull();
    expect(systemBtn.getAttribute('aria-checked')).toBe('true');

    await act(async () => {
      polishBtn.click();
    });

    expect(polishBtn.getAttribute('aria-checked')).toBe('true');
    expect(container.querySelector('h1')?.textContent).toBe('Ustawienia');
    expect(container.querySelector('#settings-celebrations-heading')?.textContent).toBe(
      'Świętowanie (to urządzenie)'
    );
    expect(container.querySelector('#settings-theme-heading')?.textContent).toBe('Motyw');
    expect(container.querySelector('[data-testid="theme-option-auto"]')?.textContent).toContain('Auto');
    expect(container.querySelector('[data-testid="theme-option-dark"]')?.textContent).toContain('Ciemny');
    expect(container.querySelector('[data-testid="theme-option-light"]')?.textContent).toContain('Jasny');
    expect(container.querySelector('[data-testid="dark-variant-option-standard"]')?.textContent).toContain('Standardowy');
    expect(container.querySelector('[data-testid="dark-variant-option-kiosk"]')?.textContent).toContain('Kiosk (OLED)');
    expect(container.querySelector('[data-testid="celebration-sound-off"]')?.textContent).toBe('Wył.');
    expect(container.querySelector('[data-testid="celebration-sound-on"]')?.textContent).toBe('Wł.');
    expect(container.querySelector('[data-testid="mascot-option-random"]')?.textContent).toContain(
      'Losowa (codziennie)'
    );
    expect(container.querySelector('[data-testid="mascot-option-astro-cat"]')?.textContent).toContain(
      'Astro-Kot'
    );
    expect(container.querySelector('#settings-about-heading')?.textContent).toBe('O aplikacji');
    expect(document.documentElement.lang).toBe('pl');

    await act(async () => {
      systemBtn.click();
    });

    expect(systemBtn.getAttribute('aria-checked')).toBe('true');
    expect(container.querySelector('h1')?.textContent).toBe('Settings');
    expect(container.querySelector('#settings-celebrations-heading')?.textContent).toBe(
      'Celebrations (This device)'
    );

    act(() => root.unmount());
  });

  it('renders per-device Celebration settings with sound toggle (default off) and 12 mascots + Random (default)', async () => {
    window.localStorage.clear();
    act(() => {
      useBoardStore.setState({
        celebrationSoundEnabled: false,
        celebrationMascot: 'random',
        currentDateKey: '2026-12-06',
      });
    });

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    global.fetch = fetchSpy;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SettingsView />);
    });

    const heading = container.querySelector('#settings-celebrations-heading');
    expect(heading).not.toBeNull();

    const soundOffBtn = container.querySelector(
      '[data-testid="celebration-sound-off"]'
    ) as HTMLButtonElement;
    const soundOnBtn = container.querySelector(
      '[data-testid="celebration-sound-on"]'
    ) as HTMLButtonElement;
    expect(soundOffBtn).not.toBeNull();
    expect(soundOnBtn).not.toBeNull();
    expect(soundOffBtn.getAttribute('role')).toBe('radio');
    expect(soundOnBtn.getAttribute('role')).toBe('radio');
    expect(soundOffBtn.getAttribute('aria-checked')).toBe('true');
    expect(soundOnBtn.getAttribute('aria-checked')).toBe('false');

    const callsBefore = fetchSpy.mock.calls.length;

    await act(async () => {
      soundOnBtn.click();
    });
    expect(useBoardStore.getState().celebrationSoundEnabled).toBe(true);
    expect(soundOnBtn.getAttribute('aria-checked')).toBe('true');
    expect(soundOffBtn.getAttribute('aria-checked')).toBe('false');

    await act(async () => {
      soundOffBtn.click();
    });
    expect(useBoardStore.getState().celebrationSoundEnabled).toBe(false);
    expect(soundOffBtn.getAttribute('aria-checked')).toBe('true');
    expect(soundOnBtn.getAttribute('aria-checked')).toBe('false');

    // Default mascot is Random (Daily)
    const randomBtn = container.querySelector(
      '[data-testid="mascot-option-random"]'
    ) as HTMLButtonElement;
    expect(randomBtn).not.toBeNull();
    expect(randomBtn.getAttribute('aria-checked')).toBe('true');

    // All 12 mascots are rendered as selectable options
    const mascotButtons = container.querySelectorAll('[data-testid^="mascot-option-"]');
    expect(mascotButtons.length).toBe(13); // random + 12 mascots

    const dinoBtn = container.querySelector(
      '[data-testid="mascot-option-astro-dino"]'
    ) as HTMLButtonElement;
    expect(dinoBtn).not.toBeNull();
    await act(async () => {
      dinoBtn.click();
    });
    expect(useBoardStore.getState().celebrationMascot).toBe('astro-dino');
    expect(dinoBtn.getAttribute('aria-checked')).toBe('true');
    expect(randomBtn.getAttribute('aria-checked')).toBe('false');

    // Per-device settings must NOT make backend API calls
    expect(fetchSpy.mock.calls.length).toBe(callsBefore);

    act(() => root.unmount());
  });

  it('renders Theme switcher with Auto (Default), Dark, Light, and Dark variant toggle (disabled when Light is selected) without backend calls', async () => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    const originalMatchMedia = window.matchMedia;
    let systemScheme: 'dark' | 'light' = 'dark';
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches:
        query === '(prefers-color-scheme: dark)'
          ? systemScheme === 'dark'
          : query === '(prefers-color-scheme: light)'
            ? systemScheme === 'light'
            : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;

    try {
      act(() => {
        useBoardStore.setState({
          theme: 'auto',
          darkVariant: 'standard',
          resolvedTheme: 'dark',
          offlineOutbox: [],
        });
      });

      const fetchSpy = vi.fn().mockRejectedValue(new TypeError('Failed to fetch (offline)'));
      global.fetch = fetchSpy;

      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);
      await act(async () => {
        root.render(<SettingsView />);
      });

      const themeHeading = container.querySelector('#settings-theme-heading');
      expect(themeHeading).not.toBeNull();
      expect(themeHeading?.textContent).toBe('Theme');

      const themeGroup = container.querySelector('[data-testid="theme-selector"]');
      expect(themeGroup).not.toBeNull();
      expect(themeGroup?.getAttribute('role')).toBe('radiogroup');

      const autoBtn = container.querySelector('[data-testid="theme-option-auto"]') as HTMLButtonElement;
      const darkBtn = container.querySelector('[data-testid="theme-option-dark"]') as HTMLButtonElement;
      const lightBtn = container.querySelector('[data-testid="theme-option-light"]') as HTMLButtonElement;

      expect(autoBtn).not.toBeNull();
      expect(darkBtn).not.toBeNull();
      expect(lightBtn).not.toBeNull();

      const variantGroup = container.querySelector('[data-testid="dark-variant-selector"]');
      expect(variantGroup).not.toBeNull();
      expect(variantGroup?.getAttribute('role')).toBe('radiogroup');

      const standardBtn = container.querySelector(
        '[data-testid="dark-variant-option-standard"]'
      ) as HTMLButtonElement;
      const kioskBtn = container.querySelector(
        '[data-testid="dark-variant-option-kiosk"]'
      ) as HTMLButtonElement;

      expect(standardBtn).not.toBeNull();
      expect(kioskBtn).not.toBeNull();

      // 44x44 touch target minimum across all theme and dark variant buttons
      for (const btn of [autoBtn, darkBtn, lightBtn, standardBtn, kioskBtn]) {
        expect(btn.getAttribute('role')).toBe('radio');
        expect(btn.className).toContain('min-h-[44px]');
        expect(btn.className).toContain('min-w-[44px]');
      }

      // Auto (Default) + Standard dark selected initially; dark variant toggle is enabled
      expect(autoBtn.getAttribute('aria-checked')).toBe('true');
      expect(darkBtn.getAttribute('aria-checked')).toBe('false');
      expect(lightBtn.getAttribute('aria-checked')).toBe('false');
      expect(standardBtn.getAttribute('aria-checked')).toBe('true');
      expect(kioskBtn.getAttribute('aria-checked')).toBe('false');
      expect(standardBtn.disabled).toBe(false);
      expect(kioskBtn.disabled).toBe(false);

      const callsBefore = fetchSpy.mock.calls.length;

      // Switch dark variant to Kiosk (OLED) while in Auto mode (when system is dark)
      await act(async () => {
        kioskBtn.click();
      });
      expect(useBoardStore.getState().darkVariant).toBe('kiosk');
      expect(useBoardStore.getState().resolvedTheme).toBe('kiosk');
      expect(document.documentElement.getAttribute('data-theme')).toBe('kiosk');
      expect(window.localStorage.getItem('ha_jira_dark_variant')).toBe('kiosk');
      expect(kioskBtn.getAttribute('aria-checked')).toBe('true');
      expect(standardBtn.getAttribute('aria-checked')).toBe('false');

      // When Auto is active and system scheme is light, Auto resolves to light but dark variant toggle stays enabled
      systemScheme = 'light';
      await act(async () => {
        useBoardStore.getState().syncSystemTheme();
      });
      expect(useBoardStore.getState().resolvedTheme).toBe('light');
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      expect(standardBtn.disabled).toBe(false);
      expect(kioskBtn.disabled).toBe(false);

      // Switch to Light Mode -> dark variant toggle MUST become disabled
      await act(async () => {
        lightBtn.click();
      });
      expect(useBoardStore.getState().theme).toBe('light');
      expect(useBoardStore.getState().resolvedTheme).toBe('light');
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      expect(window.localStorage.getItem('ha_jira_theme_mode')).toBe('light');
      expect(lightBtn.getAttribute('aria-checked')).toBe('true');
      expect(autoBtn.getAttribute('aria-checked')).toBe('false');
      expect(standardBtn.disabled).toBe(true);
      expect(kioskBtn.disabled).toBe(true);
      expect(standardBtn.getAttribute('aria-disabled')).toBe('true');
      expect(kioskBtn.getAttribute('aria-disabled')).toBe('true');

      // Clicking disabled dark variant button must NOT change darkVariant or data-theme
      await act(async () => {
        standardBtn.click();
      });
      expect(useBoardStore.getState().darkVariant).toBe('kiosk');
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');

      // Switch to explicit Dark Mode -> dark variant toggle re-enables and applies saved Kiosk (OLED)
      await act(async () => {
        darkBtn.click();
      });
      expect(useBoardStore.getState().theme).toBe('dark');
      expect(useBoardStore.getState().resolvedTheme).toBe('kiosk');
      expect(document.documentElement.getAttribute('data-theme')).toBe('kiosk');
      expect(window.localStorage.getItem('ha_jira_theme_mode')).toBe('dark');
      expect(darkBtn.getAttribute('aria-checked')).toBe('true');
      expect(standardBtn.disabled).toBe(false);
      expect(kioskBtn.disabled).toBe(false);

      // Switch dark variant back to Standard -> removes data-theme
      await act(async () => {
        standardBtn.click();
      });
      expect(useBoardStore.getState().darkVariant).toBe('standard');
      expect(useBoardStore.getState().resolvedTheme).toBe('dark');
      expect(document.documentElement.getAttribute('data-theme')).toBeNull();
      expect(window.localStorage.getItem('ha_jira_dark_variant')).toBe('standard');

      // Theme switching is purely per-device: no extra fetch calls and no offline outbox entries
      expect(fetchSpy.mock.calls.length).toBe(callsBefore);
      expect(useBoardStore.getState().offlineOutbox).toHaveLength(0);

      act(() => root.unmount());
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('applies uniform min-h-[116px] across all mascot option cards', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<SettingsView />);
    });

    const mascotButtons = Array.from(
      container.querySelectorAll('[data-testid^="mascot-option-"]')
    ) as HTMLButtonElement[];
    expect(mascotButtons.length).toBe(13);
    for (const btn of mascotButtons) {
      expect(btn.className).toContain('min-h-[116px]');
    }

    act(() => root.unmount());
  });
});
