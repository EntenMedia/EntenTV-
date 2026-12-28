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
            val channels = mutableListOf<Channel>()

            // Dynamic ARD livestream query via api.ardmediathek.de
            val ardReq = Request.Builder()
                .url("https://api.ardmediathek.de/page-gateway/pages/ard/item/Y3JpZDovL2Rhc2Vyc3RlLmRlL0xpdmVzdHJlYW0tRGFzRXJzdGU?devicetype=pc")
                .header("Accept", "application/json")
                .build()
            httpClient.newCall(ardReq).execute().use { res ->
                if (res.isSuccessful) {
                    val json = JSONObject(res.body?.string().orEmpty())
                    val widgets = json.optJSONArray("widgets")
                    if (widgets != null && widgets.length() > 0) {
                        val first = widgets.getJSONObject(0)
                        val title = first.optString("title", "Das Erste")
                        val streams = first.optJSONObject("mediaCollection")
                            ?.optJSONObject("embedded")
                            ?.optJSONArray("_mediaArray")
                            ?.optJSONObject(0)
                            ?.optJSONArray("_mediaStreamArray")
                        val streamUrl = streams?.optJSONObject(0)?.optString("_stream").orEmpty()
                        if (streamUrl.startsWith("https://")) {
                            channels += Channel(
                                id = "ardzdf:das-erste",
                                providerId = id,
                                name = title,
                                number = 1,
                                group = "Öffentlich-Rechtliche",
                                sortOrder = 1,
                                epgId = "DasErste.de",
                                streamRef = streamUrl,
                            )
                        }
                    }
                }
            }

            // Dynamic livestream entries via mediathekviewweb.de/api/query
            val payload = JSONObject().apply {
                put("queries", org.json.JSONArray().put(JSONObject().apply {
                    put("fields", org.json.JSONArray().put("title"))
                    put("query", "Livestream")
                }))
                put("size", 30)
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
                        val seen = channels.map { it.name.lowercase() }.toMutableSet()
                        for (i in 0 until results.length()) {
                            val item = results.getJSONObject(i)
                            val chName = item.optString("channel").trim()
                            val url = item.optString("url_video_hd").ifBlank { item.optString("url_video") }
                            if (chName.isNotBlank() && url.startsWith("https://") && seen.add(chName.lowercase())) {
                                channels += Channel(
                                    id = "ardzdf:${chName.lowercase().replace(Regex("[^a-z0-9]+"), "-")}",
                                    providerId = id,
                                    name = chName,
                                    number = channels.size + 1,
                                    group = "Öffentlich-Rechtliche",
                                    sortOrder = channels.size + 1,
                                    epgId = chName,
                                    streamRef = url,
                                )
                            }
                        }
                    }
                }
            }

            Result.success(channels)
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
