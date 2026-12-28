package de.ententv.livetv.provider.m3u

import de.ententv.livetv.core.model.Channel
import java.io.BufferedReader
import java.io.InputStream
import java.io.InputStreamReader

data class ParsedPlaylist(
    val xmltvUrl: String?,
    val channels: List<Channel>,
)

/**
 * Memory-efficient streaming M3U/M3U8 parser supporting:
 * #EXTM3U (url-tvg / x-tvg-url), #EXTINF (tvg-id, tvg-name, tvg-logo, group-title),
 * #EXTVLCOPT (http-user-agent, http-referrer), #KODIPROP (ClearKey / Widevine license URL).
 */
object M3uParser {
    private val ATTR_REGEX = Regex("""([a-zA-Z0-9_-]+)="([^"]*)"""")

    fun parse(inputStream: InputStream, providerId: String): ParsedPlaylist {
        val reader = BufferedReader(InputStreamReader(inputStream, Charsets.UTF_8))
        var xmltvUrl: String? = null
        val seenUrls = mutableSetOf<String>()
        val channels = mutableListOf<Channel>()

        var pendingName: String? = null
        var pendingTvgId: String? = null
        var pendingLogo: String? = null
        var pendingGroup: String? = null
        val pendingHeaders = mutableMapOf<String, String>()
        var pendingDrmScheme: String? = null
        var pendingDrmLicense: String? = null

        reader.forEachLine { rawLine ->
            val line = rawLine.trim()
            if (line.isEmpty()) return@forEachLine

            when {
                line.startsWith("#EXTM3U") -> {
                    val attrs = parseAttributes(line)
                    xmltvUrl = attrs["url-tvg"] ?: attrs["x-tvg-url"]
                }
                line.startsWith("#EXTINF") -> {
                    val attrs = parseAttributes(line)
                    pendingTvgId = attrs["tvg-id"]?.takeIf { it.isNotBlank() }
                    pendingLogo = attrs["tvg-logo"]?.takeIf { it.isNotBlank() }
                    pendingGroup = attrs["group-title"]?.takeIf { it.isNotBlank() }
                    val display = line.substringAfter(',', "").trim()
                    pendingName = display.ifBlank { attrs["tvg-name"]?.trim() }
                }
                line.startsWith("#EXTVLCOPT:") -> {
                    val opt = line.removePrefix("#EXTVLCOPT:")
                    if (opt.startsWith("http-user-agent=", ignoreCase = true)) {
                        pendingHeaders["User-Agent"] = opt.substringAfter('=')
                    } else if (opt.startsWith("http-referrer=", ignoreCase = true)) {
                        pendingHeaders["Referer"] = opt.substringAfter('=')
                    }
                }
                line.startsWith("#KODIPROP:") -> {
                    val prop = line.removePrefix("#KODIPROP:")
                    if (prop.startsWith("inputstream.adaptive.license_type=")) {
                        pendingDrmScheme = prop.substringAfter('=').trim()
                    } else if (prop.startsWith("inputstream.adaptive.license_key=")) {
                        pendingDrmLicense = prop.substringAfter('=').trim()
                    }
                }
                line.startsWith("#") -> Unit
                line.startsWith("http://") || line.startsWith("https://") ||
                    line.startsWith("rtp://") || line.startsWith("udp://") ||
                    line.startsWith("rtsp://") || line.startsWith("rtmp://") -> {
                    if (seenUrls.add(line)) {
                        val idx = channels.size + 1
                        val name = pendingName ?: "Sender $idx"
                        channels += Channel(
                            id = "$providerId:${pendingTvgId ?: idx}:${name.hashCode()}",
                            providerId = providerId,
                            name = name,
                            number = idx,
                            logoUrl = pendingLogo,
                            group = pendingGroup ?: "Eigene Playlist",
                            sortOrder = 4000 + idx,
                            epgId = pendingTvgId ?: name,
                            streamRef = line,
                            headers = pendingHeaders.toMap(),
                            drmScheme = pendingDrmScheme,
                            drmLicenseUrl = pendingDrmLicense,
                        )
                    }
                    pendingName = null
                    pendingTvgId = null
                    pendingLogo = null
                    pendingGroup = null
                    pendingHeaders.clear()
                    pendingDrmScheme = null
                    pendingDrmLicense = null
                }
            }
        }

        return ParsedPlaylist(xmltvUrl = xmltvUrl, channels = channels)
    }

    private fun parseAttributes(line: String): Map<String, String> =
        ATTR_REGEX.findAll(line).associate { it.groupValues[1].lowercase() to it.groupValues[2] }
}
