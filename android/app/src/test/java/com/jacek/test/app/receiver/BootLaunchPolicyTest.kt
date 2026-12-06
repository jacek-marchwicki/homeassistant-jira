package com.jacek.test.app.receiver

import android.content.Intent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BootLaunchPolicyTest {

    private class RecordingBootExecutor(
        private val failServiceStart: Boolean = false,
        private val failActivityLaunch: Boolean = false
    ) : BootLaunchExecutor {
        var serviceStartCount = 0
        val launchedActivitySpecs = mutableListOf<KioskLaunchIntentSpec>()
        val fallbackNotificationSpecs = mutableListOf<KioskLaunchIntentSpec>()

        override fun startScreenStateService() {
            serviceStartCount++
            if (failServiceStart) {
                throw IllegalStateException("Simulated FGS start not allowed")
            }
        }

        override fun launchKioskActivity(spec: KioskLaunchIntentSpec) {
            if (failActivityLaunch) {
                throw SecurityException("Simulated BAL restriction")
            }
            launchedActivitySpecs.add(spec)
        }

        override fun showFallbackLaunchNotification(spec: KioskLaunchIntentSpec) {
            fallbackNotificationSpecs.add(spec)
        }
    }

    @Test
    fun isSupportedAction_acceptsAllBootAndPackageReplaceActions() {
        assertTrue(BootLaunchPolicy.isSupportedAction(BootLaunchPolicy.ACTION_BOOT_COMPLETED))
        assertTrue(BootLaunchPolicy.isSupportedAction(BootLaunchPolicy.ACTION_LOCKED_BOOT_COMPLETED))
        assertTrue(BootLaunchPolicy.isSupportedAction(BootLaunchPolicy.ACTION_QUICKBOOT_POWERON))
        assertTrue(BootLaunchPolicy.isSupportedAction(BootLaunchPolicy.ACTION_HTC_QUICKBOOT_POWERON))
        assertTrue(BootLaunchPolicy.isSupportedAction(BootLaunchPolicy.ACTION_MY_PACKAGE_REPLACED))
    }

    @Test
    fun isSupportedAction_rejectsNullEmptyAndNonBootActions() {
        assertFalse(BootLaunchPolicy.isSupportedAction(null))
        assertFalse(BootLaunchPolicy.isSupportedAction(""))
        assertFalse(BootLaunchPolicy.isSupportedAction("   "))
        assertFalse(BootLaunchPolicy.isSupportedAction(Intent.ACTION_AIRPLANE_MODE_CHANGED))
        assertFalse(BootLaunchPolicy.isSupportedAction("com.example.UNRELATED_ACTION"))
    }

    @Test
    fun decide_ignoresUnsupportedActionEvenWhenConfigured() {
        val decision = BootLaunchPolicy.decide(
            BootLaunchInput(
                action = "android.intent.action.TIME_SET",
                autoStartOnBoot = true,
                isServiceEnabled = true,
                hasConfiguredUrl = true,
                canDrawOverlays = true,
                isUserUnlocked = true,
                sdkInt = 36
            )
        )

        assertFalse(decision.shouldTakeAction)
        assertFalse(decision.deferredUntilUnlock)
        assertFalse(decision.startService)
        assertFalse(decision.launchKioskActivity)
        assertFalse(decision.showFallbackNotification)
    }

    @Test
    fun decide_whenAutoStartDisabled_doesNothing() {
        val decision = BootLaunchPolicy.decide(
            BootLaunchInput(
                action = BootLaunchPolicy.ACTION_BOOT_COMPLETED,
                autoStartOnBoot = false,
                isServiceEnabled = true,
                hasConfiguredUrl = true,
                canDrawOverlays = true,
                isUserUnlocked = true,
                sdkInt = 36
            )
        )

        assertFalse(decision.shouldTakeAction)
        assertFalse(decision.deferredUntilUnlock)
    }

    @Test
    fun decide_whenUnconfiguredUrlAndServiceDisabled_doesNothing() {
        val decision = BootLaunchPolicy.decide(
            BootLaunchInput(
                action = BootLaunchPolicy.ACTION_BOOT_COMPLETED,
                autoStartOnBoot = true,
                isServiceEnabled = false,
                hasConfiguredUrl = false,
                canDrawOverlays = true,
                isUserUnlocked = true,
                sdkInt = 36
            )
        )

        assertFalse(decision.shouldTakeAction)
        assertFalse(decision.startService)
        assertFalse(decision.launchKioskActivity)
        assertFalse(decision.showFallbackNotification)
    }

    @Test
    fun decide_whenConfiguredUrlOnlyAndOverlayGranted_launchesKioskActivityOnly() {
        val decision = BootLaunchPolicy.decide(
            BootLaunchInput(
                action = BootLaunchPolicy.ACTION_BOOT_COMPLETED,
                autoStartOnBoot = true,
                isServiceEnabled = false,
                hasConfiguredUrl = true,
                canDrawOverlays = true,
                isUserUnlocked = true,
                sdkInt = 36
            )
        )

        assertTrue(decision.shouldTakeAction)
        assertFalse(decision.startService)
        assertTrue(decision.launchKioskActivity)
        assertFalse(decision.showFallbackNotification)
        assertFalse(decision.deferredUntilUnlock)
    }

    @Test
    fun decide_whenServiceEnabledAndOverlayGranted_startsServiceAndLaunchesKiosk() {
        val decision = BootLaunchPolicy.decide(
            BootLaunchInput(
                action = BootLaunchPolicy.ACTION_BOOT_COMPLETED,
                autoStartOnBoot = true,
                isServiceEnabled = true,
                hasConfiguredUrl = true,
                canDrawOverlays = true,
                isUserUnlocked = true,
                sdkInt = 36
            )
        )

        assertTrue(decision.shouldTakeAction)
        assertTrue(decision.startService)
        assertTrue(decision.launchKioskActivity)
        assertFalse(decision.showFallbackNotification)
    }

    @Test
    fun decide_whenServiceEnabledWithoutSavedUrlAndOverlayGranted_stillRestoresKiosk() {
        val decision = BootLaunchPolicy.decide(
            BootLaunchInput(
                action = BootLaunchPolicy.ACTION_BOOT_COMPLETED,
                autoStartOnBoot = true,
                isServiceEnabled = true,
                hasConfiguredUrl = false,
                canDrawOverlays = true,
                isUserUnlocked = true,
                sdkInt = 36
            )
        )

        assertTrue(decision.shouldTakeAction)
        assertTrue(decision.startService)
        assertTrue(decision.launchKioskActivity)
        assertFalse(decision.showFallbackNotification)
    }

    @Test
    fun decide_onAndroid10PlusWithoutOverlay_usesFallbackNotification() {
        for (apiLevel in listOf(29, 34, 35, 36)) {
            val decision = BootLaunchPolicy.decide(
                BootLaunchInput(
                    action = BootLaunchPolicy.ACTION_BOOT_COMPLETED,
                    autoStartOnBoot = true,
                    isServiceEnabled = true,
                    hasConfiguredUrl = true,
                    canDrawOverlays = false,
                    isUserUnlocked = true,
                    sdkInt = apiLevel
                )
            )

            assertTrue("Expected action for API $apiLevel", decision.shouldTakeAction)
            assertFalse("Should not start FGS without overlay on API $apiLevel", decision.startService)
            assertFalse("Should not attempt blocked BAL on API $apiLevel", decision.launchKioskActivity)
            assertTrue("Expected fallback notification on API $apiLevel", decision.showFallbackNotification)
        }
    }

    @Test
    fun decide_onAndroid8And9WithoutOverlay_launchesActivityDirectly() {
        for (apiLevel in listOf(26, 27, 28)) {
            val decision = BootLaunchPolicy.decide(
                BootLaunchInput(
                    action = BootLaunchPolicy.ACTION_BOOT_COMPLETED,
                    autoStartOnBoot = true,
                    isServiceEnabled = false,
                    hasConfiguredUrl = true,
                    canDrawOverlays = false,
                    isUserUnlocked = true,
                    sdkInt = apiLevel
                )
            )

            assertTrue(decision.shouldTakeAction)
            assertFalse(decision.startService)
            assertTrue("Pre-Android 10 should launch directly without overlay", decision.launchKioskActivity)
            assertFalse(decision.showFallbackNotification)
        }
    }

    @Test
    fun decide_onLockedBootWhileUserLocked_defersUntilUnlockWhenEnabled() {
        val decision = BootLaunchPolicy.decide(
            BootLaunchInput(
                action = BootLaunchPolicy.ACTION_LOCKED_BOOT_COMPLETED,
                autoStartOnBoot = true,
                isServiceEnabled = true,
                hasConfiguredUrl = true,
                canDrawOverlays = true,
                isUserUnlocked = false,
                sdkInt = 36
            )
        )

        assertFalse(decision.shouldTakeAction)
        assertTrue(decision.deferredUntilUnlock)
        assertFalse(decision.startService)
        assertFalse(decision.launchKioskActivity)
        assertFalse(decision.showFallbackNotification)
    }

    @Test
    fun decide_onLockedBootWhileUserLocked_doesNotDeferWhenAutoStartDisabled() {
        val decision = BootLaunchPolicy.decide(
            BootLaunchInput(
                action = BootLaunchPolicy.ACTION_LOCKED_BOOT_COMPLETED,
                autoStartOnBoot = false,
                isServiceEnabled = true,
                hasConfiguredUrl = true,
                canDrawOverlays = true,
                isUserUnlocked = false,
                sdkInt = 36
            )
        )

        assertFalse(decision.shouldTakeAction)
        assertFalse(decision.deferredUntilUnlock)
    }

    @Test
    fun decide_onLockedBootWhenAlreadyUnlocked_defersToBootCompletedToAvoidDuplicateLaunch() {
        val decision = BootLaunchPolicy.decide(
            BootLaunchInput(
                action = BootLaunchPolicy.ACTION_LOCKED_BOOT_COMPLETED,
                autoStartOnBoot = true,
                isServiceEnabled = true,
                hasConfiguredUrl = true,
                canDrawOverlays = true,
                isUserUnlocked = true,
                sdkInt = 36
            )
        )

        assertFalse(decision.shouldTakeAction)
        assertFalse(decision.startService)
        assertFalse(decision.launchKioskActivity)
        assertTrue(decision.deferredUntilUnlock)
    }

    @Test
    fun decide_supportsQuickBootAndPackageReplacedActions() {
        val actions = listOf(
            BootLaunchPolicy.ACTION_QUICKBOOT_POWERON,
            BootLaunchPolicy.ACTION_HTC_QUICKBOOT_POWERON,
            BootLaunchPolicy.ACTION_MY_PACKAGE_REPLACED
        )
        for (action in actions) {
            val decision = BootLaunchPolicy.decide(
                BootLaunchInput(
                    action = action,
                    autoStartOnBoot = true,
                    isServiceEnabled = false,
                    hasConfiguredUrl = true,
                    canDrawOverlays = true,
                    isUserUnlocked = true,
                    sdkInt = 36
                )
            )
            assertTrue("Expected kiosk launch for $action", decision.launchKioskActivity)
        }
    }

    @Test
    fun kioskActivityIntentSpec_setsRequiredFlagsAndExtras() {
        val spec = BootLaunchPolicy.kioskActivityIntentSpec(BootLaunchPolicy.ACTION_BOOT_COMPLETED)

        val expectedFlags = Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_SINGLE_TOP or
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        assertEquals(expectedFlags, spec.flags)
        assertTrue(spec.launchedFromBoot)
        assertEquals(BootLaunchPolicy.ACTION_BOOT_COMPLETED, spec.bootAction)
    }

    @Test
    fun kioskActivityIntentSpec_handlesNullBootAction() {
        val spec = BootLaunchPolicy.kioskActivityIntentSpec(null)

        assertTrue(spec.launchedFromBoot)
        assertNull(spec.bootAction)
    }

    @Test
    fun executeDecision_startsServiceAndLaunchesKioskWhenBothEnabled() {
        val executor = RecordingBootExecutor()
        val decision = BootLaunchDecision(
            startService = true,
            launchKioskActivity = true,
            reason = "test"
        )

        BootReceiver.executeDecision(
            decision = decision,
            action = BootLaunchPolicy.ACTION_BOOT_COMPLETED,
            executor = executor
        )

        assertEquals(1, executor.serviceStartCount)
        assertEquals(1, executor.launchedActivitySpecs.size)
        assertEquals(BootLaunchPolicy.ACTION_BOOT_COMPLETED, executor.launchedActivitySpecs.first().bootAction)
        assertTrue(executor.fallbackNotificationSpecs.isEmpty())
    }

    @Test
    fun executeDecision_fallsBackToNotificationWhenActivityLaunchThrows() {
        val executor = RecordingBootExecutor(failActivityLaunch = true)
        val decision = BootLaunchDecision(
            startService = true,
            launchKioskActivity = true,
            reason = "test"
        )

        BootReceiver.executeDecision(
            decision = decision,
            action = BootLaunchPolicy.ACTION_BOOT_COMPLETED,
            executor = executor
        )

        assertEquals(1, executor.serviceStartCount)
        assertTrue(executor.launchedActivitySpecs.isEmpty())
        assertEquals(1, executor.fallbackNotificationSpecs.size)
    }

    @Test
    fun executeDecision_continuesToLaunchActivityWhenServiceStartThrows() {
        val executor = RecordingBootExecutor(failServiceStart = true)
        val decision = BootLaunchDecision(
            startService = true,
            launchKioskActivity = true,
            reason = "test"
        )

        BootReceiver.executeDecision(
            decision = decision,
            action = BootLaunchPolicy.ACTION_MY_PACKAGE_REPLACED,
            executor = executor
        )

        assertEquals(1, executor.serviceStartCount)
        assertEquals(1, executor.launchedActivitySpecs.size)
        assertTrue(executor.fallbackNotificationSpecs.isEmpty())
    }

    @Test
    fun executeDecision_showsFallbackNotificationWhenRequested() {
        val executor = RecordingBootExecutor()
        val decision = BootLaunchDecision(
            showFallbackNotification = true,
            reason = "overlay missing"
        )

        BootReceiver.executeDecision(
            decision = decision,
            action = BootLaunchPolicy.ACTION_BOOT_COMPLETED,
            executor = executor
        )

        assertEquals(0, executor.serviceStartCount)
        assertTrue(executor.launchedActivitySpecs.isEmpty())
        assertEquals(1, executor.fallbackNotificationSpecs.size)
    }

    @Test
    fun executeDecision_doesNothingOnNoOpOrDeferredDecision() {
        val executor = RecordingBootExecutor()
        BootReceiver.executeDecision(
            decision = BootLaunchDecision(deferredUntilUnlock = true, reason = "locked"),
            action = BootLaunchPolicy.ACTION_LOCKED_BOOT_COMPLETED,
            executor = executor
        )

        assertEquals(0, executor.serviceStartCount)
        assertTrue(executor.launchedActivitySpecs.isEmpty())
        assertTrue(executor.fallbackNotificationSpecs.isEmpty())
    }
}
