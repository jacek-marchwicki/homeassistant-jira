# Design Specification: Multi-Language Support (English & Polish)

**Date**: 2026-12-06  
**Branch**: `feat/multi-language-support`  
**Worktree**: `.worktrees/multi-language-support`  
**Status**: Ready for Review

---

## 1. Purpose & Requirements

Enable full multi-language localization across both the **React Web Dashboard** (`frontend/`) and the **Android Kiosk Companion App** (`android/`), shipping with **English (`en`)** and **Polish (`pl`)** initially and structured so additional languages can be added cleanly in the future.

### Explicit Requirements
1. **All user-facing strings are translatable** across the React web dashboard and the Android companion app (UI copy, labels, buttons, tooltips, ARIA labels, dates/months/weekdays, relative times, pluralized counts, error/rollback banners, toasts, dialogs, and Android notifications).
2. **English (`en`) and Polish (`pl`)** are provided out of the box with 100% key and placeholder parity.
3. **Android per-app language selection** is supported via Android OS system settings for the app (Android 13+ Per-App Language Preferences), with an in-app entry point in `MainConfigScreen` that opens the OS App Language settings on API 33+ and falls back to an AppCompat in-app selector on Android 8–12 (API 26–32).
4. **System default behavior**: By default, both the Android app and the Web dashboard follow the device/system language.
5. **Web override**: The Web dashboard Settings page additionally offers a local per-device override (`System default` / `English` / `Polski`) persisted in `localStorage`.
6. **Android ↔ WebView synchronization**: When running the web dashboard inside the Android Kiosk WebView with the Web dashboard set to `System default`, the dashboard automatically reflects the Android app's effective per-app language (even if it differs from the tablet/phone OS language).

### Out of Scope
- Translating dynamic user-authored Jira data (issue summaries, descriptions, comments, sprint/board names, display names).
- Backend REST API `HTTPException` technical detail strings (client-side UI messages are localized; technical details may be interpolated when helpful).
- Syncing language preferences across devices via the backend (language is strictly a per-device preference).

---

## 2. Frontend Architecture (`frontend/src/i18n/`)

### 2.1 Zero-Dependency Typed i18n Core
Use a lightweight, strictly typed in-repo localization module with zero new runtime dependencies. Translations are bundled synchronously into the build so there is zero async loading flash, full offline/PWA reliability, and full compatibility with Home Assistant Ingress dynamic base paths (`./`).

#### Files
- `frontend/src/i18n/types.ts`
  - `SupportedLocale = 'en' | 'pl'`
  - `LanguagePreference = 'system' | SupportedLocale`
  - `TranslationKey = keyof typeof en`
  - `TranslationDictionary = Record<TranslationKey, string>`
  - `TranslationParams = Record<string, string | number>`
- `frontend/src/i18n/locales/en.ts`
  - Canonical English translation dictionary with flat dot-namespaced keys (e.g., `header.people`, `settings.language.title`, `priority.highest`, `date.month.0`, `error.transitionFailed`).
- `frontend/src/i18n/locales/pl.ts`
  - Polish translation dictionary typed with `satisfies TranslationDictionary` so TypeScript (`tsc -b`) fails compilation if any key is missing, extra, or mistyped.
- `frontend/src/i18n/locale.ts`
  - Pure locale normalization and resolution helpers:
    - `normalizeLocale(tag?: string | null): SupportedLocale | null`: maps BCP-47 tags (`pl`, `pl-PL` → `'pl'`; `en`, `en-US`, `en-GB` → `'en'`; unsupported → `null`).
    - `getIntlLocaleTag(locale: SupportedLocale): string`: `'pl'` → `'pl-PL'`, `'en'` → `'en-US'`.
    - `detectSystemLocale(sources?)`: evaluates candidates in strict priority order:
      1. `window.__KIOSK_APP_LOCALE__` (injected by Android Kiosk WebView)
      2. `navigator.languages` (first supported match)
      3. `navigator.language`
      4. Fallback `'en'`
    - `resolveEffectiveLocale(preference: LanguagePreference, sources?): SupportedLocale`: returns `preference` if `'en' | 'pl'`, else `detectSystemLocale(sources)`.
- `frontend/src/i18n/translate.ts`
  - `interpolate(template, params)`: replaces `{{key}}` placeholders cleanly.
  - `translate(locale, key, params?)`: resolves dictionary entry for `locale` with fallback to `en`.
  - `translatePlural(locale, baseKey, count, params?)`: uses `new Intl.PluralRules(locale).select(count)` to select `${baseKey}.${category}` (`one` / `few` / `many` / `other`), falling back to `${baseKey}.other` so Polish plural forms (`1 zadanie`, `2–4 zadania`, `5 zadań`, `22 zadania`) and English forms (`1 task`, `2 tasks`) are grammatically accurate.
  - Standard Jira label helpers (UI display only — API requests always send canonical Jira values):
    - `translatePriority(locale, priority)`: translates `highest`, `high`, `medium`, `low`, `lowest`.
    - `translateIssueType(locale, issueType)`: translates `story`, `task`, `bug`, `epic`, `subtask`.
    - `translateStatus(locale, statusName)`: translates standard English Jira status names (`Backlog`, `Ready`, `To Do`, `In Progress`, `In Review`, `Done`, `Blocked`, case-insensitive) and returns the original `statusName` unchanged for any custom Jira workflow status.
- `frontend/src/i18n/i18nStore.ts`
  - Zustand store managing:
    - `preference: LanguagePreference` (persisted in `localStorage` under `ha_jira_language_v1`, defaults to `'system'`).
    - `systemLocale: SupportedLocale` (current detected device/WebView locale).
    - `locale: SupportedLocale` (resolved effective locale).
    - `setPreference(pref: LanguagePreference)`: updates preference and `locale` synchronously (`< 50ms`, offline-safe), persists to `localStorage`, and updates `document.documentElement.lang`.
    - `refreshSystemLocale()`: re-reads `window.__KIOSK_APP_LOCALE__` and `navigator.languages` and recomputes `locale` if `preference === 'system'`.
    - `resetForTesting()`: resets to `'system'` / `'en'` for isolated unit tests.
  - Registers global listeners for `window` `'languagechange'` and `'kiosk-locale-change'` events (once at module initialization in browser environments).
- `frontend/src/i18n/index.ts`
  - Exports `useTranslation()` React hook returning `{ t, tp, locale, intlLocale, preference, systemLocale, setPreference, formatDate, formatTime, translateStatus, translatePriority, translateIssueType }`.
  - Exports non-React `t(key, params?)` and `tp(baseKey, count, params?)` helpers for Zustand store actions (`boardStore.ts`).

### 2.2 Web Settings UI (`SettingsView.tsx`)
- Add a **Language** section at the top of `SettingsView` (above **Account types**):
  - Heading + short helper description noting that the preference is stored on this device.
  - 3-way segmented radio group (`role="radiogroup"`, 44×44px minimum touch targets):
    - **System default** (`system`) — displays detected language in description/subtitle (e.g., `Currently using: English` / `Aktualnie używany: Polski`).
    - **English** (`en`)
    - **Polski** (`pl`)
  - Explicit native language names (`English`, `Polski`) are shown so a user who accidentally selects an unfamiliar language can always recognize their own language to switch back.

### 2.3 Frontend String & Formatting Coverage
Every component and store module in `frontend/src/` will route user-facing strings through `useTranslation()` / `t()`:
- `App.tsx` (loading screen, fatal error screen, WebSocket disconnect reason)
- `Header.tsx` (view tabs, ARIA labels, tooltips, offline/syncing/live badges, theme menu, Install, Create)
- `FilterBar.tsx` (filter chips, Show child switch, search placeholder, clear button)
- `SettingsView.tsx` (Language section, Account types, Signed in account, Gemini section, About)
- `PeopleBoard.tsx`, `PeopleColumn.tsx` (section headings Overdue / Expedited / In Progress / Ready / Done, empty states, celebration all-done state, counts)
- `BacklogView.tsx`, `BacklogPanel.tsx`, `BacklogIssueRow.tsx` (headers, empty states, action buttons, counts)
- `IssueCard.tsx` (quick-done, start/stop progress, due/start badges, relative/formatted times, ARIA labels)
- `EditIssueModal.tsx`, `CreateIssueModal.tsx` (form labels, placeholders, validation errors, delete confirmation, repeat/recurrence options, save/cancel buttons)
- `DatePicker.tsx` (localized month names, localized short weekday headers Mon–Sun, Today / Tomorrow / Clear buttons, ARIA labels)
- `StatsView.tsx`, `statsUtils.ts` (chart labels, period selectors, date range labels, tooltips, empty/offline states, summary metrics)
- `CommentsSection.tsx`, `LinkedIssuesSection.tsx`, `RichTextEditor.tsx` (comment composer, empty states, link relation labels, formatting toolbar tooltips)
- `PrioritySelect.tsx`, `IssueTypeSelect.tsx`, `StatusSelect.tsx`, `AssigneeSelect.tsx` (dropdown labels, Unassigned, ARIA labels)
- `ConnectionStatusModal.tsx`, `InstallHelpModal.tsx`, `MobileInstallBanner.tsx`, `LoginView.tsx`, `UndoSnackbar.tsx`
- `boardStore.ts` (optimistic rollback & error messages, offline notices)
- All `toLocaleDateString` / `toLocaleTimeString` / `Intl.DateTimeFormat` calls receive `getIntlLocaleTag(locale)` (`'pl-PL'` or `'en-US'`).

---

## 3. Android Companion App Architecture (`android/`)

### 3.1 OS Per-App Language Preferences & AppCompat Compatibility
- **Locale Config (`android/app/src/main/res/xml/locales_config.xml`)**:
  ```xml
  <?xml version="1.0" encoding="utf-8"?>
  <locale-config xmlns:android="http://schemas.android.com/apk/res/android">
      <locale android:name="en" />
      <locale android:name="pl" />
  </locale-config>
  ```
- **Manifest Updates (`android/app/src/main/AndroidManifest.xml`)**:
  - Add `android:localeConfig="@xml/locales_config"` on `<application>`.
  - Add `androidx.appcompat.app.AppLocalesMetadataHolderService` with `autoStoreLocales=true` for backward-compatible per-app locale persistence on API 26–32:
    ```xml
    <service
        android:name="androidx.appcompat.app.AppLocalesMetadataHolderService"
        android:enabled="false"
        android:exported="false">
        <meta-data
            android:name="autoStoreLocales"
            android:value="true" />
    </service>
    ```
  - Keep `locale` and `layoutDirection` excluded from `android:configChanges` so activities recreate cleanly when the app language changes.
- **Dependencies & Base Activities**:
  - Add `androidx.appcompat:appcompat:1.7.0` in `android/gradle/libs.versions.toml` and `android/app/build.gradle.kts`.
  - Change `MainActivity` and `KioskActivity` superclass from `ComponentActivity` to `AppCompatActivity`.
  - Update `res/values/themes.xml` and `res/values-night/themes.xml` parent styles to `Theme.AppCompat.Light.NoActionBar` and `Theme.AppCompat.NoActionBar` (preserving edge-to-edge transparent system bars and `isLightTheme`).

### 3.2 `AppLocaleManager.kt`
Create `android/app/src/main/java/com/jacek/test/app/data/AppLocaleManager.kt`:
- Pure unit-testable functions:
  - `normalizeSupportedLanguage(tag: String?): String?`: normalizes `"pl"`, `"pl-PL"` → `"pl"`; `"en"`, `"en-US"` → `"en"`; others → `null`.
  - `resolveEffectiveLanguage(appLocaleTags: List<String>, systemLocaleTags: List<String>): String`: checks explicit per-app locales first, then system locales, defaulting to `"en"`.
  - `buildAcceptLanguageHeader(effectiveLang: String): String`: `"pl"` → `"pl-PL,pl;q=0.9,en;q=0.8"`, `"en"` → `"en-US,en;q=0.9"`.
  - `buildWebViewLocaleInjectionJs(effectiveLang: String): String`: produces safe JS setting `window.__KIOSK_APP_LOCALE__` and dispatching `kiosk-locale-change` on the main document and any accessible same-origin iframes (Home Assistant Ingress).
- Android runtime helpers:
  - `getSelectedAppLanguageTag(): String?` (null = System default; reads `AppCompatDelegate.getApplicationLocales()`).
  - `getEffectiveLanguageTag(context: Context): String`.
  - `setAppLanguageTag(languageTag: String?)` (calls `AppCompatDelegate.setApplicationLocales(...)`).
  - `createSystemAppLocaleSettingsIntent(context: Context): Intent?` (API 33+: `Settings.ACTION_APP_LOCALE_SETTINGS` with `package:<packageName>` URI; returns null on API < 33 or if no activity can resolve the intent).

### 3.3 Language Card in `MainConfigScreen.kt`
- Add a **Language** card right below the **App Theme** card:
  - Shows current effective selection (e.g., *System default (Polski)*, *English*, *Polski*) and helper text explaining that on Android 13+ language is managed in Android system settings.
  - **API 33+**: Clicking launches Android's native per-app language settings screen (`ACTION_APP_LOCALE_SETTINGS`); if the OEM ROM doesn't resolve the intent, opens the fallback Material 3 dialog.
  - **API 26–32**: Clicking opens a Material 3 selection dialog (**System default**, **English**, **Polski**) backed by `AppCompatDelegate.setApplicationLocales(...)`.

### 3.4 Complete Android String Resource Extraction
Extract every remaining hardcoded user-facing string into `android/app/src/main/res/values/strings.xml` and provide complete Polish translations in `android/app/src/main/res/values-pl/strings.xml`:
- `MainConfigScreen.kt`: Top bar title, permissions card, kiosk monitoring card, URL config card & presets/buttons, zoom card, whitelist card, theme card, language card & dialog, layout/behavior card, WebView storage & cache card + clear-data confirmation dialog, preview/kiosk launch buttons, and all `contentDescription` labels.
- `MainActivity.kt`: Toast messages (URL saved, web cache cleared, web app data cleared, overlay permission required).
- `KioskActivity.kt`: Blocked URL toast, Reload `contentDescription`, Unlock button label.
- `WebPreviewScreen.kt`: Default Preview title, Back/Reload/Open in External Browser `contentDescription` labels, blocked navigation toast.
- `ScreenStateService.kt`: Notification channel name/description, ongoing notification title/text/Open Kiosk action.
- Preserve existing `error_*`, `setting_auto_start_boot_*`, `boot_notification_*`, and `setting_keep_screen_on_*` keys in both files.
- Keep `app_name` (`TestApp Integrator`) and non-translatable `package_name` marked `translatable="false"` where appropriate.

### 3.5 Android → WebView Locale Propagation (`ModernKioskWebView.kt`)
- Pass `appLocaleTag: String` from `KioskActivity` and `WebPreviewScreen` (computed from `AppLocaleManager.getEffectiveLanguageTag(context)`).
- Send `mapOf("Accept-Language" to AppLocaleManager.buildAcceptLanguageHeader(appLocaleTag))` on every `loadUrl(url, headers)` call (initial load, URL change, retry).
- Call `injectLocaleSupport(view, appLocaleTag)` in `onPageStarted`, `onProgressChanged (> 50)`, and `onPageFinished`, setting `window.__KIOSK_APP_LOCALE__` and dispatching `kiosk-locale-change` on the root document and same-origin iframes (Home Assistant Ingress).
- Include `appLocaleTag` in `key(isDark, appLocaleTag)` so switching the app language in Android OS Settings and returning immediately reloads/re-syncs the WebView with the updated locale.

---

## 4. Testing, Verification & Documentation Strategy

### 4.1 Frontend Unit & Integration Tests (Vitest)
- `frontend/src/i18n/i18n.test.ts`:
  - 100% key parity between `en` and `pl`, non-empty values, and exact `{{param}}` placeholder parity.
  - Pluralization tests for English (`0`, `1`, `2`, `5`) and Polish (`0`, `1`, `2`, `3`, `4`, `5`, `12`, `14`, `22`, `25`).
  - Resolution priority tests (explicit override > `window.__KIOSK_APP_LOCALE__` > `navigator.languages` > `navigator.language` > `'en'`).
  - Live reactivity tests for `kiosk-locale-change` and `languagechange` events, `document.documentElement.lang`, and `localStorage` persistence.
  - `translateStatus`, `translatePriority`, `translateIssueType` tests including custom status passthrough.
- Offline test (`offlineReactivity.test.ts` or `i18n.test.ts`):
  - Switching language while `fetch` rejects updates UI synchronously (`< 50ms`), persists locally, and does not enqueue mutations into `offlineOutbox`.
- `SettingsView.test.tsx`:
  - Verifies Language radiogroup renders, switches UI to Polish immediately, switches back to System/English, and preserves Accessibility roles/labels.
- `frontend/src/test/setup.ts`:
  - Resets `i18nStore` to default English/system state between tests so existing tests remain deterministic and isolated.

### 4.2 Playwright Visual Regression & E2E Tests
- Update `frontend/tests/visual/screenshots.spec.ts` to cover:
  - Settings page with Language selector (English & Polish).
  - Main People Board in Polish (`pl`) to verify no text clipping or overflow with longer Polish strings.
- Run `pnpm --dir frontend test:e2e` and `pnpm --dir frontend test:visual` against the fake Jira backend.

### 4.3 Android Unit Tests (JUnit)
- `android/app/src/test/java/com/jacek/test/app/data/AppLocaleManagerTest.kt`:
  - Locale normalization, per-app vs system precedence, fallback to `en`, `Accept-Language` header formatting, and JS injection script output.
- `android/app/src/test/java/com/jacek/test/app/resources/StringResourcesParityTest.kt`:
  - Parses `values/strings.xml` and `values-pl/strings.xml` to verify every translatable key in English exists in Polish with matching `%1$s` / `%1$d` format placeholders and no empty values.

### 4.4 Local CI, Live Tablet Test & Roadmap Docs
- Run `./scripts/run_ci_locally.py --visual --e2e` in `.worktrees/multi-language-support`.
- Build and install debug APK onto the connected Android tablet (`./gradlew installDebug`) and test:
  - Default language tracks device system language.
  - Android OS App Language settings expose English and Polski for the app.
  - Changing per-app language updates both Android native screens and the embedded WebView dashboard.
- Document the completed feature in `docs/roadmap_and_phases.md`.
