package com.jacek.test.app.receiver

import android.content.Intent

/**
 * Inputs evaluated to decide what action to take when a boot or package-replace broadcast arrives.
 */
data class BootLaunchInput(
    val action: String?,
    val autoStartOnBoot: Boolean,
    val isServiceEnabled: Boolean,
    val hasConfiguredUrl: Boolean,
    val canDrawOverlays: Boolean,
    val isUserUnlocked: Boolean,
    val sdkInt: Int
)

/**
 * Outcome computed by [BootLaunchPolicy.decide] specifying which startup actions to execute.
 */
data class BootLaunchDecision(
    val startService: Boolean = false,
    val launchKioskActivity: Boolean = false,
    val showFallbackNotification: Boolean = false,
    val deferredUntilUnlock: Boolean = false,
    val reason: String
) {
    val shouldTakeAction: Boolean
        get() = startService || launchKioskActivity || showFallbackNotification
}

/**
 * Pure specification for constructing a [com.jacek.test.app.ui.KioskActivity] launch [Intent].
 */
data class KioskLaunchIntentSpec(
    val flags: Int,
    val launchedFromBoot: Boolean,
    val bootAction: String?
)

/**
 * Pure decision and intent-specification policy for auto-starting the kiosk companion after reboot.
 *
 * Designed without Android framework runtime calls so all branches can be verified in fast JVM
 * unit tests across API levels 26 through 36+.
 */
object BootLaunchPolicy {

    const val ACTION_BOOT_COMPLETED = Intent.ACTION_BOOT_COMPLETED
    const val ACTION_LOCKED_BOOT_COMPLETED = Intent.ACTION_LOCKED_BOOT_COMPLETED
    const val ACTION_QUICKBOOT_POWERON = "android.intent.action.QUICKBOOT_POWERON"
    const val ACTION_HTC_QUICKBOOT_POWERON = "com.htc.intent.action.QUICKBOOT_POWERON"
    const val ACTION_MY_PACKAGE_REPLACED = Intent.ACTION_MY_PACKAGE_REPLACED

    const val EXTRA_LAUNCHED_FROM_BOOT = "com.jacek.test.app.extra.LAUNCHED_FROM_BOOT"
    const val EXTRA_BOOT_ACTION = "com.jacek.test.app.extra.BOOT_ACTION"

    /** Android 10 (API 29) introduced Background Activity Launch (BAL) restrictions. */
    const val ANDROID_10_API = 29

    const val KIOSK_LAUNCH_FLAGS =
        Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_SINGLE_TOP or
            Intent.FLAG_ACTIVITY_CLEAR_TOP

    private val SUPPORTED_ACTIONS = setOf(
        ACTION_BOOT_COMPLETED,
        ACTION_LOCKED_BOOT_COMPLETED,
        ACTION_QUICKBOOT_POWERON,
        ACTION_HTC_QUICKBOOT_POWERON,
        ACTION_MY_PACKAGE_REPLACED
    )

    fun isSupportedAction(action: String?): Boolean {
        return !action.isNullOrBlank() && action in SUPPORTED_ACTIONS
    }

    fun decide(input: BootLaunchInput): BootLaunchDecision {
        if (!isSupportedAction(input.action)) {
            return BootLaunchDecision(
                reason = "Ignored unsupported action: ${input.action}"
            )
        }

        if (!input.autoStartOnBoot) {
            return BootLaunchDecision(
                reason = "Auto-start after reboot is disabled"
            )
        }

        // ACTION_LOCKED_BOOT_COMPLETED fires during Direct Boot (when CE storage and WebView
        // profiles are unavailable) and also immediately precedes ACTION_BOOT_COMPLETED on
        // devices without a lockscreen. Defer startup to ACTION_BOOT_COMPLETED so WebView is
        // guaranteed ready and launch never runs twice back-to-back.
        if (input.action == ACTION_LOCKED_BOOT_COMPLETED) {
            return BootLaunchDecision(
                deferredUntilUnlock = true,
                reason = if (input.isUserUnlocked) {
                    "Deferring LOCKED_BOOT_COMPLETED to subsequent BOOT_COMPLETED to avoid duplicate launch"
                } else {
                    "Device is in Direct Boot (user locked); deferring launch until BOOT_COMPLETED"
                }
            )
        }

        if (!input.hasConfiguredUrl && !input.isServiceEnabled) {
            return BootLaunchDecision(
                reason = "App has neither a configured kiosk URL nor an enabled kiosk service"
            )
        }

        val canLaunchFromBackground = input.canDrawOverlays || input.sdkInt < ANDROID_10_API

        if (!canLaunchFromBackground) {
            return BootLaunchDecision(
                showFallbackNotification = true,
                reason = "Overlay permission missing on API ${input.sdkInt}; using launch notification fallback"
            )
        }

        return BootLaunchDecision(
            startService = input.isServiceEnabled,
            launchKioskActivity = true,
            reason = if (input.isServiceEnabled) {
                "Auto-starting ScreenStateService and KioskActivity"
            } else {
                "Auto-starting KioskActivity for configured URL"
            }
        )
    }

    fun kioskActivityIntentSpec(bootAction: String?): KioskLaunchIntentSpec {
        return KioskLaunchIntentSpec(
            flags = KIOSK_LAUNCH_FLAGS,
            launchedFromBoot = true,
            bootAction = bootAction
        )
    }
}
