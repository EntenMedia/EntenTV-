package de.ententv.livetv.ui

import android.media.tv.TvView
import android.net.Uri
import android.view.KeyEvent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.items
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
import de.ententv.livetv.core.model.Channel
import de.ententv.livetv.core.model.EpgProgram
import de.ententv.livetv.core.model.ResolvedStream
import de.ententv.livetv.core.model.StreamType
import de.ententv.livetv.player.DecoderSettings
import de.ententv.livetv.player.LivePlayerEngine
import kotlinx.coroutines.launch

private val BgCanvas = Color(0xFF0B0E11)
private val SurfaceCard = Color(0xFF13181E)
private val AccentAmber = Color(0xFFF2B705)
private val TextPrimary = Color(0xFFE8EDF2)
private val TextMuted = Color(0xFF98A4B3)

enum class AppScreen { LIVE, ANMELDUNG }

@UnstableApi
@Composable
fun LiveTvApp(app: LiveTvApplication) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var screen by remember { mutableStateOf(AppScreen.LIVE) }
    var channels by remember { mutableStateOf<List<Channel>>(emptyList()) }
    var epgByChannel by remember { mutableStateOf<Map<String, EpgProgram>>(emptyMap()) }
    var selectedChannel by remember { mutableStateOf<Channel?>(null) }
    var resolvedStream by remember { mutableStateOf<ResolvedStream?>(null) }
    var playerError by remember { mutableStateOf<String?>(null) }
    var suggestSoftwareDecoder by remember { mutableStateOf(false) }

    var globalSwVideo by remember { mutableStateOf(false) }
    var globalSwAudio by remember { mutableStateOf(false) }

    var zattooStatus by remember { mutableStateOf("Nicht angemeldet.") }
    var joynStatus by remember { mutableStateOf("Nicht angemeldet.") }
    var fritzEnabled by remember { mutableStateOf(false) }
    var fritzStatus by remember { mutableStateOf("Deaktiviert.") }

    val playerEngine = remember {
        LivePlayerEngine(context) { msg, suggestSw ->
            playerError = msg
            suggestSoftwareDecoder = suggestSw
        }
    }

    DisposableEffect(Unit) {
        onDispose { playerEngine.release() }
    }

    fun openChannel(channel: Channel) {
        selectedChannel = channel
        playerError = null
        suggestSoftwareDecoder = false
        val provider = app.providerRegistry.byId(channel.providerId) ?: return
        scope.launch {
            provider.resolveStream(channel)
                .onSuccess { stream ->
                    resolvedStream = stream
                    if (stream.type != StreamType.TV_INPUT) {
                        playerEngine.play(stream, DecoderSettings(globalSwVideo, globalSwAudio))
                    }
                }
                .onFailure { err ->
                    resolvedStream = null
                    playerError = err.message ?: "Stream konnte nicht aufgelöst werden."
                }
        }
    }

    LaunchedEffect(Unit) {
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
        channels = loaded
        epgByChannel = epgMap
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
                        val idx = channels.indexOf(selectedChannel)
                        if (channels.isNotEmpty()) {
                            openChannel(channels[(idx + 1).mod(channels.size)])
                        }
                        true
                    }
                    KeyEvent.KEYCODE_CHANNEL_DOWN -> {
                        val idx = channels.indexOf(selectedChannel)
                        if (channels.isNotEmpty()) {
                            openChannel(channels[(idx - 1 + channels.size).mod(channels.size)])
                        }
                        true
                    }
                    else -> false
                }
            }
    ) {
        // Top navigation bar with single "Anmeldung" menu entry
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "EntenTV Live-TV",
                color = TextPrimary,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
            )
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

        Spacer(Modifier.height(16.dp))

        if (screen == AppScreen.ANMELDUNG) {
            AnmeldungScreen(
                zattooStatus = zattooStatus,
                joynStatus = joynStatus,
                fritzEnabled = fritzEnabled,
                fritzStatus = fritzStatus,
                swVideo = globalSwVideo,
                swAudio = globalSwAudio,
                onSwVideoChange = { globalSwVideo = it },
                onSwAudioChange = { globalSwAudio = it },
                onZattooLogin = { email, password ->
                    scope.launch {
                        app.zattooProvider.login(email, password)
                            .onSuccess { msg ->
                                zattooStatus = msg
                                app.zattooProvider.loadChannels().onSuccess { zCh ->
                                    channels = channels.filterNot { it.providerId == "zattoo" } + zCh
                                }
                            }
                            .onFailure { zattooStatus = it.message ?: "Fehler" }
                    }
                },
                onZattooLogout = {
                    scope.launch {
                        app.zattooProvider.logout()
                        channels = channels.filterNot { it.providerId == "zattoo" }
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
                        channels = channels.filterNot { it.providerId == "fritzbox" }
                        fritzStatus = "Deaktiviert."
                    } else {
                        fritzStatus = "Aktiviert. Tippe auf Sender suchen."
                    }
                },
                onFritzScan = {
                    scope.launch {
                        app.fritzBoxProvider.loadChannels()
                            .onSuccess { list ->
                                channels = channels.filterNot { it.providerId == "fritzbox" } + list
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
                                fritzStatus = "${list.size} Sender geladen. $probeMsg"
                            }
                            .onFailure { fritzStatus = it.message ?: "AVM-Liste nicht erreichbar." }
                    }
                },
            )
        } else {
            // Single shared player stage (Media3 ExoPlayer or TvView for internal TV tuner)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(260.dp)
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
                            Text(playerError.orEmpty(), color = TextPrimary)
                            if (suggestSoftwareDecoder) {
                                Spacer(Modifier.height(10.dp))
                                Button(onClick = {
                                    globalSwVideo = true
                                    globalSwAudio = true
                                    selectedChannel?.let { openChannel(it) }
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

            selectedChannel?.let { ch ->
                val epg = epgByChannel[ch.id]
                Column(modifier = Modifier.padding(vertical = 12.dp)) {
                    Text(ch.name, color = TextPrimary, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
                    epg?.let {
                        Text(it.title, color = AccentAmber, fontSize = 14.sp)
                        val progress = ((System.currentTimeMillis() - it.startEpochMs).toFloat() /
                            (it.endEpochMs - it.startEpochMs).coerceAtLeast(1L)).coerceIn(0f, 1f)
                        LinearProgressIndicator(
                            progress = { progress },
                            color = AccentAmber,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(top = 6.dp),
                        )
                        it.nextTitle?.let { next ->
                            Text("Danach: $next", color = TextMuted, fontSize = 12.sp)
                        }
                    }
                }
            }

            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxSize(),
            ) {
                items(channels.filterNot { it.isHidden }, key = { it.id }) { ch ->
                    val isSelected = selectedChannel?.id == ch.id
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(SurfaceCard, RoundedCornerShape(10.dp))
                            .border(
                                width = if (isSelected) 2.dp else 0.dp,
                                color = if (isSelected) AccentAmber else Color.Transparent,
                                shape = RoundedCornerShape(10.dp),
                            )
                            .clickable { openChannel(ch) }
                            .padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(ch.name, color = TextPrimary, fontWeight = FontWeight.Medium)
                            Text(
                                text = "${ch.group} · ${epgByChannel[ch.id]?.title ?: ch.providerId}",
                                color = TextMuted,
                                fontSize = 12.sp,
                            )
                        }
                        if (ch.number != null) {
                            Text(ch.number.toString(), color = TextMuted)
                        }
                    }
                }
            }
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
    onSwVideoChange: (Boolean) -> Unit,
    onSwAudioChange: (Boolean) -> Unit,
    onZattooLogin: (String, String) -> Unit,
    onZattooLogout: () -> Unit,
    onJoynLogin: (String, String) -> Unit,
    onJoynLogout: () -> Unit,
    onFritzToggle: (Boolean) -> Unit,
    onFritzScan: () -> Unit,
) {
    var zEmail by remember { mutableStateOf("") }
    var zPassword by remember { mutableStateOf("") }
    var jEmail by remember { mutableStateOf("") }
    var jPassword by remember { mutableStateOf("") }

    LazyColumn(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        item {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(SurfaceCard, RoundedCornerShape(14.dp))
                    .padding(16.dp),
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
                modifier = Modifier
                    .fillMaxWidth()
                    .background(SurfaceCard, RoundedCornerShape(14.dp))
                    .padding(16.dp),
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
                modifier = Modifier
                    .fillMaxWidth()
                    .background(SurfaceCard, RoundedCornerShape(14.dp))
                    .padding(16.dp),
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
                Button(onClick = onFritzScan, enabled = fritzEnabled) {
                    Text("Sender suchen")
                }
                Text("Status: $fritzStatus", color = TextMuted, fontSize = 12.sp)
            }
        }

        item {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(SurfaceCard, RoundedCornerShape(14.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("Software-Decoder", color = TextPrimary, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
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
