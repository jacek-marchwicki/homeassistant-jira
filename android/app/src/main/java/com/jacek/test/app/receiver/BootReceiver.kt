package com.jacek.test.app.receiver

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.UserManager
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.jacek.test.app.R
import com.jacek.test.app.data.KioskPreferences
import com.jacek.test.app.power.SleepScheduleManager
import com.jacek.test.app.service.ScreenStateService
import com.jacek.test.app.ui.KioskActivity

private const val TAG = "BootReceiver"
private const val BOOT_CHANNEL_ID = "kiosk_boot_launch_channel"
private const val BOOT_NOTIFICATION_ID = 1002
private const val BOOT_NOTIFICATION_REQUEST_CODE = 2001

/**
 * Side-effect abstraction for executing a [BootLaunchDecision].
 */
interface BootLaunchExecutor {
    fun startScreenStateService()
    fun launchKioskActivity(spec: KioskLaunchIntentSpec)
    fun showFallbackLaunchNotification(spec: KioskLaunchIntentSpec)
}

/**
 * BroadcastReceiver that automatically restores the Home Tasks Manager kiosk and lockscreen
 * monitoring service after device reboot or app update.
 *
 * Registered with `android:directBootAware="true"` to safely handle [Intent.ACTION_LOCKED_BOOT_COMPLETED]
 * without touching credential-encrypted storage while the user is locked.
 */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action
        if (!BootLaunchPolicy.isSupportedAction(action)) {
            Log.d(TAG, "Ignoring unsupported broadcast action: $action")
            return
        }

        val userUnlocked = isUserUnlocked(context)
        if (userUnlocked) {
            SleepScheduleManager.syncSchedule(context.applicationContext)
        }
        val snapshot = if (userUnlocked) {
            KioskPreferences(context).toBootSnapshot()
        } else {
            KioskPreferences.readDeviceProtectedBootSnapshot(context)
        }

        val input = BootLaunchInput(
            action = action,
            autoStartOnBoot = snapshot.autoStartOnBoot,
            isServiceEnabled = snapshot.isServiceEnabled,
            hasConfiguredUrl = snapshot.hasConfiguredUrl,
            canDrawOverlays = Settings.canDrawOverlays(context),
            isUserUnlocked = userUnlocked,
            sdkInt = Build.VERSION.SDK_INT
        )

        val decision = BootLaunchPolicy.decide(input)
        Log.i(TAG, "Boot event ($action) decision: ${decision.reason}")

        executeDecision(
            decision = decision,
            action = action,
            executor = AndroidBootLaunchExecutor(context.applicationContext),
            logger = { msg -> Log.i(TAG, msg) }
        )
    }

    private fun isUserUnlocked(context: Context): Boolean {
        val userManager = context.getSystemService(Context.USER_SERVICE) as? UserManager
        return userManager?.isUserUnlocked ?: true
    }

    companion object {
        fun buildKioskActivityIntent(context: Context, spec: KioskLaunchIntentSpec): Intent {
            return Intent(context, KioskActivity::class.java).apply {
                addFlags(spec.flags)
                putExtra(BootLaunchPolicy.EXTRA_LAUNCHED_FROM_BOOT, spec.launchedFromBoot)
                if (spec.bootAction != null) {
                    putExtra(BootLaunchPolicy.EXTRA_BOOT_ACTION, spec.bootAction)
                }
            }
        }

        fun executeDecision(
            decision: BootLaunchDecision,
            action: String?,
            executor: BootLaunchExecutor,
            logger: (String) -> Unit = {}
        ) {
            if (!decision.shouldTakeAction) {
                logger("No startup action taken: ${decision.reason}")
                return
            }

            val spec = BootLaunchPolicy.kioskActivityIntentSpec(action)

            if (decision.startService) {
                try {
                    executor.startScreenStateService()
                    logger("Started ScreenStateService after boot")
                } catch (e: Exception) {
                    logger("Failed to start ScreenStateService after boot: ${e.message}")
                }
            }

            if (decision.launchKioskActivity) {
                try {
                    executor.launchKioskActivity(spec)
                    logger("Launched KioskActivity after boot")
                } catch (e: Exception) {
                    logger("Failed to launch KioskActivity directly (${e.message}); falling back to notification")
                    try {
                        executor.showFallbackLaunchNotification(spec)
                    } catch (notifyErr: Exception) {
                        logger("Failed to show fallback boot notification: ${notifyErr.message}")
                    }
                }
            } else if (decision.showFallbackNotification) {
                try {
                    executor.showFallbackLaunchNotification(spec)
                    logger("Posted fallback boot launch notification")
                } catch (e: Exception) {
                    logger("Failed to show fallback boot notification: ${e.message}")
                }
            }
        }
    }
}

private class AndroidBootLaunchExecutor(
    private val context: Context
) : BootLaunchExecutor {

    override fun startScreenStateService() {
        val serviceIntent = Intent(context, ScreenStateService::class.java)
        ContextCompat.startForegroundService(context, serviceIntent)
    }

    override fun launchKioskActivity(spec: KioskLaunchIntentSpec) {
        val kioskIntent = BootReceiver.buildKioskActivityIntent(context, spec)
        context.startActivity(kioskIntent)
    }

    override fun showFallbackLaunchNotification(spec: KioskLaunchIntentSpec) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                Log.w(TAG, "Cannot post fallback boot notification: POST_NOTIFICATIONS permission not granted")
                return
            }
        }

        val notificationManager = context.getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel(
            BOOT_CHANNEL_ID,
            context.getString(R.string.boot_notification_channel_name),
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = context.getString(R.string.boot_notification_channel_desc)
        }
        notificationManager.createNotificationChannel(channel)

        val kioskIntent = BootReceiver.buildKioskActivityIntent(context, spec)
        val openPendingIntent = PendingIntent.getActivity(
            context,
            BOOT_NOTIFICATION_REQUEST_CODE,
            kioskIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, BOOT_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(context.getString(R.string.boot_notification_title))
            .setContentText(context.getString(R.string.boot_notification_text))
            .setStyle(
                NotificationCompat.BigTextStyle()
                    .bigText(context.getString(R.string.boot_notification_text))
            )
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openPendingIntent)
            .addAction(
                android.R.drawable.ic_menu_view,
                context.getString(R.string.boot_notification_action_open),
                openPendingIntent
            )
            .build()

        notificationManager.notify(BOOT_NOTIFICATION_ID, notification)
    }
}
