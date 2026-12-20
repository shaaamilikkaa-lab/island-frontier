package com.islandfrontier.game

import android.content.res.AssetManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.*
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread
import kotlin.math.max
import kotlin.random.Random

class WifiGameServer(private val assets: AssetManager, private val port: Int = 3000) {
    private var running = false
    private var serverSocket: ServerSocket? = null
    private val clients = CopyOnWriteArrayList<ClientConn>()
    private val actionQueue = ConcurrentLinkedQueue<() -> Unit>()

    data class Driver(
        val id: String,
        var name: String,
        val colorIdx: Int,
        var x: Double = 0.0,
        var z: Double = 0.0,
        var speed: Double = 0.0,
        var steer: Double = 0.0,
        var alive: Boolean = true,
        var finished: Boolean = false,
        var finishTick: Int = 0
    )

    private var nextId = 1
    private var raceState = "racing" // countdown | racing | finished
    private var raceTick = 0
    private var countdown = 0
    private var trackId = 1 // 1 = Sunset Highway, 2 = Night Neon, 3 = Endless
    private var trackSeed = 4242
    private var winnerName = ""
    private val finishZ = 5000.0
    private val drivers = ConcurrentHashMap<String, Driver>()
    private val events = mutableListOf<JSONObject>()

    fun start() {
        if (running) return
        running = true
        thread(isDaemon = true) {
            serverSocket = ServerSocket(port)
            while (running) {
                try {
                    val sock = serverSocket!!.accept()
                    thread(isDaemon = true) { handleSocket(sock) }
                } catch (_: Exception) { break }
            }
        }
        thread(isDaemon = true) {
            while (running) {
                val t0 = System.currentTimeMillis()
                step()
                broadcast()
                Thread.sleep(max(5L, 33L - (System.currentTimeMillis() - t0)))
            }
        }
    }

    fun stop() {
        running = false
        try { serverSocket?.close() } catch (_: Exception) {}
        clients.forEach { it.close() }
        clients.clear()
    }

    private fun startNewRace(newTrack: Int? = null) {
        if (newTrack != null) trackId = newTrack
        trackSeed = if (trackId == 3) Random.nextInt(1000, 9999) else trackId * 1337
        raceState = "countdown"
        countdown = 90 // 3 seconds
        raceTick = 0
        winnerName = ""
        events.clear()
        val lanes = listOf(-3.0, 3.0, -9.0, 9.0)
        drivers.values.forEachIndexed { idx, d ->
            d.x = lanes[idx % lanes.size]
            d.z = 0.0; d.speed = 0.0; d.steer = 0.0
            d.alive = true; d.finished = false; d.finishTick = 0
        }
    }

    private fun step() {
        while (true) { (actionQueue.poll() ?: break).invoke() }

        if (raceState == "countdown") {
            if (--countdown <= 0) raceState = "racing"
            return
        }
        if (raceState == "racing") {
            raceTick++
            if (drivers.isNotEmpty()) {
                val list = drivers.values.toList()
                val firstFinisher = list.filter { it.finished }.minByOrNull { it.finishTick }
                if (firstFinisher != null) {
                    raceState = "finished"
                    winnerName = firstFinisher.name
                } else if (list.none { it.alive }) {
                    val best = list.maxByOrNull { it.z }
                    raceState = "finished"
                    winnerName = best?.name ?: "Nobody"
                }
            }
        }
    }

    private fun broadcast() {
        val root = JSONObject()
        root.put("type", "state")
        root.put("raceState", raceState)
        root.put("countdown", countdown)
        root.put("raceTick", raceTick)
        root.put("trackId", trackId)
        root.put("trackSeed", trackSeed)
        root.put("finishZ", finishZ)
        root.put("winner", winnerName)

        val arr = JSONArray()
        for (d in drivers.values) {
            arr.put(JSONObject().apply {
                put("id", d.id); put("name", d.name); put("colorIdx", d.colorIdx)
                put("x", d.x); put("z", d.z); put("speed", d.speed); put("steer", d.steer)
                put("alive", d.alive); put("finished", d.finished)
            })
        }
        root.put("drivers", arr)
        if (events.isNotEmpty()) {
            root.put("events", JSONArray(events))
            events.clear()
        }
        val json = root.toString()
        clients.forEach { it.sendText(json) }
    }

    private fun handleSocket(socket: Socket) {
        val input = DataInputStream(BufferedInputStream(socket.getInputStream()))
        val out = BufferedOutputStream(socket.getOutputStream())
        val headers = mutableMapOf<String, String>()
        val firstLine = readHttpLine(input) ?: return
        while (true) {
            val line = readHttpLine(input) ?: break
            if (line.isEmpty()) break
            val idx = line.indexOf(':')
            if (idx > 0) headers[line.substring(0, idx).trim().lowercase()] = line.substring(idx + 1).trim()
        }
        val wsKey = headers["sec-websocket-key"]
        if (wsKey == null) {
            val asset = when {
                firstLine.contains("three.min.js") -> "three.min.js"
                firstLine.contains("world.js") -> "world.js"
                firstLine.contains("game.js") -> "game.js"
                else -> "index.html"
            }
            val mime = if (asset.endsWith(".js")) "application/javascript" else "text/html"
            val bytes = try { assets.open(asset).readBytes() } catch (_: Exception) { "Not Found".toByteArray() }
            out.write("HTTP/1.1 200 OK\r\nContent-Type: $mime\r\nContent-Length: ${bytes.size}\r\n\r\n".toByteArray())
            out.write(bytes); out.flush(); socket.close(); return
        }

        val accept = Base64.getEncoder().encodeToString(
            MessageDigest.getInstance("SHA-1").digest((wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray())
        )
        out.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: $accept\r\n\r\n".toByteArray())
        out.flush()

        val conn = ClientConn(socket, out)
        clients.add(conn)
        var myId: String? = null

        try {
            while (running) {
                val msg = JSONObject(readWsFrame(input) ?: break)
                when (msg.optString("type")) {
                    "join" -> {
                        val id = "d_${nextId++}"
                        myId = id
                        val name = msg.optString("name", "Shamil. P").take(14)
                        val tid = msg.optInt("trackId", 1)
                        val solo = msg.optBoolean("solo", false)
                        actionQueue.add {
                            val lanes = listOf(-3.0, 3.0, -9.0, 9.0)
                            val d = Driver(id, name, (nextId - 1) % 4, x = lanes[(nextId - 1) % 4])
                            drivers[id] = d
                            if (solo || drivers.size == 1) startNewRace(tid)
                        }
                        conn.sendText(JSONObject().apply { put("type", "welcome"); put("id", id) }.toString())
                    }
                    "sync" -> {
                        val id = myId ?: continue
                        val d = drivers[id] ?: continue
                        if (raceState != "racing") continue
                        d.x = msg.optDouble("x", d.x)
                        d.z = msg.optDouble("z", d.z)
                        d.speed = msg.optDouble("speed", d.speed)
                        d.steer = msg.optDouble("steer", d.steer)
                        val aliveNow = msg.optBoolean("alive", true)
                        if (d.alive && !aliveNow) d.alive = false
                        if (d.alive && trackId != 3 && d.z >= finishZ && !d.finished) {
                            d.finished = true
                            d.finishTick = raceTick
                        }
                    }
                    "restart" -> {
                        val tid = msg.optInt("trackId", trackId)
                        actionQueue.add { startNewRace(tid) }
                    }
                    "prank" -> {
                        val kind = msg.optString("kind") // honk | flash | washer
                        val targetId = msg.optString("targetId")
                        val fromName = drivers[myId]?.name ?: "Passenger"
                        actionQueue.add {
                            events.add(JSONObject().apply {
                                put("kind", kind); put("targetId", targetId); put("from", fromName)
                            })
                        }
                    }
                }
            }
        } catch (_: Exception) {
        } finally {
            clients.remove(conn)
            myId?.let { id -> actionQueue.add { drivers.remove(id) } }
            conn.close()
        }
    }

    private fun readHttpLine(input: DataInputStream): String? {
        val sb = StringBuilder()
        while (true) {
            val b = input.read()
            if (b == -1) return null
            if (b == '\n'.code) break
            if (b != '\r'.code) sb.append(b.toChar())
        }
        return sb.toString()
    }

    private fun readWsFrame(input: DataInputStream): String? {
        val b1 = input.read(); if (b1 == -1) return null
        val b2 = input.read(); if (b2 == -1) return null
        if ((b1 and 0x0F) == 8) return null
        val masked = (b2 and 0x80) != 0
        var len = (b2 and 0x7F).toLong()
        if (len == 126L) len = input.readUnsignedShort().toLong()
        else if (len == 127L) len = input.readLong()
        val mask = ByteArray(4)
        if (masked) input.readFully(mask)
        val payload = ByteArray(len.toInt())
        input.readFully(payload)
        if (masked) for (i in payload.indices) payload[i] = (payload[i].toInt() xor mask[i % 4].toInt()).toByte()
        return String(payload, Charsets.UTF_8)
    }

    inner class ClientConn(private val sock: Socket, private val out: OutputStream) {
        @Synchronized
        fun sendText(text: String) {
            try {
                val b = text.toByteArray(Charsets.UTF_8)
                out.write(0x81)
                when {
                    b.size <= 125 -> out.write(b.size)
                    b.size <= 65535 -> { out.write(126); out.write((b.size shr 8) and 0xFF); out.write(b.size and 0xFF) }
                    else -> { out.write(127); for (s in 56 downTo 0 step 8) out.write(((b.size.toLong() shr s) and 0xFF).toInt()) }
                }
                out.write(b); out.flush()
            } catch (_: Exception) { close() }
        }
        fun close() { try { sock.close() } catch (_: Exception) {} }
    }
}
