package de.ententv.livetv.provider.tuner

import android.app.UiModeManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.media.tv.TvContract
import android.media.tv.TvInputInfo
import android.media.tv.TvInputManager
import de.ententv.livetv.core.model.Channel
import de.ententv.livetv.core.model.ChannelProvider
import de.ententv.livetv.core.model.EpgProgram
import de.ententv.livetv.core.model.ResolvedStream
import de.ententv.livetv.core.model.StreamType

/**
 * TV Input Framework (TIF) tuner integration — strictly active ONLY on Android TV / Google TV
 * when TV input interfaces are present. Automatically disabled on phones and tablets.
 */
class TifTunerManager(
    private val context: Context,
) : ChannelProvider {

    override val id: String = "tif_tuner"
    override val displayName: String = "Interner TV-Tuner"
    override val requiresLogin: Boolean = false

    fun isTvTunerModeAvailable(): Boolean {
        val uiModeManager = context.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
        val isTelevision = uiModeManager?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION
        val hasLeanback = context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
        val hasLiveTv = context.packageManager.hasSystemFeature(PackageManager.FEATURE_LIVE_TV)
        if (!isTelevision && !hasLeanback) return false
        if (!hasLiveTv) return false
        val tvInputManager = context.getSystemService(Context.TV_INPUT_SERVICE) as? TvInputManager
        return tvInputManager?.tvInputList?.any { it.type == TvInputInfo.TYPE_TUNER } == true
    }

    override suspend fun loadChannels(): Result<List<Channel>> {
        if (!isTvTunerModeAvailable()) return Result.success(emptyList())

        val tvInputManager = context.getSystemService(Context.TV_INPUT_SERVICE) as? TvInputManager
            ?: return Result.success(emptyList())

        val tunerInputs = tvInputManager.tvInputList.filter { it.type == TvInputInfo.TYPE_TUNER }
        val result = mutableListOf<Channel>()
        val projection = arrayOf(
            TvContract.Channels._ID,
            TvContract.Channels.COLUMN_INPUT_ID,
            TvContract.Channels.COLUMN_DISPLAY_NUMBER,
            TvContract.Channels.COLUMN_DISPLAY_NAME,
            TvContract.Channels.COLUMN_NETWORK_AFFILIATION,
        )

        for (input in tunerInputs) {
            val uri = TvContract.buildChannelsUriForInput(input.id)
            runCatching {
                context.contentResolver.query(uri, projection, null, null, null)?.use { cursor ->
                    val idIdx = cursor.getColumnIndex(TvContract.Channels._ID)
                    val inputIdx = cursor.getColumnIndex(TvContract.Channels.COLUMN_INPUT_ID)
                    val numIdx = cursor.getColumnIndex(TvContract.Channels.COLUMN_DISPLAY_NUMBER)
                    val nameIdx = cursor.getColumnIndex(TvContract.Channels.COLUMN_DISPLAY_NAME)
                    val groupIdx = cursor.getColumnIndex(TvContract.Channels.COLUMN_NETWORK_AFFILIATION)

                    while (cursor.moveToNext()) {
                        val chId = cursor.getLong(idIdx)
                        val inputId = cursor.getString(inputIdx) ?: input.id
                        val displayNum = cursor.getString(numIdx)?.toIntOrNull()
                        val displayName = cursor.getString(nameIdx)?.takeIf { it.isNotBlank() } ?: "TV-Sender $chId"
                        val groupName = cursor.getString(groupIdx)?.takeIf { it.isNotBlank() } ?: "TV-Tuner"
                        val channelUri = TvContract.buildChannelUri(chId).toString()

                        result += Channel(
                            id = "$id:$chId",
                            providerId = id,
                            name = displayName,
                            number = displayNum,
                            group = groupName,
                            sortOrder = displayNum ?: (500 + result.size),
                            epgId = chId.toString(),
                            streamRef = "$inputId|$channelUri",
                            isTunerChannel = true,
                        )
                    }
                }
            }
        }

        return Result.success(result.sortedWith(compareBy({ it.number ?: Int.MAX_VALUE }, { it.name })))
    }

    override suspend fun loadEpg(channels: List<Channel>): Result<List<EpgProgram>> {
        if (!isTvTunerModeAvailable()) return Result.success(emptyList())
        val nowMs = System.currentTimeMillis()
        val windowEndMs = nowMs + 4 * 3600_000L
        val programs = mutableListOf<EpgProgram>()
        val projection = arrayOf(
            TvContract.Programs.COLUMN_TITLE,
            TvContract.Programs.COLUMN_SHORT_DESCRIPTION,
            TvContract.Programs.COLUMN_START_TIME_UTC_MILLIS,
            TvContract.Programs.COLUMN_END_TIME_UTC_MILLIS,
        )

        for (ch in channels.filter { it.isTunerChannel }) {
            val chLongId = ch.epgId?.toLongOrNull() ?: continue
            val uri = TvContract.buildProgramsUriForChannel(chLongId, nowMs, windowEndMs)
            runCatching {
                context.contentResolver.query(uri, projection, null, null, null)?.use { cursor ->
                    val rows = mutableListOf<Triple<String, String, Pair<Long, Long>>>()
                    while (cursor.moveToNext()) {
                        val title = cursor.getString(0) ?: continue
                        val desc = cursor.getString(1).orEmpty()
                        val start = cursor.getLong(2)
                        val end = cursor.getLong(3)
                        rows += Triple(title, desc, start to end)
                    }
                    if (rows.isNotEmpty()) {
                        val cur = rows[0]
                        val next = rows.getOrNull(1)
                        programs += EpgProgram(
                            channelId = ch.id,
                            title = cur.first,
                            description = cur.second,
                            startEpochMs = cur.third.first,
                            endEpochMs = cur.third.second,
                            nextTitle = next?.first,
                        )
                    }
                }
            }
        }

        return Result.success(programs)
    }

    override suspend fun resolveStream(channel: Channel): Result<ResolvedStream> {
        val parts = channel.streamRef.split('|', limit = 2)
        if (parts.size != 2) {
            return Result.failure(IllegalStateException("Ungültige TV-Input-Referenz."))
        }
        return Result.success(
            ResolvedStream(
                url = parts[1],
                type = StreamType.TV_INPUT,
                tvInputId = parts[0],
                channelUri = parts[1],
            )
        )
    }
}
