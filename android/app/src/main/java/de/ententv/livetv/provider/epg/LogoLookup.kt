package de.ententv.livetv.provider.epg

import de.ententv.livetv.core.model.Channel

/**
 * Matches channels missing logos (e.g. FRITZ!Box AVM M3U) against logos already provided
 * by other loaded sources (ARD/ZDF, Pluto TV, Zattoo, M3U) using normalized channel names.
 */
object LogoLookup {
    fun enrichMissingLogos(target: List<Channel>, referencePool: List<Channel>): List<Channel> {
        val logoMap = mutableMapOf<String, String>()
        for (ch in referencePool) {
            val logo = ch.logoUrl ?: continue
            if (logo.startsWith("https://")) {
                logoMap.putIfAbsent(normalize(ch.name), logo)
            }
        }
        return target.map { ch ->
            if (!ch.logoUrl.isNullOrBlank()) ch
            else ch.copy(logoUrl = logoMap[normalize(ch.name)])
        }
    }

    private fun normalize(name: String): String =
        name.lowercase()
            .replace(Regex("""\b(hd|sd|uhd|de)\b"""), "")
            .replace(Regex("""[^a-z0-9]"""), "")
}
