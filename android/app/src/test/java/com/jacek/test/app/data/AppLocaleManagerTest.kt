package com.jacek.test.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppLocaleManagerTest {

    @Test
    fun normalizeSupportedLanguage_handlesBcp47TagsAndUnsupported() {
        assertEquals("en", AppLocaleManager.normalizeSupportedLanguage("en"))
        assertEquals("en", AppLocaleManager.normalizeSupportedLanguage("en-US"))
        assertEquals("en", AppLocaleManager.normalizeSupportedLanguage("EN_gb"))
        assertEquals("pl", AppLocaleManager.normalizeSupportedLanguage("pl"))
        assertEquals("pl", AppLocaleManager.normalizeSupportedLanguage("pl-PL"))
        assertEquals("pl", AppLocaleManager.normalizeSupportedLanguage("PL"))
        assertNull(AppLocaleManager.normalizeSupportedLanguage("de-DE"))
        assertNull(AppLocaleManager.normalizeSupportedLanguage(""))
        assertNull(AppLocaleManager.normalizeSupportedLanguage(null))
    }

    @Test
    fun resolveEffectiveLanguage_prefersPerAppLocaleOverSystemLocale() {
        assertEquals(
            "pl",
            AppLocaleManager.resolveEffectiveLanguage(
                appLocaleTags = listOf("pl"),
                systemLocaleTags = listOf("en-US")
            )
        )
        assertEquals(
            "en",
            AppLocaleManager.resolveEffectiveLanguage(
                appLocaleTags = listOf("en-GB"),
                systemLocaleTags = listOf("pl-PL")
            )
        )
    }

    @Test
    fun resolveEffectiveLanguage_fallsBackToSystemThenEnglish() {
        assertEquals(
            "pl",
            AppLocaleManager.resolveEffectiveLanguage(
                appLocaleTags = emptyList(),
                systemLocaleTags = listOf("fr-FR", "pl-PL", "en-US")
            )
        )
        assertEquals(
            "en",
            AppLocaleManager.resolveEffectiveLanguage(
                appLocaleTags = emptyList(),
                systemLocaleTags = listOf("de-DE", "ja-JP")
            )
        )
        assertEquals(
            "en",
            AppLocaleManager.resolveEffectiveLanguage(
                appLocaleTags = emptyList(),
                systemLocaleTags = emptyList()
            )
        )
    }

    @Test
    fun buildAcceptLanguageHeader_formatsSupportedLocales() {
        assertEquals("pl-PL,pl;q=0.9,en;q=0.8", AppLocaleManager.buildAcceptLanguageHeader("pl"))
        assertEquals("en-US,en;q=0.9", AppLocaleManager.buildAcceptLanguageHeader("en"))
        assertEquals("en-US,en;q=0.9", AppLocaleManager.buildAcceptLanguageHeader("fr"))
    }

    @Test
    fun buildWebViewLocaleInjectionJs_setsGlobalAndDispatchesEventIncludingIframes() {
        val js = AppLocaleManager.buildWebViewLocaleInjectionJs("pl-PL")
        assertTrue(js.contains("__KIOSK_APP_LOCALE__"))
        assertTrue(js.contains("'pl'"))
        assertTrue(js.contains("kiosk-locale-change"))
        assertTrue(js.contains("contentWindow"))
    }
}
