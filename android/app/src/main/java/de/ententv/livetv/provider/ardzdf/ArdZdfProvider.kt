package de.ententv.livetv.provider.ardzdf

import de.ententv.livetv.core.model.Channel
import de.ententv.livetv.core.model.ChannelProvider
import de.ententv.livetv.core.model.EpgProgram
import de.ententv.livetv.core.model.ResolvedStream
import de.ententv.livetv.core.model.StreamType
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Dynamically fetches ARD & ZDF live stream URLs via the documented public endpoints
 * (mediathekviewweb.de/api/query & api.ardmediathek.de) without hardcoding stream URLs.
 */
class ArdZdfProvider(
    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .build(),
) : ChannelProvider {

    override val id: String = "ardzdf"
    override val displayName: String = "ARD & ZDF"
    override val requiresLogin: Boolean = false

    override suspend fun loadChannels(): Result<List<Channel>> = withContext(Dispatchers.IO) {
        try {
            val collected = linkedMapOf<String, Channel>()
            val seenUrls = mutableSetOf<String>()

            fun addStream(rawName: String, streamUrl: String) {
                val cleanName = rawName.trim().replace(Regex("""\s*Livestream$""", RegexOption.IGNORE_CASE), "")
                if (cleanName.isBlank() || !streamUrl.contains(".m3u8")) return
                val safeUrl = if (streamUrl.startsWith("http://")) {
                    streamUrl.replaceFirst("http://", "https://")
                } else streamUrl
                if (!safeUrl.startsWith("https://")) return
                val slug = cleanName.lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-')
                if (slug.isBlank() || collected.containsKey(slug) || !seenUrls.add(safeUrl)) return
                collected[slug] = Channel(
                    id = "ardzdf:$slug",
                    providerId = id,
                    name = cleanName,
                    number = collected.size + 1,
                    group = "ARD & ZDF",
                    sortOrder = collected.size + 1,
                    epgId = cleanName,
                    streamRef = safeUrl,
                )
            }

            // Source A: MediathekView live-streams.json (referenced by Axel-Erfurt gist)
            runCatching {
                val liveReq = Request.Builder()
                    .url("https://raw.githubusercontent.com/mediathekview/MServer/master/dist/live-streams.json")
                    .header("Accept", "text/plain")
                    .build()
                httpClient.newCall(liveReq).execute().use { res ->
                    if (res.isSuccessful) {
                        val text = res.body?.string().orEmpty()
                        val rowRegex = Regex(
                            """"X"\s*:\s*\[\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"(?:[^[]*?)(https?://[^"]+\.m3u8[^"]*)"""
                        )
                        for (m in rowRegex.findAll(text)) {
                            val sender = m.groupValues[1]
                            val title = m.groupValues[3].ifBlank { sender }
                            val url = m.groupValues[4]
                            addStream(title, url)
                        }
                    }
                }
            }

            // Source B: Dynamic livestream entries via mediathekviewweb.de/api/query
            runCatching {
                val payload = JSONObject().apply {
                    put("queries", org.json.JSONArray().put(JSONObject().apply {
                        put("fields", org.json.JSONArray().put("topic"))
                        put("query", "Livestream")
                    }))
                    put("size", 40)
                    put("sortBy", "timestamp")
                    put("sortOrder", "desc")
                }
                val mvwReq = Request.Builder()
                    .url("https://mediathekviewweb.de/api/query")
                    .post(payload.toString().toRequestBody("application/json".toMediaType()))
                    .header("Accept", "application/json")
                    .build()

                httpClient.newCall(mvwReq).execute().use { res ->
                    if (res.isSuccessful) {
                        val json = JSONObject(res.body?.string().orEmpty())
                        val results = json.optJSONObject("result")?.optJSONArray("results")
                        if (results != null) {
                            for (i in 0 until results.length()) {
                                val item = results.getJSONObject(i)
                                val url = item.optString("url_video_hd").ifBlank { item.optString("url_video") }
                                val title = item.optString("title").ifBlank { item.optString("channel") }
                                if (title.isNotBlank() && url.contains(".m3u8")) {
                                    addStream(title, url)
                                }
                            }
                        }
                    }
                }
            }

            val priority = listOf(
                "Das Erste", "ARD", "ZDF", "ZDFneo", "ZDF.neo", "ZDFinfo", "ZDF.info",
                "3sat", "ARTE", "Phoenix", "KiKA", "ONE", "ARD-alpha", "tagesschau24",
                "BR", "NDR", "WDR", "SWR", "MDR", "rbb", "HR", "SR", "DW",
            )
            val sorted = collected.values.sortedWith(
                compareBy(
                    { ch -> priority.indexOfFirst { p -> ch.name.contains(p, ignoreCase = true) }.let { if (it == -1) 999 else it } },
                    { ch -> ch.name.lowercase() },
                )
            ).mapIndexed { idx, ch -> ch.copy(number = idx + 1, sortOrder = idx + 1) }

            Result.success(sorted)
        } catch (e: Exception) {
            Result.failure(IllegalStateException("ARD/ZDF-Abruf fehlgeschlagen: ${e.message}"))
        }
    }

    override suspend fun loadEpg(channels: List<Channel>): Result<List<EpgProgram>> =
        Result.success(emptyList()) // Mapped via XMLTV (rytecDE_Basic.gz / iptv-org/epg)

    override suspend fun resolveStream(channel: Channel): Result<ResolvedStream> =
        Result.success(
            ResolvedStream(
                url = channel.streamRef,
                type = if (channel.streamRef.contains(".m3u8")) StreamType.HLS else StreamType.PROGRESSIVE,
            )
        )
}
