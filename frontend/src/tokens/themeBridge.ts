/**
 * Theme Bridge utility for managing Auto (system), Dark, and Light modes,
 * along with Standard and Kiosk (OLED) dark theme variants.
 */

export type ThemeMode = 'auto' | 'dark' | 'light';
export type DarkThemeVariant = 'standard' | 'kiosk';
export type ResolvedTheme = 'dark' | 'light' | 'kiosk';

const THEME_STORAGE_KEY = 'ha_jira_theme_mode';
const DARK_VARIANT_STORAGE_KEY = 'ha_jira_dark_variant';

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore SecurityError in sandboxed iframes lacking allow-same-origin
  }
  return null;
}

export function getInitialTheme(): ThemeMode {
  const storage = getStorage();
  if (!storage) return 'auto';

  try {
    const saved = storage.getItem(THEME_STORAGE_KEY);
    if (saved === 'auto' || saved === 'dark' || saved === 'light') {
      return saved;
    }
    // Migrate legacy standalone 'kiosk' selection to explicit dark mode
    if (saved === 'kiosk') {
      return 'dark';
    }
  } catch {
    // Ignore storage access errors
  }

  return 'auto';
}

export function getInitialDarkVariant(): DarkThemeVariant {
  const storage = getStorage();
  if (!storage) return 'standard';

  try {
    const saved = storage.getItem(DARK_VARIANT_STORAGE_KEY);
    if (saved === 'standard' || saved === 'kiosk') {
      return saved;
    }
    // Migrate legacy standalone 'kiosk' selection to kiosk dark variant
    if (storage.getItem(THEME_STORAGE_KEY) === 'kiosk') {
      return 'kiosk';
    }
  } catch {
    // Ignore storage access errors
  }

  return 'standard';
}

export function getSystemThemeScheme(): 'dark' | 'light' {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'dark';
  }
  if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  if (window.matchMedia('(prefers-color-scheme: light)').matches) {
    return 'light';
  }
  return 'dark';
}

export function resolveTheme(
  theme: ThemeMode,
  darkVariant: DarkThemeVariant,
  systemScheme?: 'dark' | 'light'
): ResolvedTheme {
  if (theme === 'light') {
    return 'light';
  }
  const activeDarkTheme: ResolvedTheme = darkVariant === 'kiosk' ? 'kiosk' : 'dark';
  if (theme === 'dark') {
    return activeDarkTheme;
  }
  const scheme = systemScheme ?? getSystemThemeScheme();
  return scheme === 'light' ? 'light' : activeDarkTheme;
}

export function applyTheme(
  theme: ThemeMode,
  darkVariant: DarkThemeVariant = getInitialDarkVariant()
): ResolvedTheme {
  const resolved = resolveTheme(theme, darkVariant);

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (resolved === 'dark') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', resolved);
    }

    // Update PWA theme-color meta tag to match resolved theme status bar
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      const themeColors: Record<ResolvedTheme, string> = {
        dark: '#1e293b',
        light: '#f1f5f9',
        kiosk: '#0e131d',
      };
      metaThemeColor.setAttribute('content', themeColors[resolved] || '#1e293b');
    }
  }

  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(THEME_STORAGE_KEY, theme);
      storage.setItem(DARK_VARIANT_STORAGE_KEY, darkVariant);
    } catch {
      // Ignore storage quota or sandbox errors
    }
  }

  return resolved;
}

export function subscribeToSystemThemeChange(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }

  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const handler = () => {
    onChange();
  };

  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', handler);
    return () => {
      mediaQuery.removeEventListener('change', handler);
    };
  }
  if (typeof mediaQuery.addListener === 'function') {
    mediaQuery.addListener(handler);
    return () => {
      mediaQuery.removeListener(handler);
    };
  }
  return () => {};
}

/**
 * Checks if the app is currently running inside Home Assistant Ingress or iframe.
 */
export function isRunningInHomeAssistant(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top || window.location.pathname.includes('/hassio_ingress/');
  } catch {
    return true; // If access is restricted by iframe sandbox, it is framed
  }
}
