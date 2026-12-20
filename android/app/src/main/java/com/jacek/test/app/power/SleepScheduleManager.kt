package com.jacek.test.app.power

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import com.jacek.test.app.data.KioskPreferences
import com.jacek.test.app.receiver.SleepScheduleReceiver
import java.time.ZoneId

private const val TAG = "SleepScheduleManager"

/**
 * Coordinates AlarmManager scheduling for sleep/wake transitions and notifies live kiosk
 * components whenever the schedule or clock state changes.
 */
object SleepScheduleManager {

    const val ACTION_SLEEP_SCHEDULE_TRANSITION =
        "com.jacek.test.app.action.SLEEP_SCHEDULE_TRANSITION"
    const val ACTION_SLEEP_SCHEDULE_EVALUATE =
        "com.jacek.test.app.action.SLEEP_SCHEDULE_EVALUATE"
    const val EXTRA_TRANSITION_TYPE =
        "com.jacek.test.app.extra.TRANSITION_TYPE"
    const val EXTRA_WAKE_SCREEN =
        "com.jacek.test.app.extra.WAKE_SCREEN"

    private const val REQUEST_CODE_SLEEP_TRANSITION = 3001

    fun canScheduleExactAlarms(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true
        }
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
        return alarmManager?.canScheduleExactAlarms() == true
    }

    fun syncSchedule(
        context: Context,
        nowMillis: Long = System.currentTimeMillis(),
        zoneId: ZoneId = ZoneId.systemDefault()
    ) {
        val appContext = context.applicationContext
        val alarmManager = appContext.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return

        cancelExistingAlarm(appContext, alarmManager)

        val preferences = KioskPreferences(appContext)
        if (!preferences.keepScreenOn || !preferences.sleepScheduleEnabled) {
            Log.d(TAG, "Sleep schedule inactive (keepScreenOn=${preferences.keepScreenOn}, enabled=${preferences.sleepScheduleEnabled})")
            return
        }

        val next = SleepSchedulePolicy.computeNextTransition(
            nowMillis = nowMillis,
            zoneId = zoneId,
            sleepTimeMinutes = preferences.sleepTimeMinutes,
            wakeTimeMinutes = preferences.wakeTimeMinutes
        ) ?: run {
            Log.d(TAG, "Sleep and wake times are equal; skipping alarm scheduling")
            return
        }

        val intent = Intent(appContext, SleepScheduleReceiver::class.java).apply {
            action = ACTION_SLEEP_SCHEDULE_TRANSITION
            putExtra(EXTRA_TRANSITION_TYPE, next.type.name)
        }
        val pendingIntent = PendingIntent.getBroadcast(
            appContext,
            REQUEST_CODE_SLEEP_TRANSITION,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        if (canScheduleExactAlarms(appContext)) {
            try {
                alarmManager.setExactAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    next.triggerAtMillis,
                    pendingIntent
                )
                Log.i(TAG, "Scheduled exact ${next.type} alarm at ${next.triggerAtMillis}")
                return
            } catch (e: SecurityException) {
                Log.w(TAG, "Exact alarm rejected by OS (${e.message}); falling back to inexact")
            }
        }

        alarmManager.setAndAllowWhileIdle(
            AlarmManager.RTC_WAKEUP,
            next.triggerAtMillis,
            pendingIntent
        )
        Log.i(TAG, "Scheduled inexact ${next.type} alarm at ${next.triggerAtMillis}")
    }

    fun broadcastEvaluate(context: Context) {
        val appContext = context.applicationContext
        val intent = Intent(ACTION_SLEEP_SCHEDULE_EVALUATE).apply {
            setPackage(appContext.packageName)
        }
        appContext.sendBroadcast(intent)
    }

    private fun cancelExistingAlarm(context: Context, alarmManager: AlarmManager) {
        val intent = Intent(context, SleepScheduleReceiver::class.java).apply {
            action = ACTION_SLEEP_SCHEDULE_TRANSITION
        }
        val existing = PendingIntent.getBroadcast(
            context,
            REQUEST_CODE_SLEEP_TRANSITION,
            intent,
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
        )
        if (existing != null) {
            alarmManager.cancel(existing)
            existing.cancel()
        }
    }
}
