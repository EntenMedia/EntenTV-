package de.ententv.livetv.provider.epg

import android.util.Xml
import de.ententv.livetv.core.model.Channel
import de.ententv.livetv.core.model.EpgProgram
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.xmlpull.v1.XmlPullParser
import java.io.InputStream
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import java.util.zip.GZIPInputStream

/**
 * Streaming XMLTV parser supporting both plain .xml and gzip-compressed .xml.gz feeds
 * (e.g. rytecDE_Basic.gz or iptv-org/epg). Matches programs by tvg-id or normalized channel name.
 */
object XmltvParser {

    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    suspend fun loadFromUrl(url: String, channels: List<Channel>): Result<List<EpgProgram>> =
        withContext(Dispatchers.IO) {
            try {
                val req = Request.Builder().url(url).get().build()
                client.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) {
                        return@withContext Result.failure(
                            IllegalStateException("XMLTV-Abruf fehlgeschlagen (HTTP ${res.code}).")
                        )
                    }
                    val rawStream = res.body?.byteStream()
                        ?: return@withContext Result.success(emptyList())
                    val isGzip = url.endsWith(".gz", ignoreCase = true) ||
                        res.header("Content-Encoding").equals("gzip", ignoreCase = true)
                    val stream = if (isGzip) GZIPInputStream(rawStream) else rawStream
                    stream.use { Result.success(parse(it, channels)) }
                }
            } catch (e: Exception) {
                Result.failure(IllegalStateException("XMLTV nicht ladbar: ${e.message}"))
            }
        }

    fun parse(inputStream: InputStream, channels: List<Channel>): List<EpgProgram> {
        val nowMs = System.currentTimeMillis()
        val windowEndMs = nowMs + 6 * 3600_000L

        val byEpgId = mutableMapOf<String, MutableList<Channel>>()
        val byNormName = mutableMapOf<String, MutableList<Channel>>()
        for (ch in channels) {
            ch.epgId?.lowercase()?.let { byEpgId.getOrPut(it) { mutableListOf() }.add(ch) }
            byNormName.getOrPut(normalize(ch.name)) { mutableListOf() }.add(ch)
        }

        val parser = Xml.newPullParser().apply {
            setInput(inputStream, "UTF-8")
        }

        val displayNamesByXmlId = mutableMapOf<String, String>()
        val collected = mutableMapOf<String, MutableList<EpgProgram>>()

        var currentXmlChannelId: String? = null
        var currentStartMs = 0L
        var currentStopMs = 0L
        var currentTitle = ""
        var currentDesc = ""
        var insideProgramme = false
        var insideChannel = false
        var currentTag = ""

        var event = parser.eventType
        while (event != XmlPullParser.END_DOCUMENT) {
            when (event) {
                XmlPullParser.START_TAG -> {
                    currentTag = parser.name
                    when (currentTag) {
                        "channel" -> {
                            insideChannel = true
                            currentXmlChannelId = parser.getAttributeValue(null, "id")
                        }
                        "programme" -> {
                            insideProgramme = true
                            currentXmlChannelId = parser.getAttributeValue(null, "channel")
                            currentStartMs = parseXmltvTime(parser.getAttributeValue(null, "start"))
                            currentStopMs = parseXmltvTime(parser.getAttributeValue(null, "stop"))
                            currentTitle = ""
                            currentDesc = ""
                        }
                    }
                }
                XmlPullParser.TEXT -> {
                    val text = parser.text?.trim().orEmpty()
                    if (text.isNotEmpty()) {
                        if (insideChannel && currentTag == "display-name" && currentXmlChannelId != null) {
                            displayNamesByXmlId[currentXmlChannelId!!] = text
                        } else if (insideProgramme) {
                            when (currentTag) {
                                "title" -> if (currentTitle.isEmpty()) currentTitle = text
                                "desc" -> if (currentDesc.isEmpty()) currentDesc = text
                            }
                        }
                    }
                }
                XmlPullParser.END_TAG -> {
                    when (parser.name) {
                        "channel" -> {
                            insideChannel = false
                            currentXmlChannelId = null
                        }
                        "programme" -> {
                            if (
                                currentXmlChannelId != null &&
                                currentTitle.isNotEmpty() &&
                                currentStopMs >= nowMs &&
                                currentStartMs <= windowEndMs
                            ) {
                                val xmlKey = currentXmlChannelId!!.lowercase()
                                val dispNorm = displayNamesByXmlId[currentXmlChannelId]?.let(::normalize)
                                val matched = byEpgId[xmlKey]
                                    ?: dispNorm?.let { byNormName[it] }
                                    ?: byNormName[normalize(currentXmlChannelId!!)]
                                    ?: emptyList()
                                for (ch in matched) {
                                    collected.getOrPut(ch.id) { mutableListOf() }.add(
                                        EpgProgram(
                                            channelId = ch.id,
                                            title = currentTitle,
                                            description = currentDesc,
                                            startEpochMs = currentStartMs,
                                            endEpochMs = currentStopMs,
                                        )
                                    )
                                }
                            }
                            insideProgramme = false
                            currentXmlChannelId = null
                        }
                    }
                    currentTag = ""
                }
            }
            event = parser.next()
        }

        return collected.values.mapNotNull { list ->
            val sorted = list.sortedBy { it.startEpochMs }
            val current = sorted.firstOrNull { it.startEpochMs <= nowMs && it.endEpochMs >= nowMs }
                ?: sorted.firstOrNull()
                ?: return@mapNotNull null
            val next = sorted.firstOrNull { it.startEpochMs >= current.endEpochMs }
            current.copy(nextTitle = next?.title)
        }
    }

    private fun normalize(name: String): String =
        name.lowercase()
            .replace(Regex("""\b(hd|sd|uhd|de|germany|austria|swiss)\b"""), "")
            .replace(Regex("""[^a-z0-9]"""), "")

    private fun parseXmltvTime(raw: String?): Long {
        if (raw.isNullOrBlank()) return 0L
        val fmtWithTz = SimpleDateFormat("yyyyMMddHHmmss Z", Locale.US)
        val fmtNoTz = SimpleDateFormat("yyyyMMddHHmmss", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        return runCatching { fmtWithTz.parse(raw)?.time }.getOrNull()
            ?: runCatching { fmtNoTz.parse(raw.take(14))?.time }.getOrNull()
            ?: 0L
    }
}
