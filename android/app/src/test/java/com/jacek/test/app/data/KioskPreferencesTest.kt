package com.jacek.test.app.data

import android.content.SharedPreferences
import com.jacek.test.app.power.KeepScreenOnPolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KioskPreferencesTest {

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
