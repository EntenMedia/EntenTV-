package de.ententv.livetv.core.model

enum class StreamType {
    HLS,
    DASH,
    SMOOTH_STREAMING,
    RTSP,
    RTMP,
    PROGRESSIVE,
    RTP_MULTICAST,
    TV_INPUT,
}

data class DrmConfig(
    val schemeUuid: String,
    val licenseUrl: String,
    val headers: Map<String, String> = emptyMap(),
)

data class ResolvedStream(
    val url: String,
    val type: StreamType,
    val headers: Map<String, String> = emptyMap(),
    val drm: DrmConfig? = null,
    val tvInputId: String? = null,
    val channelUri: String? = null,
)

data class EpgProgram(
    val channelId: String,
    val title: String,
    val description: String = "",
    val startEpochMs: Long,
    val endEpochMs: Long,
    val nextTitle: String? = null,
)

data class Channel(
    val id: String,
    val providerId: String,
    val name: String,
    val number: Int? = null,
    val logoUrl: String? = null,
    val group: String = "Allgemein",
    val sortOrder: Int = 0,
    val isFavorite: Boolean = false,
    val isHidden: Boolean = false,
    val epgId: String? = null,
    val streamRef: String,
    val isTunerChannel: Boolean = false,
    val headers: Map<String, String> = emptyMap(),
    val drmLicenseUrl: String? = null,
    val drmScheme: String? = null,
)

interface ChannelProvider {
    val id: String
    val displayName: String
    val requiresLogin: Boolean

    suspend fun loadChannels(): Result<List<Channel>>
    suspend fun loadEpg(channels: List<Channel>): Result<List<EpgProgram>>
    suspend fun resolveStream(channel: Channel): Result<ResolvedStream>
}

class ProviderRegistry(private val providers: List<ChannelProvider>) {
    fun all(): List<ChannelProvider> = providers
    fun byId(id: String): ChannelProvider? = providers.firstOrNull { it.id == id }
}
