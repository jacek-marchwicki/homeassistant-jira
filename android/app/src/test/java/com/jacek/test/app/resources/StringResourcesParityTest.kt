package com.jacek.test.app.resources

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

class StringResourcesParityTest {

    private data class StringEntry(
        val name: String,
        val value: String,
        val translatable: Boolean
    )

    private fun resolveResFile(relativePath: String): File {
        val candidates = listOf(
            File("src/main/res/$relativePath"),
            File("app/src/main/res/$relativePath")
        )
        return candidates.firstOrNull { it.exists() }
            ?: error("Could not locate resource file $relativePath from ${File(".").absolutePath}")
    }

    private fun parseStringsXml(file: File): Map<String, StringEntry> {
        val doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(file)
        val nodes = doc.getElementsByTagName("string")
        val result = linkedMapOf<String, StringEntry>()
        for (i in 0 until nodes.length) {
            val elem = nodes.item(i)
            val attrs = elem.attributes
            val name = attrs.getNamedItem("name")?.nodeValue ?: continue
            val translatableAttr = attrs.getNamedItem("translatable")?.nodeValue
            val translatable = translatableAttr != "false"
            result[name] = StringEntry(
                name = name,
                value = elem.textContent ?: "",
                translatable = translatable
            )
        }
        return result
    }

    private fun extractPlaceholders(value: String): List<String> {
        val regex = Regex("%\\d+\\$[sd]")
        return regex.findAll(value).map { it.value }.sorted().toList()
    }

    @Test
    fun allTranslatableStringsExistInPolishWithMatchingPlaceholders() {
        val defaultStrings = parseStringsXml(resolveResFile("values/strings.xml"))
        val polishStrings = parseStringsXml(resolveResFile("values-pl/strings.xml"))

        val requiredKeys = listOf(
            "config_title",
            "setting_language_title",
            "setting_language_system",
            "setting_language_english",
            "setting_language_polish",
            "kiosk_unlock",
            "service_notification_title"
        )
        for (key in requiredKeys) {
            assertTrue("Missing required key '$key' in values/strings.xml", defaultStrings.containsKey(key))
        }

        val translatableDefaultKeys = defaultStrings.values
            .filter { it.translatable }
            .map { it.name }
            .toSet()

        val missingInPolish = translatableDefaultKeys - polishStrings.keys
        assertEquals("Keys missing in values-pl/strings.xml", emptySet<String>(), missingInPolish)

        val extraInPolish = polishStrings.keys - defaultStrings.keys
        assertEquals("Orphan keys in values-pl/strings.xml", emptySet<String>(), extraInPolish)

        for (key in translatableDefaultKeys) {
            val enVal = defaultStrings.getValue(key).value
            val plVal = polishStrings.getValue(key).value
            assertTrue("Empty EN string for '$key'", enVal.isNotBlank())
            assertTrue("Empty PL string for '$key'", plVal.isNotBlank())
            assertEquals(
                "Format placeholder mismatch for '$key'",
                extractPlaceholders(enVal),
                extractPlaceholders(plVal)
            )
        }
    }
}
