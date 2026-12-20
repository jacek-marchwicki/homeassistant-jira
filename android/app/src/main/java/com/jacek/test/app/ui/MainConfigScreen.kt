package com.jacek.test.app.ui

import android.text.format.DateFormat
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccessTime
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Bedtime
import androidx.compose.material.icons.filled.Cached
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.DeleteForever
import androidx.compose.material.icons.filled.Language
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.OpenInBrowser
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.WbSunny
import androidx.compose.material.icons.filled.ZoomIn
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.InputChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.jacek.test.app.R
import com.jacek.test.app.data.AppLocaleManager
import com.jacek.test.app.data.KioskPreferences
import com.jacek.test.app.data.ThemeMode
import com.jacek.test.app.power.SleepSchedulePolicy
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun MainConfigScreen(
    currentUrl: String,
    pageZoom: Int,
    injectStatusBarPadding: Boolean,
    restrictUrls: Boolean,
    allowedDomains: Set<String>,
    themeMode: ThemeMode = ThemeMode.SYSTEM,
    selectedAppLanguageTag: String? = null,
    effectiveLanguageTag: String = AppLocaleManager.LANG_EN,
    usesSystemLanguageSettings: Boolean = false,
    hasOverlayPermission: Boolean,
    hasNotificationPermission: Boolean,
    hasExactAlarmPermission: Boolean = true,
    showExactAlarmPermissionRow: Boolean = false,
    isServiceRunning: Boolean,
    autoStartOnBoot: Boolean = KioskPreferences.DEFAULT_AUTO_START_ON_BOOT,
    keepScreenOn: Boolean,
    keepScreenOnWhenUnplugged: Boolean = KioskPreferences.DEFAULT_KEEP_SCREEN_ON_WHEN_UNPLUGGED,
    sleepScheduleEnabled: Boolean = SleepSchedulePolicy.DEFAULT_SLEEP_SCHEDULE_ENABLED,
    sleepTimeMinutes: Int = SleepSchedulePolicy.DEFAULT_SLEEP_TIME_MINUTES,
    wakeTimeMinutes: Int = SleepSchedulePolicy.DEFAULT_WAKE_TIME_MINUTES,
    showFloatingExit: Boolean,
    onSaveUrl: (String) -> Unit,
    onChangeZoom: (Int) -> Unit,
    onChangeThemeMode: (ThemeMode) -> Unit = {},
    onOpenSystemLanguageSettings: () -> Unit = {},
    onSelectAppLanguage: (String?) -> Unit = {},
    onToggleStatusBarPadding: (Boolean) -> Unit,
    onToggleRestrictUrls: (Boolean) -> Unit,
    onAddAllowedDomain: (String) -> Unit,
    onRemoveAllowedDomain: (String) -> Unit,
    onRequestOverlayPermission: () -> Unit,
    onRequestNotificationPermission: () -> Unit,
    onRequestExactAlarmPermission: () -> Unit = {},
    onToggleService: (Boolean) -> Unit,
    onToggleAutoStartOnBoot: (Boolean) -> Unit = {},
    onToggleKeepScreenOn: (Boolean) -> Unit,
    onToggleKeepScreenOnWhenUnplugged: (Boolean) -> Unit = {},
    onToggleSleepSchedule: (Boolean) -> Unit = {},
    onChangeSleepTimeMinutes: (Int) -> Unit = {},
    onChangeWakeTimeMinutes: (Int) -> Unit = {},
    onToggleShowFloatingExit: (Boolean) -> Unit,
    onOpenWebpage: () -> Unit,
    onLaunchKioskDirectly: () -> Unit,
    onClearWebCache: () -> Unit = {},
    onClearWebAppData: () -> Unit = {}
) {
    var urlInput by remember(currentUrl) { mutableStateOf(currentUrl) }
    var zoomSliderValue by remember(pageZoom) { mutableFloatStateOf(pageZoom.toFloat()) }
    var newDomainInput by remember { mutableStateOf("") }
    var showClearDataDialog by remember { mutableStateOf(false) }
    var showLanguageDialog by remember { mutableStateOf(false) }
    var activeTimePickerTarget by remember { mutableStateOf<SleepTimePickerTarget?>(null) }

    val context = LocalContext.current
    val is24Hour = DateFormat.is24HourFormat(context)
    val formattedSleepTime = remember(sleepTimeMinutes, is24Hour) {
        formatMinutesOfDay(sleepTimeMinutes, is24Hour)
    }
    val formattedWakeTime = remember(wakeTimeMinutes, is24Hour) {
        formatMinutesOfDay(wakeTimeMinutes, is24Hour)
    }

    val presets = listOf(
        stringResource(R.string.url_preset_ha_local) to "http://homeassistant.local:8123",
        stringResource(R.string.url_preset_ha_demo) to "https://demo.home-assistant.io",
        stringResource(R.string.url_preset_google) to "https://www.google.com",
        stringResource(R.string.url_preset_wikipedia) to "https://en.m.wikipedia.org"
    )

    val zoomPresets = listOf(75, 100, 125, 150)
    val kioskHost = KioskPreferences.extractHost(currentUrl)

    val effectiveLanguageName = when (effectiveLanguageTag) {
        AppLocaleManager.LANG_PL -> stringResource(R.string.setting_language_polish)
        else -> stringResource(R.string.setting_language_english)
    }
    val currentLanguageSummary = when (selectedAppLanguageTag) {
        null -> stringResource(R.string.setting_language_system_with_value, effectiveLanguageName)
        AppLocaleManager.LANG_PL -> stringResource(R.string.setting_language_polish)
        else -> stringResource(R.string.setting_language_english)
    }

    Scaffold(
        topBar = {
            CenterAlignedTopAppBar(
                title = {
                    Text(
                        text = stringResource(R.string.config_title),
                        fontWeight = FontWeight.Bold
                    )
                },
                colors = TopAppBarDefaults.centerAlignedTopAppBarColors(
                    containerColor = MaterialTheme.colorScheme.primaryContainer,
                    titleContentColor = MaterialTheme.colorScheme.onPrimaryContainer
                )
            )
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // Permissions Card
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(
                    containerColor = MaterialTheme.colorScheme.surfaceVariant
                )
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(
                        text = stringResource(R.string.section_permissions_title),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )

                    // Overlay Permission Row
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.permission_overlay_title),
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = stringResource(
                                    if (hasOverlayPermission) {
                                        R.string.permission_overlay_granted
                                    } else {
                                        R.string.permission_overlay_missing
                                    }
                                ),
                                style = MaterialTheme.typography.bodySmall,
                                color = if (hasOverlayPermission) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
                            )
                        }
                        if (!hasOverlayPermission) {
                            Button(
                                onClick = onRequestOverlayPermission,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = MaterialTheme.colorScheme.error
                                )
                            ) {
                                Icon(Icons.Default.Settings, contentDescription = null)
                                Spacer(modifier = Modifier.padding(horizontal = 2.dp))
                                Text(stringResource(R.string.permission_grant_button))
                            }
                        } else {
                            Icon(
                                imageVector = Icons.Default.CheckCircle,
                                contentDescription = stringResource(R.string.permission_granted_cd),
                                tint = MaterialTheme.colorScheme.primary
                            )
                        }
                    }

                    // Notification Permission Row
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.permission_notifications_title),
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = stringResource(
                                    if (hasNotificationPermission) {
                                        R.string.permission_notifications_granted
                                    } else {
                                        R.string.permission_notifications_missing
                                    }
                                ),
                                style = MaterialTheme.typography.bodySmall,
                                color = if (hasNotificationPermission) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
                            )
                        }
                        if (!hasNotificationPermission) {
                            Button(onClick = onRequestNotificationPermission) {
                                Icon(Icons.Default.Notifications, contentDescription = null)
                                Spacer(modifier = Modifier.padding(horizontal = 2.dp))
                                Text(stringResource(R.string.permission_allow_button))
                            }
                        } else {
                            Icon(
                                imageVector = Icons.Default.CheckCircle,
                                contentDescription = stringResource(R.string.permission_granted_cd),
                                tint = MaterialTheme.colorScheme.primary
                            )
                        }
                    }

                    if (showExactAlarmPermissionRow) {
                        // Alarms & Reminders Permission Row
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = stringResource(R.string.permission_exact_alarm_title),
                                    fontWeight = FontWeight.Medium
                                )
                                Text(
                                    text = stringResource(
                                        if (hasExactAlarmPermission) {
                                            R.string.permission_exact_alarm_granted
                                        } else {
                                            R.string.permission_exact_alarm_missing
                                        }
                                    ),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = if (hasExactAlarmPermission) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
                                )
                            }
                            if (!hasExactAlarmPermission) {
                                Button(onClick = onRequestExactAlarmPermission) {
                                    Icon(Icons.Default.Schedule, contentDescription = null)
                                    Spacer(modifier = Modifier.padding(horizontal = 2.dp))
                                    Text(stringResource(R.string.permission_grant_button))
                                }
                            } else {
                                Icon(
                                    imageVector = Icons.Default.CheckCircle,
                                    contentDescription = stringResource(R.string.permission_granted_cd),
                                    tint = MaterialTheme.colorScheme.primary
                                )
                            }
                        }
                    }
                }
            }

            // Kiosk Monitoring Service & Auto-Start Card
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(
                    containerColor = MaterialTheme.colorScheme.secondaryContainer
                )
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.service_card_title),
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = stringResource(
                                    if (isServiceRunning) {
                                        R.string.service_status_running
                                    } else {
                                        R.string.service_status_stopped
                                    }
                                ),
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Switch(
                            checked = isServiceRunning,
                            onCheckedChange = onToggleService,
                            enabled = hasOverlayPermission
                        )
                    }

                    HorizontalDivider(
                        color = MaterialTheme.colorScheme.onSecondaryContainer.copy(alpha = 0.12f)
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.setting_auto_start_boot_title),
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                text = when {
                                    !autoStartOnBoot -> stringResource(R.string.setting_auto_start_boot_desc_disabled)
                                    hasOverlayPermission -> stringResource(R.string.setting_auto_start_boot_desc_ready)
                                    else -> stringResource(R.string.setting_auto_start_boot_desc_no_overlay)
                                },
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Switch(
                            checked = autoStartOnBoot,
                            onCheckedChange = onToggleAutoStartOnBoot
                        )
                    }
                }
            }

            // URL Configuration Card
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(
                        text = stringResource(R.string.section_url_title),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )

                    OutlinedTextField(
                        value = urlInput,
                        onValueChange = { urlInput = it },
                        label = { Text(stringResource(R.string.url_field_label)) },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End
                    ) {
                        Button(
                            onClick = { onSaveUrl(urlInput) },
                            enabled = urlInput.isNotBlank()
                        ) {
                            Icon(Icons.Default.Save, contentDescription = null)
                            Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                            Text(stringResource(R.string.url_save_button))
                        }
                    }

                    Text(
                        text = stringResource(R.string.url_quick_presets),
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.Medium
                    )

                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        presets.forEach { (name, presetUrl) ->
                            FilterChip(
                                selected = (urlInput.trim() == presetUrl),
                                onClick = {
                                    urlInput = presetUrl
                                    onSaveUrl(presetUrl)
                                },
                                label = { Text(name) }
                            )
                        }
                    }
                }
            }

            // Custom Page Zoom Card
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.ZoomIn, contentDescription = null)
                            Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                            Text(
                                text = stringResource(R.string.section_zoom_title),
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                        Text(
                            text = "${zoomSliderValue.roundToInt()}%",
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }

                    Slider(
                        value = zoomSliderValue,
                        onValueChange = { zoomSliderValue = it },
                        onValueChangeFinished = {
                            val rounded = zoomSliderValue.roundToInt()
                            onChangeZoom(rounded)
                        },
                        valueRange = 50f..200f,
                        steps = 29
                    )

                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        zoomPresets.forEach { preset ->
                            FilterChip(
                                selected = (zoomSliderValue.roundToInt() == preset),
                                onClick = {
                                    zoomSliderValue = preset.toFloat()
                                    onChangeZoom(preset)
                                },
                                label = { Text("$preset%") }
                            )
                        }
                    }
                }
            }

            // Allowed Webpages / Whitelist Card
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(modifier = Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.Security, contentDescription = null)
                            Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                            Column {
                                Text(
                                    text = stringResource(R.string.section_whitelist_title),
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Text(
                                    text = stringResource(
                                        if (restrictUrls) {
                                            R.string.whitelist_desc_restricted
                                        } else {
                                            R.string.whitelist_desc_unrestricted
                                        }
                                    ),
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                        }
                        Switch(
                            checked = restrictUrls,
                            onCheckedChange = onToggleRestrictUrls
                        )
                    }

                    if (restrictUrls) {
                        Text(
                            text = stringResource(R.string.whitelist_default_host, kioskHost),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.primary
                        )

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedTextField(
                                value = newDomainInput,
                                onValueChange = { newDomainInput = it },
                                label = { Text(stringResource(R.string.whitelist_add_domain_label)) },
                                modifier = Modifier.weight(1f),
                                singleLine = true
                            )
                            Button(
                                onClick = {
                                    if (newDomainInput.isNotBlank()) {
                                        onAddAllowedDomain(newDomainInput.trim())
                                        newDomainInput = ""
                                    }
                                },
                                enabled = newDomainInput.isNotBlank()
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null)
                                Text(stringResource(R.string.whitelist_add_button))
                            }
                        }

                        if (allowedDomains.isNotEmpty()) {
                            Text(
                                text = stringResource(R.string.whitelist_additional_domains),
                                style = MaterialTheme.typography.bodySmall,
                                fontWeight = FontWeight.Medium
                            )

                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                allowedDomains.forEach { domain ->
                                    InputChip(
                                        selected = true,
                                        onClick = { onRemoveAllowedDomain(domain) },
                                        label = { Text(domain) },
                                        trailingIcon = {
                                            Icon(
                                                imageVector = Icons.Default.Close,
                                                contentDescription = stringResource(R.string.whitelist_remove_cd),
                                                modifier = Modifier.height(16.dp)
                                            )
                                        }
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Theme Selection Card
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.DarkMode, contentDescription = null)
                        Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                        Column {
                            Text(
                                text = stringResource(R.string.section_theme_title),
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                text = when (themeMode) {
                                    ThemeMode.SYSTEM -> stringResource(R.string.theme_desc_system)
                                    ThemeMode.LIGHT -> stringResource(R.string.theme_desc_light)
                                    ThemeMode.DARK -> stringResource(R.string.theme_desc_dark)
                                },
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                    }

                    SingleChoiceSegmentedButtonRow(
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        SegmentedButton(
                            selected = themeMode == ThemeMode.SYSTEM,
                            onClick = { onChangeThemeMode(ThemeMode.SYSTEM) },
                            shape = SegmentedButtonDefaults.itemShape(index = 0, count = 3),
                            icon = { SegmentedButtonDefaults.Icon(active = themeMode == ThemeMode.SYSTEM) }
                        ) {
                            Text(stringResource(R.string.theme_option_system))
                        }
                        SegmentedButton(
                            selected = themeMode == ThemeMode.LIGHT,
                            onClick = { onChangeThemeMode(ThemeMode.LIGHT) },
                            shape = SegmentedButtonDefaults.itemShape(index = 1, count = 3),
                            icon = { SegmentedButtonDefaults.Icon(active = themeMode == ThemeMode.LIGHT) }
                        ) {
                            Text(stringResource(R.string.theme_option_light))
                        }
                        SegmentedButton(
                            selected = themeMode == ThemeMode.DARK,
                            onClick = { onChangeThemeMode(ThemeMode.DARK) },
                            shape = SegmentedButtonDefaults.itemShape(index = 2, count = 3),
                            icon = { SegmentedButtonDefaults.Icon(active = themeMode == ThemeMode.DARK) }
                        ) {
                            Text(stringResource(R.string.theme_option_dark))
                        }
                    }
                }
            }

            // Language Selection Card (OS per-app language on API 33+, in-app fallback on API 26-32)
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            if (usesSystemLanguageSettings) {
                                onOpenSystemLanguageSettings()
                            } else {
                                showLanguageDialog = true
                            }
                        }
                        .padding(16.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.Language, contentDescription = null)
                        Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                        Column {
                            Text(
                                text = stringResource(R.string.setting_language_title),
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                text = currentLanguageSummary,
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.primary
                            )
                            Text(
                                text = stringResource(
                                    if (usesSystemLanguageSettings) {
                                        R.string.setting_language_desc_os
                                    } else {
                                        R.string.setting_language_desc_in_app
                                    }
                                ),
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                    }
                    Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                    OutlinedButton(
                        onClick = {
                            if (usesSystemLanguageSettings) {
                                onOpenSystemLanguageSettings()
                            } else {
                                showLanguageDialog = true
                            }
                        },
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Text(stringResource(R.string.setting_language_change_button))
                    }
                }
            }

            // Behavior Settings Card
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(
                        text = stringResource(R.string.section_behavior_title),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.setting_status_bar_inset_title),
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = stringResource(R.string.setting_status_bar_inset_desc),
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Switch(
                            checked = injectStatusBarPadding,
                            onCheckedChange = onToggleStatusBarPadding
                        )
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .toggleable(
                                value = keepScreenOn,
                                role = Role.Switch,
                                onValueChange = onToggleKeepScreenOn
                            ),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .padding(end = 12.dp)
                        ) {
                            Text(
                                text = stringResource(R.string.setting_keep_screen_on_title),
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = stringResource(R.string.setting_keep_screen_on_desc),
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Switch(
                            checked = keepScreenOn,
                            onCheckedChange = null
                        )
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .alpha(if (keepScreenOn) 1f else 0.5f)
                            .toggleable(
                                value = keepScreenOnWhenUnplugged,
                                enabled = keepScreenOn,
                                role = Role.Switch,
                                onValueChange = onToggleKeepScreenOnWhenUnplugged
                            )
                            .padding(start = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .padding(end = 12.dp)
                        ) {
                            Text(
                                text = stringResource(R.string.setting_keep_screen_on_unplugged_title),
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = stringResource(
                                    if (keepScreenOnWhenUnplugged) {
                                        R.string.setting_keep_screen_on_unplugged_desc_on
                                    } else {
                                        R.string.setting_keep_screen_on_unplugged_desc_off
                                    }
                                ),
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Switch(
                            checked = keepScreenOnWhenUnplugged,
                            onCheckedChange = null,
                            enabled = keepScreenOn
                        )
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .alpha(if (keepScreenOn) 1f else 0.5f)
                            .toggleable(
                                value = sleepScheduleEnabled,
                                enabled = keepScreenOn,
                                role = Role.Switch,
                                onValueChange = onToggleSleepSchedule
                            )
                            .padding(start = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .padding(end = 12.dp)
                        ) {
                            Text(
                                text = stringResource(R.string.setting_sleep_schedule_title),
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = if (sleepScheduleEnabled) {
                                    stringResource(
                                        R.string.setting_sleep_schedule_desc_on,
                                        formattedSleepTime,
                                        formattedWakeTime
                                    )
                                } else {
                                    stringResource(R.string.setting_sleep_schedule_desc_off)
                                },
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Switch(
                            checked = sleepScheduleEnabled,
                            onCheckedChange = null,
                            enabled = keepScreenOn
                        )
                    }

                    if (sleepScheduleEnabled) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .alpha(if (keepScreenOn) 1f else 0.5f)
                                .padding(start = 24.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = 48.dp)
                                    .clickable(enabled = keepScreenOn) {
                                        activeTimePickerTarget = SleepTimePickerTarget.SLEEP
                                    }
                                    .padding(vertical = 4.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Icon(Icons.Default.Bedtime, contentDescription = null)
                                    Text(
                                        text = stringResource(R.string.setting_sleep_time_title),
                                        fontWeight = FontWeight.Medium
                                    )
                                }
                                OutlinedButton(
                                    onClick = { activeTimePickerTarget = SleepTimePickerTarget.SLEEP },
                                    enabled = keepScreenOn,
                                    shape = RoundedCornerShape(8.dp)
                                ) {
                                    Icon(Icons.Default.AccessTime, contentDescription = null)
                                    Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                                    Text(formattedSleepTime)
                                }
                            }

                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = 48.dp)
                                    .clickable(enabled = keepScreenOn) {
                                        activeTimePickerTarget = SleepTimePickerTarget.WAKE
                                    }
                                    .padding(vertical = 4.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Icon(Icons.Default.WbSunny, contentDescription = null)
                                    Text(
                                        text = stringResource(R.string.setting_wake_time_title),
                                        fontWeight = FontWeight.Medium
                                    )
                                }
                                OutlinedButton(
                                    onClick = { activeTimePickerTarget = SleepTimePickerTarget.WAKE },
                                    enabled = keepScreenOn,
                                    shape = RoundedCornerShape(8.dp)
                                ) {
                                    Icon(Icons.Default.AccessTime, contentDescription = null)
                                    Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                                    Text(formattedWakeTime)
                                }
                            }

                            if (SleepSchedulePolicy.clampMinutesOfDay(sleepTimeMinutes) ==
                                SleepSchedulePolicy.clampMinutesOfDay(wakeTimeMinutes)
                            ) {
                                Text(
                                    text = stringResource(R.string.setting_sleep_schedule_same_time_warning),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.error
                                )
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.setting_floating_exit_title),
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = stringResource(R.string.setting_floating_exit_desc),
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Switch(
                            checked = showFloatingExit,
                            onCheckedChange = onToggleShowFloatingExit
                        )
                    }
                }
            }

            // Web Storage & Cache Management Card
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    Text(
                        text = stringResource(R.string.section_web_storage_title),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )

                    // Clear Web Cache item
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.storage_clear_cache_title),
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = stringResource(R.string.storage_clear_cache_desc),
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                        OutlinedButton(
                            onClick = onClearWebCache,
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Icon(Icons.Default.Cached, contentDescription = null)
                            Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                            Text(stringResource(R.string.storage_clear_cache_button))
                        }
                    }

                    // Clear Web App Data item
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.storage_clear_data_title),
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = stringResource(R.string.storage_clear_data_desc),
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                        Button(
                            onClick = { showClearDataDialog = true },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = MaterialTheme.colorScheme.error
                            ),
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Icon(Icons.Default.DeleteForever, contentDescription = null)
                            Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                            Text(stringResource(R.string.storage_clear_data_button))
                        }
                    }
                }
            }

            // Action Buttons
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Button(
                    onClick = onOpenWebpage,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Icon(Icons.Default.OpenInBrowser, contentDescription = null)
                    Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                    Text(stringResource(R.string.action_open_webpage_preview))
                }

                OutlinedButton(
                    onClick = onLaunchKioskDirectly,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Icon(Icons.Default.Lock, contentDescription = null)
                    Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                    Text(stringResource(R.string.action_launch_kiosk_directly))
                }
            }
        }
    }

    if (showClearDataDialog) {
        AlertDialog(
            onDismissRequest = { showClearDataDialog = false },
            title = { Text(stringResource(R.string.dialog_clear_data_title)) },
            text = { Text(stringResource(R.string.dialog_clear_data_message)) },
            confirmButton = {
                Button(
                    onClick = {
                        showClearDataDialog = false
                        onClearWebAppData()
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.error
                    )
                ) {
                    Text(stringResource(R.string.storage_clear_data_button))
                }
            },
            dismissButton = {
                TextButton(onClick = { showClearDataDialog = false }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }

    if (showLanguageDialog) {
        val options: List<Pair<String?, String>> = listOf(
            null to stringResource(R.string.setting_language_system),
            AppLocaleManager.LANG_EN to stringResource(R.string.setting_language_english),
            AppLocaleManager.LANG_PL to stringResource(R.string.setting_language_polish)
        )
        AlertDialog(
            onDismissRequest = { showLanguageDialog = false },
            title = { Text(stringResource(R.string.setting_language_dialog_title)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    options.forEach { (tag, label) ->
                        val selected = selectedAppLanguageTag == tag
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                                .clickable {
                                    showLanguageDialog = false
                                    onSelectAppLanguage(tag)
                                }
                                .padding(horizontal = 4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            RadioButton(
                                selected = selected,
                                onClick = {
                                    showLanguageDialog = false
                                    onSelectAppLanguage(tag)
                                }
                            )
                            Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                            Text(text = label, style = MaterialTheme.typography.bodyLarge)
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showLanguageDialog = false }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }

    activeTimePickerTarget?.let { target ->
        val initialMinutes = when (target) {
            SleepTimePickerTarget.SLEEP -> sleepTimeMinutes
            SleepTimePickerTarget.WAKE -> wakeTimeMinutes
        }
        val timePickerState = rememberTimePickerState(
            initialHour = SleepSchedulePolicy.hourOf(initialMinutes),
            initialMinute = SleepSchedulePolicy.minuteOf(initialMinutes),
            is24Hour = is24Hour
        )
        val dialogTitle = stringResource(
            when (target) {
                SleepTimePickerTarget.SLEEP -> R.string.setting_sleep_time_dialog_title
                SleepTimePickerTarget.WAKE -> R.string.setting_wake_time_dialog_title
            }
        )
        AlertDialog(
            onDismissRequest = { activeTimePickerTarget = null },
            title = { Text(dialogTitle) },
            text = { TimePicker(state = timePickerState) },
            confirmButton = {
                Button(
                    onClick = {
                        val updatedMinutes = SleepSchedulePolicy.toMinutesOfDay(
                            timePickerState.hour,
                            timePickerState.minute
                        )
                        when (target) {
                            SleepTimePickerTarget.SLEEP -> onChangeSleepTimeMinutes(updatedMinutes)
                            SleepTimePickerTarget.WAKE -> onChangeWakeTimeMinutes(updatedMinutes)
                        }
                        activeTimePickerTarget = null
                    }
                ) {
                    Text(stringResource(R.string.action_confirm))
                }
            },
            dismissButton = {
                TextButton(onClick = { activeTimePickerTarget = null }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }
}

private enum class SleepTimePickerTarget {
    SLEEP,
    WAKE
}

private fun formatMinutesOfDay(minutesOfDay: Int, is24Hour: Boolean): String {
    val time = LocalTime.of(
        SleepSchedulePolicy.hourOf(minutesOfDay),
        SleepSchedulePolicy.minuteOf(minutesOfDay)
    )
    val pattern = if (is24Hour) "HH:mm" else "h:mm a"
    return time.format(DateTimeFormatter.ofPattern(pattern, Locale.getDefault()))
}
