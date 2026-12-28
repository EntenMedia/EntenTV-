package de.ententv.livetv.provider.zdfchannels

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
 * ZDF Channels provider using https://www.zdf.de/live-tv (dynamic apiToken + ZappingChannel catalog)
 * and the web player's GraphQL/PTMD queries (api.zdf.de/graphql & api.zdf.de/tmd/2/ngplayer_2_5/live/ptmd/...).
 * Never hardcodes tokens or stream URLs.
 */
class ZdfChannelsProvider(
    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .build(),
) : ChannelProvider {

    override val id: String = "zdfchannels"
    override val displayName: String = "ZDF Channels"
    override val requiresLogin: Boolean = false

    @Volatile
    private var cachedApiToken: String? = null

    private fun fetchLivePage(): Pair<String?, List<Channel>> {
        val req = Request.Builder()
            .url("https://www.zdf.de/live-tv")
            .header("User-Agent", "Mozilla/5.0 (Linux; Android 13) EntenTV/1.0")
            .header("Accept", "text/html")
            .build()
        httpClient.newCall(req).execute().use { res ->
            if (!res.isSuccessful) error("zdf.de/live-tv antwortete mit HTTP ${res.code}.")
            val html = res.body?.string().orEmpty().replace("\\\"", "\"")
            val token = TOKEN_REGEX.find(html)?.groupValues?.get(1)
            cachedApiToken = token

            val channels = mutableListOf<Channel>()
            val seen = mutableSetOf<String>()
            for (m in CHANNEL_REGEX.findAll(html)) {
                val cid = m.groupValues[1]
                if (!seen.add(cid)) continue
                val title = m.groupValues[3].replace("\\u0026", "&").trim()
                    .ifBlank { m.groupValues[2].replace("\\u0026", "&").trim() }
                val logo = m.groupValues[4].replace("\\u0026", "&")
                channels += Channel(
                    id = "$id:$cid",
                    providerId = id,
                    name = title,
                    number = channels.size + 1,
                    logoUrl = logo,
                    group = "ZDF Channels",
                    sortOrder = 1500 + channels.size,
                    epgId = cid,
                    streamRef = cid,
                )
            }
            return token to channels
        }
    }

    override suspend fun loadChannels(): Result<List<Channel>> = withContext(Dispatchers.IO) {
        try {
            val (_, channels) = fetchLivePage()
            Result.success(channels)
        } catch (e: Exception) {
            Result.failure(IllegalStateException("ZDF Channels nicht ladbar: ${e.message}"))
        }
    }

    override suspend fun loadEpg(channels: List<Channel>): Result<List<EpgProgram>> =
        Result.success(emptyList())

    override suspend fun resolveStream(channel: Channel): Result<ResolvedStream> =
        withContext(Dispatchers.IO) {
            try {
                val token = cachedApiToken ?: fetchLivePage().first
                    ?: return@withContext Result.failure(
                        IllegalStateException("Öffentliches ZDF-API-Token konnte nicht aus zdf.de/live-tv gelesen werden.")
                    )

                fun gql(op: String, query: String, variables: JSONObject): JSONObject? {
                    val body = JSONObject()
                        .put("operationName", op)
                        .put("query", query)
                        .put("variables", variables)
                        .toString()
                        .toRequestBody("application/json".toMediaType())
                    val req = Request.Builder()
                        .url("https://api.zdf.de/graphql")
                        .post(body)
                        .header("Api-Auth", "Bearer $token")
                        .header("Origin", "https://www.zdf.de")
                        .header("Referer", "https://www.zdf.de/live-tv")
                        .build()
                    httpClient.newCall(req).execute().use { res ->
                        if (!res.isSuccessful) return null
                        return runCatching { JSONObject(res.body?.string().orEmpty()) }.getOrNull()
                    }
                }

                val ucVars = JSONObject()
                    .put("configuration", "channel-zapping")
                    .put("collectionId", "")
                    .put(
                        "input",
                        JSONObject()
                            .put("appId", "zdf-web-9c2466fe")
                            .put("filters", JSONObject())
                            .put("pagination", JSONObject())
                            .put("user", JSONObject().put("abGroup", "").put("userSegment", ""))
                    )
                val ucRes = gql("SortedUseCaseConfigurations", USE_CASES_QUERY, ucVars)
                val useCases = ucRes?.optJSONObject("data")
                    ?.optJSONObject("sortedUseCaseConfigurations")
                    ?.optJSONArray("useCases")
                if (useCases == null || useCases.length() == 0) {
                    return@withContext Result.failure(
                        IllegalStateException(
                            "ZDF GraphQL (sortedUseCaseConfigurations) lieferte keine aktiven Cluster zurück (useCases: []). Stream-Abruf erfordert ggf. eine echte ZDF-Sitzung/Geo-Kontext."
                        )
                    )
                }

                for (i in 0 until useCases.length()) {
                    val uc = useCases.getJSONObject(i)
                    if (uc.optString("resolver") != "clusterlist") continue
                    val cfg = uc.optString("configuration")
                    val clVars = JSONObject()
                        .put("configuration", cfg)
                        .put("collectionId", "")
                        .put(
                            "input",
                            JSONObject()
                                .put("appId", "zdf-web-9c2466fe")
                                .put("filters", JSONObject())
                                .put("pagination", JSONObject().put("first", 30))
                                .put("user", JSONObject().put("abGroup", "").put("userSegment", ""))
                        )
                    val clRes = gql("Clusterlist", CLUSTER_QUERY, clVars)
                    val clusters = clRes?.optJSONObject("data")
                        ?.optJSONObject("clusterlist")
                        ?.optJSONArray("clusters") ?: continue
                    for (c in 0 until clusters.length()) {
                        val cluster = clusters.getJSONObject(c)
                        if (cluster.optString("clusterId") != channel.streamRef) continue
                        val tpl = cluster.optJSONArray("items")
                            ?.optJSONObject(0)
                            ?.optJSONObject("currentMedia")
                            ?.optJSONArray("nodes")
                            ?.optJSONObject(0)
                            ?.optString("ptmdTemplate")
                            .orEmpty()
                        if (tpl.isBlank()) continue
                        val ptmdUrl = "https://api.zdf.de${tpl.replace("{playerId}", "ngplayer_2_5")}"
                        val pReq = Request.Builder()
                            .url(ptmdUrl)
                            .header("Api-Auth", "Bearer $token")
                            .header("Accept", "application/json")
                            .build()
                        httpClient.newCall(pReq).execute().use { pRes ->
                            if (!pRes.isSuccessful) continue
                            val ptmd = JSONObject(pRes.body?.string().orEmpty())
                            val pList = ptmd.optJSONArray("priorityList") ?: continue
                            for (p in 0 until pList.length()) {
                                val forms = pList.getJSONObject(p).optJSONArray("formitaeten") ?: continue
                                for (f in 0 until forms.length()) {
                                    val form = forms.getJSONObject(f)
                                    if (!form.optString("type").contains("m3u8")) continue
                                    val uri = form.optJSONArray("qualities")
                                        ?.optJSONObject(0)
                                        ?.optJSONObject("audio")
                                        ?.optJSONArray("tracks")
                                        ?.optJSONObject(0)
                                        ?.optString("uri")
                                        .orEmpty()
                                    if (uri.startsWith("https://")) {
                                        return@withContext Result.success(
                                            ResolvedStream(url = uri, type = StreamType.HLS)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                Result.failure(
                    IllegalStateException("Kein passender HLS-Stream im ZDF-PTMD-Ergebnis für ${channel.name} gefunden.")
                )
            } catch (e: Exception) {
                Result.failure(IllegalStateException("ZDF Channels Streamfehler: ${e.message}"))
            }
        }

    companion object {
        private val TOKEN_REGEX = Regex(""""apiToken":"([^"]+)"""")
        private val CHANNEL_REGEX = Regex(
            """"channelId":"([a-f0-9-]+)","title":"([^"]+)","teaser":\{"title":"([^"]+)","imageWithoutLogo":\{"layouts":\{[^}]*"dim384X216":"([^"]+)""""
        )
        private const val USE_CASES_QUERY = """
            query SortedUseCaseConfigurations($configuration: String!, $collectionId: String!, $input: RecommendationInput!) {
              sortedUseCaseConfigurations(configuration: $configuration, collectionId: $collectionId, input: $input) {
                useCases { resolver configuration isPersonalized maxClusters }
              }
            }
        """
        private const val CLUSTER_QUERY = """
            query Clusterlist($configuration: String!, $collectionId: String!, $input: RecommendationInput!) {
              clusterlist(configuration: $configuration, collectionId: $collectionId, input: $input) {
                clusters {
                  clusterId
                  clusterLabel
                  items {
                    ... on Video {
                      canonical
                      title
                      currentMedia { nodes { ptmdTemplate ... on VodMedia { duration } } }
                    }
                  }
                }
              }
            }
        """
    }
}
