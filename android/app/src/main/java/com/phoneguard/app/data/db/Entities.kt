package com.phoneguard.app.data.db

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "outbox")
data class OutboxEntity(
    @PrimaryKey val id: String,
    val kind: String, // "location", "event", "heartbeat", "media"
    val payload: String, // Serialized JSON payload
    val createdAt: Long = System.currentTimeMillis(),
    val attempts: Int = 0,
    val nextTryAt: Long = System.currentTimeMillis(),
    val priority: Int = 0, // 0: normal, 10: high, 100: critical alarm
    val status: String = "queued" // "queued", "sending", "done", "dead"
)

@Entity(tableName = "locations_cache")
data class LocationCacheEntity(
    @PrimaryKey val id: String,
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
