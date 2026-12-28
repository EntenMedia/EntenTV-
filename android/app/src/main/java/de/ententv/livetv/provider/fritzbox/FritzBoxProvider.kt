package de.ententv.livetv.provider.fritzbox

import android.content.Context
import android.net.Uri
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSpec
import de.ententv.livetv.core.model.Channel
import de.ententv.livetv.core.model.ChannelProvider
import de.ententv.livetv.core.model.EpgProgram
import de.ententv.livetv.core.model.ResolvedStream
import de.ententv.livetv.core.model.StreamType
import de.ententv.livetv.player.datasource.RtpMulticastDataSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.util.concurrent.TimeUnit

class FritzBoxProvider(
    private val context: Context,
    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(5, TimeUnit.SECONDS)
        .build(),
) : ChannelProvider {

    override val id: String = "fritzbox"
    override val displayName: String = "FRITZ!Box Live TV"
    override val requiresLogin: Boolean = false

    private val cacheFile: File
        get() = File(context.filesDir, "fritzbox_avm_playlist.m3u")

    override suspend fun loadChannels(): Result<List<Channel>> = withContext(Dispatchers.IO) {
        try {
            val request = Request.Builder().url(AVM_M3U_URL).get().build()
            val bodyText = httpClient.newCall(request).execute().use { res ->
                if (!res.isSuccessful) {
                    val cached = readCachedM3u()
                    if (cached != null) return@withContext Result.success(parseM3u(cached))
                    return@withContext Result.failure(
                        IllegalStateException("AVM-Senderliste nicht erreichbar (HTTP ${res.code}).")
                    )
                }
                res.body?.string() ?: ""
            }
            if (bodyText.isNotBlank()) {
                cacheFile.writeText(bodyText, Charsets.UTF_8)
            }
            Result.success(parseM3u(bodyText))
        } catch (e: Exception) {
            val cached = readCachedM3u()
            if (cached != null) {
                Result.success(parseM3u(cached))
            } else {
                Result.failure(IllegalStateException("FRITZ!Box-Liste nicht ladbar: ${e.message}"))
            }
        }
    }

    override suspend fun loadEpg(channels: List<Channel>): Result<List<EpgProgram>> =
        Result.success(emptyList()) // Mapped via XMLTV sources by channel name

    override suspend fun resolveStream(channel: Channel): Result<ResolvedStream> =
        Result.success(
            ResolvedStream(
                url = channel.streamRef,
                type = StreamType.RTP_MULTICAST,
            )
        )

    /**
     * Checks within ~5s whether the device receives real RTP multicast packets in the FRITZ!Box LAN.
     */
    @UnstableApi
    suspend fun verifyHomeNetworkStream(testRtpUrl: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            val ds = RtpMulticastDataSource(context, timeoutMs = 5000)
            try {
                ds.open(DataSpec(Uri.parse(testRtpUrl)))
                val probe = ByteArray(188)
                val read = ds.read(probe, 0, probe.size)
                if (read > 0) {
                    Result.success(Unit)
                } else {
                    Result.failure(
                        IllegalStateException("Kein Multicast-Datenstrom empfangen. Bist du im FRITZ!Box-Heimnetz?")
                    )
                }
            } catch (e: Exception) {
                Result.failure(
                    IllegalStateException("Heimnetz-Prüfung fehlgeschlagen (5 Sek.): ${e.message}")
                )
            } finally {
                ds.close()
            }
        }

    private fun readCachedM3u(): String? =
        if (cacheFile.exists()) cacheFile.readText(Charsets.UTF_8) else null

    fun parseM3u(rawM3u: String): List<Channel> {
        val result = mutableListOf<Channel>()
        var pendingTitle: String? = null

        for (rawLine in rawM3u.lineSequence()) {
            val line = rawLine.trim()
            if (line.isEmpty()) continue
            if (line.startsWith("#EXTINF")) {
                pendingTitle = line.substringAfter(',', "").trim().ifEmpty { null }
                continue
            }
            if (line.startsWith("#")) continue
            if (!line.startsWith("rtp://")) continue

            val titleRaw = pendingTitle ?: "Sender ${result.size + 1}"
            val match = LEADING_NUMBER_REGEX.find(titleRaw)
            val number = match?.groupValues?.get(1)?.toIntOrNull()
            val cleanName = match?.groupValues?.get(2)?.trim() ?: titleRaw

            result += Channel(
                id = "$id:${number ?: result.size + 1}:$cleanName",
                providerId = id,
                name = cleanName,
                number = number,
                group = if (cleanName.contains("HD", ignoreCase = true)) "FRITZ!Box HD" else "FRITZ!Box SD",
                sortOrder = number ?: (1000 + result.size),
                epgId = cleanName,
                streamRef = line,
            )
            pendingTitle = null
        }

        return result.sortedWith(compareBy({ it.number ?: Int.MAX_VALUE }, { it.name }))
    }

    companion object {
        const val AVM_M3U_URL = "http://download.avm.de/tv/1/m3u/zdf.m3u"
        private val LEADING_NUMBER_REGEX = Regex("""^\((\d+)\)\s*(.+)$""")
    }
}
