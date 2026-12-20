package com.jacek.test.app.power

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KeepScreenOnPolicyTest {

    @Test
    fun isChargerConnected_whenUnpluggedOrNegative_returnsFalse() {
        assertFalse(KeepScreenOnPolicy.isChargerConnected(KeepScreenOnPolicy.PLUGGED_NONE))
        assertFalse(KeepScreenOnPolicy.isChargerConnected(-1))
    }

    @Test
    fun isChargerConnected_forAllPowerSources_returnsTrue() {
        assertTrue(KeepScreenOnPolicy.isChargerConnected(KeepScreenOnPolicy.PLUGGED_AC))
        assertTrue(KeepScreenOnPolicy.isChargerConnected(KeepScreenOnPolicy.PLUGGED_USB))
        assertTrue(KeepScreenOnPolicy.isChargerConnected(KeepScreenOnPolicy.PLUGGED_WIRELESS))
        assertTrue(KeepScreenOnPolicy.isChargerConnected(KeepScreenOnPolicy.PLUGGED_DOCK))
        assertTrue(
            KeepScreenOnPolicy.isChargerConnected(
                KeepScreenOnPolicy.PLUGGED_AC or KeepScreenOnPolicy.PLUGGED_USB
            )
        )
        assertTrue(
            KeepScreenOnPolicy.isChargerConnected(
                KeepScreenOnPolicy.PLUGGED_AC or KeepScreenOnPolicy.PLUGGED_DOCK
            )
        )
    }

    @Test
    fun shouldKeepScreenOn_whenMasterDisabled_alwaysReturnsFalse() {
        val powerStates = listOf(
            KeepScreenOnPolicy.PLUGGED_NONE,
            KeepScreenOnPolicy.PLUGGED_AC,
            KeepScreenOnPolicy.PLUGGED_USB,
            KeepScreenOnPolicy.PLUGGED_WIRELESS,
            KeepScreenOnPolicy.PLUGGED_DOCK
        )
        for (keepWhenUnplugged in listOf(false, true)) {
            for (plugged in powerStates) {
                assertFalse(
                    "Expected false when keepScreenOn=false, keepWhenUnplugged=$keepWhenUnplugged, plugged=$plugged",
                    KeepScreenOnPolicy.shouldKeepScreenOn(
                        keepScreenOn = false,
                        keepScreenOnWhenUnplugged = keepWhenUnplugged,
                        pluggedFlags = plugged
                    )
                )
            }
        }
    }

    @Test
    fun shouldKeepScreenOn_whenMasterEnabledAndKeepWhenUnpluggedEnabled_alwaysReturnsTrue() {
        val powerStates = listOf(
            KeepScreenOnPolicy.PLUGGED_NONE,
            -1,
            KeepScreenOnPolicy.PLUGGED_AC,
            KeepScreenOnPolicy.PLUGGED_USB,
            KeepScreenOnPolicy.PLUGGED_WIRELESS,
            KeepScreenOnPolicy.PLUGGED_DOCK
        )
        for (plugged in powerStates) {
            assertTrue(
                "Expected true when keepScreenOn=true, keepWhenUnplugged=true, plugged=$plugged",
                KeepScreenOnPolicy.shouldKeepScreenOn(
                    keepScreenOn = true,
                    keepScreenOnWhenUnplugged = true,
                    pluggedFlags = plugged
                )
            )
        }
    }

    @Test
    fun shouldKeepScreenOn_whenMasterEnabledAndKeepWhenUnpluggedDisabled_onlyTrueWhilePlugged() {
        assertFalse(
            KeepScreenOnPolicy.shouldKeepScreenOn(
                keepScreenOn = true,
                keepScreenOnWhenUnplugged = false,
                pluggedFlags = KeepScreenOnPolicy.PLUGGED_NONE
            )
        )
        assertFalse(
            KeepScreenOnPolicy.shouldKeepScreenOn(
                keepScreenOn = true,
                keepScreenOnWhenUnplugged = false,
                pluggedFlags = -1
            )
        )
        assertTrue(
            KeepScreenOnPolicy.shouldKeepScreenOn(
                keepScreenOn = true,
                keepScreenOnWhenUnplugged = false,
                pluggedFlags = KeepScreenOnPolicy.PLUGGED_AC
            )
        )
        assertTrue(
            KeepScreenOnPolicy.shouldKeepScreenOn(
                keepScreenOn = true,
                keepScreenOnWhenUnplugged = false,
                pluggedFlags = KeepScreenOnPolicy.PLUGGED_USB
            )
        )
        assertTrue(
            KeepScreenOnPolicy.shouldKeepScreenOn(
                keepScreenOn = true,
                keepScreenOnWhenUnplugged = false,
                pluggedFlags = KeepScreenOnPolicy.PLUGGED_WIRELESS
            )
        )
        assertTrue(
            KeepScreenOnPolicy.shouldKeepScreenOn(
                keepScreenOn = true,
                keepScreenOnWhenUnplugged = false,
                pluggedFlags = KeepScreenOnPolicy.PLUGGED_DOCK
            )
        )
    }

    @Test
    fun shouldKeepScreenOn_booleanOverload_handlesAllCombinations() {
        assertFalse(KeepScreenOnPolicy.shouldKeepScreenOn(keepScreenOn = false, keepScreenOnWhenUnplugged = false, isChargerConnected = false))
        assertFalse(KeepScreenOnPolicy.shouldKeepScreenOn(keepScreenOn = false, keepScreenOnWhenUnplugged = false, isChargerConnected = true))
        assertFalse(KeepScreenOnPolicy.shouldKeepScreenOn(keepScreenOn = false, keepScreenOnWhenUnplugged = true, isChargerConnected = false))
        assertFalse(KeepScreenOnPolicy.shouldKeepScreenOn(keepScreenOn = false, keepScreenOnWhenUnplugged = true, isChargerConnected = true))

        assertFalse(KeepScreenOnPolicy.shouldKeepScreenOn(keepScreenOn = true, keepScreenOnWhenUnplugged = false, isChargerConnected = false))
        assertTrue(KeepScreenOnPolicy.shouldKeepScreenOn(keepScreenOn = true, keepScreenOnWhenUnplugged = false, isChargerConnected = true))
        assertTrue(KeepScreenOnPolicy.shouldKeepScreenOn(keepScreenOn = true, keepScreenOnWhenUnplugged = true, isChargerConnected = false))
        assertTrue(KeepScreenOnPolicy.shouldKeepScreenOn(keepScreenOn = true, keepScreenOnWhenUnplugged = true, isChargerConnected = true))
    }

    @Test
    fun shouldKeepScreenOn_whenSleepScheduleEnabledAndInSleepWindow_returnsFalse() {
        for (keepWhenUnplugged in listOf(false, true)) {
            for (charger in listOf(false, true)) {
                assertFalse(
                    KeepScreenOnPolicy.shouldKeepScreenOn(
                        keepScreenOn = true,
                        keepScreenOnWhenUnplugged = keepWhenUnplugged,
                        isChargerConnected = charger,
                        sleepScheduleEnabled = true,
                        isInSleepWindow = true
                    )
                )
            }
            for (plugged in listOf(
                KeepScreenOnPolicy.PLUGGED_NONE,
                KeepScreenOnPolicy.PLUGGED_AC,
                KeepScreenOnPolicy.PLUGGED_USB
            )) {
                assertFalse(
                    KeepScreenOnPolicy.shouldKeepScreenOn(
                        keepScreenOn = true,
                        keepScreenOnWhenUnplugged = keepWhenUnplugged,
                        pluggedFlags = plugged,
                        sleepScheduleEnabled = true,
                        isInSleepWindow = true
                    )
                )
            }
        }
    }

    @Test
    fun shouldKeepScreenOn_whenSleepScheduleEnabledAndOutsideWindow_followsPowerPolicy() {
        assertFalse(
            KeepScreenOnPolicy.shouldKeepScreenOn(
                keepScreenOn = true,
                keepScreenOnWhenUnplugged = false,
                isChargerConnected = false,
                sleepScheduleEnabled = true,
                isInSleepWindow = false
            )
        )
        assertTrue(
            KeepScreenOnPolicy.shouldKeepScreenOn(
                keepScreenOn = true,
                keepScreenOnWhenUnplugged = false,
                isChargerConnected = true,
                sleepScheduleEnabled = true,
                isInSleepWindow = false
            )
        )
        assertTrue(
            KeepScreenOnPolicy.shouldKeepScreenOn(
                keepScreenOn = true,
                keepScreenOnWhenUnplugged = true,
                isChargerConnected = false,
                sleepScheduleEnabled = true,
                isInSleepWindow = false
            )
        )
    }

    @Test
    fun shouldKeepScreenOn_whenSleepScheduleDisabledAndInSleepWindow_ignoresSleepWindow() {
        assertTrue(
            KeepScreenOnPolicy.shouldKeepScreenOn(
                keepScreenOn = true,
                keepScreenOnWhenUnplugged = false,
                isChargerConnected = true,
                sleepScheduleEnabled = false,
                isInSleepWindow = true
            )
        )
    }
}
