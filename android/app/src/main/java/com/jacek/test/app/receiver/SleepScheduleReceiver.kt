package com.jacek.test.app.receiver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import com.jacek.test.app.data.KioskPreferences
import com.jacek.test.app.power.KeepScreenOnPolicy
import com.jacek.test.app.power.SleepScheduleManager
import com.jacek.test.app.power.SleepSchedulePolicy
import com.jacek.test.app.ui.KioskActivity

private const val TAG = "SleepScheduleReceiver"
private const val WAKE_LOCK_TIMEOUT_MS = 10_000L

/**
 * Handles scheduled sleep and wake transitions fired by [android.app.AlarmManager].
 */
class SleepScheduleReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != SleepScheduleManager.ACTION_SLEEP_SCHEDULE_TRANSITION) {
            return
        }

        val appContext = context.applicationContext
        val transitionName = intent.getStringExtra(SleepScheduleManager.EXTRA_TRANSITION_TYPE)
        val transitionType = transitionName?.let {
            runCatching { SleepSchedulePolicy.TransitionType.valueOf(it) }.getOrNull()
        }
        Log.i(TAG, "Received sleep schedule transition: $transitionType")

        // Arm the subsequent sleep/wake transition immediately.
        SleepScheduleManager.syncSchedule(appContext)
        SleepScheduleManager.broadcastEvaluate(appContext)

        if (transitionType == SleepSchedulePolicy.TransitionType.WAKE_UP) {
            handleWakeUp(appContext)
        }
    }

    private fun handleWakeUp(context: Context) {
        val preferences = KioskPreferences(context)
        if (!preferences.keepScreenOn || !preferences.sleepScheduleEnabled) {
            return
        }

        val pluggedFlags = readPluggedFlags(context)
        val shouldKeepAwake = KeepScreenOnPolicy.shouldKeepScreenOn(
            keepScreenOn = preferences.keepScreenOn,
            keepScreenOnWhenUnplugged = preferences.keepScreenOnWhenUnplugged,
            pluggedFlags = pluggedFlags,
            sleepScheduleEnabled = preferences.sleepScheduleEnabled,
            isInSleepWindow = false
        )
        if (!shouldKeepAwake) {
            Log.i(TAG, "Wake-up skipped: device unplugged and keepScreenOnWhenUnplugged=false")
            return
        }

        acquireWakeDisplayLock(context)

        val canLaunchFromBackground =
            Settings.canDrawOverlays(context) || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
        if (canLaunchFromBackground) {
            val kioskIntent = Intent(context, KioskActivity::class.java).apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP
                )
                putExtra(SleepScheduleManager.EXTRA_WAKE_SCREEN, true)
            }
            try {
                context.startActivity(kioskIntent)
                Log.i(TAG, "Launched KioskActivity for scheduled wake-up")
            } catch (e: Exception) {
                Log.w(TAG, "Failed to launch KioskActivity on wake-up: ${e.message}")
            }
        } else {
            Log.w(TAG, "Cannot launch KioskActivity on wake-up: SYSTEM_ALERT_WINDOW missing")
        }
    }

    @Suppress("DEPRECATION")
    private fun acquireWakeDisplayLock(context: Context) {
        val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
        try {
            val wakeLock = powerManager.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                "com.jacek.test.app:SleepScheduleWakeLock"
            )
            wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS)
            Log.i(TAG, "Acquired short ACQUIRE_CAUSES_WAKEUP wake lock for scheduled wake-up")
        } catch (e: Exception) {
            Log.w(TAG, "Failed to acquire wake lock: ${e.message}")
        }
    }

    private fun readPluggedFlags(context: Context): Int {
        val batteryStatus = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        return batteryStatus?.getIntExtra(
            BatteryManager.EXTRA_PLUGGED,
            KeepScreenOnPolicy.PLUGGED_NONE
        ) ?: KeepScreenOnPolicy.PLUGGED_NONE
    }
}
