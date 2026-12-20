# Sleep Schedule (HOME-15928) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a configurable sleep/wake schedule (`sleepScheduleEnabled` default `false`, sleep `22:30`, wake `06:00`) that clears `FLAG_KEEP_SCREEN_ON` during sleep hours and wakes the screen back up at wake time.

**Architecture:** Pure time-window and next-transition calculations live in `SleepSchedulePolicy` and integrate into `KeepScreenOnPolicy` and `KioskPreferences`. `SleepScheduleManager` arms `AlarmManager` (`setExactAndAllowWhileIdle` with `setAndAllowWhileIdle` fallback) for `SleepScheduleReceiver`, which reschedules the next transition, broadcasts live updates to `KioskActivity`, and wakes the display via a short `ACQUIRE_CAUSES_WAKEUP` wake lock + `KioskActivity` (`EXTRA_WAKE_SCREEN`).

**Tech Stack:** Kotlin, Jetpack Compose Material 3 (`TimePicker`), AndroidX AppCompat, `AlarmManager`, `PowerManager`, JUnit4.

**Spec:** [2026-12-20-sleep-schedule-design.md](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/.worktrees/sleep-schedule/android/docs/superpowers/specs/2026-12-20-sleep-schedule-design.md)

## Global Constraints

- `minSdk = 26`, `targetSdk = 36`, `compileSdk = 36`.
- Google Play compliant: use `SCHEDULE_EXACT_ALARM` (never `USE_EXACT_ALARM`) with `setAndAllowWhileIdle` fallback when ungranted.
- Keep `KioskActivity` `setTurnScreenOn(false)` by default so `ScreenStateService` `ACTION_SCREEN_OFF` launches never re-wake a manually powered-off screen; only apply `setTurnScreenOn(true)` transiently when `EXTRA_WAKE_SCREEN` is true.
- Strict EN (`values/strings.xml`) and PL (`values-pl/strings.xml`) resource parity (`StringResourcesParityTest`).
- All work inside `.worktrees/sleep-schedule`; run `./gradlew test` and `./scripts/run_ci_locally.py`.

## Review Focus

- Overnight window (`22:30` -> `06:00`) spanning midnight (`23:59` -> `00:00`) and equal sleep/wake times (`22:30` -> `22:30`) returning `false` / `null`.
- DST spring-forward / fall-back transitions when computing `nextTransition` with `ZonedDateTime`.
- Out-of-range stored `Int` minutes (`-1`, `1440`) clamped safely to `0..1439` in `KioskPreferences` and `SleepSchedulePolicy`.
- Manual screen wake during sleep window (`[22:30, 06:00)`) leaves `FLAG_KEEP_SCREEN_ON` cleared so Android display timeout turns the screen back off.
- `EXTRA_WAKE_SCREEN` consumed once in `KioskActivity` (`setTurnScreenOn(false)` restored immediately) so subsequent `ACTION_SCREEN_OFF` does not wake the screen.

---

### Task 1: `SleepSchedulePolicy` & `KeepScreenOnPolicy` Integration

**Files:**
- Create: `android/app/src/main/java/com/jacek/test/app/power/SleepSchedulePolicy.kt`
- Modify: `android/app/src/main/java/com/jacek/test/app/power/KeepScreenOnPolicy.kt`
- Create: `android/app/src/test/java/com/jacek/test/app/power/SleepSchedulePolicyTest.kt`
- Modify: `android/app/src/test/java/com/jacek/test/app/power/KeepScreenOnPolicyTest.kt`

**Interfaces:**
- Produces `SleepSchedulePolicy`:
  - `DEFAULT_SLEEP_SCHEDULE_ENABLED = false`, `DEFAULT_SLEEP_TIME_MINUTES = 1350`, `DEFAULT_WAKE_TIME_MINUTES = 360`, `MINUTES_PER_DAY = 1440`
  - `enum class TransitionType { ENTER_SLEEP, WAKE_UP }`
  - `data class NextTransition(val triggerAtMillis: Long, val type: TransitionType)`
  - `fun clampMinutesOfDay(minutes: Int): Int`
  - `fun hourOf(minutesOfDay: Int): Int`
  - `fun minuteOf(minutesOfDay: Int): Int`
  - `fun toMinutesOfDay(hour: Int, minute: Int): Int`
  - `fun isInSleepWindow(nowMinutes: Int, sleepTimeMinutes: Int, wakeTimeMinutes: Int): Boolean`
  - `fun isInSleepWindow(nowMillis: Long, zoneId: ZoneId, sleepTimeMinutes: Int, wakeTimeMinutes: Int): Boolean`
  - `fun computeNextTransition(nowMillis: Long, zoneId: ZoneId, sleepTimeMinutes: Int, wakeTimeMinutes: Int): NextTransition?`
- Updates `KeepScreenOnPolicy.shouldKeepScreenOn(...)` with `sleepScheduleEnabled: Boolean = false, isInSleepWindow: Boolean = false`.

- [ ] **Step 1: Write failing tests in `SleepSchedulePolicyTest.kt` and `KeepScreenOnPolicyTest.kt`**
- [ ] **Step 2: Run `./gradlew test` to verify RED**
- [ ] **Step 3: Implement `SleepSchedulePolicy.kt` and update `KeepScreenOnPolicy.kt`**
- [ ] **Step 4: Run `./gradlew test` to verify GREEN**
- [ ] **Step 5: Commit**

---

### Task 2: `KioskPreferences` Sleep Schedule Properties

**Files:**
- Modify: `android/app/src/main/java/com/jacek/test/app/data/KioskPreferences.kt`
- Modify: `android/app/src/test/java/com/jacek/test/app/data/KioskPreferencesTest.kt`

**Interfaces:**
- Consumes `SleepSchedulePolicy`, `KeepScreenOnPolicy`
- Produces on `KioskPreferences`:
  - `var sleepScheduleEnabled: Boolean`
  - `var sleepTimeMinutes: Int`
  - `var wakeTimeMinutes: Int`
  - `fun isInSleepWindow(nowMillis: Long = System.currentTimeMillis(), zoneId: ZoneId = ZoneId.systemDefault()): Boolean`
  - `fun shouldKeepScreenOn(isChargerConnected: Boolean, nowMillis: Long, zoneId: ZoneId): Boolean` (and `pluggedFlags` overload), plus existing 1-arg methods delegating with `System.currentTimeMillis()` and `ZoneId.systemDefault()`.

- [ ] **Step 1: Write failing tests in `KioskPreferencesTest.kt`**
- [ ] **Step 2: Run `./gradlew test` to verify RED**
- [ ] **Step 3: Implement properties and helper methods in `KioskPreferences.kt`**
- [ ] **Step 4: Run `./gradlew test` to verify GREEN**
- [ ] **Step 5: Commit**

---

### Task 3: `SleepScheduleManager`, Receivers, Manifest & `KioskActivity` Wake Integration

**Files:**
- Create: `android/app/src/main/java/com/jacek/test/app/power/SleepScheduleManager.kt`
- Create: `android/app/src/main/java/com/jacek/test/app/receiver/SleepScheduleReceiver.kt`
- Create: `android/app/src/main/java/com/jacek/test/app/receiver/SleepScheduleRescheduleReceiver.kt`
- Modify: `android/app/src/main/java/com/jacek/test/app/receiver/BootReceiver.kt`
- Modify: `android/app/src/main/java/com/jacek/test/app/ui/KioskActivity.kt`
- Modify: `android/app/src/main/AndroidManifest.xml`

**Interfaces:**
- `SleepScheduleManager`:
  - `const val ACTION_SLEEP_SCHEDULE_TRANSITION`
  - `const val ACTION_SLEEP_SCHEDULE_EVALUATE`
  - `const val EXTRA_TRANSITION_TYPE`
  - `const val EXTRA_WAKE_SCREEN`
  - `fun canScheduleExactAlarms(context: Context): Boolean`
  - `fun syncSchedule(context: Context, nowMillis: Long = System.currentTimeMillis(), zoneId: ZoneId = ZoneId.systemDefault())`
  - `fun broadcastEvaluate(context: Context)`

- [ ] **Step 1: Implement `SleepScheduleManager.kt`, `SleepScheduleReceiver.kt`, `SleepScheduleRescheduleReceiver.kt`**
- [ ] **Step 2: Update `AndroidManifest.xml`, `BootReceiver.kt`, and `KioskActivity.kt`**
- [ ] **Step 3: Run `./gradlew test` to verify compilation and tests pass**
- [ ] **Step 4: Commit**

---

### Task 4: Configuration UI, Permissions Row & Localization (`MainActivity`, `MainConfigScreen`, Strings)

**Files:**
- Modify: `android/app/src/main/java/com/jacek/test/app/MainActivity.kt`
- Modify: `android/app/src/main/java/com/jacek/test/app/ui/MainConfigScreen.kt`
- Modify: `android/app/src/main/res/values/strings.xml`
- Modify: `android/app/src/main/res/values-pl/strings.xml`

- [ ] **Step 1: Add EN & PL strings and run `StringResourcesParityTest`**
- [ ] **Step 2: Wire state, `ACTION_REQUEST_SCHEDULE_EXACT_ALARM`, and `SleepScheduleManager.syncSchedule` / `broadcastEvaluate` in `MainActivity.kt`**
- [ ] **Step 3: Add Alarms & Reminders permission row + Sleep Schedule toggle & Material 3 `TimePicker` dialogs in `MainConfigScreen.kt`**
- [ ] **Step 4: Run `./gradlew test` to verify all unit tests and parity tests pass**
- [ ] **Step 5: Commit**

---

### Task 5: Connected Tablet Verification, Documentation & Local CI

**Files:**
- Modify: `docs/roadmap_and_phases.md`

- [ ] **Step 1: Build debug APK (`./gradlew assembleDebug`) and install onto connected tablet `HA2BXNQC`**
- [ ] **Step 2: Verify backup exists, test Sleep Schedule UI & short-window sleep/wake cycle on `HA2BXNQC`, then restore backed-up `kiosk_preferences.xml`**
- [ ] **Step 3: Update `docs/roadmap_and_phases.md` and commit**
- [ ] **Step 4: Run `./scripts/run_ci_locally.py` from `.worktrees/sleep-schedule` and confirm 100% green**
