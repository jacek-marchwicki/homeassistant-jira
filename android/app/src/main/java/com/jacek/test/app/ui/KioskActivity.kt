package com.jacek.test.app.ui

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.os.BatteryManager
import android.os.Bundle
import android.util.Log
import android.view.WindowManager
import android.webkit.WebView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.activity.addCallback
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.LockOpen
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ElevatedButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import com.jacek.test.app.R
import com.jacek.test.app.data.AppLocaleManager
import com.jacek.test.app.data.KioskPreferences
import com.jacek.test.app.data.ThemeMode
import com.jacek.test.app.power.KeepScreenOnPolicy
import com.jacek.test.app.power.SleepScheduleManager
import com.jacek.test.app.ui.components.ModernKioskWebView
import com.jacek.test.app.ui.theme.TestAppTheme

private const val TAG = "KioskActivity"

class KioskActivity : AppCompatActivity() {

    private lateinit var preferences: KioskPreferences
    private var webView: WebView? = null
    private var currentThemeMode by mutableStateOf(ThemeMode.SYSTEM)
    private var currentAppLocaleTag by mutableStateOf(AppLocaleManager.LANG_EN)
    private var isChargerConnected: Boolean = false
    private var powerReceiver: BroadcastReceiver? = null
    private var sleepScheduleReceiver: BroadcastReceiver? = null
    private var pendingWakeScreenReset: Boolean = false

    override fun onCreate(savedInstanceState: Bundle?) {
        preferences = KioskPreferences(this)
        currentThemeMode = preferences.themeMode
        currentAppLocaleTag = AppLocaleManager.getEffectiveLanguageTag(this)
        val isSystemDark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val isDark = currentThemeMode.isDark(isSystemDark)
        setTheme(if (isDark) R.style.Theme_TestAppIntegrator_Dark else R.style.Theme_TestAppIntegrator_Light)

        super.onCreate(savedInstanceState)

        // Show when locked (Android 8.1+ / Android 16+)
        setShowWhenLocked(true)

        currentAppLocaleTag = AppLocaleManager.getEffectiveLanguageTag(this)
        isChargerConnected = readInitialChargerState()

        // Only allow turning screen on when explicitly launched by a wake-up schedule transition.
        applyWakeIntentIfRequested(intent)
        updateKeepScreenOnFlag("onCreate")

        enableEdgeToEdge()

        ViewCompat.setOnApplyWindowInsetsListener(window.decorView) { v, insets ->
            val applied = ViewCompat.onApplyWindowInsets(v, insets)
            webView?.let { wv ->
                insets.toWindowInsets()?.let { rawInsets ->
                    wv.dispatchApplyWindowInsets(rawInsets)
                }
            }
            applied
        }

        // Handle physical back button / back gesture
        onBackPressedDispatcher.addCallback(this) {
            val wv = webView
            if (wv != null && wv.canGoBack()) {
                wv.goBack()
            } else {
                unlockAndExit()
            }
        }

        setContent {
            val statusBarHeightDp = WindowInsets.statusBars.asPaddingValues().calculateTopPadding().value.toInt()
            val navBarHeightDp = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding().value.toInt()
            val layoutDir = LocalLayoutDirection.current
            val cutoutLeftDp = WindowInsets.displayCutout.asPaddingValues().calculateLeftPadding(layoutDir).value.toInt()
            val cutoutRightDp = WindowInsets.displayCutout.asPaddingValues().calculateRightPadding(layoutDir).value.toInt()
            val isDark = currentThemeMode.isDark(isSystemInDarkTheme())

            TestAppTheme(themeMode = currentThemeMode) {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = MaterialTheme.colorScheme.background
                ) {
                    KioskScreen(
                        url = preferences.kioskUrl,
                        pageZoom = preferences.pageZoom,
                        injectStatusBarPadding = preferences.injectStatusBarPadding,
                        statusBarHeightDp = statusBarHeightDp,
                        navBarHeightDp = navBarHeightDp,
                        cutoutLeftDp = cutoutLeftDp,
                        cutoutRightDp = cutoutRightDp,
                        isDark = isDark,
                        appLocaleTag = currentAppLocaleTag,
                        showFloatingExit = preferences.showFloatingExit,
                        isUrlAllowed = { targetUrl -> preferences.isUrlAllowed(targetUrl) },
                        onBlockedUrl = { blockedUrl ->
                            Toast.makeText(
                                this,
                                getString(R.string.toast_navigation_blocked_policy, blockedUrl),
                                Toast.LENGTH_SHORT
                            ).show()
                        },
                        onWebViewCreated = { wv -> webView = wv },
                        onUnlockClicked = { unlockAndExit() },
                        onReloadClicked = { webView?.reload() }
                    )
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        isChargerConnected = readInitialChargerState()
        applyWakeIntentIfRequested(intent)
        updateKeepScreenOnFlag("onNewIntent")
    }

    override fun onStart() {
        super.onStart()
        currentAppLocaleTag = AppLocaleManager.getEffectiveLanguageTag(this)
        isChargerConnected = readInitialChargerState()
        updateKeepScreenOnFlag("onStart")
        registerPowerReceiver()
        registerSleepScheduleReceiver()
    }

    override fun onResume() {
        super.onResume()
        val newMode = preferences.themeMode
        if (newMode != currentThemeMode) {
            currentThemeMode = newMode
            val isSystemDark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
            val isDark = newMode.isDark(isSystemDark)
            setTheme(if (isDark) R.style.Theme_TestAppIntegrator_Dark else R.style.Theme_TestAppIntegrator_Light)
        }
        currentAppLocaleTag = AppLocaleManager.getEffectiveLanguageTag(this)
        isChargerConnected = readInitialChargerState()
        updateKeepScreenOnFlag("onResume")
        if (pendingWakeScreenReset) {
            pendingWakeScreenReset = false
            window.decorView.post {
                setTurnScreenOn(false)
            }
        }
    }

    override fun onStop() {
        unregisterPowerReceiver()
        unregisterSleepScheduleReceiver()
        super.onStop()
    }

    private fun applyWakeIntentIfRequested(launchIntent: Intent?) {
        val wakeRequested = launchIntent?.getBooleanExtra(SleepScheduleManager.EXTRA_WAKE_SCREEN, false) == true
        if (wakeRequested) {
            launchIntent?.removeExtra(SleepScheduleManager.EXTRA_WAKE_SCREEN)
        }
        val shouldKeepOn = preferences.shouldKeepScreenOn(isChargerConnected = isChargerConnected)
        if (wakeRequested && shouldKeepOn) {
            setTurnScreenOn(true)
            pendingWakeScreenReset = true
            Log.i(TAG, "Temporarily enabling setTurnScreenOn(true) for scheduled wake-up")
        } else {
            setTurnScreenOn(false)
            pendingWakeScreenReset = false
        }
    }

    private fun readInitialChargerState(): Boolean {
        val batteryStatus = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val pluggedFlags = batteryStatus?.getIntExtra(
            BatteryManager.EXTRA_PLUGGED,
            KeepScreenOnPolicy.PLUGGED_NONE
        ) ?: KeepScreenOnPolicy.PLUGGED_NONE
        return KeepScreenOnPolicy.isChargerConnected(pluggedFlags)
    }

    private fun registerPowerReceiver() {
        if (powerReceiver != null) return

        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_POWER_CONNECTED)
            addAction(Intent.ACTION_POWER_DISCONNECTED)
            addAction(Intent.ACTION_BATTERY_CHANGED)
        }

        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent?) {
                when (intent?.action) {
                    Intent.ACTION_POWER_CONNECTED -> {
                        isChargerConnected = true
                        updateKeepScreenOnFlag("ACTION_POWER_CONNECTED")
                    }
                    Intent.ACTION_POWER_DISCONNECTED -> {
                        isChargerConnected = false
                        updateKeepScreenOnFlag("ACTION_POWER_DISCONNECTED")
                    }
                    Intent.ACTION_BATTERY_CHANGED -> {
                        val pluggedFlags = intent.getIntExtra(
                            BatteryManager.EXTRA_PLUGGED,
                            KeepScreenOnPolicy.PLUGGED_NONE
                        )
                        isChargerConnected = KeepScreenOnPolicy.isChargerConnected(pluggedFlags)
                        updateKeepScreenOnFlag("ACTION_BATTERY_CHANGED(plugged=$pluggedFlags)")
                    }
                }
            }
        }

        ContextCompat.registerReceiver(
            this,
            receiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        powerReceiver = receiver
    }

    private fun unregisterPowerReceiver() {
        val receiver = powerReceiver ?: return
        powerReceiver = null
        try {
            unregisterReceiver(receiver)
        } catch (e: IllegalArgumentException) {
            Log.w(TAG, "Power receiver already unregistered: ${e.message}")
        }
    }

    private fun registerSleepScheduleReceiver() {
        if (sleepScheduleReceiver != null) return

        val filter = IntentFilter().apply {
            addAction(SleepScheduleManager.ACTION_SLEEP_SCHEDULE_EVALUATE)
            addAction(Intent.ACTION_TIME_TICK)
        }

        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent?) {
                updateKeepScreenOnFlag(intent?.action ?: "sleep_schedule_evaluate")
            }
        }

        ContextCompat.registerReceiver(
            this,
            receiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        sleepScheduleReceiver = receiver
    }

    private fun unregisterSleepScheduleReceiver() {
        val receiver = sleepScheduleReceiver ?: return
        sleepScheduleReceiver = null
        try {
            unregisterReceiver(receiver)
        } catch (e: IllegalArgumentException) {
            Log.w(TAG, "Sleep schedule receiver already unregistered: ${e.message}")
        }
    }

    private fun updateKeepScreenOnFlag(reason: String) {
        val keepScreenOn = preferences.keepScreenOn
        val keepWhenUnplugged = preferences.keepScreenOnWhenUnplugged
        val sleepEnabled = preferences.sleepScheduleEnabled
        val inSleepWindow = if (sleepEnabled) preferences.isInSleepWindow() else false
        val shouldKeepOn = preferences.shouldKeepScreenOn(isChargerConnected = isChargerConnected)
        val currentlySet =
            (window.attributes.flags and WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) != 0

        if (shouldKeepOn && !currentlySet) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            Log.i(
                TAG,
                "FLAG_KEEP_SCREEN_ON enabled [$reason] (keepScreenOn=$keepScreenOn, keepWhenUnplugged=$keepWhenUnplugged, chargerConnected=$isChargerConnected, sleepEnabled=$sleepEnabled, inSleepWindow=$inSleepWindow)"
            )
        } else if (!shouldKeepOn && currentlySet) {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            Log.i(
                TAG,
                "FLAG_KEEP_SCREEN_ON cleared [$reason] (keepScreenOn=$keepScreenOn, keepWhenUnplugged=$keepWhenUnplugged, chargerConnected=$isChargerConnected, sleepEnabled=$sleepEnabled, inSleepWindow=$inSleepWindow)"
            )
        }
    }

    private fun unlockAndExit() {
        Log.d(TAG, "Requesting keyguard dismissal (bouncer)")
        val keyguardManager = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        if (keyguardManager == null || !keyguardManager.isKeyguardLocked) {
            Log.i(TAG, "Keyguard is not locked or manager unavailable. Finishing KioskActivity.")
            finish()
            return
        }

        keyguardManager.requestDismissKeyguard(
            this,
            object : KeyguardManager.KeyguardDismissCallback() {
                override fun onDismissSucceeded() {
                    super.onDismissSucceeded()
                    Log.i(TAG, "Keyguard dismiss succeeded. Exiting KioskActivity.")
                    finish()
                }

                override fun onDismissCancelled() {
                    super.onDismissCancelled()
                    Log.i(TAG, "Keyguard dismiss cancelled by user. Staying in KioskActivity.")
                }

                override fun onDismissError() {
                    super.onDismissError()
                    Log.e(TAG, "Keyguard dismiss encountered an error. Finishing.")
                    finish()
                }
            }
        )
    }
}

@Composable
fun KioskScreen(
    url: String,
    pageZoom: Int,
    injectStatusBarPadding: Boolean,
    statusBarHeightDp: Int,
    navBarHeightDp: Int = 0,
    cutoutLeftDp: Int = 0,
    cutoutRightDp: Int = 0,
    isDark: Boolean = false,
    appLocaleTag: String = AppLocaleManager.LANG_EN,
    showFloatingExit: Boolean,
    isUrlAllowed: (String) -> Boolean,
    onBlockedUrl: (String) -> Unit,
    onWebViewCreated: (WebView) -> Unit,
    onUnlockClicked: () -> Unit,
    onReloadClicked: () -> Unit
) {
    Box(modifier = Modifier.fillMaxSize()) {
        ModernKioskWebView(
            url = url,
            pageZoom = pageZoom,
            injectStatusBarPadding = injectStatusBarPadding,
            statusBarHeightDp = statusBarHeightDp,
            navBarHeightDp = navBarHeightDp,
            cutoutLeftDp = cutoutLeftDp,
            cutoutRightDp = cutoutRightDp,
            isDark = isDark,
            appLocaleTag = appLocaleTag,
            isUrlAllowed = isUrlAllowed,
            onBlockedUrl = onBlockedUrl,
            modifier = Modifier.fillMaxSize(),
            onWebViewCreated = onWebViewCreated
        )

        AnimatedVisibility(
            visible = showFloatingExit,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .navigationBarsPadding()
                .imePadding()
                .padding(16.dp)
        ) {
            Row(
                modifier = Modifier
                    .background(
                        color = MaterialTheme.colorScheme.surface.copy(alpha = 0.85f),
                        shape = RoundedCornerShape(24.dp)
                    )
                    .padding(horizontal = 8.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                FilledTonalButton(
                    onClick = onReloadClicked,
                    shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = MaterialTheme.colorScheme.secondaryContainer
                    )
                ) {
                    Icon(
                        imageVector = Icons.Default.Refresh,
                        contentDescription = stringResource(R.string.kiosk_reload_cd)
                    )
                }

                ElevatedButton(
                    onClick = onUnlockClicked,
                    shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.elevatedButtonColors(
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary
                    )
                ) {
                    Icon(
                        imageVector = Icons.Default.LockOpen,
                        contentDescription = null
                    )
                    Text(
                        text = stringResource(R.string.kiosk_unlock),
                        modifier = Modifier.padding(start = 6.dp)
                    )
                }
            }
        }
    }
}
