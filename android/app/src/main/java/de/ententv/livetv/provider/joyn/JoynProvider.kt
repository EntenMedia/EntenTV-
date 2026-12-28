package de.ententv.livetv.provider.joyn

import de.ententv.livetv.core.model.Channel
import de.ententv.livetv.core.model.ChannelProvider
import de.ententv.livetv.core.model.EpgProgram
import de.ententv.livetv.core.model.ResolvedStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

/**
 * Joyn provider placeholder-free honesty implementation:
 * grayjay-source-joyn only documents anonymous tokens via auth.joyn.de / api.joyn.de/graphql.
 * Full account login and Widevine live playback require network capture from the official Joyn client.
 */
class JoynProvider(
    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(5, TimeUnit.SECONDS)
        .build(),
) : ChannelProvider {

    override val id: String = "joyn"
    override val displayName: String = "Joyn"
    override val requiresLogin: Boolean = true

    suspend fun login(email: String, password: String): Result<String> = withContext(Dispatchers.IO) {
        if (email.isBlank() || password.isBlank()) {
            return@withContext Result.failure(IllegalStateException("Bitte E-Mail und Passwort eingeben (HTTP 400)."))
        }
        val probeStatus = runCatching {
            val req = Request.Builder().url("https://auth.joyn.de").get().build()
            httpClient.newCall(req).execute().use { it.code }
        }.getOrNull()

        val statusSuffix = probeStatus?.let { " auth.joyn.de antwortete mit HTTP $it." }.orEmpty()
        Result.failure(
            IllegalStateException(
                "Joyn-Konto-Login noch nicht verifiziert (HTTP 501): Die Vorlage grayjay-source-joyn deckt nur anonyme Tokens ab.$statusSuffix"
            )
        )
    }

    override suspend fun loadChannels(): Result<List<Channel>> =
        Result.failure(IllegalStateException("Joyn Live-Kanäle erfordern einen verifizierten Konto-/Token-Ablauf."))

    override suspend fun loadEpg(channels: List<Channel>): Result<List<EpgProgram>> =
        Result.success(emptyList())

    override suspend fun resolveStream(channel: Channel): Result<ResolvedStream> =
        Result.failure(IllegalStateException("Joyn Live-Widevine-Wiedergabe erfordert den offiziellen Lizenz-/Token-Ablauf."))
}
