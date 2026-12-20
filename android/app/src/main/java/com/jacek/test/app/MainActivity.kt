package com.jacek.test.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBars
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.core.content.ContextCompat
import com.jacek.test.app.data.AppLocaleManager
import com.jacek.test.app.data.KioskPreferences
import com.jacek.test.app.data.ThemeMode
import com.jacek.test.app.data.WebDataManager
import com.jacek.test.app.power.SleepScheduleManager
import com.jacek.test.app.power.SleepSchedulePolicy
import com.jacek.test.app.service.ScreenStateService
import com.jacek.test.app.ui.KioskActivity
import com.jacek.test.app.ui.MainConfigScreen
import com.jacek.test.app.ui.WebPreviewScreen
import com.jacek.test.app.ui.theme.TestAppTheme

class MainActivity : AppCompatActivity() {

    private lateinit var preferences: KioskPreferences

    private var hasOverlayPermission by mutableStateOf(false)
    private var hasNotificationPermission by mutableStateOf(false)
    private var hasExactAlarmPermission by mutableStateOf(true)
    private var isServiceRunning by mutableStateOf(false)
    private var autoStartOnBoot by mutableStateOf(KioskPreferences.DEFAULT_AUTO_START_ON_BOOT)
    private var currentUrl by mutableStateOf("")
    private var pageZoom by mutableIntStateOf(100)
    private var injectStatusBarPadding by mutableStateOf(true)
    private var restrictUrls by mutableStateOf(false)
    private var allowedDomains by mutableStateOf<Set<String>>(emptySet())
    private var keepScreenOn by mutableStateOf(KioskPreferences.DEFAULT_KEEP_SCREEN_ON)
    private var keepScreenOnWhenUnplugged by mutableStateOf(KioskPreferences.DEFAULT_KEEP_SCREEN_ON_WHEN_UNPLUGGED)
    private var sleepScheduleEnabled by mutableStateOf(SleepSchedulePolicy.DEFAULT_SLEEP_SCHEDULE_ENABLED)
    private var sleepTimeMinutes by mutableIntStateOf(SleepSchedulePolicy.DEFAULT_SLEEP_TIME_MINUTES)
    private var wakeTimeMinutes by mutableIntStateOf(SleepSchedulePolicy.DEFAULT_WAKE_TIME_MINUTES)
    private var showFloatingExit by mutableStateOf(true)
    private var currentThemeMode by mutableStateOf(ThemeMode.SYSTEM)
    private var selectedAppLanguageTag by mutableStateOf<String?>(null)
    private var appLocaleTag by mutableStateOf(AppLocaleManager.LANG_EN)

    private var currentScreen by mutableStateOf<Screen>(Screen.Config)

    sealed interface Screen {
        object Config : Screen
        object Preview : Screen
    }

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { isGranted ->
            hasNotificationPermission = isGranted
            if (isGranted && preferences.isServiceEnabled) {
                startKioskService()
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        preferences = KioskPreferences(this)
        val isSystemDark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val isDark = preferences.themeMode.isDark(isSystemDark)
        setTheme(if (isDark) R.style.Theme_TestAppIntegrator_Dark else R.style.Theme_TestAppIntegrator_Light)

        super.onCreate(savedInstanceState)
        loadPreferencesState()

        enableEdgeToEdge()

        setContent {
            val statusBarHeightDp = WindowInsets.statusBars.asPaddingValues().calculateTopPadding().value.toInt()
            val systemLocaleIntent = AppLocaleManager.createSystemAppLocaleSettingsIntent(this)

            TestAppTheme(themeMode = currentThemeMode) {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = MaterialTheme.colorScheme.background
                ) {
                    when (currentScreen) {
                        Screen.Config -> {
                            MainConfigScreen(
                                currentUrl = currentUrl,
                                pageZoom = pageZoom,
                                injectStatusBarPadding = injectStatusBarPadding,
                                restrictUrls = restrictUrls,
                                allowedDomains = allowedDomains,
                                themeMode = currentThemeMode,
                                selectedAppLanguageTag = selectedAppLanguageTag,
                                effectiveLanguageTag = appLocaleTag,
                                usesSystemLanguageSettings = systemLocaleIntent != null,
                                hasOverlayPermission = hasOverlayPermission,
                                hasNotificationPermission = hasNotificationPermission,
                                hasExactAlarmPermission = hasExactAlarmPermission,
                                showExactAlarmPermissionRow = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && keepScreenOn && sleepScheduleEnabled,
                                isServiceRunning = isServiceRunning,
                                autoStartOnBoot = autoStartOnBoot,
                                keepScreenOn = keepScreenOn,
                                keepScreenOnWhenUnplugged = keepScreenOnWhenUnplugged,
                                sleepScheduleEnabled = sleepScheduleEnabled,
                                sleepTimeMinutes = sleepTimeMinutes,
                                wakeTimeMinutes = wakeTimeMinutes,
                                showFloatingExit = showFloatingExit,
                                onSaveUrl = { newUrl ->
                                    preferences.kioskUrl = newUrl
                                    currentUrl = preferences.kioskUrl
                                    Toast.makeText(this, getString(R.string.toast_url_saved), Toast.LENGTH_SHORT).show()
                                },
                                onChangeZoom = { newZoom ->
                                    preferences.pageZoom = newZoom
                                    pageZoom = newZoom
                                },
                                onChangeThemeMode = { newMode ->
                                    preferences.themeMode = newMode
                                    currentThemeMode = newMode
                                    recreate()
                                },
                                onOpenSystemLanguageSettings = {
                                    AppLocaleManager.createSystemAppLocaleSettingsIntent(this)?.let { intent ->
                                        startActivity(intent)
                                    }
                                },
                                onSelectAppLanguage = { tag ->
                                    AppLocaleManager.setAppLanguageTag(tag)
                                    selectedAppLanguageTag = AppLocaleManager.getSelectedAppLanguageTag()
                                    appLocaleTag = AppLocaleManager.getEffectiveLanguageTag(this)
                                },
                                onToggleStatusBarPadding = { enabled ->
                                    preferences.injectStatusBarPadding = enabled
                                    injectStatusBarPadding = enabled
                                },
                                onToggleRestrictUrls = { enabled ->
                                    preferences.restrictUrls = enabled
                                    restrictUrls = enabled
                                },
                                onAddAllowedDomain = { domain ->
                                    val updated = allowedDomains + domain
                                    preferences.allowedDomains = updated
                                    allowedDomains = updated
                                },
                                onRemoveAllowedDomain = { domain ->
                                    val updated = allowedDomains - domain
                                    preferences.allowedDomains = updated
                                    allowedDomains = updated
                                },
                                onRequestOverlayPermission = { requestOverlayPermission() },
                                onRequestNotificationPermission = { requestNotificationPermission() },
                                onRequestExactAlarmPermission = { requestExactAlarmPermission() },
                                onToggleService = { enabled ->
                                    preferences.isServiceEnabled = enabled
                                    if (enabled) {
                                        if (!Settings.canDrawOverlays(this)) {
                                            requestOverlayPermission()
                                        } else {
                                            startKioskService()
                                        }
                                    } else {
                                        stopKioskService()
                                    }
                                },
                                onToggleAutoStartOnBoot = { enabled ->
                                    preferences.autoStartOnBoot = enabled
                                    autoStartOnBoot = enabled
                                },
                                onToggleKeepScreenOn = { enabled ->
                                    preferences.keepScreenOn = enabled
                                    keepScreenOn = enabled
                                    SleepScheduleManager.syncSchedule(this)
                                    SleepScheduleManager.broadcastEvaluate(this)
                                },
                                onToggleKeepScreenOnWhenUnplugged = { enabled ->
                                    preferences.keepScreenOnWhenUnplugged = enabled
                                    keepScreenOnWhenUnplugged = enabled
                                    SleepScheduleManager.broadcastEvaluate(this)
                                },
                                onToggleSleepSchedule = { enabled ->
                                    preferences.sleepScheduleEnabled = enabled
                                    sleepScheduleEnabled = enabled
                                    SleepScheduleManager.syncSchedule(this)
                                    SleepScheduleManager.broadcastEvaluate(this)
                                },
                                onChangeSleepTimeMinutes = { minutes ->
                                    preferences.sleepTimeMinutes = minutes
                                    sleepTimeMinutes = preferences.sleepTimeMinutes
                                    SleepScheduleManager.syncSchedule(this)
                                    SleepScheduleManager.broadcastEvaluate(this)
                                },
                                onChangeWakeTimeMinutes = { minutes ->
                                    preferences.wakeTimeMinutes = minutes
                                    wakeTimeMinutes = preferences.wakeTimeMinutes
                                    SleepScheduleManager.syncSchedule(this)
                                    SleepScheduleManager.broadcastEvaluate(this)
                                },
                                onToggleShowFloatingExit = { enabled ->
                                    preferences.showFloatingExit = enabled
                                    showFloatingExit = enabled
                                },
                                onOpenWebpage = { currentScreen = Screen.Preview },
                                onLaunchKioskDirectly = { launchKioskDirectly() },
                                onClearWebCache = {
                                    WebDataManager.clearWebCache(this@MainActivity) {
                                        Toast.makeText(
                                            this@MainActivity,
                                            getString(R.string.toast_web_cache_cleared),
                                            Toast.LENGTH_SHORT
                                        ).show()
                                    }
                                },
                                onClearWebAppData = {
                                    WebDataManager.clearWebAppData(this@MainActivity) {
                                        Toast.makeText(
                                            this@MainActivity,
                                            getString(R.string.toast_web_app_data_cleared),
                                            Toast.LENGTH_SHORT
                                        ).show()
                                    }
                                }
                            )
                        }
                        Screen.Preview -> {
                            WebPreviewScreen(
                                url = currentUrl,
                                pageZoom = pageZoom,
                                injectStatusBarPadding = injectStatusBarPadding,
                                statusBarHeightDp = statusBarHeightDp,
                                themeMode = currentThemeMode,
                                appLocaleTag = appLocaleTag,
                                isUrlAllowed = { targetUrl -> preferences.isUrlAllowed(targetUrl) },
                                onBack = { currentScreen = Screen.Config }
                            )
                        }
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        checkPermissions()
        loadPreferencesState()
        SleepScheduleManager.syncSchedule(this)
        if (preferences.isServiceEnabled && hasOverlayPermission && hasNotificationPermission) {
            startKioskService()
        }
    }

    private fun loadPreferencesState() {
        currentUrl = preferences.kioskUrl
        pageZoom = preferences.pageZoom
        injectStatusBarPadding = preferences.injectStatusBarPadding
        restrictUrls = preferences.restrictUrls
        allowedDomains = preferences.allowedDomains
        keepScreenOn = preferences.keepScreenOn
        keepScreenOnWhenUnplugged = preferences.keepScreenOnWhenUnplugged
        sleepScheduleEnabled = preferences.sleepScheduleEnabled
        sleepTimeMinutes = preferences.sleepTimeMinutes
        wakeTimeMinutes = preferences.wakeTimeMinutes
        showFloatingExit = preferences.showFloatingExit
        currentThemeMode = preferences.themeMode
        isServiceRunning = preferences.isServiceEnabled
        autoStartOnBoot = preferences.autoStartOnBoot
        selectedAppLanguageTag = AppLocaleManager.getSelectedAppLanguageTag()
        appLocaleTag = AppLocaleManager.getEffectiveLanguageTag(this)
    }

    private fun checkPermissions() {
        hasOverlayPermission = Settings.canDrawOverlays(this)
        hasNotificationPermission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
        hasExactAlarmPermission = SleepScheduleManager.canScheduleExactAlarms(this)
    }

    private fun requestOverlayPermission() {
        val intent = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:$packageName")
        )
        startActivity(intent)
    }

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun requestExactAlarmPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val intent = Intent(
                Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                Uri.parse("package:$packageName")
            )
            startActivity(intent)
        }
    }

    private fun startKioskService() {
        if (!Settings.canDrawOverlays(this)) {
            Toast.makeText(this, getString(R.string.toast_overlay_permission_required), Toast.LENGTH_SHORT).show()
            return
        }
        val intent = Intent(this, ScreenStateService::class.java)
        ContextCompat.startForegroundService(this, intent)
        isServiceRunning = true
    }

    private fun stopKioskService() {
        val intent = Intent(this, ScreenStateService::class.java)
        stopService(intent)
        isServiceRunning = false
    }

    private fun launchKioskDirectly() {
        val intent = Intent(this, KioskActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        startActivity(intent)
    }
}
