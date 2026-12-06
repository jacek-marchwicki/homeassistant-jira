package com.jacek.test.app.ui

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
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Cached
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.DeleteForever
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.OpenInBrowser
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Settings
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
import androidx.compose.material3.IconButton
import androidx.compose.material3.InputChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.jacek.test.app.R
import com.jacek.test.app.data.KioskPreferences
import com.jacek.test.app.data.ThemeMode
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
    hasOverlayPermission: Boolean,
    hasNotificationPermission: Boolean,
    isServiceRunning: Boolean,
    autoStartOnBoot: Boolean = KioskPreferences.DEFAULT_AUTO_START_ON_BOOT,
    keepScreenOn: Boolean,
    keepScreenOnWhenUnplugged: Boolean = KioskPreferences.DEFAULT_KEEP_SCREEN_ON_WHEN_UNPLUGGED,
    showFloatingExit: Boolean,
    onSaveUrl: (String) -> Unit,
    onChangeZoom: (Int) -> Unit,
    onChangeThemeMode: (ThemeMode) -> Unit = {},
    onToggleStatusBarPadding: (Boolean) -> Unit,
    onToggleRestrictUrls: (Boolean) -> Unit,
    onAddAllowedDomain: (String) -> Unit,
    onRemoveAllowedDomain: (String) -> Unit,
    onRequestOverlayPermission: () -> Unit,
    onRequestNotificationPermission: () -> Unit,
    onToggleService: (Boolean) -> Unit,
    onToggleAutoStartOnBoot: (Boolean) -> Unit = {},
    onToggleKeepScreenOn: (Boolean) -> Unit,
    onToggleKeepScreenOnWhenUnplugged: (Boolean) -> Unit = {},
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

    val presets = listOf(
        "HA Local (http)" to "http://homeassistant.local:8123",
        "HA Demo (https)" to "https://demo.home-assistant.io",
        "Google" to "https://www.google.com",
        "Wikipedia" to "https://en.m.wikipedia.org"
    )

    val zoomPresets = listOf(75, 100, 125, 150)
    val kioskHost = KioskPreferences.extractHost(currentUrl)

    Scaffold(
        topBar = {
            CenterAlignedTopAppBar(
                title = {
                    Text(
                        text = "Kiosk Configuration",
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
                        text = "System Permissions",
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
                                text = "Display Over Other Apps",
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = if (hasOverlayPermission) "Granted (Required for lockscreen trigger)" else "Missing (Required to launch from background)",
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
                                Text("Grant")
                            }
                        } else {
                            Icon(
                                imageVector = Icons.Default.CheckCircle,
                                contentDescription = "Granted",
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
                                text = "Notifications",
                                fontWeight = FontWeight.Medium
                            )
                            Text(
                                text = if (hasNotificationPermission) "Granted" else "Missing (Required for Foreground Service)",
                                style = MaterialTheme.typography.bodySmall,
                                color = if (hasNotificationPermission) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
                            )
                        }
                        if (!hasNotificationPermission) {
                            Button(onClick = onRequestNotificationPermission) {
                                Icon(Icons.Default.Notifications, contentDescription = null)
                                Spacer(modifier = Modifier.padding(horizontal = 2.dp))
                                Text("Allow")
                            }
                        } else {
                            Icon(
                                imageVector = Icons.Default.CheckCircle,
                                contentDescription = "Granted",
                                tint = MaterialTheme.colorScheme.primary
                            )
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
                                text = "Lockscreen Kiosk Service",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = if (isServiceRunning) "Running (triggers kiosk on screen off/on)" else "Stopped",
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
                        text = "Kiosk URL Configuration",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )

                    OutlinedTextField(
                        value = urlInput,
                        onValueChange = { urlInput = it },
                        label = { Text("Webpage URL") },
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
                            Text("Save URL")
                        }
                    }

                    Text(
                        text = "Quick Presets:",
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
                                text = "Webpage Zoom Level",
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
                                    text = "Limit Allowed Webpages",
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Text(
                                    text = if (restrictUrls) "Only allowed domains can be opened" else "All webpages permitted",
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
                            text = "Default Kiosk host ($kioskHost) is always allowed.",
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
                                label = { Text("Add allowed domain (e.g. auth.local)") },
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
                                Text("Add")
                            }
                        }

                        if (allowedDomains.isNotEmpty()) {
                            Text(
                                text = "Additional Allowed Domains:",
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
                                                contentDescription = "Remove",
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
                                text = "App Theme",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                text = when (themeMode) {
                                    ThemeMode.SYSTEM -> "System default (auto matches device setting)"
                                    ThemeMode.LIGHT -> "Force Light theme"
                                    ThemeMode.DARK -> "Force Dark theme"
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
                            Text("System")
                        }
                        SegmentedButton(
                            selected = themeMode == ThemeMode.LIGHT,
                            onClick = { onChangeThemeMode(ThemeMode.LIGHT) },
                            shape = SegmentedButtonDefaults.itemShape(index = 1, count = 3),
                            icon = { SegmentedButtonDefaults.Icon(active = themeMode == ThemeMode.LIGHT) }
                        ) {
                            Text("Light")
                        }
                        SegmentedButton(
                            selected = themeMode == ThemeMode.DARK,
                            onClick = { onChangeThemeMode(ThemeMode.DARK) },
                            shape = SegmentedButtonDefaults.itemShape(index = 2, count = 3),
                            icon = { SegmentedButtonDefaults.Icon(active = themeMode == ThemeMode.DARK) }
                        ) {
                            Text("Dark")
                        }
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
                        text = "Kiosk Layout & Behavior",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Pass Status Bar Inset to Webpage", fontWeight = FontWeight.Medium)
                            Text(
                                "Injects safe-area padding so content is not behind status bar",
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
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Show Floating Unlock Button", fontWeight = FontWeight.Medium)
                            Text(
                                "Displays an on-screen Unlock / Reload bar",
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
                        text = "WebView Storage & Cache",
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
                            Text("Clear Web Cache", fontWeight = FontWeight.Medium)
                            Text(
                                "Clears cached web pages, stylesheets, images, and network files",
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
                            Text("Clear Cache")
                        }
                    }

                    // Clear Web App Data item
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Clear Web App Data", fontWeight = FontWeight.Medium)
                            Text(
                                "Clears cookies, local storage, session storage, databases, and saved logins",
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
                            Text("Clear All Data")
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
                    Text("Open Webpage (Preview in App)")
                }

                OutlinedButton(
                    onClick = onLaunchKioskDirectly,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Icon(Icons.Default.Lock, contentDescription = null)
                    Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                    Text("Launch Kiosk Directly")
                }
            }
        }
    }

    if (showClearDataDialog) {
        AlertDialog(
            onDismissRequest = { showClearDataDialog = false },
            title = { Text("Clear All Web Data?") },
            text = {
                Text(
                    "This will delete all cookies, local storage, databases, and saved session data for all web pages in the app. You will be logged out of active sessions (e.g. Home Assistant)."
                )
            },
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
                    Text("Clear All Data")
                }
            },
            dismissButton = {
                TextButton(onClick = { showClearDataDialog = false }) {
                    Text("Cancel")
                }
            }
        )
    }
}
