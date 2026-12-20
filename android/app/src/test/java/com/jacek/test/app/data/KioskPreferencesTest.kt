package com.jacek.test.app.data

import android.content.SharedPreferences
import com.jacek.test.app.power.KeepScreenOnPolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KioskPreferencesTest {

    private class InMemorySharedPreferences : SharedPreferences {
        private val data = mutableMapOf<String, Any?>()

        override fun getAll(): MutableMap<String, *> = HashMap(data)
        override fun getString(key: String?, defValue: String?): String? =
            if (data.containsKey(key)) data[key] as? String else defValue

        @Suppress("UNCHECKED_CAST")
        override fun getStringSet(key: String?, defValues: MutableSet<String>?): MutableSet<String>? =
            if (data.containsKey(key)) (data[key] as? Set<String>)?.toMutableSet() else defValues

        override fun getInt(key: String?, defValue: Int): Int =
            if (data.containsKey(key)) (data[key] as? Int) ?: defValue else defValue

        override fun getLong(key: String?, defValue: Long): Long =
            if (data.containsKey(key)) (data[key] as? Long) ?: defValue else defValue

        override fun getFloat(key: String?, defValue: Float): Float =
            if (data.containsKey(key)) (data[key] as? Float) ?: defValue else defValue

        override fun getBoolean(key: String?, defValue: Boolean): Boolean =
            if (data.containsKey(key)) (data[key] as? Boolean) ?: defValue else defValue

        override fun contains(key: String?): Boolean = data.containsKey(key)

        override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
            private val pending = mutableMapOf<String, Any?>()
            private val removals = mutableSetOf<String>()
            private var clearAll = false

            override fun putString(key: String?, value: String?): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }

            override fun putStringSet(key: String?, values: MutableSet<String>?): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = values?.toSet()
            }

            override fun putInt(key: String?, value: Int): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }

            override fun putLong(key: String?, value: Long): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }

            override fun putFloat(key: String?, value: Float): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }

            override fun putBoolean(key: String?, value: Boolean): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }

            override fun remove(key: String?): SharedPreferences.Editor = apply {
                if (key != null) removals.add(key)
            }

            override fun clear(): SharedPreferences.Editor = apply {
                clearAll = true
            }

            override fun commit(): Boolean {
                apply()
                return true
            }

            override fun apply() {
                if (clearAll) data.clear()
                removals.forEach { data.remove(it) }
                pending.forEach { (k, v) ->
                    if (v == null) data.remove(k) else data[k] = v
                }
            }
        }

        override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) {}
        override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) {}
    }

    @Test
    fun autoStartOnBoot_defaultsToTrue_andPersistsUpdates() {
        val cePrefs = InMemorySharedPreferences()
        val dePrefs = InMemorySharedPreferences()
        val preferences = KioskPreferences(cePrefs, dePrefs)

        assertTrue(preferences.autoStartOnBoot)
        assertTrue(dePrefs.getBoolean(KioskPreferences.KEY_AUTO_START_ON_BOOT, false))

        preferences.autoStartOnBoot = false
        assertFalse(preferences.autoStartOnBoot)
        assertFalse(cePrefs.getBoolean(KioskPreferences.KEY_AUTO_START_ON_BOOT, true))
        assertFalse(dePrefs.getBoolean(KioskPreferences.KEY_AUTO_START_ON_BOOT, true))

        preferences.autoStartOnBoot = true
        assertTrue(preferences.autoStartOnBoot)
        assertTrue(dePrefs.getBoolean(KioskPreferences.KEY_AUTO_START_ON_BOOT, false))
    }

    @Test
    fun hasConfiguredUrl_isFalseInitially_andTrueOnceSaved() {
        val cePrefs = InMemorySharedPreferences()
        val dePrefs = InMemorySharedPreferences()
        val preferences = KioskPreferences(cePrefs, dePrefs)

        assertFalse(preferences.hasConfiguredUrl)
        assertEquals(KioskPreferences.DEFAULT_URL, preferences.kioskUrl)

        preferences.kioskUrl = "homeassistant.local:8123"
        assertTrue(preferences.hasConfiguredUrl)
        assertEquals("http://homeassistant.local:8123", preferences.kioskUrl)
        assertEquals("http://homeassistant.local:8123", dePrefs.getString(KioskPreferences.KEY_KIOSK_URL, null))
    }

    @Test
    fun hasConfiguredUrl_isFalseWhenStoredUrlIsBlank() {
        val cePrefs = InMemorySharedPreferences().apply {
            edit().putString(KioskPreferences.KEY_KIOSK_URL, "   ").apply()
        }
        val preferences = KioskPreferences(cePrefs, InMemorySharedPreferences())
        assertFalse(preferences.hasConfiguredUrl)
    }

    @Test
    fun bootSnapshot_mirrorsAndReadsDeviceProtectedStorage() {
        val cePrefs = InMemorySharedPreferences()
        val dePrefs = InMemorySharedPreferences()
        val preferences = KioskPreferences(cePrefs, dePrefs)

        preferences.kioskUrl = "http://192.168.1.10:8123"
        preferences.isServiceEnabled = true
        preferences.autoStartOnBoot = true

        val ceSnapshot = preferences.toBootSnapshot()
        val deSnapshot = KioskPreferences.readBootSnapshot(dePrefs)

        assertEquals(ceSnapshot, deSnapshot)
        assertTrue(deSnapshot.autoStartOnBoot)
        assertTrue(deSnapshot.isServiceEnabled)
        assertTrue(deSnapshot.hasConfiguredUrl)
        assertEquals("http://192.168.1.10:8123", deSnapshot.kioskUrl)
    }

    @Test
    fun bootSnapshot_syncsExistingUpgradedUserPrefsToDeviceProtectedStorage() {
        val cePrefs = InMemorySharedPreferences().apply {
            edit()
                .putString(KioskPreferences.KEY_KIOSK_URL, "http://homeassistant.local:8123")
                .putBoolean(KioskPreferences.KEY_SERVICE_ENABLED, true)
                .apply()
        }
        val dePrefs = InMemorySharedPreferences()

        KioskPreferences(cePrefs, dePrefs)

        val deSnapshot = KioskPreferences.readBootSnapshot(dePrefs)
        assertTrue(deSnapshot.autoStartOnBoot)
        assertTrue(deSnapshot.isServiceEnabled)
        assertTrue(deSnapshot.hasConfiguredUrl)
        assertEquals("http://homeassistant.local:8123", deSnapshot.kioskUrl)
    }

    @Test
    fun normalizeUrl_addsHttpsWhenMissingScheme() {
        assertEquals("https://google.com", KioskPreferences.normalizeUrl("google.com"))
        assertEquals("https://example.org/dashboard", KioskPreferences.normalizeUrl("example.org/dashboard"))
    }

    @Test
    fun normalizeUrl_preservesExistingScheme() {
        assertEquals("http://192.168.1.50:8123", KioskPreferences.normalizeUrl("http://192.168.1.50:8123"))
        assertEquals("http://homeassistant.local:8123", KioskPreferences.normalizeUrl("http://homeassistant.local:8123"))
        assertEquals("https://www.google.com", KioskPreferences.normalizeUrl("https://www.google.com"))
    }

    @Test
    fun normalizeUrl_defaultsToHttpForLocalHostOrPort8123() {
        assertEquals("http://homeassistant.local:8123", KioskPreferences.normalizeUrl("homeassistant.local:8123"))
        assertEquals("http://192.168.1.100:8123", KioskPreferences.normalizeUrl("192.168.1.100:8123"))
        assertEquals("http://myserver.local", KioskPreferences.normalizeUrl("myserver.local"))
    }

    @Test
    fun normalizeUrl_handlesBlankOrSpaces() {
        assertEquals(KioskPreferences.DEFAULT_URL, KioskPreferences.normalizeUrl(""))
        assertEquals(KioskPreferences.DEFAULT_URL, KioskPreferences.normalizeUrl("   "))
    }

    @Test
    fun normalizeUrl_trimsWhitespace() {
        assertEquals("https://example.org", KioskPreferences.normalizeUrl("  example.org  "))
    }

    @Test
    fun isUrlAllowed_whenRestrictionDisabled_allowsAll() {
        val allowed = KioskPreferences.isUrlAllowed(
            targetUrl = "https://malicious-site.com",
            kioskUrl = "http://homeassistant.local:8123",
            restrictUrls = false,
            allowedDomains = emptySet()
        )
        assertEquals(true, allowed)
    }

    @Test
    fun isUrlAllowed_whenRestrictionEnabled_allowsKioskHostAndSubdomains() {
        val kiosk = "http://homeassistant.local:8123/lovelace"
        assertEquals(
            true,
            KioskPreferences.isUrlAllowed("http://homeassistant.local:8123/settings", kiosk, true, emptySet())
        )
        assertEquals(
            true,
            KioskPreferences.isUrlAllowed("http://sub.homeassistant.local/api", kiosk, true, emptySet())
        )
        assertEquals(
            false,
            KioskPreferences.isUrlAllowed("https://google.com", kiosk, true, emptySet())
        )
    }

    @Test
    fun isUrlAllowed_allowsExplicitlyAllowedDomains() {
        val kiosk = "http://homeassistant.local:8123"
        val customAllowed = setOf("auth.company.com", "weather.com")

        assertEquals(
            true,
            KioskPreferences.isUrlAllowed("https://auth.company.com/login", kiosk, true, customAllowed)
        )
        assertEquals(
            true,
            KioskPreferences.isUrlAllowed("https://api.weather.com/v1", kiosk, true, customAllowed)
        )
        assertEquals(
            false,
            KioskPreferences.isUrlAllowed("https://facebook.com", kiosk, true, customAllowed)
        )
    }

    @Test
    fun themeMode_fromValue_parsesCorrectly() {
        assertEquals(ThemeMode.SYSTEM, ThemeMode.fromValue("system"))
        assertEquals(ThemeMode.LIGHT, ThemeMode.fromValue("light"))
        assertEquals(ThemeMode.DARK, ThemeMode.fromValue("dark"))
        assertEquals(ThemeMode.SYSTEM, ThemeMode.fromValue("invalid"))
        assertEquals(ThemeMode.SYSTEM, ThemeMode.fromValue(""))
    }

    @Test
    fun themeMode_isDark_resolvesCorrectly() {
        assertEquals(true, ThemeMode.DARK.isDark(systemDark = false))
        assertEquals(true, ThemeMode.DARK.isDark(systemDark = true))
        assertEquals(false, ThemeMode.LIGHT.isDark(systemDark = false))
        assertEquals(false, ThemeMode.LIGHT.isDark(systemDark = true))
        assertEquals(false, ThemeMode.SYSTEM.isDark(systemDark = false))
        assertEquals(true, ThemeMode.SYSTEM.isDark(systemDark = true))
    }

    @Test
    fun keepScreenOn_defaultsToTrue_andKeepScreenOnWhenUnplugged_defaultsToFalse() {
        val fakePrefs = FakeSharedPreferences()
        val preferences = KioskPreferences(fakePrefs)

        assertTrue(preferences.keepScreenOn)
        assertFalse(preferences.keepScreenOnWhenUnplugged)
    }

    @Test
    fun keepScreenOnWhenUnplugged_persistsReadAndWriteAcrossInstances() {
        val fakePrefs = FakeSharedPreferences()
        val writer = KioskPreferences(fakePrefs)

        writer.keepScreenOnWhenUnplugged = true
        assertTrue(fakePrefs.getBoolean(KioskPreferences.KEY_KEEP_SCREEN_ON_WHEN_UNPLUGGED, false))

        val readerAfterEnable = KioskPreferences(fakePrefs)
        assertTrue(readerAfterEnable.keepScreenOnWhenUnplugged)

        writer.keepScreenOnWhenUnplugged = false
        assertFalse(fakePrefs.getBoolean(KioskPreferences.KEY_KEEP_SCREEN_ON_WHEN_UNPLUGGED, true))

        val readerAfterDisable = KioskPreferences(fakePrefs)
        assertFalse(readerAfterDisable.keepScreenOnWhenUnplugged)
    }

    @Test
    fun keepScreenOn_andKeepScreenOnWhenUnplugged_persistIndependently() {
        val fakePrefs = FakeSharedPreferences()
        val preferences = KioskPreferences(fakePrefs)

        preferences.keepScreenOnWhenUnplugged = true
        preferences.keepScreenOn = false

        val reloaded = KioskPreferences(fakePrefs)
        assertFalse(reloaded.keepScreenOn)
        assertTrue(reloaded.keepScreenOnWhenUnplugged)
    }

    @Test
    fun shouldKeepScreenOn_delegatesToPolicyUsingPersistedPreferences() {
        val fakePrefs = FakeSharedPreferences()
        val preferences = KioskPreferences(fakePrefs)

        // Default: keepScreenOn=true, keepScreenOnWhenUnplugged=false
        assertFalse(preferences.shouldKeepScreenOn(KeepScreenOnPolicy.PLUGGED_NONE))
        assertTrue(preferences.shouldKeepScreenOn(KeepScreenOnPolicy.PLUGGED_AC))
        assertTrue(preferences.shouldKeepScreenOn(KeepScreenOnPolicy.PLUGGED_USB))
        assertTrue(preferences.shouldKeepScreenOn(KeepScreenOnPolicy.PLUGGED_WIRELESS))
        assertTrue(preferences.shouldKeepScreenOn(KeepScreenOnPolicy.PLUGGED_DOCK))

        // Enable unplugged wake lock
        preferences.keepScreenOnWhenUnplugged = true
        assertTrue(preferences.shouldKeepScreenOn(KeepScreenOnPolicy.PLUGGED_NONE))
        assertTrue(preferences.shouldKeepScreenOn(isChargerConnected = false))

        // Disable master keepScreenOn -> always false even if unplugged toggle is true
        preferences.keepScreenOn = false
        assertFalse(preferences.shouldKeepScreenOn(KeepScreenOnPolicy.PLUGGED_NONE))
        assertFalse(preferences.shouldKeepScreenOn(KeepScreenOnPolicy.PLUGGED_AC))
        assertFalse(preferences.shouldKeepScreenOn(isChargerConnected = true))
    }

    @Test
    fun sleepSchedule_defaultsToDisabled_2230Sleep_0600Wake() {
        val fakePrefs = FakeSharedPreferences()
        val preferences = KioskPreferences(fakePrefs)

        assertFalse(preferences.sleepScheduleEnabled)
        assertEquals(22 * 60 + 30, preferences.sleepTimeMinutes)
        assertEquals(6 * 60, preferences.wakeTimeMinutes)
    }

    @Test
    fun sleepSchedule_persistsAndClampsOutOfRangeMinutes() {
        val fakePrefs = FakeSharedPreferences()
        val writer = KioskPreferences(fakePrefs)

        writer.sleepScheduleEnabled = true
        writer.sleepTimeMinutes = 23 * 60 + 15
        writer.wakeTimeMinutes = 7 * 60 + 5

        val reader = KioskPreferences(fakePrefs)
        assertTrue(reader.sleepScheduleEnabled)
        assertEquals(23 * 60 + 15, reader.sleepTimeMinutes)
        assertEquals(7 * 60 + 5, reader.wakeTimeMinutes)

        writer.sleepTimeMinutes = -5
        writer.wakeTimeMinutes = 2000
        assertEquals(0, reader.sleepTimeMinutes)
        assertEquals(1439, reader.wakeTimeMinutes)

        fakePrefs.edit()
            .putInt(KioskPreferences.KEY_SLEEP_TIME_MINUTES, -100)
            .putInt(KioskPreferences.KEY_WAKE_TIME_MINUTES, 9999)
            .apply()
        assertEquals(0, reader.sleepTimeMinutes)
        assertEquals(1439, reader.wakeTimeMinutes)
    }

    @Test
    fun shouldKeepScreenOn_respectsSleepScheduleWindow() {
        val fakePrefs = FakeSharedPreferences()
        val preferences = KioskPreferences(fakePrefs)
        val warsaw = java.time.ZoneId.of("Europe/Warsaw")
        val insideSleepMillis = java.time.ZonedDateTime.of(2026, 12, 20, 23, 0, 0, 0, warsaw).toInstant().toEpochMilli()
        val outsideSleepMillis = java.time.ZonedDateTime.of(2026, 12, 20, 12, 0, 0, 0, warsaw).toInstant().toEpochMilli()

        preferences.keepScreenOn = true
        preferences.sleepScheduleEnabled = true
        preferences.sleepTimeMinutes = 22 * 60 + 30
        preferences.wakeTimeMinutes = 6 * 60

        assertTrue(preferences.isInSleepWindow(insideSleepMillis, warsaw))
        assertFalse(preferences.isInSleepWindow(outsideSleepMillis, warsaw))

        assertFalse(preferences.shouldKeepScreenOn(isChargerConnected = true, nowMillis = insideSleepMillis, zoneId = warsaw))
        assertFalse(preferences.shouldKeepScreenOn(KeepScreenOnPolicy.PLUGGED_AC, nowMillis = insideSleepMillis, zoneId = warsaw))

        assertTrue(preferences.shouldKeepScreenOn(isChargerConnected = true, nowMillis = outsideSleepMillis, zoneId = warsaw))
        assertTrue(preferences.shouldKeepScreenOn(KeepScreenOnPolicy.PLUGGED_AC, nowMillis = outsideSleepMillis, zoneId = warsaw))
        assertFalse(preferences.shouldKeepScreenOn(KeepScreenOnPolicy.PLUGGED_NONE, nowMillis = outsideSleepMillis, zoneId = warsaw))
    }

    private class FakeSharedPreferences : SharedPreferences {
        private val values = mutableMapOf<String, Any?>()

        override fun getAll(): MutableMap<String, *> = values.toMutableMap()

        override fun getString(key: String?, defValue: String?): String? =
            (values[key] as? String) ?: defValue

        @Suppress("UNCHECKED_CAST")
        override fun getStringSet(key: String?, defValues: MutableSet<String>?): MutableSet<String>? =
            (values[key] as? Set<String>)?.toMutableSet() ?: defValues

        override fun getInt(key: String?, defValue: Int): Int =
            (values[key] as? Int) ?: defValue

        override fun getLong(key: String?, defValue: Long): Long =
            (values[key] as? Long) ?: defValue

        override fun getFloat(key: String?, defValue: Float): Float =
            (values[key] as? Float) ?: defValue

        override fun getBoolean(key: String?, defValue: Boolean): Boolean =
            (values[key] as? Boolean) ?: defValue

        override fun contains(key: String?): Boolean = values.containsKey(key)

        override fun edit(): SharedPreferences.Editor = EditorImpl()

        override fun registerOnSharedPreferenceChangeListener(
            listener: SharedPreferences.OnSharedPreferenceChangeListener?
        ) = Unit

        override fun unregisterOnSharedPreferenceChangeListener(
            listener: SharedPreferences.OnSharedPreferenceChangeListener?
        ) = Unit

        private inner class EditorImpl : SharedPreferences.Editor {
            private val pending = mutableMapOf<String, Any?>()
            private var clearAll = false

            override fun putString(key: String?, value: String?): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }

            override fun putStringSet(key: String?, values: MutableSet<String>?): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = values?.toSet()
            }

            override fun putInt(key: String?, value: Int): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }

            override fun putLong(key: String?, value: Long): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }

            override fun putFloat(key: String?, value: Float): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }

            override fun putBoolean(key: String?, value: Boolean): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = value
            }

            override fun remove(key: String?): SharedPreferences.Editor = apply {
                if (key != null) pending[key] = null
            }

            override fun clear(): SharedPreferences.Editor = apply {
                clearAll = true
                pending.clear()
            }

            override fun commit(): Boolean {
                apply()
                return true
            }

            override fun apply() {
                if (clearAll) {
                    values.clear()
                }
                for ((k, v) in pending) {
                    if (v == null) {
                        values.remove(k)
                    } else {
                        values[k] = v
                    }
                }
            }
        }
    }
}
