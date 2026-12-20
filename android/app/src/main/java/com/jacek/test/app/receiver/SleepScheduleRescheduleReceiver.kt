package com.jacek.test.app.receiver

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.jacek.test.app.power.SleepScheduleManager

private const val TAG = "SleepRescheduleReceiver"

/**
 * Re-synchronizes sleep/wake alarms when the system wall clock, timezone, or exact-alarm
 * permission state changes.
 */
class SleepScheduleRescheduleReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action !in SUPPORTED_ACTIONS) {
            return
        }

        Log.i(TAG, "Rescheduling sleep alarms after system event: $action")
        val appContext = context.applicationContext
        SleepScheduleManager.syncSchedule(appContext)
        SleepScheduleManager.broadcastEvaluate(appContext)
    }

    companion object {
        private val SUPPORTED_ACTIONS = setOf(
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED,
            AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED
        )
    }
}
