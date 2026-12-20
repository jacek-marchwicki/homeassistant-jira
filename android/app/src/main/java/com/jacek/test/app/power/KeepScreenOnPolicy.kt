package com.jacek.test.app.power

import android.os.BatteryManager

/**
 * Pure policy for evaluating whether the kiosk window should keep the screen awake
 * based on user preferences and the current external power connection state.
 */
object KeepScreenOnPolicy {

    const val PLUGGED_NONE: Int = 0
    const val PLUGGED_AC: Int = BatteryManager.BATTERY_PLUGGED_AC
    const val PLUGGED_USB: Int = BatteryManager.BATTERY_PLUGGED_USB
    const val PLUGGED_WIRELESS: Int = BatteryManager.BATTERY_PLUGGED_WIRELESS
    const val PLUGGED_DOCK: Int = BatteryManager.BATTERY_PLUGGED_DOCK

    /**
     * Returns true when [pluggedFlags] (from [BatteryManager.EXTRA_PLUGGED]) indicates
     * any active external power source (AC, USB, Wireless, Dock, or combination).
     */
    fun isChargerConnected(pluggedFlags: Int): Boolean = pluggedFlags > 0

    /**
     * Evaluates whether the kiosk screen should remain awake (FLAG_KEEP_SCREEN_ON).
     *
     * - If master [keepScreenOn] is disabled: always returns false.
     * - If [sleepScheduleEnabled] and [isInSleepWindow] are both true: returns false so the screen can sleep.
     * - If [keepScreenOn] is enabled and [keepScreenOnWhenUnplugged] is enabled: returns true.
     * - If [keepScreenOn] is enabled and [keepScreenOnWhenUnplugged] is disabled: returns true only
     *   while [isChargerConnected] is true.
     */
    fun shouldKeepScreenOn(
        keepScreenOn: Boolean,
        keepScreenOnWhenUnplugged: Boolean,
        isChargerConnected: Boolean,
        sleepScheduleEnabled: Boolean = false,
        isInSleepWindow: Boolean = false
    ): Boolean {
        if (!keepScreenOn) return false
        if (sleepScheduleEnabled && isInSleepWindow) return false
        return keepScreenOnWhenUnplugged || isChargerConnected
    }

    /**
     * Overload evaluating [shouldKeepScreenOn] directly from [BatteryManager.EXTRA_PLUGGED] flags.
     */
    fun shouldKeepScreenOn(
        keepScreenOn: Boolean,
        keepScreenOnWhenUnplugged: Boolean,
        pluggedFlags: Int,
        sleepScheduleEnabled: Boolean = false,
        isInSleepWindow: Boolean = false
    ): Boolean = shouldKeepScreenOn(
        keepScreenOn = keepScreenOn,
        keepScreenOnWhenUnplugged = keepScreenOnWhenUnplugged,
        isChargerConnected = isChargerConnected(pluggedFlags),
        sleepScheduleEnabled = sleepScheduleEnabled,
        isInSleepWindow = isInSleepWindow
    )
}
