package de.ententv.livetv.player.datasource

import android.content.Context
import android.net.Uri
import android.net.wifi.WifiManager
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.DataSpec
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.StandardProtocolFamily
import java.net.StandardSocketOptions
import java.nio.ByteBuffer
import java.nio.channels.DatagramChannel
import java.nio.channels.MembershipKey
import java.util.TreeMap

/**
 * Custom Media3 DataSource for source-specific RTP multicast streams:
 * rtp://SOURCE_IP@GROUP_IP:PORT (e.g. FRITZ!Box Live TV).
 *
 * Uses DatagramChannel (API 24+), holds WifiManager.MulticastLock,
 * strips RTP headers, and reorders packets by 16-bit sequence number.
 */
@UnstableApi
class RtpMulticastDataSource(
    context: Context,
    private val timeoutMs: Int = 5000,
) : BaseDataSource(/* isNetwork = */ true) {

    private val wifiManager =
        context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    private var multicastLock: WifiManager.MulticastLock? = null
    private var channel: DatagramChannel? = null
    private var membershipKey: MembershipKey? = null
    private var uri: Uri? = null

    private val rawPacket = ByteBuffer.allocate(2048)
    private val reorderBuffer = TreeMap<Int, ByteArray>()
    private var lastEmittedSeq: Int = -1
    private var currentPayload: ByteArray? = null
    private var payloadOffset = 0
    private var opened = false

    override fun open(dataSpec: DataSpec): Long {
        uri = dataSpec.uri
        val authority = dataSpec.uri.authority
            ?: throw IOException("Ungültige RTP-Adresse: ${dataSpec.uri}")

        val sourceIp = authority.substringBefore('@', "").takeIf { authority.contains('@') }
        val groupAndPort = authority.substringAfter('@')
        val groupHost = groupAndPort.substringBefore(':')
        val port = groupAndPort.substringAfter(':').toIntOrNull()
            ?: throw IOException("Ungültiger Port in ${dataSpec.uri}")

        transferInitializing(dataSpec)

        val nif = findMulticastInterface()
            ?: throw IOException("Kein aktives Heimnetz-Interface für Multicast gefunden.")

        multicastLock = wifiManager.createMulticastLock("EntenTV-RTP-SSM").apply {
            setReferenceCounted(false)
            acquire()
        }

        val groupAddr = InetAddress.getByName(groupHost)
        val dc = DatagramChannel.open(StandardProtocolFamily.INET).apply {
            setOption(StandardSocketOptions.SO_REUSEADDR, true)
            setOption(StandardSocketOptions.SO_RCVBUF, 4 * 1024 * 1024)
            bind(InetSocketAddress(port))
            socket().soTimeout = timeoutMs
        }

        membershipKey = if (!sourceIp.isNullOrBlank()) {
            dc.join(groupAddr, nif, InetAddress.getByName(sourceIp))
        } else {
            dc.join(groupAddr, nif)
        }

        channel = dc
        opened = true
        reorderBuffer.clear()
        lastEmittedSeq = -1
        currentPayload = null
        payloadOffset = 0
        transferStarted(dataSpec)
        return C.LENGTH_UNSET.toLong()
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        val dc = channel ?: return C.RESULT_END_OF_INPUT

        while (currentPayload == null || payloadOffset >= (currentPayload?.size ?: 0)) {
            if (reorderBuffer.size >= MAX_REORDER_WINDOW) {
                emitNextOrderedPacket()
                break
            }

            rawPacket.clear()
            dc.receive(rawPacket) ?: return C.RESULT_END_OF_INPUT
            val size = rawPacket.position()
            val packetBytes = rawPacket.array()
            val headerLen = rtpHeaderLength(packetBytes, size)
            if (headerLen < 0 || headerLen >= size) continue

            val seq = ((packetBytes[2].toInt() and 0xFF) shl 8) or (packetBytes[3].toInt() and 0xFF)
            val payload = packetBytes.copyOfRange(headerLen, size)

            if (lastEmittedSeq == -1) {
                lastEmittedSeq = (seq - 1) and 0xFFFF
            }
            val unwrappedDiff = (seq - lastEmittedSeq) and 0xFFFF
            if (unwrappedDiff in 1..32768) {
                reorderBuffer[seq] = payload
            }

            val expectedNext = (lastEmittedSeq + 1) and 0xFFFF
            if (reorderBuffer.containsKey(expectedNext)) {
                currentPayload = reorderBuffer.remove(expectedNext)
                lastEmittedSeq = expectedNext
                payloadOffset = 0
                break
            }
        }

        val active = currentPayload ?: return 0
        val remaining = active.size - payloadOffset
        val toCopy = minOf(length, remaining)
        System.arraycopy(active, payloadOffset, buffer, offset, toCopy)
        payloadOffset += toCopy
        bytesTransferred(toCopy)
        return toCopy
    }

    private fun emitNextOrderedPacket() {
        val nextKey = reorderBuffer.firstKey() ?: return
        currentPayload = reorderBuffer.remove(nextKey)
        lastEmittedSeq = nextKey
        payloadOffset = 0
    }

    override fun getUri(): Uri? = uri

    override fun close() {
        reorderBuffer.clear()
        currentPayload = null
        payloadOffset = 0
        try { membershipKey?.drop() } catch (_: Exception) {}
        membershipKey = null
        try { channel?.close() } catch (_: Exception) {}
        channel = null
        try {
            if (multicastLock?.isHeld == true) multicastLock?.release()
        } catch (_: Exception) {}
        multicastLock = null
        uri = null
        if (opened) {
            opened = false
            transferEnded()
        }
    }

    private fun rtpHeaderLength(data: ByteArray, size: Int): Int {
        if (size < 12) return -1
        val b0 = data[0].toInt() and 0xFF
        val version = (b0 ushr 6) and 0x03
        if (version != 2) return -1
        val hasExtension = ((b0 ushr 4) and 0x01) == 1
        val csrcCount = b0 and 0x0F
        var offset = 12 + csrcCount * 4
        if (offset > size) return -1
        if (hasExtension) {
            if (offset + 4 > size) return -1
            val extLenWords =
                ((data[offset + 2].toInt() and 0xFF) shl 8) or (data[offset + 3].toInt() and 0xFF)
            offset += 4 + extLenWords * 4
        }
        return if (offset <= size) offset else -1
    }

    private fun findMulticastInterface(): NetworkInterface? =
        NetworkInterface.getNetworkInterfaces()?.toList()?.firstOrNull { nif ->
            nif.isUp &&
                !nif.isLoopback &&
                nif.supportsMulticast() &&
                nif.inetAddresses.toList().any { !it.isLoopbackAddress }
        }

    companion object {
        private const val MAX_REORDER_WINDOW = 24
    }
}
