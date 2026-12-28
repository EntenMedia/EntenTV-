package de.ententv.livetv.provider.zattoo

import de.ententv.livetv.core.model.Channel
import de.ententv.livetv.core.model.ChannelProvider
import de.ententv.livetv.core.model.EpgProgram
import de.ententv.livetv.core.model.ResolvedStream
import de.ententv.livetv.core.model.StreamType
import de.ententv.livetv.core.security.CredentialStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.FormBody
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Zattoo provider following the pvr.zattoo sequence:
 * 1) GET /token/json (fallback: /login app_tid extraction)
 * 2) POST /zapi/v2/session/hello
 * 3) POST /zapi/v2/account/login
 * 4) GET /zapi/v2/cached/channels/<power_guide_hash>
 * 5) POST /zapi/watch
 *
 * Credentials and session cookies are kept exclusively via Android Keystore / in-memory cookie jar.
 * Error messages never contain passwords or tokens.
 */
class ZattooProvider(
    private val credentialStore: CredentialStore,
) : ChannelProvider {

    override val id: String = "zattoo"
    override val displayName: String = "Zattoo Free"
    override val requiresLogin: Boolean = true

    private val cookieStore = mutableMapOf<String, MutableList<Cookie>>()
    private var powerGuideHash: String? = null

    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .cookieJar(object : CookieJar {
            override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
                val list = cookieStore.getOrPut(url.host) { mutableListOf() }
                for (cookie in cookies) {
                    list.removeAll { it.name == cookie.name }
                    list += cookie
                }
            }

            override fun loadForRequest(url: HttpUrl): List<Cookie> =
                cookieStore[url.host].orEmpty()
        })
        .build()

    suspend fun login(email: String, password: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            val appToken = fetchAppToken().getOrElse { return@withContext Result.failure(it) }

            val helloBody = FormBody.Builder()
                .add("client_app_token", appToken)
                .add("uuid", UUID.randomUUID().toString())
                .add("lang", "de")
                .add("format", "json")
                .build()

            val helloReq = Request.Builder()
                .url("$BASE_URL/zapi/v2/session/hello")
                .post(helloBody)
                .build()

            httpClient.newCall(helloReq).execute().use { res ->
                if (!res.isSuccessful) {
                    return@withContext Result.failure(
                        IllegalStateException("Zattoo session/hello abgelehnt (HTTP ${res.code}).")
                    )
                }
            }

            val loginBody = FormBody.Builder()
                .add("login", email)
                .add("password", password)
                .add("remember", "true")
                .add("format", "json")
                .build()

            val loginReq = Request.Builder()
                .url("$BASE_URL/zapi/v2/account/login")
                .post(loginBody)
                .build()

            httpClient.newCall(loginReq).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                val json = runCatching { JSONObject(raw) }.getOrNull()
                if (!res.isSuccessful || json?.optBoolean("success", true) == false || json?.optBoolean("active", true) == false) {
                    return@withContext Result.failure(
                        IllegalStateException("Zattoo-Anmeldung abgelehnt (HTTP ${res.code}).")
                    )
                }
                powerGuideHash = json?.optJSONObject("session")?.optString("power_guide_hash")
                credentialStore.saveSecret("${id}_email", email)
                credentialStore.saveSecret("${id}_password", password)
                Result.success("Angemeldet (HTTP ${res.code}).")
            }
        } catch (e: Exception) {
            Result.failure(IllegalStateException("Zattoo nicht erreichbar: ${e.message}"))
        }
    }

    suspend fun logout() = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder()
                .url("$BASE_URL/zapi/v2/account/logout")
                .post(FormBody.Builder().build())
                .build()
            httpClient.newCall(req).execute().close()
        }
        cookieStore.clear()
        powerGuideHash = null
        credentialStore.clearProvider(id)
    }

    private fun fetchAppToken(): Result<String> {
        val tokenReq = Request.Builder().url("$BASE_URL/token/json").get().build()
        httpClient.newCall(tokenReq).execute().use { res ->
            if (res.isSuccessful) {
                val json = runCatching { JSONObject(res.body?.string().orEmpty()) }.getOrNull()
                val tok = json?.optString("session_token")
                if (!tok.isNullOrBlank()) return Result.success(tok)
            }
        }
        val htmlReq = Request.Builder().url("$BASE_URL/login").get().build()
        httpClient.newCall(htmlReq).execute().use { res ->
            if (!res.isSuccessful) {
                return Result.failure(IllegalStateException("Zattoo-Token-Abruf fehlgeschlagen (HTTP ${res.code})."))
            }
            val html = res.body?.string().orEmpty()
            val match = APP_TOKEN_REGEX.find(html) ?: APP_TID_REGEX.find(html)
            val token = match?.groupValues?.get(1)
            return if (!token.isNullOrBlank()) {
                Result.success(token)
            } else {
                Result.failure(IllegalStateException("Zattoo-App-Token nicht in Login-Seite gefunden (HTTP ${res.code})."))
            }
        }
    }

    override suspend fun loadChannels(): Result<List<Channel>> = withContext(Dispatchers.IO) {
        val hash = powerGuideHash
            ?: return@withContext Result.failure(IllegalStateException("Bitte zuerst bei Zattoo anmelden."))
        try {
            val req = Request.Builder()
                .url("$BASE_URL/zapi/v2/cached/channels/$hash?details=False")
                .get()
                .build()
            httpClient.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    return@withContext Result.failure(IllegalStateException("Zattoo-Kanalliste fehlgeschlagen (HTTP ${res.code})."))
                }
                val groups = JSONObject(res.body?.string().orEmpty()).optJSONArray("channel_groups")
                val channels = mutableListOf<Channel>()
                val seen = mutableSetOf<String>()
                if (groups != null) {
                    for (g in 0 until groups.length()) {
                        val group = groups.getJSONObject(g)
                        val groupTitle = group.optString("name", "Zattoo")
                        val chArr = group.optJSONArray("channels") ?: continue
                        for (i in 0 until chArr.length()) {
                            val ch = chArr.getJSONObject(i)
                            val cid = ch.optString("cid").ifBlank { ch.optString("id") }
                            val title = ch.optString("title")
                            if (cid.isBlank() || title.isBlank() || !seen.add(cid)) continue
                            val logoPath = ch.optJSONArray("qualities")?.optJSONObject(0)?.optString("logo_white_84")
                            val logo = if (!logoPath.isNullOrBlank()) {
                                if (logoPath.startsWith("http")) logoPath else "https://images.zattic.com$logoPath"
                            } else null
                            channels += Channel(
                                id = "$id:$cid",
                                providerId = id,
                                name = title,
                                number = channels.size + 1,
                                logoUrl = logo,
                                group = groupTitle,
                                sortOrder = 3000 + channels.size,
                                epgId = cid,
                                streamRef = cid,
                            )
                        }
                    }
                }
                Result.success(channels)
            }
        } catch (e: Exception) {
            Result.failure(IllegalStateException("Zattoo-Kanalliste nicht ladbar: ${e.message}"))
        }
    }

    override suspend fun loadEpg(channels: List<Channel>): Result<List<EpgProgram>> =
        withContext(Dispatchers.IO) {
            val hash = powerGuideHash ?: return@withContext Result.success(emptyList())
            val nowSec = System.currentTimeMillis() / 1000L
            val endSec = nowSec + 3 * 3600L
            try {
                val req = Request.Builder()
                    .url("$BASE_URL/zapi/v2/cached/program/power_guide/$hash?start=$nowSec&end=$endSec&complete=False")
                    .get()
                    .build()
                httpClient.newCall(req).execute().use { res ->
                    if (!res.isSuccessful) return@withContext Result.success(emptyList())
                    val chArr = JSONObject(res.body?.string().orEmpty()).optJSONArray("channels")
                        ?: return@withContext Result.success(emptyList())
                    val programs = mutableListOf<EpgProgram>()
                    for (i in 0 until chArr.length()) {
                        val ch = chArr.getJSONObject(i)
                        val cid = ch.optString("cid")
                        val pArr = ch.optJSONArray("programs") ?: continue
                        if (pArr.length() == 0) continue
                        val cur = pArr.getJSONObject(0)
                        val next = if (pArr.length() > 1) pArr.getJSONObject(1) else null
                        programs += EpgProgram(
                            channelId = "$id:$cid",
                            title = cur.optString("t", ""),
                            startEpochMs = cur.optLong("s", nowSec) * 1000L,
                            endEpochMs = cur.optLong("e", nowSec + 3600) * 1000L,
                            nextTitle = next?.optString("t"),
                        )
                    }
                    Result.success(programs)
                }
            } catch (_: Exception) {
                Result.success(emptyList())
            }
        }

    override suspend fun resolveStream(channel: Channel): Result<ResolvedStream> =
        withContext(Dispatchers.IO) {
            try {
                val body = FormBody.Builder()
                    .add("cid", channel.streamRef)
                    .add("stream_type", "hls")
                    .add("https_watch_urls", "True")
                    .build()
                val req = Request.Builder().url("$BASE_URL/zapi/watch").post(body).build()
                httpClient.newCall(req).execute().use { res ->
                    val json = runCatching { JSONObject(res.body?.string().orEmpty()) }.getOrNull()
                    if (!res.isSuccessful || json?.optBoolean("success", true) == false) {
                        return@withContext Result.failure(
                            IllegalStateException("Zattoo-Stream abgelehnt (HTTP ${res.code}).")
                        )
                    }
                    val stream = json?.optJSONObject("stream")
                    val url = stream?.optJSONArray("watch_urls")?.optJSONObject(0)?.optString("url")
                        ?: stream?.optString("url").orEmpty()
                    if (!url.startsWith("https://")) {
                        return@withContext Result.failure(IllegalStateException("Zattoo lieferte keine gültige Stream-URL."))
                    }
                    Result.success(ResolvedStream(url = url, type = StreamType.HLS))
                }
            } catch (e: Exception) {
                Result.failure(IllegalStateException("Zattoo /zapi/watch fehlgeschlagen: ${e.message}"))
            }
        }

    private var trackedWatchSecondsThisMonth: Long = 0L

    fun recordWatchSeconds(seconds: Long) {
        if (seconds > 0) trackedWatchSecondsThisMonth += seconds
    }

    fun getMonthlyWatchHours(): Double = trackedWatchSecondsThisMonth / 3600.0

    fun isNearFreeTierLimit(): Boolean = getMonthlyWatchHours() >= FREE_TIER_WARN_HOURS

    companion object {
        private const val BASE_URL = "https://zattoo.com"
        const val FREE_TIER_LIMIT_HOURS = 30
        const val FREE_TIER_WARN_HOURS = 25.0
        private val APP_TOKEN_REGEX = Regex("""window\.appToken\s*=\s*['"]([a-f0-9-]+)['"]""", RegexOption.IGNORE_CASE)
        private val APP_TID_REGEX = Regex(""""app_tid"\s*:\s*"([a-f0-9-]+)"""", RegexOption.IGNORE_CASE)
    }
}
