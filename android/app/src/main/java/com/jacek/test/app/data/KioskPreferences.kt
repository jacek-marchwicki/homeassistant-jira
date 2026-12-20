package com.jacek.test.app.data

import android.content.Context
import android.content.SharedPreferences
import com.jacek.test.app.power.KeepScreenOnPolicy
import com.jacek.test.app.power.SleepSchedulePolicy
import java.net.URI
import java.time.ZoneId

data class BootPreferencesSnapshot(
    val autoStartOnBoot: Boolean,
    val isServiceEnabled: Boolean,
    val hasConfiguredUrl: Boolean,
    val kioskUrl: String
)

class KioskPreferences internal constructor(
    private val prefs: SharedPreferences,
    private val deviceProtectedPrefs: SharedPreferences? = null
) {

    constructor(context: Context) : this(
        prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE),
        deviceProtectedPrefs = openDeviceProtectedPrefs(context)
    )

    init {
        syncDeviceProtectedPreferences()
    }

    val hasConfiguredUrl: Boolean
        get() = !prefs.getString(KEY_KIOSK_URL, null).isNullOrBlank()

    var kioskUrl: String
        get() = prefs.getString(KEY_KIOSK_URL, DEFAULT_URL) ?: DEFAULT_URL
        set(value) {
            val normalized = normalizeUrl(value)
            prefs.edit().putString(KEY_KIOSK_URL, normalized).apply()
            syncDeviceProtectedPreferences()
        }

    var isServiceEnabled: Boolean
        get() = prefs.getBoolean(KEY_SERVICE_ENABLED, false)
        set(value) {
            prefs.edit().putBoolean(KEY_SERVICE_ENABLED, value).apply()
            syncDeviceProtectedPreferences()
        }

    var autoStartOnBoot: Boolean
        get() = prefs.getBoolean(KEY_AUTO_START_ON_BOOT, DEFAULT_AUTO_START_ON_BOOT)
        set(value) {
            prefs.edit().putBoolean(KEY_AUTO_START_ON_BOOT, value).apply()
            syncDeviceProtectedPreferences()
        }

    fun toBootSnapshot(): BootPreferencesSnapshot = readBootSnapshot(prefs)

    private fun syncDeviceProtectedPreferences() {
        val de = deviceProtectedPrefs ?: return
        val editor = de.edit()
            .putBoolean(KEY_AUTO_START_ON_BOOT, autoStartOnBoot)
            .putBoolean(KEY_SERVICE_ENABLED, isServiceEnabled)
        val rawUrl = prefs.getString(KEY_KIOSK_URL, null)
        if (!rawUrl.isNullOrBlank()) {
            editor.putString(KEY_KIOSK_URL, rawUrl)
        } else {
            editor.remove(KEY_KIOSK_URL)
        }
        editor.apply()
    }

    var keepScreenOn: Boolean
        get() = prefs.getBoolean(KEY_KEEP_SCREEN_ON, DEFAULT_KEEP_SCREEN_ON)
        set(value) {
            prefs.edit().putBoolean(KEY_KEEP_SCREEN_ON, value).apply()
        }

    var keepScreenOnWhenUnplugged: Boolean
        get() = prefs.getBoolean(
            KEY_KEEP_SCREEN_ON_WHEN_UNPLUGGED,
            DEFAULT_KEEP_SCREEN_ON_WHEN_UNPLUGGED
        )
        set(value) {
            prefs.edit().putBoolean(KEY_KEEP_SCREEN_ON_WHEN_UNPLUGGED, value).apply()
        }

    var sleepScheduleEnabled: Boolean
        get() = prefs.getBoolean(
            KEY_SLEEP_SCHEDULE_ENABLED,
            SleepSchedulePolicy.DEFAULT_SLEEP_SCHEDULE_ENABLED
        )
        set(value) {
            prefs.edit().putBoolean(KEY_SLEEP_SCHEDULE_ENABLED, value).apply()
        }

    var sleepTimeMinutes: Int
        get() = SleepSchedulePolicy.clampMinutesOfDay(
            prefs.getInt(KEY_SLEEP_TIME_MINUTES, SleepSchedulePolicy.DEFAULT_SLEEP_TIME_MINUTES)
        )
        set(value) {
            prefs.edit()
                .putInt(KEY_SLEEP_TIME_MINUTES, SleepSchedulePolicy.clampMinutesOfDay(value))
                .apply()
        }

    var wakeTimeMinutes: Int
        get() = SleepSchedulePolicy.clampMinutesOfDay(
            prefs.getInt(KEY_WAKE_TIME_MINUTES, SleepSchedulePolicy.DEFAULT_WAKE_TIME_MINUTES)
        )
        set(value) {
            prefs.edit()
                .putInt(KEY_WAKE_TIME_MINUTES, SleepSchedulePolicy.clampMinutesOfDay(value))
                .apply()
        }

    var showFloatingExit: Boolean
        get() = prefs.getBoolean(KEY_SHOW_FLOATING_EXIT, true)
        set(value) {
            prefs.edit().putBoolean(KEY_SHOW_FLOATING_EXIT, value).apply()
        }

    var pageZoom: Int
        get() = prefs.getInt(KEY_PAGE_ZOOM, DEFAULT_PAGE_ZOOM).coerceIn(MIN_ZOOM, MAX_ZOOM)
        set(value) {
            val clamped = value.coerceIn(MIN_ZOOM, MAX_ZOOM)
            prefs.edit().putInt(KEY_PAGE_ZOOM, clamped).apply()
        }

    var injectStatusBarPadding: Boolean
        get() = prefs.getBoolean(KEY_INJECT_STATUS_BAR_PADDING, true)
        set(value) {
            prefs.edit().putBoolean(KEY_INJECT_STATUS_BAR_PADDING, value).apply()
        }

    var restrictUrls: Boolean
        get() = prefs.getBoolean(KEY_RESTRICT_URLS, false)
        set(value) {
            prefs.edit().putBoolean(KEY_RESTRICT_URLS, value).apply()
        }

    var allowedDomains: Set<String>
        get() = prefs.getStringSet(KEY_ALLOWED_DOMAINS, emptySet()) ?: emptySet()
        set(value) {
            prefs.edit().putStringSet(KEY_ALLOWED_DOMAINS, value).apply()
        }

    var themeMode: ThemeMode
        get() = ThemeMode.fromValue(prefs.getString(KEY_THEME_MODE, ThemeMode.SYSTEM.value))
        set(value) {
            prefs.edit().putString(KEY_THEME_MODE, value.value).apply()
        }

    fun isUrlAllowed(targetUrl: String): Boolean {
        return isUrlAllowed(
            targetUrl = targetUrl,
            kioskUrl = kioskUrl,
            restrictUrls = restrictUrls,
            allowedDomains = allowedDomains
        )
    }

    fun isInSleepWindow(
        nowMillis: Long = System.currentTimeMillis(),
        zoneId: ZoneId = ZoneId.systemDefault()
    ): Boolean {
        return SleepSchedulePolicy.isInSleepWindow(
            nowMillis = nowMillis,
            zoneId = zoneId,
            sleepTimeMinutes = sleepTimeMinutes,
            wakeTimeMinutes = wakeTimeMinutes
        )
    }

    fun shouldKeepScreenOn(
        isChargerConnected: Boolean,
        nowMillis: Long = System.currentTimeMillis(),
        zoneId: ZoneId = ZoneId.systemDefault()
    ): Boolean {
        val scheduleActive = sleepScheduleEnabled
        val inSleep = if (scheduleActive) isInSleepWindow(nowMillis, zoneId) else false
        return KeepScreenOnPolicy.shouldKeepScreenOn(
            keepScreenOn = keepScreenOn,
            keepScreenOnWhenUnplugged = keepScreenOnWhenUnplugged,
            isChargerConnected = isChargerConnected,
            sleepScheduleEnabled = scheduleActive,
            isInSleepWindow = inSleep
        )
    }

    fun shouldKeepScreenOn(
        pluggedFlags: Int,
        nowMillis: Long = System.currentTimeMillis(),
        zoneId: ZoneId = ZoneId.systemDefault()
    ): Boolean = shouldKeepScreenOn(
        isChargerConnected = KeepScreenOnPolicy.isChargerConnected(pluggedFlags),
        nowMillis = nowMillis,
        zoneId = zoneId
    )

    companion object {
        const val PREFS_NAME = "kiosk_preferences"
        const val DEVICE_PROTECTED_PREFS_NAME = "kiosk_boot_preferences"
        const val KEY_KIOSK_URL = "kiosk_url"
        const val KEY_SERVICE_ENABLED = "service_enabled"
        const val KEY_AUTO_START_ON_BOOT = "auto_start_on_boot"
        const val KEY_KEEP_SCREEN_ON = "keep_screen_on"
        const val KEY_KEEP_SCREEN_ON_WHEN_UNPLUGGED = "keep_screen_on_when_unplugged"
        const val KEY_SLEEP_SCHEDULE_ENABLED = "sleep_schedule_enabled"
        const val KEY_SLEEP_TIME_MINUTES = "sleep_time_minutes"
        const val KEY_WAKE_TIME_MINUTES = "wake_time_minutes"
        const val KEY_SHOW_FLOATING_EXIT = "show_floating_exit"
        const val KEY_PAGE_ZOOM = "page_zoom"
        const val KEY_INJECT_STATUS_BAR_PADDING = "inject_status_bar_padding"
        const val KEY_RESTRICT_URLS = "restrict_urls"
        const val KEY_ALLOWED_DOMAINS = "allowed_domains"
        const val KEY_THEME_MODE = "theme_mode"

        const val DEFAULT_URL = "https://www.google.com"
        const val DEFAULT_AUTO_START_ON_BOOT = true
        const val DEFAULT_KEEP_SCREEN_ON = true
        const val DEFAULT_KEEP_SCREEN_ON_WHEN_UNPLUGGED = false
        const val DEFAULT_PAGE_ZOOM = 100
        const val MIN_ZOOM = 50
        const val MAX_ZOOM = 250

        fun readBootSnapshot(sharedPreferences: SharedPreferences): BootPreferencesSnapshot {
            val rawUrl = sharedPreferences.getString(KEY_KIOSK_URL, null)
            val hasConfiguredUrl = !rawUrl.isNullOrBlank()
            val resolvedUrl = if (hasConfiguredUrl) rawUrl!! else DEFAULT_URL
            return BootPreferencesSnapshot(
                autoStartOnBoot = sharedPreferences.getBoolean(
                    KEY_AUTO_START_ON_BOOT,
                    DEFAULT_AUTO_START_ON_BOOT
                ),
                isServiceEnabled = sharedPreferences.getBoolean(KEY_SERVICE_ENABLED, false),
                hasConfiguredUrl = hasConfiguredUrl,
                kioskUrl = resolvedUrl
            )
        }

        private fun openDeviceProtectedPrefs(context: Context): SharedPreferences? {
            return try {
                context.applicationContext
                    .createDeviceProtectedStorageContext()
                    .getSharedPreferences(DEVICE_PROTECTED_PREFS_NAME, Context.MODE_PRIVATE)
            } catch (_: Exception) {
                null
            }
        }

        fun readDeviceProtectedBootSnapshot(context: Context): BootPreferencesSnapshot {
            val dePrefs = openDeviceProtectedPrefs(context)
            return if (dePrefs != null) {
                readBootSnapshot(dePrefs)
            } else {
                BootPreferencesSnapshot(
                    autoStartOnBoot = DEFAULT_AUTO_START_ON_BOOT,
                    isServiceEnabled = false,
                    hasConfiguredUrl = false,
                    kioskUrl = DEFAULT_URL
                )
            }
        }

        fun normalizeUrl(input: String): String {
            val trimmed = input.trim()
            if (trimmed.isEmpty()) {
                return DEFAULT_URL
            }
            if (trimmed.startsWith("http://", ignoreCase = true) ||
                trimmed.startsWith("https://", ignoreCase = true)
            ) {
                return trimmed
            }
            val isLocal = trimmed.endsWith(".local", ignoreCase = true) ||
                trimmed.contains(".local:", ignoreCase = true) ||
                trimmed.startsWith("localhost", ignoreCase = true) ||
                trimmed.startsWith("192.168.") ||
                trimmed.startsWith("10.") ||
                trimmed.startsWith("172.") ||
                trimmed.contains(":8123")

            return if (isLocal) {
                "http://$trimmed"
            } else {
                "https://$trimmed"
            }
        }

        fun extractHost(url: String): String {
            val clean = url.trim()
            return try {
                val uri = URI(clean)
                val host = uri.host
                if (!host.isNullOrEmpty()) {
                    host.lowercase()
                } else {
                    fallbackHostExtraction(clean)
                }
            } catch (e: Exception) {
                fallbackHostExtraction(clean)
            }
        }

        private fun fallbackHostExtraction(url: String): String {
            return url.substringAfter("://")
                .substringBefore("/")
                .substringBefore(":")
                .trim()
                .lowercase()
        }

        fun isUrlAllowed(
            targetUrl: String,
            kioskUrl: String,
            restrictUrls: Boolean,
            allowedDomains: Set<String>
        ): Boolean {
            if (!restrictUrls) return true

            val targetHost = extractHost(targetUrl)
            if (targetHost.isEmpty()) return false

            // Configured Kiosk URL host is always allowed
            val kioskHost = extractHost(kioskUrl)
            if (kioskHost.isNotEmpty() && matchesDomain(targetHost, kioskHost)) {
                return true
            }

            // Check custom allowed domains
            for (domain in allowedDomains) {
                val cleanDomain = domain.trim()
                    .removePrefix("http://")
                    .removePrefix("https://")
                    .substringBefore("/")
                    .substringBefore(":")
                    .lowercase()
                if (cleanDomain.isNotEmpty() && matchesDomain(targetHost, cleanDomain)) {
                    return true
                }
            }

            return false
        }

        private fun matchesDomain(targetHost: String, allowedDomain: String): Boolean {
            return targetHost == allowedDomain || targetHost.endsWith(".$allowedDomain")
        }
    }
}

enum class ThemeMode(val value: String) {
    SYSTEM("system"),
    LIGHT("light"),
    DARK("dark");

    fun isDark(systemDark: Boolean): Boolean = when (this) {
        SYSTEM -> systemDark
        LIGHT -> false
        DARK -> true
    }

    companion object {
        fun fromValue(value: String?): ThemeMode {
            return entries.firstOrNull { it.value.equals(value, ignoreCase = true) } ?: SYSTEM
        }
    }
}
