# Architecture Design Spec: Scheduled Sleep & Wake Time (HOME-15928)

## 1. Overview
This specification defines the **Sleep Time** feature for the Home Assistant Jira Android Kiosk Companion (`com.jacek.test.app`). It allows a wall-mounted kiosk tablet to automatically stop keeping the screen awake at a configurable sleep time (default **22:30**) so the system display timeout turns the screen off, and automatically wake the screen and resume keeping it awake at a configurable wake time (default **06:00**).

## 2. Architecture Overview

```
+-----------------------------------------------------------------------+
|                       MainActivity / MainConfigScreen                 |
|  - Sleep Schedule toggle (under Keep Screen On, default: false)       |
|  - Configurable Sleep Time (default 22:30) & Wake Time (default 06:00)|
|    via Material 3 TimePicker dialogs                                  |
|  - Alarms & Reminders permission row (API 31+, shown when enabled)    |
+-----------------------------------------------------------------------+
                                   | (persists & calls syncSchedule)
                                   v
+-----------------------------------------------------------------------+
|                     KioskPreferences & SleepSchedulePolicy            |
|  - sleep_schedule_enabled (Boolean, default false)                    |
|  - sleep_time_minutes (Int 0..1439, default 1350 = 22:30)             |
|  - wake_time_minutes (Int 0..1439, default 360 = 06:00)               |
|  - Pure time-window & next-transition calculation                     |
|  - Integrated into KeepScreenOnPolicy.shouldKeepScreenOn(...)         |
+-----------------------------------------------------------------------+
                                   |
           +-----------------------+-----------------------+
           v                                               v
+------------------------------------+   +------------------------------+
|       SleepScheduleManager         |   |       KioskActivity          |
|  - Schedules next transition via   |   |  - Evaluates policy on       |
|    AlarmManager                    |   |    resume, battery change,   |
|  - Uses setExactAndAllowWhileIdle  |   |    TIME_TICK, and            |
|    when canScheduleExactAlarms(),  |   |    ACTION_SLEEP_EVALUATE     |
|    else setAndAllowWhileIdle       |   |  - Clears/adds               |
|  - Reschedules on Boot, Package    |   |    FLAG_KEEP_SCREEN_ON       |
|    Replace, Time/Timezone changes  |   |  - Handles EXTRA_WAKE_SCREEN |
+------------------------------------+   +------------------------------+
           |                                               ^
           v (fires at sleep/wake time)                    |
+----------------------------------------------------------+------------+
|                       SleepScheduleReceiver                           |
|  - Reschedules the subsequent transition immediately                  |
|  - Broadcasts ACTION_SLEEP_SCHEDULE_EVALUATE to active KioskActivity  |
|  - On WAKE_UP (when KeepScreenOnPolicy allows):                       |
|      1. Acquires short SCREEN_BRIGHT_WAKE_LOCK | ACQUIRE_CAUSES_WAKEUP|
|      2. Launches/updates KioskActivity with EXTRA_WAKE_SCREEN=true    |
+-----------------------------------------------------------------------+
```

## 3. Detailed Component Specifications

### 3.1. Pure Domain Logic (`SleepSchedulePolicy` & `KeepScreenOnPolicy`)

#### `com.jacek.test.app.power.SleepSchedulePolicy`
- Constants:
  - `DEFAULT_SLEEP_SCHEDULE_ENABLED = false`
  - `DEFAULT_SLEEP_TIME_MINUTES = 22 * 60 + 30` (`1350`)
  - `DEFAULT_WAKE_TIME_MINUTES = 6 * 60` (`360`)
  - `MINUTES_PER_DAY = 1440`
- Types:
  - `enum class TransitionType { ENTER_SLEEP, WAKE_UP }`
  - `data class NextTransition(val triggerAtMillis: Long, val type: TransitionType)`
- Functions:
  - `clampMinutesOfDay(minutes: Int): Int` — coerces to `0..(MINUTES_PER_DAY - 1)`.
  - `hourOf(minutesOfDay: Int): Int` and `minuteOf(minutesOfDay: Int): Int` — extracts hour (`0..23`) and minute (`0..59`) from clamped minutes.
  - `toMinutesOfDay(hour: Int, minute: Int): Int` — converts valid hour/minute into `0..1439`.
  - `isInSleepWindow(nowMinutes: Int, sleepTimeMinutes: Int, wakeTimeMinutes: Int): Boolean`:
    - If `sleepTimeMinutes == wakeTimeMinutes`, returns `false` (empty window).
    - Overnight (`sleepTimeMinutes > wakeTimeMinutes`, e.g., `22:30` to `06:00`): returns `nowMinutes >= sleepTimeMinutes || nowMinutes < wakeTimeMinutes`.
    - Same-day (`sleepTimeMinutes < wakeTimeMinutes`, e.g., `13:00` to `15:00`): returns `nowMinutes >= sleepTimeMinutes && nowMinutes < wakeTimeMinutes`.
  - `isInSleepWindow(nowMillis: Long, zoneId: ZoneId, sleepTimeMinutes: Int, wakeTimeMinutes: Int): Boolean`:
    - Converts `Instant.ofEpochMilli(nowMillis).atZone(zoneId)` to `hour * 60 + minute` and delegates.
  - `computeNextTransition(nowMillis: Long, zoneId: ZoneId, sleepTimeMinutes: Int, wakeTimeMinutes: Int): NextTransition?`:
    - Returns `null` if `sleepTimeMinutes == wakeTimeMinutes`.
    - Uses `ZonedDateTime` (`LocalTime.of(hour, minute)`) to find the earliest strictly future (`> nowMillis`) occurrence among `sleepTimeMinutes` (`ENTER_SLEEP`) and `wakeTimeMinutes` (`WAKE_UP`), handling midnight boundaries and DST transitions cleanly.

#### `com.jacek.test.app.power.KeepScreenOnPolicy`
- Extend `shouldKeepScreenOn` (both `isChargerConnected` and `pluggedFlags` overloads) with default-valued parameters so existing callers remain source-compatible:
  ```kotlin
  fun shouldKeepScreenOn(
      keepScreenOn: Boolean,
      keepScreenOnWhenUnplugged: Boolean,
      isChargerConnected: Boolean,
      sleepScheduleEnabled: Boolean = false,
      isInSleepWindow: Boolean = false
  ): Boolean
  ```
- Evaluation rules:
  1. If `!keepScreenOn`: return `false`.
  2. If `sleepScheduleEnabled && isInSleepWindow`: return `false`.
  3. Otherwise: return `keepScreenOnWhenUnplugged || isChargerConnected`.
- Behavior during sleep window: If the user manually taps the screen during `[sleepTime, wakeTime)`, `shouldKeepScreenOn` still evaluates to `false`, so `FLAG_KEEP_SCREEN_ON` stays cleared and the screen returns to sleep after Android's display timeout.

### 3.2. Preferences (`KioskPreferences`)
Add keys and properties:
- `KEY_SLEEP_SCHEDULE_ENABLED = "sleep_schedule_enabled"` (`Boolean`, default `SleepSchedulePolicy.DEFAULT_SLEEP_SCHEDULE_ENABLED`)
- `KEY_SLEEP_TIME_MINUTES = "sleep_time_minutes"` (`Int`, default `SleepSchedulePolicy.DEFAULT_SLEEP_TIME_MINUTES`, clamped to `0..1439`)
- `KEY_WAKE_TIME_MINUTES = "wake_time_minutes"` (`Int`, default `SleepSchedulePolicy.DEFAULT_WAKE_TIME_MINUTES`, clamped to `0..1439`)
- Methods:
  - `isInSleepWindow(nowMillis: Long = System.currentTimeMillis(), zoneId: ZoneId = ZoneId.systemDefault()): Boolean`
  - `shouldKeepScreenOn(isChargerConnected: Boolean, nowMillis: Long = System.currentTimeMillis(), zoneId: ZoneId = ZoneId.systemDefault()): Boolean` (and `pluggedFlags` overload) evaluating `KeepScreenOnPolicy` with `sleepScheduleEnabled` and `isInSleepWindow(...)`.

### 3.3. Manifest, Permissions & Receivers
- Add `<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />` (Play Store–compliant exact alarm permission on API 31+; `WAKE_LOCK` is already declared).
- Register `<receiver android:name=".receiver.SleepScheduleReceiver" android:exported="false" />`.
- Register `<receiver android:name=".receiver.SleepScheduleRescheduleReceiver" android:exported="true">` with intent-filter actions:
  - `android.intent.action.TIME_SET`
  - `android.intent.action.TIMEZONE_CHANGED`
  - `android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED`
- In `BootReceiver`: also call `SleepScheduleManager.syncSchedule(context.applicationContext)` when `BOOT_COMPLETED` / `MY_PACKAGE_REPLACED` / `QUICKBOOT_POWERON` runs (when user is unlocked).

### 3.4. Scheduling & Execution (`SleepScheduleManager` & `SleepScheduleReceiver`)
- **`SleepScheduleManager`**:
  - `syncSchedule(context: Context, nowMillis: Long = System.currentTimeMillis(), zoneId: ZoneId = ZoneId.systemDefault())`:
    - Cancels any existing alarm `PendingIntent` (`REQUEST_CODE_SLEEP_TRANSITION`).
    - Reads `KioskPreferences`. Only schedules if `preferences.keepScreenOn && preferences.sleepScheduleEnabled`.
    - Computes `SleepSchedulePolicy.computeNextTransition(...)`. Returns early if `null`.
    - Builds `PendingIntent.getBroadcast(...)` targeting `SleepScheduleReceiver` with `EXTRA_TRANSITION_TYPE`.
    - Uses `alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.triggerAtMillis, pi)` when `canScheduleExactAlarms(context)` is true; falls back to `alarmManager.setAndAllowWhileIdle(...)` otherwise.
  - `canScheduleExactAlarms(context: Context): Boolean`:
    - Returns `true` below API 31 (`Build.VERSION_CODES.S`); on API 31+ delegates to `AlarmManager.canScheduleExactAlarms()`.
  - `broadcastEvaluate(context: Context)`:
    - Sends a package-scoped `ACTION_SLEEP_SCHEDULE_EVALUATE` broadcast to update an active `KioskActivity`.
- **`SleepScheduleReceiver`**:
  - Extracts `TransitionType` from intent extras.
  - Calls `SleepScheduleManager.syncSchedule(appContext)` immediately so the subsequent transition is armed.
  - Calls `SleepScheduleManager.broadcastEvaluate(appContext)` so any running `KioskActivity` updates `FLAG_KEEP_SCREEN_ON` right away.
  - On `TransitionType.WAKE_UP`:
    - Checks `preferences.shouldKeepScreenOn(pluggedFlags = readPluggedFlags(appContext))` (note: at wake time, `nowMillis` is at/past `wakeTimeMinutes`, so `isInSleepWindow` is `false`).
    - If `true`:
      1. Acquires a short (`10_000L` ms) `PowerManager` wake lock (`PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP`) to turn the display hardware on reliably even if `KioskActivity` is already at the top of the stack.
      2. If `Settings.canDrawOverlays(appContext)` (or SDK < 29), starts `KioskActivity` with `FLAG_ACTIVITY_NEW_TASK or FLAG_ACTIVITY_SINGLE_TOP or FLAG_ACTIVITY_CLEAR_TOP` and `EXTRA_WAKE_SCREEN = true`.

### 3.5. `KioskActivity` Wake & Policy Sync
- Keep `setTurnScreenOn(false)` by default so `ScreenStateService`'s `ACTION_SCREEN_OFF -> startActivity(KioskActivity)` never wakes the screen back up when the user powers off the screen.
- When launched or brought forward via `onCreate` / `onNewIntent` with `EXTRA_WAKE_SCREEN == true`:
  - Call `setTurnScreenOn(true)` if `shouldKeepScreenOn` evaluates to `true`, apply `FLAG_KEEP_SCREEN_ON`, clear the extra from `intent`, and immediately restore `setTurnScreenOn(false)` after handling so subsequent screen-off events keep the screen off.
- In `onStart` / `onStop`, register/unregister a `RECEIVER_NOT_EXPORTED` receiver for `SleepScheduleManager.ACTION_SLEEP_SCHEDULE_EVALUATE` and `Intent.ACTION_TIME_TICK` (which Android only dispatches while the screen is on, ensuring `FLAG_KEEP_SCREEN_ON` is cleared within <= 1 minute of sleep time even if exact alarm permission is not granted).

### 3.6. Configuration UI (`MainConfigScreen` & `MainActivity`)
- **`MainActivity` integration**:
  - Calls `SleepScheduleManager.syncSchedule(this)` and `SleepScheduleManager.broadcastEvaluate(this)` whenever `keepScreenOn`, `sleepScheduleEnabled`, `sleepTimeMinutes`, or `wakeTimeMinutes` changes, as well as on `onResume()` when `sleepScheduleEnabled` is active.
- **System Permissions Card**:
  - On API 31+, when `keepScreenOn && sleepScheduleEnabled`, display an **Alarms & Reminders** permission status row showing Granted or Missing, with a **Grant** button opening `Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM` for `package:$packageName`.
- **Kiosk Layout & Behavior Card**:
  - Indented under **Keep Screen On** (and disabled/dimmed when `!keepScreenOn`):
    - **Sleep Schedule** switch (`sleepScheduleEnabled`).
    - When `sleepScheduleEnabled` is `true`:
      - Clickable **Sleep Time** row (min height `48.dp`) displaying the formatted time (`22:30` default, respecting `DateFormat.is24HourFormat(context)`) and opening a Material 3 `TimePicker` `AlertDialog`.
      - Clickable **Wake Time** row (min height `48.dp`) displaying the formatted time (`06:00` default) and opening a Material 3 `TimePicker` `AlertDialog`.
      - Helper notice if `sleepTimeMinutes == wakeTimeMinutes` indicating the schedule has no active sleep window while both times match.
- **Localization**:
  - Add all new string resources to both `values/strings.xml` and `values-pl/strings.xml` with matching placeholders (`StringResourcesParityTest`).

## 4. Testing & Verification Plan
1. **Unit Tests (JVM)**:
   - `SleepSchedulePolicyTest`: overnight/daytime/equal windows, midnight crossover, DST boundaries, `nextTransition` ordering, clamping & formatting helpers.
   - `KeepScreenOnPolicyTest`: sleep window suppression, wake restoration, interactions with `keepScreenOn` and `keepScreenOnWhenUnplugged`.
   - `KioskPreferencesTest`: defaults, persistence, clamping (`0..1439`), `shouldKeepScreenOn` integration.
   - `StringResourcesParityTest`: EN/PL parity check.
2. **Device Testing on Tablet (`HA2BXNQC`, Android 16 / SDK 36)**:
   - Backup `kiosk_preferences.xml` prior to any overrides.
   - Build & install `debug` APK onto `HA2BXNQC`.
   - Test toggling Sleep Schedule, picking custom sleep/wake times in Compose UI, and granting Alarms & Reminders permission.
   - Test a live 1–2 minute sleep window: verify `FLAG_KEEP_SCREEN_ON` clears at sleep time, tablet screen turns off after display timeout, and at wake time tablet screen wakes up automatically displaying `KioskActivity` with `FLAG_KEEP_SCREEN_ON` re-enabled.
   - Restore original tablet preferences after testing.
