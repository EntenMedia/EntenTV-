package de.ententv.livetv.provider.xiaomi

import de.ententv.livetv.core.model.Channel
import de.ententv.livetv.core.model.ChannelProvider
import de.ententv.livetv.core.model.EpgProgram
import de.ententv.livetv.core.model.ResolvedStream

/**
 * Xiaomi TV+ placeholder provider.
 * Both Section 10 links are informational articles (not API endpoints):
 * - https://www.broadbandtvnews.com/2024/01/22/stingray-launches-fast-channels-in-europe-on-xiaomi-tv-with-thema/
 * - https://www.mi.com/uk/support/article/KA-124775
 * Per Section 9, no public API exists; stream & catalog endpoints require capturing traffic from the Xiaomi TV+ app.
 */
class XiaomiTvPlusProvider : ChannelProvider {

    override val id: String = "xiaomi"
    override val displayName: String = "Xiaomi TV+"
    override val requiresLogin: Boolean = false

    override suspend fun loadChannels(): Result<List<Channel>> =
        Result.failure(
            IllegalStateException(
                "Xiaomi TV+ nicht implementiert: Die Referenzlinks aus Abschnitt 10 sind Presse-/Support-Seiten ohne API. Kanalliste und Stream-URLs müssen per Netzwerkmitschnitt der echten Xiaomi-TV+-App ermittelt werden."
            )
        )

    override suspend fun loadEpg(channels: List<Channel>): Result<List<EpgProgram>> =
        Result.success(emptyList())

    override suspend fun resolveStream(channel: Channel): Result<ResolvedStream> =
        Result.failure(
            IllegalStateException("Xiaomi TV+ Stream-Auflösung nicht implementiert (keine öffentliche API).")
        )

    companion object {
        val REFERENCE_URLS = listOf(
            "https://www.broadbandtvnews.com/2024/01/22/stingray-launches-fast-channels-in-europe-on-xiaomi-tv-with-thema/",
            "https://www.mi.com/uk/support/article/KA-124775",
        )
    }
}
