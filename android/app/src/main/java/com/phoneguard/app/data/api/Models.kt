package com.phoneguard.app.data.api

import kotlinx.serialization.Serializable

@Serializable
data class PairRequest(
    val code: String,
    val fcmToken: String? = null,
    val name: String = "OnePlus 10T",
    val model: String = "OnePlus 10T",
    val osVersion: String = "Android 14 (OxygenOS)"
)

@Serializable
data class PairResponse(
    val deviceId: String,
    val token: String,
    val e2eePublicKey: String,
    val config: DeviceConfigResponse? = null
)

@Serializable
data class DeviceConfigResponse(
    val intervals: IntervalsConfig? = null,
    val thresholds: ThresholdsConfig? = null,
    val configVersion: Int = 1
)

@Serializable
data class IntervalsConfig(
    val homeHeartbeatSec: Int = 1800,
    val outsideLocationSec: Int = 300,
    val outsideHeartbeatSec: Int = 300,
    val alarmLocationSec: Int = 15
)

@Serializable
data class ThresholdsConfig(
    val snatchPeakG: Double = 2.8,
    val snatchSustainedMps: Double = 2.0
)

@Serializable
data class ZoneDto(
    val id: String,
    val name: String,
    val kind: String = "home",
    val lat: Double,
    val lng: Double,
    val radiusM: Int = 100,
    val wifiBssids: List<String> = emptyList()
)

@Serializable
data class DeviceConfigBundleResponse(
    val config: DeviceConfigResponse? = null,
    val zones: List<ZoneDto> = emptyList()
)

@Serializable
data class LocationPointDto(
    val id: String,
    val ts: Long,
    val lat: Double,
    val lng: Double,
    val acc: Float? = null,
    val speed: Float? = null,
    val bearing: Float? = null,
    val provider: String = "fused",
    val mode: String = "OUTSIDE",
    val battery: Int
)

@Serializable
data class LocationBatchRequest(
    val points: List<LocationPointDto>
)

@Serializable
data class EventItemDto(
    val id: String,
    val type: String,
    val severity: String = "info",
    val ts: Long,
    val data: Map<String, String> = emptyMap()
)

@Serializable
data class EventsBatchRequest(
    val events: List<EventItemDto>
)

@Serializable
data class SelfCheckStatus(
    val bgLocation: Boolean = true,
    val batteryExempt: Boolean = true,
    val admin: Boolean = true,
    val camera: Boolean = true,
    val notif: Boolean = true
)

@Serializable
data class HeartbeatRequest(
    val ts: Long,
    val mode: String,
    val battery: Int,
    val charging: Boolean,
    val net: String,
    val carrier: String? = null,
    val simSlots: List<Boolean> = listOf(true, false),
    val selfCheck: SelfCheckStatus? = null,
    val queueDepth: Int = 0,
    val appVersion: String = "1.0.0",
    val fcmToken: String? = null,
    val lat: Double? = null,
    val lng: Double? = null,
    val acc: Float? = null
)

@Serializable
data class PendingCommandDto(
    val id: String,
    val type: String,
    val params: Map<String, String> = emptyMap()
)

@Serializable
data class HeartbeatResponse(
    val pendingCommands: List<PendingCommandDto> = emptyList(),
    val configVersion: Int = 1
)

@Serializable
data class PendingCommandsResponse(
    val commands: List<PendingCommandDto> = emptyList()
)

@Serializable
data class CommandResultRequest(
    val status: String, // "done" | "failed"
    val result: Map<String, String> = emptyMap()
)

@Serializable
data class QueuedMediaPayload(
    val id: String,
    val kind: String = "photo",
    val cam: String? = null,
    val eventId: String? = null,
    val ts: Long,
    val sha256: String,
    val path: String
)
