package com.jacek.test.app.data

import android.content.Context
import android.content.Intent
import android.content.res.Resources
import android.net.Uri
import android.os.Build
import android.os.LocaleList
import android.provider.Settings
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.os.LocaleListCompat

/**
 * Manages per-app locale resolution, Android OS App Language settings integration,
 * AppCompat backward-compatible locale selection (API 26-32), and WebView locale propagation.
 */
object AppLocaleManager {

    const val LANG_EN = "en"
    const val LANG_PL = "pl"

    /**
     * Normalizes a BCP-47 tag (e.g. "pl-PL", "en_GB") to a supported language code ("en" or "pl"),
     * or returns null when unsupported.
     */
    fun normalizeSupportedLanguage(tag: String?): String? {
        if (tag.isNullOrBlank()) return null
        val primary = tag.trim().lowercase().split('-', '_').firstOrNull() ?: return null
        return when (primary) {
            LANG_PL -> LANG_PL
            LANG_EN -> LANG_EN
            else -> null
        }
    }

    /**
     * Resolves the effective app language ("en" or "pl") from per-app overrides first,
     * then device system locales, falling back to English ("en").
     */
    fun resolveEffectiveLanguage(
        appLocaleTags: List<String>,
        systemLocaleTags: List<String>
    ): String {
        for (tag in appLocaleTags) {
            val normalized = normalizeSupportedLanguage(tag)
            if (normalized != null) return normalized
        }
        for (tag in systemLocaleTags) {
            val normalized = normalizeSupportedLanguage(tag)
            if (normalized != null) return normalized
        }
        return LANG_EN
    }

    /**
     * Builds the HTTP `Accept-Language` header matching the resolved language.
     */
    fun buildAcceptLanguageHeader(effectiveLang: String): String {
        return when (normalizeSupportedLanguage(effectiveLang)) {
            LANG_PL -> "pl-PL,pl;q=0.9,en;q=0.8"
            else -> "en-US,en;q=0.9"
        }
    }

    /**
     * Builds a safe JavaScript snippet that sets `window.__KIOSK_APP_LOCALE__` and dispatches
     * `kiosk-locale-change` on the root window and any accessible same-origin iframes
     * (such as Home Assistant Ingress frames).
     */
    fun buildWebViewLocaleInjectionJs(effectiveLang: String): String {
        val safeLang = normalizeSupportedLanguage(effectiveLang) ?: LANG_EN
        return """
            (function() {
                try {
                    const targetLocale = '$safeLang';
                    function applyLocaleToWindow(win) {
                        if (!win) return;
                        const prev = win.__KIOSK_APP_LOCALE__;
                        win.__KIOSK_APP_LOCALE__ = targetLocale;
                        if (prev !== targetLocale && typeof win.dispatchEvent === 'function') {
                            win.dispatchEvent(new win.CustomEvent('kiosk-locale-change', { detail: { locale: targetLocale } }));
                        }
                    }
                    function findIframes(node) {
                        let frames = [];
                        if (!node) return frames;
                        if (node.tagName === 'IFRAME') frames.push(node);
                        if (node.shadowRoot) frames = frames.concat(findIframes(node.shadowRoot));
                        const children = node.children || [];
                        for (let i = 0; i < children.length; i++) {
                            frames = frames.concat(findIframes(children[i]));
                        }
                        return frames;
                    }
                    applyLocaleToWindow(window);
                    const frames = findIframes(document.body || document.documentElement);
                    for (let i = 0; i < frames.length; i++) {
                        try {
                            if (frames[i].contentWindow) {
                                applyLocaleToWindow(frames[i].contentWindow);
                            }
                        } catch (e) {}
                    }
                } catch (e) {}
            })();
        """.trimIndent()
    }

    /**
     * Returns the explicit per-app language tag ("en" or "pl"), or null when following
     * the device system default.
     */
    fun getSelectedAppLanguageTag(): String? {
        val appLocales = AppCompatDelegate.getApplicationLocales()
        if (appLocales.isEmpty) return null
        val tags = buildList {
            for (i in 0 until appLocales.size()) {
                appLocales[i]?.toLanguageTag()?.let { add(it) }
            }
        }
        return tags.firstNotNullOfOrNull { normalizeSupportedLanguage(it) }
    }

    /**
     * Returns the currently active effective language tag ("en" or "pl") taking both
     * per-app OS/AppCompat overrides and system device locales into account.
     */
    fun getEffectiveLanguageTag(context: Context): String {
        val appLocales = AppCompatDelegate.getApplicationLocales()
        val appTags = buildList {
            for (i in 0 until appLocales.size()) {
                appLocales[i]?.toLanguageTag()?.let { add(it) }
            }
        }

        val systemTags = extractLocaleTags(Resources.getSystem().configuration.locales)
        val contextTags = extractLocaleTags(context.resources.configuration.locales)
        val mergedSystemTags = if (systemTags.isNotEmpty()) systemTags else contextTags

        return resolveEffectiveLanguage(appTags, mergedSystemTags)
    }

    /**
     * Updates the per-app language via AppCompatDelegate (delegates to OS LocaleManager on API 33+,
     * and persists via AppLocalesMetadataHolderService on API 26-32).
     * Pass null to restore System Default.
     */
    fun setAppLanguageTag(languageTag: String?) {
        val normalized = normalizeSupportedLanguage(languageTag)
        val localeList = if (normalized == null) {
            LocaleListCompat.getEmptyLocaleList()
        } else {
            LocaleListCompat.forLanguageTags(normalized)
        }
        AppCompatDelegate.setApplicationLocales(localeList)
    }

    /**
     * Creates an Intent to open Android's native OS Per-App Language settings screen (API 33+).
     * Returns null on API < 33 or when the OEM ROM does not expose an activity for the action.
     */
    fun createSystemAppLocaleSettingsIntent(context: Context): Intent? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return null
        val intent = Intent(
            Settings.ACTION_APP_LOCALE_SETTINGS,
            Uri.fromParts("package", context.packageName, null)
        )
        return if (intent.resolveActivity(context.packageManager) != null) intent else null
    }

    private fun extractLocaleTags(localeList: LocaleList): List<String> {
        return buildList {
            for (i in 0 until localeList.size()) {
                localeList[i]?.toLanguageTag()?.let { add(it) }
            }
        }
    }
}
