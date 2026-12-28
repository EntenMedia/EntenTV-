package de.ententv.livetv.player

import android.content.Context
import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import de.ententv.livetv.core.model.ResolvedStream
import de.ententv.livetv.core.model.StreamType
import de.ententv.livetv.player.datasource.RtpMulticastDataSource
import java.util.UUID

data class DecoderSettings(
    val useSoftwareVideo: Boolean = false,
    val useSoftwareAudio: Boolean = false,
)

/**
 * Single centralized Media3 ExoPlayer engine shared by all providers.
 * Supports seamless channel switching without rebuilding the player,
 * custom RTP multicast data source, Widevine DRM, and automatic decoder fallback.
 */
@UnstableApi
class LivePlayerEngine(
    private val context: Context,
    private val onError: (String, Boolean) -> Unit,
) {
    private var currentSettings = DecoderSettings()
    private var playerInstance: ExoPlayer? = null

    fun getOrCreatePlayer(): ExoPlayer {
        return playerInstance ?: buildPlayer(currentSettings).also { playerInstance = it }
    }

    private var currentHeaders: Map<String, String> = emptyMap()

    private fun buildPlayer(settings: DecoderSettings, headers: Map<String, String> = emptyMap()): ExoPlayer {
        val httpFactory = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(8000)
            .setReadTimeoutMs(10000)
            .apply {
                if (headers.isNotEmpty()) {
                    setDefaultRequestProperties(headers)
                    headers["User-Agent"]?.let { setUserAgent(it) }
                }
            }

        val upstreamFactory = DefaultDataSource.Factory(context, httpFactory)

        val routingDataSourceFactory = DataSource.Factory {
            val defaultSource = upstreamFactory.createDataSource()
            val rtpSource = RtpMulticastDataSource(context)
            object : DataSource {
                private var active: DataSource = defaultSource
                override fun addTransferListener(transferListener: androidx.media3.datasource.TransferListener) {
                    defaultSource.addTransferListener(transferListener)
                    rtpSource.addTransferListener(transferListener)
                }
                override fun open(dataSpec: androidx.media3.datasource.DataSpec): Long {
                    active = if (dataSpec.uri.scheme.equals("rtp", ignoreCase = true)) rtpSource else defaultSource
                    return active.open(dataSpec)
                }
                override fun read(buffer: ByteArray, offset: Int, length: Int): Int =
                    active.read(buffer, offset, length)
                override fun getUri(): Uri? = active.uri
                override fun close() = active.close()
            }
        }

        val renderersFactory = DefaultRenderersFactory(context).apply {
            setEnableDecoderFallback(true)
            val extMode = if (settings.useSoftwareVideo || settings.useSoftwareAudio) {
                DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER
            } else {
                DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON
            }
            setExtensionRendererMode(extMode)
        }

        return ExoPlayer.Builder(context, renderersFactory)
            .setMediaSourceFactory(DefaultMediaSourceFactory(routingDataSourceFactory))
            .build()
            .apply {
                playWhenReady = true
                addListener(object : Player.Listener {
                    override fun onPlayerError(error: PlaybackException) {
                        val suggestSoftware = error.errorCode in setOf(
                            PlaybackException.ERROR_CODE_DECODER_INIT_FAILED,
                            PlaybackException.ERROR_CODE_DECODING_FAILED,
                            PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED,
                        ) && (!currentSettings.useSoftwareVideo || !currentSettings.useSoftwareAudio)

                        val msg = "Wiedergabefehler (${error.errorCodeName}): ${error.message ?: "Stream nicht abspielbar"}"
                        onError(msg, suggestSoftware)
                    }
                })
            }
    }

    fun play(stream: ResolvedStream, settings: DecoderSettings) {
        if (settings != currentSettings || stream.headers != currentHeaders) {
            currentSettings = settings
            currentHeaders = stream.headers
            playerInstance?.release()
            playerInstance = buildPlayer(settings, stream.headers)
        }

        val player = getOrCreatePlayer()
        val mediaItemBuilder = MediaItem.Builder()
            .setUri(stream.url)

        val drm = stream.drm
        if (drm != null) {
            val uuid = when {
                drm.schemeUuid.contains("clearkey", ignoreCase = true) -> C.CLEARKEY_UUID
                drm.schemeUuid.contains("widevine", ignoreCase = true) -> C.WIDEVINE_UUID
                else -> runCatching { UUID.fromString(drm.schemeUuid) }.getOrNull() ?: C.WIDEVINE_UUID
            }
            mediaItemBuilder.setDrmConfiguration(
                MediaItem.DrmConfiguration.Builder(uuid)
                    .setLicenseUri(drm.licenseUrl)
                    .setLicenseRequestHeaders(drm.headers)
                    .build()
            )
        }

        when (stream.type) {
            StreamType.HLS -> mediaItemBuilder.setMimeType("application/x-mpegURL")
            StreamType.DASH -> mediaItemBuilder.setMimeType("application/dash+xml")
            StreamType.SMOOTH_STREAMING -> mediaItemBuilder.setMimeType("application/vnd.ms-sstr+xml")
            StreamType.RTSP -> mediaItemBuilder.setMimeType("application/x-rtsp")
            else -> Unit
        }

        player.setMediaItem(mediaItemBuilder.build())
        player.prepare()
        player.playWhenReady = true
    }

    fun release() {
        playerInstance?.release()
        playerInstance = null
    }
}
