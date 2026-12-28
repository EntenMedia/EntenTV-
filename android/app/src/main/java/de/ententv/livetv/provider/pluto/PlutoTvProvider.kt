package de.ententv.livetv.provider.pluto

import de.ententv.livetv.core.model.Channel
import de.ententv.livetv.core.model.ChannelProvider
import de.ententv.livetv.core.model.EpgProgram
import de.ententv.livetv.core.model.ResolvedStream
import de.ententv.livetv.core.model.StreamType
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Pluto TV Deutschland provider using boot.pluto.tv/v4/start
 * and service-channels.clusters.pluto.tv/v2/guide/channels (no login required).
 */
class PlutoTvProvider(
    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .build(),
) : ChannelProvider {

    override val id: String = "pluto_de"
    override val displayName: String = "Pluto TV Deutschland"
    override val requiresLogin: Boolean = false

    private val deviceId = UUID.randomUUID().toString()
    private var sessionToken: String? = null
    private var stitcherBaseUrl: String = "https://cfd-v4-service-channel-stitcher-use1-1.prd.pluto.tv"

    private suspend fun ensureSession(): Result<String> = withContext(Dispatchers.IO) {
        sessionToken?.let { return@withContext Result.success(it) }
        val url = "https://boot.pluto.tv/v4/start" +
            "?appName=web&appVersion=8.0.0&deviceVersion=120.0.0" +
            "&deviceModel=web&deviceMake=chrome&deviceType=web" +
            "&clientID=$deviceId&clientModelNumber=1.0.0&serverSideAds=false"
        try {
            val req = Request.Builder().url(url).header("Accept", "application/json").build()
            httpClient.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    return@withContext Result.failure(
                        IllegalStateException("Pluto TV Session fehlgeschlagen (HTTP ${res.code}).")
                    )
                }
                val json = JSONObject(res.body?.string().orEmpty())
                val token = json.optString("sessionToken")
                if (token.isBlank()) {
                    return@withContext Result.failure(IllegalStateException("Pluto TV lieferte kein Session-Token."))
                }
                sessionToken = token
                json.optJSONObject("servers")?.optString("stitcher")?.takeIf { it.isNotBlank() }?.let {
                    stitcherBaseUrl = it
                }
                Result.success(token)
            }
        } catch (e: Exception) {
            Result.failure(IllegalStateException("Pluto TV nicht erreichbar: ${e.message}"))
        }
    }

    override suspend fun loadChannels(): Result<List<Channel>> = withContext(Dispatchers.IO) {
        val token = ensureSession().getOrElse { return@withContext Result.failure(it) }
        try {
            val req = Request.Builder()
                .url("https://service-channels.clusters.pluto.tv/v2/guide/channels?limit=1000")
                .header("Authorization", "Bearer $token")
                .header("Accept", "application/json")
                .build()

            httpClient.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    return@withContext Result.failure(
                        IllegalStateException("Pluto TV Kanalliste fehlgeschlagen (HTTP ${res.code}).")
                    )
                }
                val root = JSONObject(res.body?.string().orEmpty())
                val data: JSONArray = root.optJSONArray("data") ?: JSONArray()
                val channels = mutableListOf<Channel>()
                for (i in 0 until data.length()) {
                    val ch = data.getJSONObject(i)
                    val chId = ch.optString("id")
                    val name = ch.optString("name")
                    if (chId.isBlank() || name.isBlank()) continue
                    val number = ch.optInt("number", i + 1)
                    val category = ch.optString("category", "Pluto TV")
                    val logoUrl = "https://images.pluto.tv/channels/$chId/colorLogoPNG.png"
                    val hlsUrl = "$stitcherBaseUrl/v2/stitch/hls/channel/$chId/master.m3u8?jwt=$token"
                    channels += Channel(
                        id = "$id:$chId",
                        providerId = id,
                        name = name,
                        number = number,
                        logoUrl = logoUrl,
                        group = category,
                        sortOrder = 2000 + number,
                        epgId = chId,
                        streamRef = hlsUrl,
                    )
                }
                Result.success(channels)
            }
        } catch (e: Exception) {
            Result.failure(IllegalStateException("Pluto TV Kanalliste nicht ladbar: ${e.message}"))
        }
    }

    override suspend fun loadEpg(channels: List<Channel>): Result<List<EpgProgram>> =
        withContext(Dispatchers.IO) {
            val token = ensureSession().getOrElse { return@withContext Result.failure(it) }
            try {
                val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }
                val nowMs = System.currentTimeMillis()
                val startStr = iso.format(nowMs)
                val stopStr = iso.format(nowMs + 4 * 60 * 60 * 1000L)
                val req = Request.Builder()
                    .url("https://service-channels.clusters.pluto.tv/v2/guide/timelines?start=$startStr&duration=240&limit=1000")
                    .header("Authorization", "Bearer $token")
                    .header("Accept", "application/json")
                    .build()

                httpClient.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@withContext Result.success(emptyList())
                    val data = JSONObject(res.body?.string().orEmpty()).optJSONArray("data") ?: JSONArray()
                    val programs = mutableListOf<EpgProgram>()
                    for (i in 0 until data.length()) {
                        val entry = data.getJSONObject(i)
                        val chId = entry.optString("channelId")
                        val timelines = entry.optJSONArray("timelines") ?: continue
                        if (timelines.length() == 0) continue
                        val cur = timelines.getJSONObject(0)
                        val next = if (timelines.length() > 1) timelines.getJSONObject(1) else null
                        val startMs = runCatching { iso.parse(cur.optString("start"))?.time }.getOrNull() ?: nowMs
                        val stopMs = runCatching { iso.parse(cur.optString("stop"))?.time }.getOrNull() ?: (nowMs + 3600_000)
                        programs += EpgProgram(
                            channelId = "$id:$chId",
                            title = cur.optString("title", "Pluto TV"),
                            description = cur.optJSONObject("episode")?.optString("description").orEmpty(),
                            startEpochMs = startMs,
                            endEpochMs = stopMs,
                            nextTitle = next?.optString("title"),
                        )
                    }
                    Result.success(programs)
                }
            } catch (_: Exception) {
                Result.success(emptyList())
            }
        }

    override suspend fun resolveStream(channel: Channel): Result<ResolvedStream> =
        Result.success(
            ResolvedStream(
                url = channel.streamRef,
                type = StreamType.HLS,
            )
        )
}
