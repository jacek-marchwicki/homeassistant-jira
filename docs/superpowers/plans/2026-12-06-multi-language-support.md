# Multi-Language Support (English & Polish) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement complete multi-language support (English and Polish) across the React web dashboard and Android Kiosk companion app, defaulting to device system settings and supporting Android OS per-app language preferences synced into WebView.

**Architecture:** Frontend uses a zero-dependency strictly typed i18n module (`frontend/src/i18n/`) with `Intl.PluralRules` / `Intl.DateTimeFormat`, Zustand store persisted in `localStorage`, and live `window.__KIOSK_APP_LOCALE__` / `kiosk-locale-change` bridge. Android uses `res/xml/locales_config.xml` + `androidx.appcompat` (`AppCompatActivity`, `AppCompatDelegate`, `AppLocalesMetadataHolderService`) for OS per-app language settings (API 33+) and in-app fallback (API 26–32), propagating the effective locale into `ModernKioskWebView` via `Accept-Language` and JS injection.

**Tech Stack:** React 19, TypeScript, Zustand, Vitest, Playwright, Kotlin, Jetpack Compose, AndroidX AppCompat & WebKit, JUnit.

**Spec:** `docs/superpowers/specs/2026-12-06-multi-language-support-design.md`

## Global Constraints
- All work happens inside `.worktrees/multi-language-support` on branch `feat/multi-language-support`.
- Zero new npm runtime dependencies in `frontend/package.json`.
- `pl.ts` must satisfy `TranslationDictionary` (`Record<keyof typeof en, string>`) at compile time.
- Minimum interactive touch target size on frontend: `44 × 44 px`.
- Language switching must be synchronous (`< 50ms`), persisted locally (`ha_jira_language_v1`), and work cleanly offline without touching `offlineOutbox`.
- Android `minSdk = 26`, `targetSdk = 36`; `locale` must remain excluded from `android:configChanges`.
- Canonical Jira status/priority/issueType values must continue to be sent in API requests; translations apply only to displayed UI text.

## Review Focus
- Polish pluralization (`1 zadanie`, `2–4 zadania`, `5 zadań`, `12 zadań`, `22 zadania`) must not fall back to generic `other` incorrectly.
- WebView inside Home Assistant Ingress (`iframe`) must receive `window.__KIOSK_APP_LOCALE__` and `kiosk-locale-change` even when the device OS language differs from the Android per-app language.
- Switching language on `SettingsView` must not break existing tests expecting English by default (reset `i18nStore` in `frontend/src/test/setup.ts`).
- `AppCompatActivity` theme migration must preserve edge-to-edge transparent system bars and light/dark status bar icon contrast.
- All `values/strings.xml` entries (except `translatable="false"`) must have exact key and `%1$s`/`%1$d` placeholder parity in `values-pl/strings.xml`.

---

### Task 1: Frontend i18n Core, Dictionaries & Parity Tests
**Files:**
- Create: `frontend/src/i18n/types.ts`
- Create: `frontend/src/i18n/locale.ts`
- Create: `frontend/src/i18n/locales/en.ts`
- Create: `frontend/src/i18n/locales/pl.ts`
- Create: `frontend/src/i18n/translate.ts`
- Create: `frontend/src/i18n/i18nStore.ts`
- Create: `frontend/src/i18n/index.ts`
- Modify: `frontend/src/test/setup.ts`
- Test: `frontend/src/i18n/i18n.test.ts`

- [ ] **Step 1**: Write failing tests in `frontend/src/i18n/i18n.test.ts` covering locale normalization, resolution priority (`override` > `__KIOSK_APP_LOCALE__` > `navigator.languages` > `navigator.language` > `'en'`), interpolation, Polish/English `Intl.PluralRules`, `en`/`pl` key & placeholder parity, standard Jira label translation + custom passthrough, `localStorage` persistence, offline switching without enqueuing into `offlineOutbox`, and live `kiosk-locale-change`/`languagechange` events.
- [ ] **Step 2**: Run `npx pnpm --dir frontend test src/i18n/i18n.test.ts` and verify RED failure.
- [ ] **Step 3**: Implement `types.ts`, `locale.ts`, `locales/en.ts`, `locales/pl.ts`, `translate.ts`, `i18nStore.ts`, `index.ts`, and add `useI18nStore.getState().resetForTesting()` in `frontend/src/test/setup.ts`.
- [ ] **Step 4**: Run `npx pnpm --dir frontend test src/i18n/i18n.test.ts` and verify GREEN.
- [ ] **Step 5**: Commit frontend i18n core.

---

### Task 2: Localize All Frontend Components, Store & Settings Language Picker
**Files:**
- Modify: `frontend/src/App.tsx`, `frontend/src/store/boardStore.ts`
- Modify: `frontend/src/components/SettingsView.tsx` (+ `SettingsView.test.tsx`)
- Modify: `frontend/src/components/Header.tsx`, `FilterBar.tsx`, `PeopleBoard.tsx`, `PeopleColumn.tsx`
- Modify: `frontend/src/components/BacklogView.tsx`, `BacklogPanel.tsx`, `BacklogIssueRow.tsx`, `IssueCard.tsx`
- Modify: `frontend/src/components/EditIssueModal.tsx`, `CreateIssueModal.tsx`, `DatePicker.tsx`
- Modify: `frontend/src/components/StatsView.tsx`, `frontend/src/utils/statsUtils.ts`
- Modify: `frontend/src/components/CommentsSection.tsx`, `LinkedIssuesSection.tsx`, `RichTextEditor.tsx`
- Modify: `frontend/src/components/PrioritySelect.tsx`, `IssueTypeSelect.tsx`, `StatusSelect.tsx`, `AssigneeSelect.tsx`
- Modify: `frontend/src/components/ConnectionStatusModal.tsx`, `InstallHelpModal.tsx`, `MobileInstallBanner.tsx`, `LoginView.tsx`, `UndoSnackbar.tsx`
- Modify: `frontend/src/i18n/locales/en.ts`, `frontend/src/i18n/locales/pl.ts`

- [ ] **Step 1**: Add failing Language selector tests in `frontend/src/components/SettingsView.test.tsx` (verifying System / English / Polski radiogroup renders and switches Settings copy to Polish and back).
- [ ] **Step 2**: Run `npx pnpm --dir frontend test src/components/SettingsView.test.tsx` and confirm RED.
- [ ] **Step 3**: Wire `useTranslation()` / `t()` into `SettingsView.tsx`, `App.tsx`, `boardStore.ts`, and every frontend component, adding all exact keys to `en.ts` and `pl.ts` and replacing hardcoded dates/months/weekdays with locale-aware formatting.
- [ ] **Step 4**: Run full frontend unit test suite (`npx pnpm --dir frontend test`) and build (`npx pnpm --dir frontend build`) — confirm 100% GREEN.
- [ ] **Step 5**: Commit localized frontend components and store.

---

### Task 3: Android Per-App Language Config, `AppLocaleManager`, & WebView Sync
**Files:**
- Create: `android/app/src/main/res/xml/locales_config.xml`
- Create: `android/app/src/main/java/com/jacek/test/app/data/AppLocaleManager.kt`
- Create: `android/app/src/test/java/com/jacek/test/app/data/AppLocaleManagerTest.kt`
- Modify: `android/gradle/libs.versions.toml`, `android/app/build.gradle.kts`
- Modify: `android/app/src/main/AndroidManifest.xml`
- Modify: `android/app/src/main/res/values/themes.xml`, `android/app/src/main/res/values-night/themes.xml`
- Modify: `android/app/src/main/java/com/jacek/test/app/MainActivity.kt`
- Modify: `android/app/src/main/java/com/jacek/test/app/ui/KioskActivity.kt`
- Modify: `android/app/src/main/java/com/jacek/test/app/ui/WebPreviewScreen.kt`
- Modify: `android/app/src/main/java/com/jacek/test/app/ui/components/ModernKioskWebView.kt`

- [ ] **Step 1**: Write failing JUnit tests in `AppLocaleManagerTest.kt` covering locale normalization, per-app vs system resolution, `Accept-Language` header formatting, and JS locale injection output.
- [ ] **Step 2**: Run `./gradlew test` in `android/` and confirm RED (missing `AppLocaleManager`).
- [ ] **Step 3**: Implement `locales_config.xml`, AppCompat dependency + `AppLocalesMetadataHolderService`, `AppCompatActivity` & themes update, `AppLocaleManager.kt`, and `ModernKioskWebView` `Accept-Language` + JS locale injection (including same-origin iframes).
- [ ] **Step 4**: Run `./gradlew test` and confirm GREEN.
- [ ] **Step 5**: Commit Android per-app locale and WebView sync.

---

### Task 4: Extract & Translate All Android Strings + Language Settings Card
**Files:**
- Create: `android/app/src/test/java/com/jacek/test/app/resources/StringResourcesParityTest.kt`
- Modify: `android/app/src/main/res/values/strings.xml`
- Modify: `android/app/src/main/res/values-pl/strings.xml`
- Modify: `android/app/src/main/java/com/jacek/test/app/ui/MainConfigScreen.kt`
- Modify: `android/app/src/main/java/com/jacek/test/app/MainActivity.kt`
- Modify: `android/app/src/main/java/com/jacek/test/app/ui/KioskActivity.kt`
- Modify: `android/app/src/main/java/com/jacek/test/app/ui/WebPreviewScreen.kt`
- Modify: `android/app/src/main/java/com/jacek/test/app/service/ScreenStateService.kt`

- [ ] **Step 1**: Write `StringResourcesParityTest.kt` verifying every translatable string in `values/strings.xml` has a non-empty entry in `values-pl/strings.xml` with identical format specifiers (`%1$s`, `%1$d`) and verifying key expected language setting strings exist. Run `./gradlew test` to confirm RED.
- [ ] **Step 2**: Extract all remaining hardcoded strings across `MainConfigScreen.kt`, `MainActivity.kt`, `KioskActivity.kt`, `WebPreviewScreen.kt`, and `ScreenStateService.kt` into `values/strings.xml` and `values-pl/strings.xml`, and add the Language card (opening OS App Language settings on API 33+ and in-app Material 3 picker on API 26–32).
- [ ] **Step 3**: Run `./gradlew test` and `./gradlew assembleDebug` — confirm GREEN.
- [ ] **Step 4**: Commit Android string extraction and Language card.

---

### Task 5: Playwright Visual & E2E Tests, Live Tablet Verification, Roadmap & Final CI
**Files:**
- Modify: `frontend/tests/visual/screenshots.spec.ts` (+ updated/new snapshots)
- Modify: `docs/roadmap_and_phases.md`

- [ ] **Step 1**: Add Polish-locale Playwright visual regression tests (Settings + People Board in `pl`) and update Settings `en` snapshot if layout changed.
- [ ] **Step 2**: Run `./scripts/run_ci_locally.py --visual --e2e` inside `.worktrees/multi-language-support` and confirm 100% pass.
- [ ] **Step 3**: Install debug APK on connected Android tablet via `./gradlew installDebug` and verify OS per-app language selection + WebView sync live via `adb`.
- [ ] **Step 4**: Document the completed work in `docs/roadmap_and_phases.md`, re-run `./scripts/run_ci_locally.py`, and commit.
- [ ] **Step 5**: Present finishing-a-development-branch options to the user.
