package de.ententv.livetv.ui

import android.media.tv.TvView
import android.net.Uri
import android.view.KeyEvent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import de.ententv.livetv.LiveTvApplication
import de.ententv.livetv.core.db.AppPreferenceEntity
import de.ententv.livetv.core.db.ChannelEntity
import de.ententv.livetv.core.db.M3uPlaylistEntity
import de.ententv.livetv.core.model.Channel
import de.ententv.livetv.core.model.DrmConfig
import de.ententv.livetv.core.model.EpgProgram
import de.ententv.livetv.core.model.ResolvedStream
import de.ententv.livetv.core.model.StreamType
import de.ententv.livetv.player.DecoderSettings
import de.ententv.livetv.player.LivePlayerEngine
import de.ententv.livetv.provider.epg.LogoLookup
import de.ententv.livetv.provider.epg.XmltvParser
import de.ententv.livetv.provider.m3u.M3uParser
import de.ententv.livetv.tv.LocalPlaylistUploadServer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.TimeUnit

private val BgCanvas = Color(0xFF0B0E11)
private val SurfaceCard = Color(0xFF13181E)
private val AccentAmber = Color(0xFFF2B705)
private val TextPrimary = Color(0xFFE8EDF2)
private val TextMuted = Color(0xFF98A4B3)

enum class AppScreen { LIVE, ANMELDUNG }

private fun Channel.toEntity(
    swVideoOverride: Boolean? = null,
    swAudioOverride: Boolean? = null,
) = ChannelEntity(
    id = id,
    providerId = providerId,
    name = name,
    number = number,
    logoUrl = logoUrl,
    groupName = group,
    sortOrder = sortOrder,
    isFavorite = isFavorite,
    isHidden = isHidden,
    epgId = epgId,
    streamRef = streamRef,
    isTunerChannel = isTunerChannel,
    drmLicenseUrl = drmLicenseUrl,
    drmScheme = drmScheme,
    useSwVideoDecoder = swVideoOverride,
    useSwAudioDecoder = swAudioOverride,
)

private fun ChannelEntity.toModel() = Channel(
    id = id,
    providerId = providerId,
    name = name,
    number = number,
    logoUrl = logoUrl,
    group = groupName,
    sortOrder = sortOrder,
    isFavorite = isFavorite,
    isHidden = isHidden,
    epgId = epgId,
    streamRef = streamRef,
    isTunerChannel = isTunerChannel,
    drmLicenseUrl = drmLicenseUrl,
    drmScheme = drmScheme,
)

private fun detectStreamType(url: String): StreamType = when {
    url.startsWith("rtp://", ignoreCase = true) || url.startsWith("udp://", ignoreCase = true) -> StreamType.RTP_MULTICAST
    url.startsWith("rtsp://", ignoreCase = true) -> StreamType.RTSP
    url.startsWith("rtmp://", ignoreCase = true) -> StreamType.RTMP
    url.contains(".m3u8", ignoreCase = true) -> StreamType.HLS
    url.contains(".mpd", ignoreCase = true) -> StreamType.DASH
    url.contains(".ism", ignoreCase = true) -> StreamType.SMOOTH_STREAMING
    else -> StreamType.PROGRESSIVE
}

@UnstableApi
@Composable
fun LiveTvApp(app: LiveTvApplication) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val channelDao = remember { app.database.channelDao() }
    val playlistDao = remember { app.database.playlistDao() }
    val prefDao = remember { app.database.preferenceDao() }
    val httpClient = remember {
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .build()
    }

    var screen by remember { mutableStateOf(AppScreen.LIVE) }
    var channels by remember { mutableStateOf<List<Channel>>(emptyList()) }
    var playlists by remember { mutableStateOf<List<M3uPlaylistEntity>>(emptyList()) }
    var epgByChannel by remember { mutableStateOf<Map<String, EpgProgram>>(emptyMap()) }
    var decoderOverrides by remember { mutableStateOf<Map<String, Pair<Boolean?, Boolean?>>>(emptyMap()) }

    var selectedChannel by remember { mutableStateOf<Channel?>(null) }
    var resolvedStream by remember { mutableStateOf<ResolvedStream?>(null) }
    var playerError by remember { mutableStateOf<String?>(null) }
    var suggestSoftwareDecoder by remember { mutableStateOf(false) }

    var globalSwVideo by remember { mutableStateOf(false) }
    var globalSwAudio by remember { mutableStateOf(false) }

    // Filter, view & TV move mode state
    var searchQuery by remember { mutableStateOf("") }
    var selectedGroup by remember { mutableStateOf("Alle") }
    var onlyFavorites by remember { mutableStateOf(false) }
    var showHidden by remember { mutableStateOf(false) }
    var isGridView by remember { mutableStateOf(false) }
    var movingChannelId by remember { mutableStateOf<String?>(null) }

    var zattooStatus by remember { mutableStateOf("Nicht angemeldet.") }
    var joynStatus by remember { mutableStateOf("Nicht angemeldet.") }
    var fritzEnabled by remember { mutableStateOf(false) }
    var fritzStatus by remember { mutableStateOf("Deaktiviert.") }
    var m3uStatus by remember { mutableStateOf("") }
    var uploadServerEnabled by remember { mutableStateOf(false) }

    val playerEngine = remember {
        LivePlayerEngine(context) { msg, suggestSw ->
            playerError = msg
            suggestSoftwareDecoder = suggestSw
        }
    }

    fun effectiveDecoder(channelId: String): DecoderSettings {
        val ov = decoderOverrides[channelId]
        return DecoderSettings(
            useSoftwareVideo = ov?.first ?: globalSwVideo,
            useSoftwareAudio = ov?.second ?: globalSwAudio,
        )
    }

    fun mergeWithSavedMeta(incoming: List<Channel>, existing: List<ChannelEntity>): List<Channel> {
        val byId = existing.associateBy { it.id }
        return incoming.map { ch ->
            val old = byId[ch.id]
            if (old != null) {
                ch.copy(
                    sortOrder = old.sortOrder,
                    isFavorite = old.isFavorite,
                    isHidden = old.isHidden,
                )
            } else ch
        }
    }

    suspend fun loadM3uFromUrl(
        playlist: M3uPlaylistEntity,
        currentPool: List<Channel>,
    ): Result<Int> = withContext(Dispatchers.IO) {
        try {
            val req = Request.Builder().url(playlist.sourceUri).get().build()
            httpClient.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    return@withContext Result.failure(IllegalStateException("HTTP ${res.code}"))
                }
                val stream = res.body?.byteStream()
                    ?: return@withContext Result.failure(IllegalStateException("Leere Antwort"))
                val parsed = stream.use { M3uParser.parse(it, playlist.id) }
                val enriched = LogoLookup.enrichMissingLogos(parsed.channels, currentPool)
                val saved = channelDao.getByProvider(playlist.id)
                val merged = mergeWithSavedMeta(enriched, saved)
                channelDao.deleteByProvider(playlist.id)
                channelDao.upsertAll(merged.map { ch ->
                    val ov = decoderOverrides[ch.id]
                    ch.toEntity(ov?.first, ov?.second)
                })
                val updatedPl = playlist.copy(
                    xmltvUrl = playlist.xmltvUrl ?: parsed.xmltvUrl,
                    lastUpdatedEpochMs = System.currentTimeMillis(),
                )
                playlistDao.upsert(updatedPl)

                updatedPl.xmltvUrl?.takeIf { it.startsWith("http") }?.let { epgUrl ->
                    XmltvParser.loadFromUrl(epgUrl, merged).onSuccess { progs ->
                        epgByChannel = epgByChannel + progs.associateBy { it.channelId }
                    }
                }
                Result.success(merged.size)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    val uploadServer = remember {
        LocalPlaylistUploadServer { name, url, xmltv ->
            scope.launch {
                val pl = M3uPlaylistEntity(
                    id = "m3u-${UUID.randomUUID().toString().take(8)}",
                    name = name,
                    sourceUri = url,
                    xmltvUrl = xmltv,
                    enabled = true,
                    refreshIntervalMinutes = 0,
                    lastUpdatedEpochMs = 0L,
                )
                playlistDao.upsert(pl)
                loadM3uFromUrl(pl, channels)
                    .onSuccess { count -> m3uStatus = "$count Sender aus „$name“ per WLAN empfangen." }
                    .onFailure { m3uStatus = "WLAN-Playlist fehlgeschlagen: ${it.message}" }
            }
        }
    }

    val safPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch(Dispatchers.IO) {
            runCatching {
                val plId = "m3u-${UUID.randomUUID().toString().take(8)}"
                val input = context.contentResolver.openInputStream(uri)
                    ?: error("Datei nicht lesbar.")
                val parsed = input.use { M3uParser.parse(it, plId) }
                val pl = M3uPlaylistEntity(
                    id = plId,
                    name = uri.lastPathSegment?.substringAfterLast('/')?.substringBeforeLast('.') ?: "Lokale M3U",
                    sourceUri = uri.toString(),
                    xmltvUrl = parsed.xmltvUrl,
                    enabled = true,
                    refreshIntervalMinutes = 0,
                    lastUpdatedEpochMs = System.currentTimeMillis(),
                )
                playlistDao.upsert(pl)
                val enriched = LogoLookup.enrichMissingLogos(parsed.channels, channels)
                channelDao.upsertAll(enriched.map { it.toEntity() })
                m3uStatus = "${enriched.size} Sender aus lokaler Datei geladen."
            }.onFailure {
                m3uStatus = "M3U-Datei konnte nicht geladen werden: ${it.message}"
            }
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            uploadServer.stop()
            playerEngine.release()
        }
    }

    // Observe Room channels & playlists persistently
    LaunchedEffect(Unit) {
        globalSwVideo = prefDao.get("sw_video") == "true"
        globalSwAudio = prefDao.get("sw_audio") == "true"

        launch {
            channelDao.observeAll().collect { entities ->
                decoderOverrides = entities.associate { it.id to (it.useSwVideoDecoder to it.useSwAudioDecoder) }
                channels = entities.map { it.toModel() }
            }
        }
        launch {
            playlistDao.observeAll().collect { list ->
                playlists = list
            }
        }
    }

    // Initial load of open providers (ARD/ZDF, Pluto TV, TV-Tuner) with LogoLookup enrichment
    LaunchedEffect(Unit) {
        val existing = channelDao.getAll()
        val loaded = mutableListOf<Channel>()
        val epgMap = mutableMapOf<String, EpgProgram>()
        for (provider in app.providerRegistry.all()) {
            if (provider.requiresLogin || provider.id == "fritzbox") continue
            provider.loadChannels().onSuccess { chList ->
                loaded += chList
                provider.loadEpg(chList).onSuccess { progs ->
                    progs.forEach { epgMap[it.channelId] = it }
                }
            }
        }
        if (loaded.isNotEmpty()) {
            val merged = mergeWithSavedMeta(loaded, existing)
            channelDao.upsertAll(merged.map { ch ->
                val ov = existing.firstOrNull { it.id == ch.id }
                ch.toEntity(ov?.useSwVideoDecoder, ov?.useSwAudioDecoder)
            })
        }
        if (epgMap.isNotEmpty()) {
            epgByChannel = epgByChannel + epgMap
        }
    }

    // Periodic auto-refresh for M3U playlists with refreshIntervalMinutes > 0
    LaunchedEffect(playlists) {
        while (true) {
            delay(60_000L)
            val now = System.currentTimeMillis()
            for (pl in playlists) {
                if (pl.enabled && pl.refreshIntervalMinutes > 0 && pl.sourceUri.startsWith("http")) {
                    val due = now - pl.lastUpdatedEpochMs >= pl.refreshIntervalMinutes * 60_000L
                    if (due) {
                        loadM3uFromUrl(pl, channels)
                    }
                }
            }
        }
    }

    fun openChannel(channel: Channel) {
        selectedChannel = channel
        playerError = null
        suggestSoftwareDecoder = false
        val settings = effectiveDecoder(channel.id)
        val provider = app.providerRegistry.byId(channel.providerId)

        scope.launch {
            if (provider != null) {
                provider.resolveStream(channel)
                    .onSuccess { stream ->
                        resolvedStream = stream
                        if (stream.type != StreamType.TV_INPUT) {
                            playerEngine.play(stream, settings)
                        }
                    }
                    .onFailure { err ->
                        resolvedStream = null
                        playerError = err.message ?: "Stream konnte nicht aufgelöst werden."
                    }
            } else {
                // Custom M3U channel with optional ClearKey / Widevine DRM
                val drm = if (!channel.drmLicenseUrl.isNullOrBlank()) {
                    DrmConfig(
                        schemeUuid = channel.drmScheme ?: "widevine",
                        licenseUrl = channel.drmLicenseUrl,
                    )
                } else null
                val stream = ResolvedStream(
                    url = channel.streamRef,
                    type = detectStreamType(channel.streamRef),
                    headers = channel.headers,
                    drm = drm,
                )
                resolvedStream = stream
                playerEngine.play(stream, settings)
            }
        }
    }

    fun moveChannel(channelId: String, delta: Int, ordered: List<Channel>) {
        val idx = ordered.indexOfFirst { it.id == channelId }
        val target = idx + delta
        if (idx < 0 || target !in ordered.indices) return
        val mutable = ordered.toMutableList()
        val item = mutable.removeAt(idx)
        mutable.add(target, item)
        scope.launch {
            mutable.forEachIndexed { newIdx, ch ->
                channelDao.updateSortOrder(ch.id, newIdx)
            }
        }
    }

    val enabledPlaylistIds = remember(playlists) {
        playlists.filter { it.enabled }.map { it.id }.toSet()
    }
    val groups = remember(channels) {
        listOf("Alle") + channels.map { it.group }.distinct().sorted()
    }
    val filteredChannels = remember(
        channels, enabledPlaylistIds, searchQuery, selectedGroup, onlyFavorites, showHidden
    ) {
        val q = searchQuery.trim().lowercase()
        channels.filter { ch ->
            if (ch.providerId.startsWith("m3u-") && ch.providerId !in enabledPlaylistIds) return@filter false
            if (!showHidden && ch.isHidden) return@filter false
            if (onlyFavorites && !ch.isFavorite) return@filter false
            if (selectedGroup != "Alle" && ch.group != selectedGroup) return@filter false
            if (q.isNotEmpty() && !ch.name.lowercase().contains(q) && !ch.group.lowercase().contains(q)) return@filter false
            true
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(BgCanvas)
            .padding(16.dp)
            .onKeyEvent { event ->
                if (event.nativeKeyEvent.action != KeyEvent.ACTION_DOWN) return@onKeyEvent false
                when (event.nativeKeyEvent.keyCode) {
                    KeyEvent.KEYCODE_CHANNEL_UP -> {
                        val list = filteredChannels
                        val idx = list.indexOfFirst { it.id == selectedChannel?.id }
                        if (list.isNotEmpty()) openChannel(list[(idx + 1).mod(list.size)])
                        true
                    }
                    KeyEvent.KEYCODE_CHANNEL_DOWN -> {
                        val list = filteredChannels
                        val idx = list.indexOfFirst { it.id == selectedChannel?.id }
                        if (list.isNotEmpty()) openChannel(list[(idx - 1 + list.size).mod(list.size)])
                        true
                    }
                    KeyEvent.KEYCODE_DPAD_UP -> {
                        val moveId = movingChannelId ?: return@onKeyEvent false
                        moveChannel(moveId, -1, filteredChannels)
                        true
                    }
                    KeyEvent.KEYCODE_DPAD_DOWN -> {
                        val moveId = movingChannelId ?: return@onKeyEvent false
                        moveChannel(moveId, +1, filteredChannels)
                        true
                    }
                    else -> false
                }
            }
    ) {
        // Header with single "Anmeldung" menu entry
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("EntenTV Live-TV", color = TextPrimary, fontSize = 22.sp, fontWeight = FontWeight.Bold)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedButton(onClick = { screen = AppScreen.LIVE }) {
                    Text("Live", color = if (screen == AppScreen.LIVE) AccentAmber else TextPrimary)
                }
                Button(
                    onClick = { screen = AppScreen.ANMELDUNG },
                    colors = ButtonDefaults.buttonColors(containerColor = AccentAmber, contentColor = BgCanvas),
                ) {
                    Text("Anmeldung")
                }
            }
        }

        Spacer(Modifier.height(12.dp))

        if (screen == AppScreen.ANMELDUNG) {
            AnmeldungScreen(
                zattooStatus = zattooStatus,
                joynStatus = joynStatus,
                fritzEnabled = fritzEnabled,
                fritzStatus = fritzStatus,
                swVideo = globalSwVideo,
                swAudio = globalSwAudio,
                playlists = playlists,
                m3uStatus = m3uStatus,
                uploadServerEnabled = uploadServerEnabled,
                onSwVideoChange = {
                    globalSwVideo = it
                    scope.launch { prefDao.set(AppPreferenceEntity("sw_video", it.toString())) }
                    selectedChannel?.let { ch -> openChannel(ch) }
                },
                onSwAudioChange = {
                    globalSwAudio = it
                    scope.launch { prefDao.set(AppPreferenceEntity("sw_audio", it.toString())) }
                    selectedChannel?.let { ch -> openChannel(ch) }
                },
                onZattooLogin = { email, password ->
                    scope.launch {
                        app.zattooProvider.login(email, password)
                            .onSuccess { msg ->
                                zattooStatus = msg
                                app.zattooProvider.loadChannels().onSuccess { zCh ->
                                    val saved = channelDao.getByProvider("zattoo")
                                    channelDao.upsertAll(mergeWithSavedMeta(zCh, saved).map { it.toEntity() })
                                    app.zattooProvider.loadEpg(zCh).onSuccess { progs ->
                                        epgByChannel = epgByChannel + progs.associateBy { it.channelId }
                                    }
                                }
                            }
                            .onFailure { zattooStatus = it.message ?: "Fehler" }
                    }
                },
                onZattooLogout = {
                    scope.launch {
                        app.zattooProvider.logout()
                        channelDao.deleteByProvider("zattoo")
                        zattooStatus = "Abgemeldet."
                    }
                },
                onJoynLogin = { email, password ->
                    scope.launch {
                        app.joynProvider.login(email, password)
                            .onSuccess { joynStatus = it }
                            .onFailure { joynStatus = it.message ?: "Fehler" }
                    }
                },
                onJoynLogout = { joynStatus = "Abgemeldet." },
                onFritzToggle = { enabled ->
                    fritzEnabled = enabled
                    if (!enabled) {
                        scope.launch { channelDao.deleteByProvider("fritzbox") }
                        fritzStatus = "Deaktiviert."
                    } else {
                        fritzStatus = "Aktiviert. Tippe auf Sender suchen."
                    }
                },
                onFritzScan = { xmltvUrl ->
                    scope.launch {
                        app.fritzBoxProvider.loadChannels()
                            .onSuccess { list ->
                                val enriched = LogoLookup.enrichMissingLogos(list, channels)
                                val saved = channelDao.getByProvider("fritzbox")
                                val merged = mergeWithSavedMeta(enriched, saved)
                                channelDao.deleteByProvider("fritzbox")
                                channelDao.upsertAll(merged.map { it.toEntity() })
                                if (xmltvUrl.startsWith("http")) {
                                    XmltvParser.loadFromUrl(xmltvUrl, merged).onSuccess { progs ->
                                        epgByChannel = epgByChannel + progs.associateBy { it.channelId }
                                    }
                                }
                                val firstRtp = list.firstOrNull()?.streamRef
                                val probeMsg = if (firstRtp != null) {
                                    app.fritzBoxProvider.verifyHomeNetworkStream(firstRtp)
                                        .fold(
                                            onSuccess = { "Heimnetz-Teststream OK." },
                                            onFailure = { it.message ?: "Kein Multicast-Empfang." },
                                        )
                                } else {
                                    "Keine RTP-Sender gefunden."
                                }
                                fritzStatus = "${merged.size} Sender geladen (Logos abgeglichen). $probeMsg"
                            }
                            .onFailure { fritzStatus = it.message ?: "AVM-Liste nicht erreichbar." }
                    }
                },
                onAddM3uUrl = { name, url, xmltv, intervalMin ->
                    scope.launch {
                        val pl = M3uPlaylistEntity(
                            id = "m3u-${UUID.randomUUID().toString().take(8)}",
                            name = name.ifBlank { "Eigene Playlist" },
                            sourceUri = url.trim(),
                            xmltvUrl = xmltv.trim().ifBlank { null },
                            enabled = true,
                            refreshIntervalMinutes = intervalMin,
                            lastUpdatedEpochMs = 0L,
                        )
                        playlistDao.upsert(pl)
                        loadM3uFromUrl(pl, channels)
                            .onSuccess { m3uStatus = "$it Sender aus „${pl.name}“ geladen." }
                            .onFailure { m3uStatus = "Fehler: ${it.message}" }
                    }
                },
                onPickM3uFile = { safPicker.launch(arrayOf("audio/x-mpegurl", "text/plain", "*/*")) },
                onTogglePlaylist = { pl ->
                    scope.launch { playlistDao.upsert(pl.copy(enabled = !pl.enabled)) }
                },
                onRenamePlaylist = { pl, newName ->
                    scope.launch { playlistDao.upsert(pl.copy(name = newName)) }
                },
                onReloadPlaylist = { pl ->
                    scope.launch {
                        loadM3uFromUrl(pl, channels)
                            .onSuccess { m3uStatus = "$it Sender in „${pl.name}“ aktualisiert." }
                            .onFailure { m3uStatus = "Fehler: ${it.message}" }
                    }
                },
                onDeletePlaylist = { pl ->
                    scope.launch {
                        playlistDao.deleteById(pl.id)
                        channelDao.deleteByProvider(pl.id)
                    }
                },
                onToggleUploadServer = { enabled ->
                    uploadServerEnabled = enabled
                    if (enabled) uploadServer.start(scope) else uploadServer.stop()
                },
            )
        } else {
            // Single shared player stage (Media3 ExoPlayer or TvView for internal TV tuner)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(220.dp)
                    .background(Color.Black, RoundedCornerShape(14.dp)),
                contentAlignment = Alignment.Center,
            ) {
                val activeStream = resolvedStream
                when {
                    activeStream?.type == StreamType.TV_INPUT &&
                        activeStream.tvInputId != null &&
                        activeStream.channelUri != null -> {
                        AndroidView(
                            factory = { ctx -> TvView(ctx) },
                            update = { tvView ->
                                tvView.tune(activeStream.tvInputId, Uri.parse(activeStream.channelUri))
                            },
                            modifier = Modifier.fillMaxSize(),
                        )
                    }
                    activeStream != null && playerError == null -> {
                        AndroidView(
                            factory = { ctx ->
                                PlayerView(ctx).apply {
                                    player = playerEngine.getOrCreatePlayer()
                                }
                            },
                            update = { view ->
                                view.player = playerEngine.getOrCreatePlayer()
                            },
                            modifier = Modifier.fillMaxSize(),
                        )
                    }
                    playerError != null -> {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            modifier = Modifier.padding(16.dp),
                        ) {
                            Text(playerError.orEmpty(), color = TextPrimary, fontSize = 13.sp)
                            if (suggestSoftwareDecoder) {
                                Spacer(Modifier.height(10.dp))
                                Button(onClick = {
                                    val ch = selectedChannel ?: return@Button
                                    scope.launch {
                                        channelDao.updateDecoderOverride(ch.id, true, true)
                                        decoderOverrides = decoderOverrides + (ch.id to (true to true))
                                        openChannel(ch)
                                    }
                                }) {
                                    Text("Software-Decoder einschalten")
                                }
                            }
                        }
                    }
                    else -> {
                        Text("Sender auswählen", color = TextMuted)
                    }
                }
            }

            // Active channel EPG + per-channel software decoder controls
            selectedChannel?.let { ch ->
                val epg = epgByChannel[ch.id]
                val effective = effectiveDecoder(ch.id)
                val timeFmt = remember { SimpleDateFormat("HH:mm", Locale.GERMANY) }

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 8.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(ch.name, color = TextPrimary, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                            epg?.let {
                                val range = "${timeFmt.format(Date(it.startEpochMs))} – ${timeFmt.format(Date(it.endEpochMs))}"
                                val remMin = ((it.endEpochMs - System.currentTimeMillis()) / 60_000L).coerceAtLeast(0L)
                                Text("${it.title} · $range · noch $remMin Min.", color = AccentAmber, fontSize = 12.sp)
                                if (it.description.isNotBlank()) {
                                    Text(it.description, color = TextMuted, fontSize = 11.sp, maxLines = 2)
                                }
                            }
                        }
                        if (!ch.isTunerChannel) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedButton(onClick = {
                                    val next = !effective.useSoftwareVideo
                                    scope.launch {
                                        channelDao.updateDecoderOverride(ch.id, next, effective.useSoftwareAudio)
                                        decoderOverrides = decoderOverrides + (ch.id to (next to effective.useSoftwareAudio))
                                        openChannel(ch)
                                    }
                                }) {
                                    Text(
                                        if (effective.useSoftwareVideo) "SW-Video: Ein" else "SW-Video: Aus",
                                        color = if (effective.useSoftwareVideo) AccentAmber else TextMuted,
                                        fontSize = 11.sp,
                                    )
                                }
                                OutlinedButton(onClick = {
                                    val next = !effective.useSoftwareAudio
                                    scope.launch {
                                        channelDao.updateDecoderOverride(ch.id, effective.useSoftwareVideo, next)
                                        decoderOverrides = decoderOverrides + (ch.id to (effective.useSoftwareVideo to next))
                                        openChannel(ch)
                                    }
                                }) {
                                    Text(
                                        if (effective.useSoftwareAudio) "SW-Audio: Ein" else "SW-Audio: Aus",
                                        color = if (effective.useSoftwareAudio) AccentAmber else TextMuted,
                                        fontSize = 11.sp,
                                    )
                                }
                            }
                        }
                    }
                    epg?.let {
                        val progress = ((System.currentTimeMillis() - it.startEpochMs).toFloat() /
                            (it.endEpochMs - it.startEpochMs).coerceAtLeast(1L)).coerceIn(0f, 1f)
                        LinearProgressIndicator(
                            progress = { progress },
                            color = AccentAmber,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(top = 4.dp),
                        )
                        it.nextTitle?.let { next ->
                            Text("Danach: $next", color = TextMuted, fontSize = 11.sp)
                        }
                    }
                }
            }

            // Search, Group, Favorites, Hidden & View Mode toolbar
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                label = { Text("Sender suchen") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(6.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                OutlinedButton(onClick = { onlyFavorites = !onlyFavorites }) {
                    Text(
                        if (onlyFavorites) "★ Favoriten" else "☆ Favoriten",
                        color = if (onlyFavorites) AccentAmber else TextPrimary,
                        fontSize = 12.sp,
                    )
                }
                OutlinedButton(onClick = { showHidden = !showHidden }) {
                    Text(if (showHidden) "Ausgeblendete: Ein" else "Ausgeblendete: Aus", fontSize = 12.sp)
                }
                OutlinedButton(onClick = { isGridView = !isGridView }) {
                    Text(if (isGridView) "Liste" else "Raster", fontSize = 12.sp)
                }
                for (grp in groups) {
                    OutlinedButton(onClick = { selectedGroup = grp }) {
                        Text(
                            grp,
                            color = if (selectedGroup == grp) AccentAmber else TextMuted,
                            fontSize = 12.sp,
                        )
                    }
                }
            }
            Spacer(Modifier.height(8.dp))

            if (isGridView) {
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 180.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    items(filteredChannels, key = { it.id }) { ch ->
                        ChannelItemCard(
                            ch = ch,
                            epgTitle = epgByChannel[ch.id]?.title,
                            isSelected = selectedChannel?.id == ch.id,
                            isMoving = movingChannelId == ch.id,
                            onSelect = { openChannel(ch) },
                            onToggleFav = { scope.launch { channelDao.updateFavorite(ch.id, !ch.isFavorite) } },
                            onToggleHidden = { scope.launch { channelDao.updateHidden(ch.id, !ch.isHidden) } },
                            onToggleMove = { movingChannelId = if (movingChannelId == ch.id) null else ch.id },
                            onMoveUp = { moveChannel(ch.id, -1, filteredChannels) },
                            onMoveDown = { moveChannel(ch.id, +1, filteredChannels) },
                        )
                    }
                }
            } else {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    items(filteredChannels, key = { it.id }) { ch ->
                        ChannelItemCard(
                            ch = ch,
                            epgTitle = epgByChannel[ch.id]?.title,
                            isSelected = selectedChannel?.id == ch.id,
                            isMoving = movingChannelId == ch.id,
                            onSelect = { openChannel(ch) },
                            onToggleFav = { scope.launch { channelDao.updateFavorite(ch.id, !ch.isFavorite) } },
                            onToggleHidden = { scope.launch { channelDao.updateHidden(ch.id, !ch.isHidden) } },
                            onToggleMove = { movingChannelId = if (movingChannelId == ch.id) null else ch.id },
                            onMoveUp = { moveChannel(ch.id, -1, filteredChannels) },
                            onMoveDown = { moveChannel(ch.id, +1, filteredChannels) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ChannelItemCard(
    ch: Channel,
    epgTitle: String?,
    isSelected: Boolean,
    isMoving: Boolean,
    onSelect: () -> Unit,
    onToggleFav: () -> Unit,
    onToggleHidden: () -> Unit,
    onToggleMove: () -> Unit,
    onMoveUp: () -> Unit,
    onMoveDown: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(SurfaceCard, RoundedCornerShape(10.dp))
            .border(
                width = if (isMoving || isSelected) 2.dp else 0.dp,
                color = if (isMoving) Color(0xFF4ADE80) else if (isSelected) AccentAmber else Color.Transparent,
                shape = RoundedCornerShape(10.dp),
            )
            .clickable { onSelect() }
            .padding(12.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(ch.name, color = TextPrimary, fontWeight = FontWeight.Medium, maxLines = 1)
            Text(
                text = "${ch.group} · ${epgTitle ?: ch.providerId}",
                color = TextMuted,
                fontSize = 11.sp,
                maxLines = 1,
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = if (ch.isFavorite) "★" else "☆",
                color = if (ch.isFavorite) AccentAmber else TextMuted,
                modifier = Modifier.clickable { onToggleFav() }.padding(6.dp),
            )
            Text(
                text = "↑",
                color = TextMuted,
                modifier = Modifier.clickable { onMoveUp() }.padding(6.dp),
            )
            Text(
                text = "↓",
                color = TextMuted,
                modifier = Modifier.clickable { onMoveDown() }.padding(6.dp),
            )
            Text(
                text = if (isMoving) "OK" else "⇅",
                color = if (isMoving) Color(0xFF4ADE80) else TextMuted,
                fontSize = 11.sp,
                modifier = Modifier.clickable { onToggleMove() }.padding(6.dp),
            )
            Text(
                text = if (ch.isHidden) "Ein" else "Aus",
                color = TextMuted,
                fontSize = 11.sp,
                modifier = Modifier.clickable { onToggleHidden() }.padding(6.dp),
            )
        }
    }
}

@Composable
private fun AnmeldungScreen(
    zattooStatus: String,
    joynStatus: String,
    fritzEnabled: Boolean,
    fritzStatus: String,
    swVideo: Boolean,
    swAudio: Boolean,
    playlists: List<M3uPlaylistEntity>,
    m3uStatus: String,
    uploadServerEnabled: Boolean,
    onSwVideoChange: (Boolean) -> Unit,
    onSwAudioChange: (Boolean) -> Unit,
    onZattooLogin: (String, String) -> Unit,
    onZattooLogout: () -> Unit,
    onJoynLogin: (String, String) -> Unit,
    onJoynLogout: () -> Unit,
    onFritzToggle: (Boolean) -> Unit,
    onFritzScan: (xmltvUrl: String) -> Unit,
    onAddM3uUrl: (name: String, url: String, xmltv: String, intervalMin: Int) -> Unit,
    onPickM3uFile: () -> Unit,
    onTogglePlaylist: (M3uPlaylistEntity) -> Unit,
    onRenamePlaylist: (M3uPlaylistEntity, String) -> Unit,
    onReloadPlaylist: (M3uPlaylistEntity) -> Unit,
    onDeletePlaylist: (M3uPlaylistEntity) -> Unit,
    onToggleUploadServer: (Boolean) -> Unit,
) {
    var zEmail by remember { mutableStateOf("") }
    var zPassword by remember { mutableStateOf("") }
    var jEmail by remember { mutableStateOf("") }
    var jPassword by remember { mutableStateOf("") }
    var fritzXmltv by remember { mutableStateOf("") }
    var m3uName by remember { mutableStateOf("") }
    var m3uUrl by remember { mutableStateOf("") }
    var m3uXmltv by remember { mutableStateOf("") }
    var m3uInterval by remember { mutableStateOf("0") }
    var renamingId by remember { mutableStateOf<String?>(null) }
    var renameText by remember { mutableStateOf("") }

    LazyColumn(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        item {
            Column(
                modifier = Modifier.fillMaxWidth().background(SurfaceCard, RoundedCornerShape(14.dp)).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text("1. Zattoo", color = TextPrimary, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                OutlinedTextField(value = zEmail, onValueChange = { zEmail = it }, label = { Text("E-Mail") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = zPassword, onValueChange = { zPassword = it }, label = { Text("Passwort") }, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(onClick = { onZattooLogin(zEmail, zPassword); zPassword = "" }) { Text("Anmelden") }
                    OutlinedButton(onClick = onZattooLogout) { Text("Abmelden") }
                }
                Text("Status: $zattooStatus", color = TextMuted, fontSize = 12.sp)
            }
        }

        item {
            Column(
                modifier = Modifier.fillMaxWidth().background(SurfaceCard, RoundedCornerShape(14.dp)).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text("2. Joyn", color = TextPrimary, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                OutlinedTextField(value = jEmail, onValueChange = { jEmail = it }, label = { Text("E-Mail") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = jPassword, onValueChange = { jPassword = it }, label = { Text("Passwort") }, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(onClick = { onJoynLogin(jEmail, jPassword); jPassword = "" }) { Text("Anmelden") }
                    OutlinedButton(onClick = onJoynLogout) { Text("Abmelden") }
                }
                Text("Status: $joynStatus", color = TextMuted, fontSize = 12.sp)
            }
        }

        item {
            Column(
                modifier = Modifier.fillMaxWidth().background(SurfaceCard, RoundedCornerShape(14.dp)).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text("3. FRITZ!Box Live TV", color = TextPrimary, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(if (fritzEnabled) "Ein" else "Aus", color = TextPrimary)
                    Switch(checked = fritzEnabled, onCheckedChange = onFritzToggle)
                }
                OutlinedTextField(
                    value = fritzXmltv,
                    onValueChange = { fritzXmltv = it },
                    label = { Text("XMLTV-Adresse für EPG (optional)") },
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(onClick = { onFritzScan(fritzXmltv) }, enabled = fritzEnabled) {
                    Text("Sender suchen")
                }
                Text("Status: $fritzStatus", color = TextMuted, fontSize = 12.sp)
            }
        }

        item {
            Column(
                modifier = Modifier.fillMaxWidth().background(SurfaceCard, RoundedCornerShape(14.dp)).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text("4. Eigene M3U-Playlisten", color = TextPrimary, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                OutlinedTextField(value = m3uName, onValueChange = { m3uName = it }, label = { Text("Name") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = m3uUrl, onValueChange = { m3uUrl = it }, label = { Text("M3U-URL") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = m3uXmltv, onValueChange = { m3uXmltv = it }, label = { Text("XMLTV-URL (optional)") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = m3uInterval, onValueChange = { m3uInterval = it.filter { c -> c.isDigit() } }, label = { Text("Auto-Aktualisierung (Minuten, 0 = aus)") }, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = {
                        if (m3uUrl.isNotBlank()) {
                            onAddM3uUrl(m3uName, m3uUrl, m3uXmltv, m3uInterval.toIntOrNull() ?: 0)
                            m3uName = ""
                            m3uUrl = ""
                            m3uXmltv = ""
                        }
                    }) { Text("URL hinzufügen") }
                    OutlinedButton(onClick = onPickM3uFile) { Text("Lokale Datei") }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("TV WLAN-Formular (Port 8765)", color = TextPrimary, fontSize = 13.sp)
                    Switch(checked = uploadServerEnabled, onCheckedChange = onToggleUploadServer)
                }
                if (m3uStatus.isNotBlank()) {
                    Text(m3uStatus, color = TextMuted, fontSize = 12.sp)
                }
                for (pl in playlists) {
                    Column(
                        modifier = Modifier.fillMaxWidth().background(BgCanvas, RoundedCornerShape(8.dp)).padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        if (renamingId == pl.id) {
                            OutlinedTextField(
                                value = renameText,
                                onValueChange = { renameText = it },
                                label = { Text("Neuer Name") },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(onClick = {
                                    if (renameText.isNotBlank()) onRenamePlaylist(pl, renameText.trim())
                                    renamingId = null
                                }) { Text("Speichern") }
                                OutlinedButton(onClick = { renamingId = null }) { Text("Abbrechen") }
                            }
                        } else {
                            Text("${pl.name} (${if (pl.enabled) "Ein" else "Aus"})", color = TextPrimary, fontWeight = FontWeight.Medium)
                            Text(pl.sourceUri, color = TextMuted, fontSize = 11.sp, maxLines = 1)
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedButton(onClick = { onTogglePlaylist(pl) }) { Text(if (pl.enabled) "Aus" else "Ein", fontSize = 11.sp) }
                                OutlinedButton(onClick = { renamingId = pl.id; renameText = pl.name }) { Text("Umbenennen", fontSize = 11.sp) }
                                if (pl.sourceUri.startsWith("http")) {
                                    OutlinedButton(onClick = { onReloadPlaylist(pl) }) { Text("Neu laden", fontSize = 11.sp) }
                                }
                                OutlinedButton(onClick = { onDeletePlaylist(pl) }) { Text("Löschen", fontSize = 11.sp) }
                            }
                        }
                    }
                }
            }
        }

        item {
            Column(
                modifier = Modifier.fillMaxWidth().background(SurfaceCard, RoundedCornerShape(14.dp)).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("Software-Decoder (Global)", color = TextPrimary, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                Text("Hinweis: Auf schwachen Geräten kann HD per Software-Decoder ruckeln.", color = TextMuted, fontSize = 12.sp)
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Video (Software)", color = TextPrimary)
                    Switch(checked = swVideo, onCheckedChange = onSwVideoChange)
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Audio (Software)", color = TextPrimary)
                    Switch(checked = swAudio, onCheckedChange = onSwAudioChange)
                }
            }
        }
    }
}
