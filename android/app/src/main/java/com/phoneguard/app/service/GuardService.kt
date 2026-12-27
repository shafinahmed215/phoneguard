package com.phoneguard.app.service

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.location.Location
import android.net.ConnectivityManager
import android.net.Network
import android.os.BatteryManager
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.lifecycleScope
import com.google.android.gms.location.*
import com.phoneguard.app.data.api.*
import com.phoneguard.app.data.db.GuardDatabase
import com.phoneguard.app.data.db.LocationCacheEntity
import com.phoneguard.app.data.db.OutboxEntity
import com.phoneguard.app.data.pref.PreferencesManager
import com.phoneguard.app.triggers.ShutdownWatcher
import com.phoneguard.app.triggers.SimWatcher
import com.phoneguard.app.triggers.SnatchDetector
import kotlinx.coroutines.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.util.UUID

class GuardService : LifecycleService() {

    companion object {
        const val ACTION_START_TRACKING = "com.phoneguard.START_TRACKING"
        const val ACTION_TRIGGER_ALARM = "com.phoneguard.TRIGGER_ALARM"
        const val ACTION_SECURITY_EVENT = "com.phoneguard.SECURITY_EVENT"
        private const val NOTIFICATION_ID = 1001
        private const val CHANNEL_ID = "channel_sync_service"
    }

    private lateinit var prefs: PreferencesManager
    private lateinit var db: GuardDatabase
    private lateinit var fusedLocationClient: FusedLocationProviderClient
    private lateinit var modeController: ModeController
    private lateinit var commandExecutor: CommandExecutor

    private var snatchDetector: SnatchDetector? = null
    private var simWatcher: SimWatcher? = null
    private var shutdownWatcher: ShutdownWatcher? = null

    private var locationCallback: LocationCallback? = null
    private var heartbeatJob: Job? = null
    private var outboxSyncJob: Job? = null

    override fun onCreate() {
        super.onCreate()
        prefs = PreferencesManager(this)
        db = GuardDatabase.getInstance(this)
        fusedLocationClient = LocationServices.getFusedLocationProviderClient(this)

        modeController = ModeController(this) { _, newMode ->
            handleModeTransition(newMode)
        }

        commandExecutor = CommandExecutor(this, modeController) {
            requestSingleHighAccuracyFix()
        }

        createNotificationChannel()
        startForeground(NOTIFICATION_ID, buildSyncNotification())

        initializeTriggers()
        startHeartbeatLoop()
        startOutboxSyncLoop()
        listenNetworkChanges()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)

        when (intent?.action) {
            ACTION_TRIGGER_ALARM -> {
                val reason = intent.getStringExtra("reason") ?: "TRIGGER"
                modeController.transitionTo(GuardMode.ALARM)
                queueEvent("ALARM_TRIGGERED", "critical", mapOf("reason" to reason))
                CaptureService.startCapture(this, "both", reason)
            }
            ACTION_SECURITY_EVENT -> {
                val type = intent.getStringExtra("type") ?: "SECURITY_ALERT"
                val severity = intent.getStringExtra("severity") ?: "high"
                queueEvent(type, severity, emptyMap())
            }
        }

        // Apply tracking loop for current mode
        updateLocationRequests()

        return START_STICKY
    }

    override fun onBind(intent: Intent): IBinder? {
        super.onBind(intent)
        return null
    }

    private fun handleModeTransition(newMode: GuardMode) {
        updateLocationRequests()

        if (newMode == GuardMode.OUTSIDE) {
            snatchDetector?.start()
        } else if (newMode == GuardMode.HOME) {
            snatchDetector?.stop()
        }

        queueEvent(
            "MODE_CHANGED",
            if (newMode == GuardMode.ALARM || newMode == GuardMode.LOST) "critical" else "info",
            mapOf("newMode" to newMode.name)
        )
    }

    private fun initializeTriggers() {
        // 1. Snatch Detector
        snatchDetector = SnatchDetector(this) { peakG ->
            if (modeController.currentMode == GuardMode.OUTSIDE) {
                modeController.transitionTo(GuardMode.ALARM)
                queueEvent(
                    "SNATCH_DETECTED",
                    "critical",
                    mapOf("peakG" to peakG.toString(), "autoLocked" to "true")
                )
                CaptureService.startCapture(this, "both", "SNATCH_DETECTED")
            }
        }
        if (modeController.currentMode == GuardMode.OUTSIDE) {
            snatchDetector?.start()
        }

        // 2. SIM Watcher
        simWatcher = SimWatcher(this) { details ->
            modeController.transitionTo(GuardMode.ALARM)
            queueEvent("SIM_CHANGED", "critical", mapOf("details" to details))
            CaptureService.startCapture(this, "both", "SIM_CHANGED")
        }
        simWatcher?.start()

        // 3. Shutdown Watcher
        shutdownWatcher = ShutdownWatcher(
            context = this,
            onShutdown = {
                // Last-gasp event execution (TRD 3.4 & S3)
                lifecycleScope.launch(Dispatchers.IO) {
                    val lastFix = db.outboxDao().getLastKnownLocation()
                    val data = mutableMapOf<String, String>()
                    if (lastFix != null) {
                        data["lat"] = lastFix.lat.toString()
                        data["lng"] = lastFix.lng.toString()
                    }
                    queueEvent("SHUTDOWN", "critical", data)
                    flushOutboxImmediately()
                }
            },
            onBatteryCheckpoint = { level ->
                queueEvent("BATTERY_CHECKPOINT", "high", mapOf("battery" to "$level%"))
            }
        )
        shutdownWatcher?.start()
    }

    @SuppressLint("MissingPermission")
    private fun updateLocationRequests() {
        locationCallback?.let { fusedLocationClient.removeLocationUpdates(it) }

        if (modeController.currentMode == GuardMode.HOME) {
            // In Home mode, no continuous location updates are requested to save battery (PRD section 6)
            return
        }

        val battery = getBatteryPercent()
        val intervalSec = modeController.getAdaptiveLocationIntervalSec(battery)

        val priority = if (modeController.currentMode == GuardMode.ALARM || modeController.currentMode == GuardMode.LOST) {
            Priority.PRIORITY_HIGH_ACCURACY
        } else {
            Priority.PRIORITY_BALANCED_POWER_ACCURACY
        }

        val request = LocationRequest.Builder(priority, intervalSec * 1000L)
            .setMinUpdateIntervalMillis(Math.max(5000L, (intervalSec * 1000L) / 2))
            .setMinUpdateDistanceMeters(if (modeController.currentMode == GuardMode.OUTSIDE) 50f else 0f)
            .build()

        locationCallback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                result.lastLocation?.let { handleNewLocation(it) }
            }
        }

        try {
            fusedLocationClient.requestLocationUpdates(request, locationCallback!!, Looper.getMainLooper())
        } catch (_: SecurityException) {}
    }

    @SuppressLint("MissingPermission")
    private fun requestSingleHighAccuracyFix() {
        val singleRequest = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000L)
            .setMaxUpdates(1)
            .build()

        try {
            fusedLocationClient.requestLocationUpdates(
                singleRequest,
                object : LocationCallback() {
                    override fun onLocationResult(result: LocationResult) {
                        result.lastLocation?.let { handleNewLocation(it) }
                    }
                },
                Looper.getMainLooper()
            )
        } catch (_: SecurityException) {}
    }

    private fun handleNewLocation(loc: Location) {
        val battery = getBatteryPercent()
        val ptDto = LocationPointDto(
            id = UUID.randomUUID().toString(),
            ts = loc.time,
            lat = loc.latitude,
            lng = loc.longitude,
            acc = if (loc.hasAccuracy()) loc.accuracy else null,
            speed = if (loc.hasSpeed()) loc.speed else null,
            bearing = if (loc.hasBearing()) loc.bearing else null,
            provider = loc.provider ?: "fused",
            mode = modeController.currentMode.name,
            battery = battery
        )

        lifecycleScope.launch(Dispatchers.IO) {
            // 1. Cache to disk for last-gasp recovery
            db.outboxDao().insertLocation(
                LocationCacheEntity(
                    id = ptDto.id,
                    ts = ptDto.ts,
                    lat = ptDto.lat,
                    lng = ptDto.lng,
                    acc = ptDto.acc,
                    speed = ptDto.speed,
                    bearing = ptDto.bearing,
                    provider = ptDto.provider,
                    mode = ptDto.mode,
                    battery = ptDto.battery
                )
            )

            // 2. Queue into Outbox
            val jsonPayload = Json.encodeToString(ptDto)
            val priority = if (modeController.currentMode == GuardMode.ALARM || modeController.currentMode == GuardMode.LOST) 100 else 10
            db.outboxDao().insert(
                OutboxEntity(
                    id = ptDto.id,
                    kind = "location",
                    payload = jsonPayload,
                    priority = priority
                )
            )

            // 3. In Alarm or Lost mode, flush immediately
            if (modeController.currentMode == GuardMode.ALARM || modeController.currentMode == GuardMode.LOST) {
                flushOutboxImmediately()
            }
        }
    }

    private fun queueEvent(type: String, severity: String, data: Map<String, String>) {
        val evt = EventItemDto(
            id = UUID.randomUUID().toString(),
            type = type,
            severity = severity,
            ts = System.currentTimeMillis(),
            data = data
        )

        lifecycleScope.launch(Dispatchers.IO) {
            val jsonPayload = Json.encodeToString(evt)
            db.outboxDao().insert(
                OutboxEntity(
                    id = evt.id,
                    kind = "event",
                    payload = jsonPayload,
                    priority = if (severity == "critical") 100 else 50
                )
            )
            flushOutboxImmediately()
        }
    }

    private fun startHeartbeatLoop() {
        heartbeatJob = lifecycleScope.launch(Dispatchers.IO) {
            while (isActive) {
                val delaySec = if (modeController.currentMode == GuardMode.HOME) 1800L else 300L
                delay(delaySec * 1000L)
                sendHeartbeat()
            }
        }
    }

    private suspend fun sendHeartbeat() {
        if (!prefs.isPaired) return
        val api = ApiClient.create(prefs.serverUrl)
        val token = "Bearer ${prefs.deviceToken}"

        val lastLoc = db.outboxDao().getLastKnownLocation()
        val queueDepth = db.outboxDao().getPendingCount()

        val req = HeartbeatRequest(
            ts = System.currentTimeMillis(),
            mode = modeController.currentMode.name,
            battery = getBatteryPercent(),
            charging = isCharging(),
            net = "cell",
            simSlots = listOf(true, false),
            queueDepth = queueDepth,
            lat = lastLoc?.lat,
            lng = lastLoc?.lng,
            acc = lastLoc?.acc
        )

        try {
            val res = api.sendHeartbeat(token, req)
            if (res.isSuccessful) {
                val body = res.body()
                body?.pendingCommands?.forEach { cmd ->
                    commandExecutor.execute(cmd)
                }
            }
        } catch (_: Exception) {}
    }

    private fun startOutboxSyncLoop() {
        outboxSyncJob = lifecycleScope.launch(Dispatchers.IO) {
            while (isActive) {
                flushOutboxImmediately()
                delay(15000L) // Scan every 15s
            }
        }
    }

    private suspend fun flushOutboxImmediately() {
        if (!prefs.isPaired) return
        val now = System.currentTimeMillis()

        // Ordering per TRD 3.6: newest-first in Alarm mode, oldest-first otherwise
        val pending = if (modeController.currentMode == GuardMode.ALARM || modeController.currentMode == GuardMode.LOST) {
            db.outboxDao().getPendingNewestFirst(now, limit = 100)
        } else {
            db.outboxDao().getPendingOldestFirst(now, limit = 100)
        }

        if (pending.isEmpty()) return

        val api = ApiClient.create(prefs.serverUrl)
        val token = "Bearer ${prefs.deviceToken}"

        // Group by kind
        val locationEntities = pending.filter { it.kind == "location" }
        val eventEntities = pending.filter { it.kind == "event" }

        // 1. Upload locations batch
        if (locationEntities.isNotEmpty()) {
            val points = locationEntities.mapNotNull {
                try {
                    Json.decodeFromString<LocationPointDto>(it.payload)
                } catch (_: Exception) {
                    null
                }
            }

            try {
                val res = api.uploadLocations(token, LocationBatchRequest(points))
                if (res.isSuccessful) {
                    db.outboxDao().deleteByIds(locationEntities.map { it.id })
                }
            } catch (_: Exception) {}
        }

        // 2. Upload events batch
        if (eventEntities.isNotEmpty()) {
            val events = eventEntities.mapNotNull {
                try {
                    Json.decodeFromString<EventItemDto>(it.payload)
                } catch (_: Exception) {
                    null
                }
            }

            try {
                val res = api.uploadEvents(token, EventsBatchRequest(events))
                if (res.isSuccessful) {
                    db.outboxDao().deleteByIds(eventEntities.map { it.id })
                }
            } catch (_: Exception) {}
        }
    }

    private fun listenNetworkChanges() {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                // TRD 3.6: On network regain, flush immediately
                lifecycleScope.launch(Dispatchers.IO) {
                    flushOutboxImmediately()
                }
            }
        })
    }

    private fun getBatteryPercent(): Int {
        val bm = getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
        return bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: 100
    }

    private fun isCharging(): Boolean {
        val bm = getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
        val status = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_STATUS)
        return status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Sync Service",
                NotificationManager.IMPORTANCE_MIN
            ).apply {
                description = "Keeps device telemetry synchronized"
                lockscreenVisibility = Notification.VISIBILITY_SECRET
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun buildSyncNotification(): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Sync active")
            .setContentText("Telemetry synchronization running")
            .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setVisibility(NotificationCompat.VISIBILITY_SECRET)
            .setOngoing(true)
            .build()
    }

    override fun onDestroy() {
        super.onDestroy()
        snatchDetector?.stop()
        simWatcher?.stop()
        shutdownWatcher?.stop()
        locationCallback?.let { fusedLocationClient.removeLocationUpdates(it) }
        heartbeatJob?.cancel()
        outboxSyncJob?.cancel()
    }
}
