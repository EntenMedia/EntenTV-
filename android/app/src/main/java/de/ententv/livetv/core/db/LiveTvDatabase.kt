package de.ententv.livetv.core.db

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "channels")
data class ChannelEntity(
    @PrimaryKey val id: String,
    val providerId: String,
    val name: String,
    val number: Int?,
    val logoUrl: String?,
    val groupName: String,
    val sortOrder: Int,
    val isFavorite: Boolean,
    val isHidden: Boolean,
    val epgId: String?,
    val streamRef: String,
    val isTunerChannel: Boolean,
    val drmLicenseUrl: String?,
    val drmScheme: String?,
    val useSwVideoDecoder: Boolean? = null,
    val useSwAudioDecoder: Boolean? = null,
)

@Entity(tableName = "m3u_playlists")
data class M3uPlaylistEntity(
    @PrimaryKey val id: String,
    val name: String,
    val sourceUri: String,
    val xmltvUrl: String?,
    val enabled: Boolean,
    val refreshIntervalMinutes: Int,
    val lastUpdatedEpochMs: Long,
)

@Entity(tableName = "app_preferences")
data class AppPreferenceEntity(
    @PrimaryKey val key: String,
    val value: String,
)

@Dao
interface ChannelDao {
    @Query("SELECT * FROM channels ORDER BY sortOrder ASC, number ASC, name ASC")
    fun observeAll(): Flow<List<ChannelEntity>>

    @Query("SELECT * FROM channels ORDER BY sortOrder ASC, number ASC, name ASC")
    suspend fun getAll(): List<ChannelEntity>

    @Query("SELECT * FROM channels WHERE providerId = :providerId")
    suspend fun getByProvider(providerId: String): List<ChannelEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(items: List<ChannelEntity>)

    @Query("UPDATE channels SET sortOrder = :sortOrder WHERE id = :id")
    suspend fun updateSortOrder(id: String, sortOrder: Int)

    @Query("UPDATE channels SET isFavorite = :favorite WHERE id = :id")
    suspend fun updateFavorite(id: String, favorite: Boolean)

    @Query("UPDATE channels SET isHidden = :hidden WHERE id = :id")
    suspend fun updateHidden(id: String, hidden: Boolean)

    @Query("UPDATE channels SET useSwVideoDecoder = :videoSw, useSwAudioDecoder = :audioSw WHERE id = :id")
    suspend fun updateDecoderOverride(id: String, videoSw: Boolean?, audioSw: Boolean?)

    @Query("DELETE FROM channels WHERE providerId = :providerId")
    suspend fun deleteByProvider(providerId: String)
}

@Dao
interface PlaylistDao {
    @Query("SELECT * FROM m3u_playlists ORDER BY name ASC")
    fun observeAll(): Flow<List<M3uPlaylistEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: M3uPlaylistEntity)

    @Query("DELETE FROM m3u_playlists WHERE id = :id")
    suspend fun deleteById(id: String)
}

@Dao
interface PreferenceDao {
    @Query("SELECT value FROM app_preferences WHERE `key` = :key")
    suspend fun get(key: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun set(item: AppPreferenceEntity)
}

@Database(
    entities = [ChannelEntity::class, M3uPlaylistEntity::class, AppPreferenceEntity::class],
    version = 1,
    exportSchema = false,
)
abstract class LiveTvDatabase : RoomDatabase() {
    abstract fun channelDao(): ChannelDao
    abstract fun playlistDao(): PlaylistDao
    abstract fun preferenceDao(): PreferenceDao

    companion object {
        @Volatile
        private var instance: LiveTvDatabase? = null

        fun get(context: Context): LiveTvDatabase =
            instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    LiveTvDatabase::class.java,
                    "ententv_livetv.db",
                ).build().also { instance = it }
            }
    }
}
