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
import kotlin.math.*
import kotlin.random.Random

class WifiGameServer(private val assets: AssetManager, private val port: Int = 3000) {
    private var running = false
    private var serverSocket: ServerSocket? = null
    private val clients = CopyOnWriteArrayList<ClientConn>()
    private val actionQueue = ConcurrentLinkedQueue<() -> Unit>()

    private val WORLD_LIMIT_X = 1800.0
    private val WORLD_LIMIT_Z = 900.0
    private val FLOOR_HEIGHT = 14.0

    data class TeamData(
        val name: String, var budget: Int = 1200, val hqX: Double, val hqZ: Double = 0.0,
        var hqHp: Int = 2000, var hqMaxHp: Int = 2000, val launcherX: Double, val launcherZ: Double = -115.0,
        var launcherOp: String? = null, var launcherCd: Int = 0,
        var armorLv: Int = 0, var flakLv: Int = 0, var ciwsLv: Int = 0, var repairLv: Int = 0,
        var flakCd: Int = 0, var ciwsCd: Int = 0
    )
    data class Jet(
        val id: String, val team: String, val slotIdx: Int, var x: Double, var y: Double, var z: Double,
        var vx: Double = 0.0, var vy: Double = 0.0, var vz: Double = 0.0,
        var yaw: Double, var pitch: Double = 0.0, var roll: Double = 0.0, var speed: Double = 0.0,
        var hp: Int = 120, val maxHp: Int = 120, var nukes: Int = 2,
        var pilotId: String? = null, var passengerId: String? = null,
        var dodgeTimer: Int = 0, var dodgeCd: Int = 0, var fireCd: Int = 0,
        var alive: Boolean = true, var respawnTimer: Int = 0, var isBot: Boolean = false, var botPhase: Double = 0.0
    )
    data class Player(
        val id: String, var name: String, val team: String,
        var x: Double = 0.0, var y: Double = 0.0, var z: Double = 0.0,
        var vx: Double = 0.0, var vy: Double = 0.0, var vz: Double = 0.0, var yaw: Double = 0.0, var pitch: Double = 0.0,
        var hp: Int = 100, var alive: Boolean = true, var respawnTimer: Int = 0,
        var inWater: Boolean = false, var oxygen: Int = 100, var parachute: Boolean = false,
        var jetId: String? = null, var operatingLauncher: Boolean = false,
        var ejectedTimer: Int = 0, var zookWindow: Int = 0, var slot: Int = 1,
        var fireCd: Int = 0, var rpgCd: Int = 0, var hitTick: Int = -100,
        var moveX: Double = 0.0, var moveY: Double = 0.0, var jump: Boolean = false, var firing: Boolean = false, var altFiring: Boolean = false
    )
    data class Proj(
        val kind: String, val team: String, val ownerId: String?,
        var x: Double, var y: Double, var z: Double, var vx: Double, var vy: Double, var vz: Double,
        val damage: Int, val hqDamage: Int = 0, var life: Int, var lostLock: Boolean = false
    )
    data class Debris(var x: Double, var y: Double, var z: Double, var vx: Double, var vy: Double, var vz: Double, var rx: Double, var ry: Double, var rotSpd: Double, val color: String, var life: Int = 110)
    data class Explosion(val x: Double, val y: Double, val z: Double, val radius: Double, val color: String, var life: Int = 24)
    data class Feed(val text: String, val color: String, var ttl: Int = 210)

    private var nextId = 1
    private var tick = 0
    private var winner: String? = null
    private var freeRunMode = false
    private lateinit var teams: Map<String, TeamData>
    private val jets = mutableListOf<Jet>()
    private val players = ConcurrentHashMap<String, Player>()
    private val projectiles = mutableListOf<Proj>()
    private val debris = mutableListOf<Debris>()
    private val explosions = mutableListOf<Explosion>()
    private val killfeed = mutableListOf<Feed>()

    init { resetWorld(keepPlayers = false) }

    private fun getTerrainY(x: Double, z: Double): Double {
        val d = min(hypot(x - (-1250.0), z), hypot(x - 1250.0, z))
        return when { d < 360.0 -> FLOOR_HEIGHT; d < 460.0 -> FLOOR_HEIGHT * (460.0 - d) / 100.0; else -> 0.0 }
    }
    private fun createJet(team: String, idx: Int): Jet {
        val x = if (team == "red") -1110.0 else 1110.0
        return Jet("${team}_jet_$idx", team, idx, x, FLOOR_HEIGHT + 3.0, (idx - 1) * 75.0, yaw = if (team == "red") 0.0 else Math.PI)
    }
    private fun resetWorld(keepPlayers: Boolean) {
        winner = null; tick = 0
        teams = mapOf(
            "red" to TeamData("red", budget = if (freeRunMode) 5000 else 1200, hqX = -1420.0, launcherX = -1280.0),
            "blue" to TeamData("blue", budget = if (freeRunMode) 5000 else 1200, hqX = 1420.0, launcherX = 1280.0)
        )
        jets.clear(); for (i in 0..2) { jets.add(createJet("red", i)); jets.add(createJet("blue", i)) }
        projectiles.clear(); debris.clear(); explosions.clear(); killfeed.clear()
        if (keepPlayers) players.values.forEach { spawnPlayer(it) }
    }
    private fun spawnPlayer(p: Player) {
        p.x = teams[p.team]!!.hqX + if (p.team == "red") 75.0 else -75.0
        p.y = FLOOR_HEIGHT + 2.0; p.z = 0.0; p.vx = 0.0; p.vy = 0.0; p.vz = 0.0
        p.yaw = if (p.team == "red") 0.0 else Math.PI; p.pitch = 0.0
        p.hp = 100; p.alive = true; p.inWater = false; p.oxygen = 100
        p.parachute = false; p.jetId = null; p.operatingLauncher = false; p.ejectedTimer = 0; p.zookWindow = 0
    }
    private fun spawnDebris(x: Double, y: Double, z: Double, bvx: Double, bvy: Double, bvz: Double, col: String, count: Int = 8) {
        for (i in 0 until count) {
            debris.add(Debris(x + Random.nextDouble(-6.0, 6.0), max(2.0, y + Random.nextDouble(0.0, 6.0)), z + Random.nextDouble(-6.0, 6.0),
                bvx * 0.5 + Random.nextDouble(-7.0, 7.0), max(2.0, bvy * 0.3 + Random.nextDouble(4.0, 14.0)), bvz * 0.5 + Random.nextDouble(-7.0, 7.0),
                Random.nextDouble(0.0, 6.2), Random.nextDouble(0.0, 6.2), Random.nextDouble(0.08, 0.25), col, 110))
        }
    }
    private fun crashJet(jet: Jet, reason: String) {
        if (!jet.alive) return
        jet.alive = false; jet.respawnTimer = if (freeRunMode) 240 else 650
        val col = if (jet.team == "red") "#ff4d6d" else "#339af0"
        explosions.add(Explosion(jet.x, max(2.0, jet.y), jet.z, 85.0, "#ff9f1c"))
        spawnDebris(jet.x, jet.y, jet.z, jet.vx, jet.vy, jet.vz, col, 9)
        if (reason.isNotEmpty()) killfeed.add(0, Feed(reason, "#ff9f1c"))
        listOfNotNull(jet.pilotId, jet.passengerId).forEach { sid ->
            players[sid]?.let { v -> ejectPlayer(v, jet, false); v.hp = 0; v.alive = false; v.respawnTimer = 85 }
        }
    }
    private fun ejectPlayer(p: Player, jet: Jet, boost: Boolean) {
        if (jet.pilotId == p.id) jet.pilotId = null
        if (jet.passengerId == p.id) jet.passengerId = null
        p.jetId = null; p.x = jet.x; p.y = jet.y + 6.0; p.z = jet.z
        p.vx = jet.vx * 0.7; p.vy = if (boost) 18.0 else 4.0; p.vz = jet.vz * 0.7
        p.yaw = jet.yaw; p.pitch = 0.0; p.parachute = false; p.ejectedTimer = 210; p.zookWindow = 0
    }
    private fun damageHQ(team: String, amt: Int, attacker: String?) {
        if (winner != null) return
        val t = teams[team]!!
        t.hqHp = max(0, t.hqHp - (amt * (1.0 - t.armorLv * 0.1)).roundToInt())
        if (attacker != null && attacker != team) teams[attacker]!!.budget += (amt * 0.35).roundToInt()
        if (t.hqHp <= 0) {
            winner = if (team == "red") "blue" else "red"
            killfeed.add(0, Feed("${winner!!.uppercase()} DESTROYED THE ENEMY HQ!", "#ffd166"))
        }
    }
    fun start() {
        if (running) return
        running = true
        thread(isDaemon = true) {
            serverSocket = ServerSocket(port)
            while (running) {
                try { val sock = serverSocket!!.accept(); thread(isDaemon = true) { handleSocket(sock) } } catch (_: Exception) { break }
            }
        }
        thread(isDaemon = true) {
            while (running) {
                val s = System.currentTimeMillis(); stepSimulation(); broadcastState()
                Thread.sleep(max(5L, 33L - (System.currentTimeMillis() - s)))
            }
        }
    }
    fun stop() { running = false; try { serverSocket?.close() } catch (_: Exception) {}; clients.forEach { it.close() }; clients.clear() }

    private fun stepSimulation() {
        while (true) { (actionQueue.poll() ?: break).invoke() }
        tick++; killfeed.removeAll { --it.ttl <= 0 }; explosions.removeAll { --it.life <= 0 }
        if (winner != null) return

        val dit = debris.iterator()
        while (dit.hasNext()) {
            val d = dit.next(); if (--d.life <= 0) { dit.remove(); continue }
            d.vy -= 0.45; d.x += d.vx; d.y += d.vy; d.z += d.vz; d.rx += d.rotSpd; d.ry += d.rotSpd * 0.7
            val gy = getTerrainY(d.x, d.z)
            if (d.y <= gy + 1.0) {
                d.y = gy + 1.0
                if (gy <= 0.5) { d.vx *= 0.6; d.vz *= 0.6; d.vy = 0.0 }
                else { d.vy = -d.vy * 0.42; d.vx *= 0.75; d.vz *= 0.75 }
            }
        }

        for ((name, t) in teams) {
            val enemy = if (name == "red") "blue" else "red"
            if (tick % 30 == 0) t.budget += 16
            if (t.launcherCd > 0) t.launcherCd--; if (t.flakCd > 0) t.flakCd--; if (t.ciwsCd > 0) t.ciwsCd--
            if (t.repairLv > 0 && tick % 30 == 0 && t.hqHp < t.hqMaxHp) t.hqHp = min(t.hqMaxHp, t.hqHp + t.repairLv * 12)
            if (t.flakLv > 0 && t.flakCd <= 0) {
                val target = jets.firstOrNull { it.alive && it.team == enemy && sqrt((it.x - t.hqX).pow(2) + (it.y - 40).pow(2) + (it.z - t.hqZ).pow(2)) < 580.0 }
                if (target != null) {
                    val dx = target.x - t.hqX; val dy = target.y - 45.0; val dz = target.z - t.hqZ
                    val d = max(1.0, sqrt(dx*dx + dy*dy + dz*dz))
                    projectiles.add(Proj("bullet", name, null, t.hqX, 45.0, t.hqZ, dx/d*22.0, dy/d*22.0, dz/d*22.0, 10 + t.flakLv * 4, 0, 45))
                    t.flakCd = max(8, 16 - t.flakLv * 4)
                }
            }
            if (t.ciwsLv > 0 && t.ciwsCd <= 0) {
                val threat = projectiles.firstOrNull { (it.kind == "nuke" || it.kind == "cruise") && it.team == enemy && sqrt((it.x - t.hqX).pow(2) + (it.y - 35).pow(2) + (it.z - t.hqZ).pow(2)) < 320.0 }
                if (threat != null) {
                    explosions.add(Explosion(threat.x, threat.y, threat.z, 40.0, "#38ef7d"))
                    projectiles.remove(threat); t.ciwsCd = max(35, 95 - t.ciwsLv * 25)
                    killfeed.add(0, Feed("${name.uppercase()} CIWS intercepted ${threat.kind.uppercase()}!", "#38ef7d"))
                }
            }
        }

        if (freeRunMode) {
            val pTeam = players.values.firstOrNull()?.team ?: "red"
            val aiTeam = if (pTeam == "red") "blue" else "red"
            jets.filter { it.team == aiTeam && it.alive && it.pilotId == null }.take(2).forEachIndexed { idx, j ->
                j.isBot = true; j.botPhase += 0.015
                val gx = if (idx == 0) cos(j.botPhase) * 650.0 else sin(j.botPhase * 0.8) * 900.0
                val gz = if (idx == 0) sin(j.botPhase) * 450.0 else cos(j.botPhase * 1.1) * 420.0
                val gy = 180.0 + idx * 55.0
                var diff = atan2(gz - j.z, gx - j.x) - j.yaw
                while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2
                j.yaw += diff.coerceIn(-0.035, 0.035); j.pitch = ((gy - j.y) * 0.01).coerceIn(-0.45, 0.45)
                j.roll = (-diff * 0.8).coerceIn(-0.7, 0.7); j.speed = 7.8
                val fx = cos(j.yaw) * cos(j.pitch); val fy = sin(j.pitch); val fz = sin(j.yaw) * cos(j.pitch)
                j.vx = fx * j.speed; j.vy = fy * j.speed; j.vz = fz * j.speed
                val tp = players.values.firstOrNull { it.alive && it.team == pTeam }
                if (tp != null && j.fireCd <= 0 && hypot(tp.x - j.x, tp.z - j.z) < 420.0 && tick % 25 == 0) {
                    j.fireCd = 15
                    projectiles.add(Proj("bullet", j.team, null, j.x + fx * 18, j.y + fy * 18, j.z + fz * 18, fx * 22, fy * 22, fz * 22, 8, 2, 40))
                }
            }
        }

        for (jet in jets) {
            if (!jet.alive) {
                if (--jet.respawnTimer <= 0) {
                    val f = createJet(jet.team, jet.slotIdx)
                    jet.x = f.x; jet.y = f.y; jet.z = f.z; jet.vx = 0.0; jet.vy = 0.0; jet.vz = 0.0
                    jet.yaw = f.yaw; jet.pitch = 0.0; jet.roll = 0.0; jet.speed = 0.0
                    jet.hp = 120; jet.nukes = 2; jet.pilotId = null; jet.passengerId = null; jet.isBot = false; jet.alive = true
                }
                continue
            }
            if (jet.dodgeTimer > 0) jet.dodgeTimer--; if (jet.dodgeCd > 0) jet.dodgeCd--; if (jet.fireCd > 0) jet.fireCd--
            val pilot = jet.pilotId?.let { players[it] }
            val ty = getTerrainY(jet.x, jet.z)
            val onGround = jet.y <= ty + 3.5 && ty > 1.0

            if (pilot != null && pilot.alive) {
                jet.isBot = false
                jet.yaw += pilot.moveX * 0.055
                jet.pitch = (jet.pitch - pilot.moveY * 0.045).coerceIn(-1.15, 1.15)
                jet.roll += ((-pilot.moveX * 0.78) - jet.roll) * 0.18
                val tspd = if (jet.dodgeTimer > 0) 15.5 else if (onGround && abs(pilot.moveY) < 0.2 && abs(pilot.moveX) < 0.2) 8.5 else 10.8
                jet.speed = (jet.speed + (tspd - jet.speed) * 0.08 - sin(jet.pitch) * 0.12).coerceIn(4.5, 16.5)
                val fx = cos(jet.yaw) * cos(jet.pitch); val fy = sin(jet.pitch); val fz = sin(jet.yaw) * cos(jet.pitch)
                jet.vx = fx * jet.speed; jet.vy = fy * jet.speed; jet.vz = fz * jet.speed
                if (pilot.firing && jet.fireCd <= 0) {
                    jet.fireCd = 3
                    projectiles.add(Proj("bullet", jet.team, pilot.id, jet.x + fx * 18, jet.y + fy * 18, jet.z + fz * 18, fx * 28 + jet.vx * 0.3, fy * 28 + jet.vy * 0.3, fz * 28 + jet.vz * 0.3, 14, 3, 55))
                }
                if (pilot.altFiring && jet.nukes > 0 && jet.fireCd <= 0) {
                    jet.nukes--; jet.fireCd = 24
                    projectiles.add(Proj("nuke", jet.team, pilot.id, jet.x, jet.y - 4, jet.z, jet.vx * 0.85, min(0.0, jet.vy * 0.4), jet.vz * 0.85, 580, 580, 220))
                }
            } else if (!jet.isBot) {
                if (!onGround) {
                    jet.vx *= 0.992; jet.vz *= 0.992; jet.vy -= 0.15
                    jet.pitch = atan2(jet.vy, max(0.5, hypot(jet.vx, jet.vz))).coerceIn(-1.2, 1.2); jet.roll *= 0.95
                } else {
                    jet.vx *= 0.8; jet.vy = 0.0; jet.vz *= 0.8; jet.speed = 0.0; jet.pitch = 0.0; jet.roll = 0.0
                    if (jet.hp < jet.maxHp && tick % 15 == 0) jet.hp = min(jet.maxHp, jet.hp + 2)
                }
            }
            jet.x = (jet.x + jet.vx).coerceIn(-WORLD_LIMIT_X, WORLD_LIMIT_X)
            jet.y = (jet.y + jet.vy).coerceAtMost(560.0)
            jet.z = (jet.z + jet.vz).coerceIn(-WORLD_LIMIT_Z, WORLD_LIMIT_Z)

            for ((tn, td) in teams) {
                if (abs(jet.x - td.hqX) < 58 && abs(jet.z - td.hqZ) < 58 && jet.y < 86.0) {
                    if (tn != jet.team) { damageHQ(tn, 260 + jet.nukes * 120, jet.team); crashJet(jet, "💥 Jet crashed into ${tn.uppercase()} HQ!") }
                    else crashJet(jet, "💥 Friendly jet crashed into HQ!")
                    break
                }
            }
            if (!jet.alive) continue

            val floor = getTerrainY(jet.x, jet.z) + 3.0
            if (jet.y <= floor) {
                val hard = abs(jet.vy) > 3.2 || abs(jet.pitch) > 0.42 || abs(jet.roll) > 0.55
                if (floor <= 3.5) crashJet(jet, "🌊 Jet crashed into the ocean!")
                else if (hard || (jet.pilotId == null && hypot(jet.vx, jet.vz) > 3.5)) crashJet(jet, "💥 Jet crashed on impact!")
                else { jet.y = floor; jet.vy = max(0.0, jet.vy); jet.pitch = max(0.0, jet.pitch); jet.roll *= 0.6 }
            }
        }

        for (i in jets.indices) {
            val a = jets[i]; if (!a.alive || a.y < 28.0) continue
            for (j in i + 1 until jets.size) {
                val b = jets[j]; if (!b.alive || b.y < 28.0) continue
                if (sqrt((a.x - b.x).pow(2) + (a.y - b.y).pow(2) + (a.z - b.z).pow(2)) < 20.0) {
                    crashJet(a, "💥 Mid-air jet collision!"); crashJet(b, ""); break
                }
            }
        }

        for (p in players.values) {
            if (!p.alive) { if (--p.respawnTimer <= 0) spawnPlayer(p); continue }
            if (p.fireCd > 0) p.fireCd--; if (p.rpgCd > 0) p.rpgCd--
            if (p.ejectedTimer > 0) p.ejectedTimer--; if (p.zookWindow > 0) p.zookWindow--
            if (p.jetId != null) {
                val j = jets.firstOrNull { it.id == p.jetId && it.alive }
                if (j != null) { p.x = j.x; p.y = j.y; p.z = j.z; p.yaw = j.yaw; p.inWater = false; p.oxygen = 100 }
                else p.jetId = null
                continue
            }
            if (p.operatingLauncher) continue

            val gy = getTerrainY(p.x, p.z)
            p.inWater = gy < 1.0 && p.y <= 0.5
            val onGround = gy >= 1.0 && p.y <= gy + 2.5
            val spd = if (p.inWater) 1.65 else if (p.parachute) 4.2 else 4.8
            val wishX = cos(p.yaw) * (-p.moveY) + (-sin(p.yaw)) * p.moveX
            val wishZ = sin(p.yaw) * (-p.moveY) + cos(p.yaw) * p.moveX
            val wishLen = hypot(wishX, wishZ)
            if (wishLen > 0.15) { p.vx = (wishX / wishLen) * spd; p.vz = (wishZ / wishLen) * spd }
            else { val damp = if (onGround || p.inWater) 0.7 else 0.96; p.vx *= damp; p.vz *= damp }
            if (p.jump && onGround) { p.vy = 9.5; p.parachute = false }

            if (p.inWater) {
                p.parachute = false; p.y = -2.5 + sin(tick * 0.2) * 0.5; p.vy = 0.0
                if (tick % 4 == 0) p.oxygen = max(0, p.oxygen - 1)
                if (p.oxygen <= 0) { p.hp = 0; p.alive = false; p.respawnTimer = 60; killfeed.add(0, Feed("${p.name} drowned!", "#72efdd")); continue }
            } else {
                p.oxygen = min(100, p.oxygen + 3)
                p.vy = if (p.parachute) max(-2.4, p.vy - 0.18) else p.vy - 0.45
                p.y += p.vy
            }
            p.x = (p.x + p.vx).coerceIn(-WORLD_LIMIT_X, WORLD_LIMIT_X)
            p.z = (p.z + p.vz).coerceIn(-WORLD_LIMIT_Z, WORLD_LIMIT_Z)
            val nf = getTerrainY(p.x, p.z)
            if (nf >= 1.0 && p.y <= nf + 2.0) {
                if (p.vy < -16.0 && !p.parachute) {
                    p.hp -= ((-p.vy - 15.0) * 6).roundToInt()
                    if (p.hp <= 0) { p.alive = false; p.respawnTimer = 75; killfeed.add(0, Feed("${p.name} fell!", "#ff6b6b")); continue }
                }
                p.y = nf + 2.0; p.vy = 0.0; p.parachute = false; p.inWater = false
            }
            if (!p.inWater) {
                val dx = cos(p.yaw) * cos(p.pitch); val dy = sin(p.pitch); val dz = sin(p.yaw) * cos(p.pitch)
                if (p.firing && p.slot == 1 && p.fireCd <= 0) {
                    p.fireCd = 6; projectiles.add(Proj("bullet", p.team, p.id, p.x + dx * 6, p.y + 3 + dy * 6, p.z + dz * 6, dx * 24, dy * 24, dz * 24, 18, 4, 55))
                } else if (((p.firing && p.slot == 2) || p.altFiring) && p.rpgCd <= 0) {
                    p.rpgCd = 55; projectiles.add(Proj("rpg", p.team, p.id, p.x + dx * 7, p.y + 3 + dy * 7, p.z + dz * 7, dx * 18, dy * 18, dz * 18, 120, 55, 110))
                }
            }
        }

        val it = projectiles.iterator()
        while (it.hasNext()) {
            val pr = it.next(); if (--pr.life <= 0) { it.remove(); continue }
            when (pr.kind) {
                "nuke" -> { pr.vy -= 0.25; pr.vx *= 0.992; pr.vz *= 0.992 }
                "cruise" -> { pr.vy -= 0.11 }
                "sam" -> if (!pr.lostLock) {
                    val enemy = if (pr.team == "red") "blue" else "red"
                    val target = jets.filter { it.alive && it.team == enemy && it.dodgeTimer <= 0 }
                        .minByOrNull { sqrt((it.x - pr.x).pow(2) + (it.y - pr.y).pow(2) + (it.z - pr.z).pow(2)) }
                    if (target != null && sqrt((target.x - pr.x).pow(2) + (target.y - pr.y).pow(2) + (target.z - pr.z).pow(2)) < 1400.0) {
                        val dx = target.x - pr.x; val dy = target.y - pr.y; val dz = target.z - pr.z
                        val d = max(1.0, sqrt(dx*dx + dy*dy + dz*dz))
                        pr.vx += (dx/d*15.5 - pr.vx) * 0.15; pr.vy += (dy/d*15.5 - pr.vy) * 0.15; pr.vz += (dz/d*15.5 - pr.vz) * 0.15
                    } else if (jets.any { it.alive && it.team == enemy && it.dodgeTimer > 0 && sqrt((it.x - pr.x).pow(2) + (it.y - pr.y).pow(2) + (it.z - pr.z).pow(2)) < 350.0 }) {
                        pr.lostLock = true
                    }
                }
            }
            pr.x += pr.vx; pr.y += pr.vy; pr.z += pr.vz

            var hit = false
            val enemy = if (pr.team == "red") "blue" else "red"
            val ehq = teams[enemy]!!
            if (abs(pr.x - ehq.hqX) < 58 && abs(pr.z - ehq.hqZ) < 58 && pr.y < 85.0 && pr.y > 0.0) {
                val dmg = if (pr.kind == "bullet" || pr.kind == "rpg") pr.hqDamage else pr.damage
                damageHQ(enemy, dmg, pr.team)
                pr.ownerId?.let { players[it]?.hitTick = tick }
                if (pr.kind == "nuke" || pr.kind == "cruise") {
                    explosions.add(Explosion(pr.x, pr.y, pr.z, if (pr.kind == "nuke") 155.0 else 100.0, "#ff4d6d"))
                    spawnDebris(pr.x, pr.y, pr.z, 0.0, 6.0, 0.0, "#475569", 6)
                    killfeed.add(0, Feed("${pr.team.uppercase()} hit Enemy HQ with ${pr.kind.uppercase()}!", "#ff9f1c"))
                }
                hit = true
            }
            if (!hit) {
                for (jet in jets) {
                    if (!jet.alive || jet.team == pr.team) continue
                    if (jet.dodgeTimer > 0 && pr.kind == "sam") continue
                    if (sqrt((pr.x - jet.x).pow(2) + (pr.y - jet.y).pow(2) + (pr.z - jet.z).pow(2)) < (if (pr.kind == "sam" || pr.kind == "rpg") 32.0 else 22.0)) {
                        jet.hp -= pr.damage; hit = true
                        pr.ownerId?.let { players[it]?.hitTick = tick }
                        if (jet.hp <= 0) {
                            teams[pr.team]!!.budget += 200
                            val shooter = pr.ownerId?.let { players[it] }
                            if (shooter != null && shooter.ejectedTimer > 0 && pr.kind == "rpg") {
                                shooter.zookWindow = 240; crashJet(jet, "🎯 ${shooter.name} sniped a 3D jet! Catch yours!")
                            } else crashJet(jet, "🔥 ${shooter?.name ?: pr.team.uppercase()} shot down a jet!")
                        }
                        break
                    }
                }
            }
            if (!hit) {
                for (p in players.values) {
                    if (!p.alive || p.team == pr.team || p.jetId != null) continue
                    if (sqrt((pr.x - p.x).pow(2) + (pr.y - (p.y + 3)).pow(2) + (pr.z - p.z).pow(2)) < 14.0) {
                        p.hp -= pr.damage; hit = true; pr.ownerId?.let { players[it]?.hitTick = tick }
                        if (p.hp <= 0) {
                            p.alive = false; p.respawnTimer = 90
                            if (p.operatingLauncher) teams[p.team]!!.launcherOp = null
                            p.operatingLauncher = false; teams[pr.team]!!.budget += 100
                        }
                        break
                    }
                }
            }
            val gy = getTerrainY(pr.x, pr.z)
            if (!hit && pr.y <= gy) {
                hit = true
                if (pr.kind == "nuke" || pr.kind == "cruise") {
                    val r = if (pr.kind == "nuke") 175.0 else 110.0
                    explosions.add(Explosion(pr.x, max(1.0, gy), pr.z, r, "#ff4d6d"))
                    spawnDebris(pr.x, gy, pr.z, 0.0, 8.0, 0.0, "#334155", 7)
                    if (hypot(pr.x - ehq.hqX, pr.z - ehq.hqZ) < r) damageHQ(enemy, (pr.damage * 0.75).roundToInt(), pr.team)
                } else if (gy <= 0.5) explosions.add(Explosion(pr.x, 1.0, pr.z, 12.0, "#90e0ef"))
            }
            if (hit) it.remove()
        }
    }

    private fun broadcastState() {
        val root = JSONObject(); root.put("type", "state")
        val st = JSONObject(); st.put("winner", winner ?: JSONObject.NULL); st.put("tick", tick); st.put("freeRun", freeRunMode)
        val tObj = JSONObject()
        for ((k, t) in teams) {
            tObj.put(k, JSONObject().apply {
                put("budget", t.budget); put("hqX", t.hqX); put("hqZ", t.hqZ); put("hqHp", t.hqHp); put("hqMaxHp", t.hqMaxHp)
                put("launcherX", t.launcherX); put("launcherZ", t.launcherZ); put("launcherCd", t.launcherCd)
                put("upgrades", JSONObject().apply { put("armor", t.armorLv); put("flak", t.flakLv); put("ciws", t.ciwsLv); put("repair", t.repairLv) })
            })
        }
        st.put("teams", tObj)
        st.put("jets", JSONArray().apply { jets.forEach { j ->
            put(JSONObject().apply {
                put("id", j.id); put("team", j.team); put("x", j.x); put("y", j.y); put("z", j.z)
                put("yaw", j.yaw); put("pitch", j.pitch); put("roll", j.roll); put("speed", j.speed)
                put("hp", j.hp); put("nukes", j.nukes); put("pilotId", j.pilotId ?: JSONObject.NULL)
                put("dodgeTimer", j.dodgeTimer); put("dodgeCd", j.dodgeCd); put("alive", j.alive)
            })
        } })
        st.put("players", JSONObject().apply { players.values.forEach { p ->
            put(p.id, JSONObject().apply {
                put("id", p.id); put("name", p.name); put("team", p.team); put("x", p.x); put("y", p.y); put("z", p.z)
                put("yaw", p.yaw); put("pitch", p.pitch); put("hp", p.hp); put("alive", p.alive)
                put("inWater", p.inWater); put("oxygen", p.oxygen); put("hit", tick - p.hitTick <= 6)
                put("parachute", p.parachute); put("jetId", p.jetId ?: JSONObject.NULL); put("operatingLauncher", p.operatingLauncher); put("slot", p.slot)
            })
        } })
        st.put("projectiles", JSONArray().apply { projectiles.forEach { pr -> put(JSONObject().apply { put("kind", pr.kind); put("team", pr.team); put("x", pr.x); put("y", pr.y); put("z", pr.z) }) } })
        st.put("debris", JSONArray().apply { debris.forEach { d -> put(JSONObject().apply { put("x", d.x); put("y", d.y); put("z", d.z); put("rx", d.rx); put("ry", d.ry); put("color", d.color) }) } })
        st.put("explosions", JSONArray().apply { explosions.forEach { ex -> put(JSONObject().apply { put("x", ex.x); put("y", ex.y); put("z", ex.z); put("radius", ex.radius); put("color", ex.color); put("life", ex.life) }) } })
        st.put("killfeed", JSONArray().apply { killfeed.take(5).forEach { kf -> put(JSONObject().apply { put("text", kf.text); put("color", kf.color) }) } })
        root.put("state", st)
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
            val idx = line.indexOf(':'); if (idx > 0) headers[line.substring(0, idx).trim().lowercase()] = line.substring(idx + 1).trim()
        }
        val wsKey = headers["sec-websocket-key"]
        if (wsKey == null) {
            val isThree = firstLine.contains("three.min.js")
            val isWorld = firstLine.contains("world.js")
            val isGame = firstLine.contains("game.js")
            val assetName = when { isThree -> "three.min.js"; isWorld -> "world.js"; isGame -> "game.js"; else -> "index.html" }
            val mime = if (isThree || isWorld || isGame) "application/javascript" else "text/html"
            val bytes = try { assets.open(assetName).readBytes() } catch (_: Exception) { "Not Found".toByteArray() }
            val resp = "HTTP/1.1 200 OK\r\nContent-Type: $mime\r\nContent-Length: ${bytes.size}\r\n\r\n".toByteArray()
            out.write(resp); out.write(bytes); out.flush(); socket.close(); return
        }
        val accept = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1").digest((wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray()))
        out.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: $accept\r\n\r\n".toByteArray())
        out.flush()
        val conn = ClientConn(socket, out); clients.add(conn); var pid: String? = null
        try {
            while (running) {
                val msg = JSONObject(readWsFrame(input) ?: break)
                when (msg.optString("type")) {
                    "join" -> {
                        val id = "p_${nextId++}"; pid = id
                        val wantFree = msg.optBoolean("freeRun", false)
                        val rC = players.values.count { it.team == "red" }; val bC = players.values.count { it.team == "blue" }
                        val req = msg.optString("team", "auto")
                        val team = if (req == "red" || req == "blue") req else if (rC <= bC) "red" else "blue"
                        val p = Player(id, msg.optString("name", "Shamil. P").take(14), team)
                        actionQueue.add {
                            if (wantFree) { freeRunMode = true; resetWorld(false); teams[if (team == "red") "blue" else "red"]!!.flakLv = 1 }
                            spawnPlayer(p); players[id] = p
                            killfeed.add(0, Feed(if (wantFree) "FREE RUN: AI Enemy Jets Active!" else "${p.name} joined ${team.uppercase()}", "#ffd166"))
                        }
                        conn.sendText(JSONObject().apply { put("type", "welcome"); put("id", id); put("team", team) }.toString())
                    }
                    "input" -> {
                        val p = pid?.let { players[it] } ?: continue
                        p.moveX = msg.optDouble("moveX", 0.0); p.moveY = msg.optDouble("moveY", 0.0); p.jump = msg.optBoolean("jump", false)
                        p.yaw = msg.optDouble("yaw", p.yaw); p.pitch = msg.optDouble("pitch", p.pitch)
                        p.firing = msg.optBoolean("firing", false); p.altFiring = msg.optBoolean("altFiring", false)
                        val sl = msg.optInt("slot", 1); if (sl == 1 || sl == 2) p.slot = sl
                    }
                    "action" -> { val id = pid ?: continue; val act = msg.optString("action"); val up = msg.optString("upgrade"); actionQueue.add { handleAction(id, act, up) } }
                    "launcherFire" -> { val id = pid ?: continue; val m = msg.optString("mode"); val y = msg.optDouble("yaw", 0.0); val pt = msg.optDouble("pitch", 0.3); actionQueue.add { handleLauncher(id, m, y, pt) } }
                }
            }
        } catch (_: Exception) {} finally {
            clients.remove(conn)
            pid?.let { id -> actionQueue.add {
                val p = players.remove(id) ?: return@add
                p.jetId?.let { jid -> jets.firstOrNull { it.id == jid }?.let { ejectPlayer(p, it, false) } }
                if (p.operatingLauncher) teams[p.team]?.launcherOp = null
            } }
            conn.close()
        }
    }

    private fun handleAction(pid: String, act: String, up: String) {
        if (act == "reset") { resetWorld(true); return }
        val p = players[pid] ?: return; if (!p.alive || winner != null) return
        when (act) {
            "parachute" -> if (p.jetId == null && !p.operatingLauncher && !p.inWater && p.y > getTerrainY(p.x, p.z) + 12.0) p.parachute = !p.parachute
            "dodge" -> p.jetId?.let { jid -> val j = jets.firstOrNull { it.id == jid }; if (j != null && j.pilotId == p.id && j.dodgeCd <= 0) { j.dodgeTimer = 22; j.dodgeCd = 75; j.speed = 15.5 } }
            "interact" -> {
                if (p.operatingLauncher) { p.operatingLauncher = false; teams[p.team]!!.launcherOp = null; return }
                p.jetId?.let { jid -> jets.firstOrNull { it.id == jid }?.let { ejectPlayer(p, it, true) }; return }
                for (j in jets) {
                    if (!j.alive || j.team != p.team) continue
                    if (sqrt((p.x - j.x).pow(2) + (p.y - j.y).pow(2) + (p.z - j.z).pow(2)) < 68.0) {
                        if (j.pilotId == null) {
                            j.pilotId = p.id; p.jetId = j.id; p.parachute = false; p.inWater = false
                            if (p.zookWindow > 0) { killfeed.add(0, Feed("🔥 3D RENDEZOOK BY ${p.name}!", "#ffd166")); teams[p.team]!!.budget += 300; p.zookWindow = 0 }
                            return
                        } else if (j.passengerId == null) { j.passengerId = p.id; p.jetId = j.id; p.parachute = false; p.inWater = false; return }
                    }
                }
                val t = teams[p.team]!!
                if (t.launcherOp == null && hypot(p.x - t.launcherX, p.z - t.launcherZ) < 60.0) { t.launcherOp = p.id; p.operatingLauncher = true }
            }
            "buy_upgrade" -> {
                val t = teams[p.team]!!; val costs = mapOf("armor" to 300, "flak" to 400, "ciws" to 450, "repair" to 350)
                val cost = costs[up] ?: return; if (t.budget < cost) return
                when (up) {
                    "armor" -> if (t.armorLv < 3) { t.budget -= cost; t.armorLv++; t.hqMaxHp += 400; t.hqHp += 400 }
                    "flak" -> if (t.flakLv < 2) { t.budget -= cost; t.flakLv++ }
                    "ciws" -> if (t.ciwsLv < 2) { t.budget -= cost; t.ciwsLv++ }
                    "repair" -> if (t.repairLv < 2) { t.budget -= cost; t.repairLv++ }
                }
            }
        }
    }

    private fun handleLauncher(pid: String, mode: String, yaw: Double, pitch: Double) {
        val p = players[pid] ?: return; if (!p.alive || !p.operatingLauncher || winner != null) return
        val t = teams[p.team]!!; if (t.launcherCd > 0) return
        val lx = t.launcherX; val ly = FLOOR_HEIGHT + 16.0; val lz = t.launcherZ
        if (mode == "sam") {
            t.launcherCd = 90
            val dx = cos(yaw) * cos(pitch); val dy = sin(pitch); val dz = sin(yaw) * cos(pitch)
            projectiles.add(Proj("sam", p.team, p.id, lx, ly, lz, dx * 14, dy * 14, dz * 14, 95, 0, 190))
        } else {
            t.launcherCd = 220
            val ehq = teams[if (p.team == "red") "blue" else "red"]!!
            val dx = ehq.hqX - lx; val dz = ehq.hqZ - lz; val dist = max(1.0, hypot(dx, dz)); val spd = 12.5
            projectiles.add(Proj("cruise", p.team, p.id, lx, ly, lz, (dx/dist)*spd, 0.5 * 0.11 * (dist / spd), (dz/dist)*spd, 350, 350, 320))
        }
    }

    private fun readHttpLine(input: DataInputStream): String? {
        val sb = StringBuilder()
        while (true) { val b = input.read(); if (b == -1) return null; if (b == '\n'.code) break; if (b != '\r'.code) sb.append(b.toChar()) }
        return sb.toString()
    }
    private fun readWsFrame(input: DataInputStream): String? {
        val b1 = input.read(); if (b1 == -1) return null; val b2 = input.read(); if (b2 == -1) return null; if ((b1 and 0x0F) == 8) return null
        val masked = (b2 and 0x80) != 0; var len = (b2 and 0x7F).toLong()
        if (len == 126L) len = input.readUnsignedShort().toLong() else if (len == 127L) len = input.readLong()
        val mask = ByteArray(4); if (masked) input.readFully(mask)
        val payload = ByteArray(len.toInt()); input.readFully(payload)
        if (masked) for (i in payload.indices) payload[i] = (payload[i].toInt() xor mask[i % 4].toInt()).toByte()
        return String(payload, Charsets.UTF_8)
    }
    inner class ClientConn(private val sock: Socket, private val out: OutputStream) {
        @Synchronized fun sendText(text: String) {
            try {
                val b = text.toByteArray(Charsets.UTF_8); out.write(0x81)
                when { b.size <= 125 -> out.write(b.size); b.size <= 65535 -> { out.write(126); out.write((b.size shr 8) and 0xFF); out.write(b.size and 0xFF) }
                else -> { out.write(127); for (s in 56 downTo 0 step 8) out.write(((b.size.toLong() shr s) and 0xFF).toInt()) } }
                out.write(b); out.flush()
            } catch (_: Exception) { close() }
        }
        fun close() { try { sock.close() } catch (_: Exception) {} }
    }
}
