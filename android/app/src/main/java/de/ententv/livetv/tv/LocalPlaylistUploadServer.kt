package de.ententv.livetv.tv

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.ServerSocket
import java.net.URLDecoder

/**
 * Lightweight local LAN HTTP form for Android TV devices allowing users to paste
 * an M3U playlist URL & name from their smartphone (inspired by Mrnapoleon/wavetv, MIT).
 */
class LocalPlaylistUploadServer(
    private val port: Int = 8765,
    private val onPlaylistSubmitted: (name: String, url: String, xmltvUrl: String?) -> Unit,
) {
    private var serverSocket: ServerSocket? = null
    private var serverJob: Job? = null

    fun start(scope: CoroutineScope) {
        stop()
        serverJob = scope.launch(Dispatchers.IO) {
            try {
                val ss = ServerSocket(port)
                serverSocket = ss
                while (!ss.isClosed) {
                    val client = ss.accept()
                    client.use { sock ->
                        val reader = BufferedReader(InputStreamReader(sock.getInputStream(), Charsets.UTF_8))
                        val requestLine = reader.readLine().orEmpty()
                        var contentLength = 0
                        while (true) {
                            val header = reader.readLine() ?: break
                            if (header.isBlank()) break
                            if (header.startsWith("Content-Length:", ignoreCase = true)) {
                                contentLength = header.substringAfter(':').trim().toIntOrNull() ?: 0
                            }
                        }

                        val responseBody = if (requestLine.startsWith("POST ")) {
                            val buf = CharArray(contentLength.coerceAtMost(8192))
                            var total = 0
                            while (total < buf.size) {
                                val read = reader.read(buf, total, buf.size - total)
                                if (read <= 0) break
                                total += read
                            }
                            val form = parseForm(String(buf, 0, total))
                            val name = form["name"].orEmpty().ifBlank { "Eigene Playlist" }
                            val url = form["url"].orEmpty().trim()
                            val xmltv = form["xmltv"]?.trim()?.takeIf { it.isNotBlank() }
                            if (url.startsWith("http://") || url.startsWith("https://")) {
                                onPlaylistSubmitted(name, url, xmltv)
                                htmlPage("Playlist an TV gesendet.")
                            } else {
                                htmlPage("Bitte gültige http(s)-Adresse eingeben.")
                            }
                        } else {
                            htmlPage(null)
                        }

                        val out = sock.getOutputStream()
                        val bytes = responseBody.toByteArray(Charsets.UTF_8)
                        out.write(
                            ("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n").toByteArray(Charsets.UTF_8)
                        )
                        out.write(bytes)
                        out.flush()
                    }
                }
            } catch (_: Exception) {
                // Stopped cleanly
            }
        }
    }

    fun stop() {
        runCatching { serverSocket?.close() }
        serverSocket = null
        serverJob?.cancel()
        serverJob = null
    }

    private fun parseForm(body: String): Map<String, String> =
        body.split('&').mapNotNull { pair ->
            val idx = pair.indexOf('=')
            if (idx <= 0) return@mapNotNull null
            val k = URLDecoder.decode(pair.substring(0, idx), "UTF-8")
            val v = URLDecoder.decode(pair.substring(idx + 1), "UTF-8")
            k to v
        }.toMap()

    private fun htmlPage(message: String?): String = """
        <!doctype html>
        <html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <title>EntenTV Playlist hinzufügen</title>
        <style>body{font-family:sans-serif;background:#0b0e11;color:#e8edf2;padding:24px;max-width:480px;margin:auto}
        input,button{width:100%;padding:12px;margin:8px 0;border-radius:8px;border:1px solid #334;background:#13181e;color:#fff;box-sizing:border-box}
        button{background:#f2b705;color:#0b0e11;font-weight:700;border:none}</style></head>
        <body><h2>M3U-Playlist an EntenTV senden</h2>
        ${if (message != null) "<p>$message</p>" else ""}
        <form method="post">
          <label>Name</label><input name="name" placeholder="Meine Sender" required>
          <label>M3U-URL</label><input name="url" type="url" placeholder="https://.../liste.m3u" required>
          <label>XMLTV-URL (optional)</label><input name="xmltv" type="url" placeholder="https://.../epg.xml.gz">
          <button type="submit">An TV senden</button>
        </form></body></html>
    """.trimIndent()
}
