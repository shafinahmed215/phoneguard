package com.phoneguard.app.data.db

import androidx.room.*

@Dao
interface OutboxDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(item: OutboxEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(items: List<OutboxEntity>)

    @Update
    suspend fun update(item: OutboxEntity)

    @Delete
    suspend fun delete(item: OutboxEntity)

    @Query("DELETE FROM outbox WHERE id = :id")
    suspend fun deleteById(id: String)

    @Query("DELETE FROM outbox WHERE id IN (:ids)")
    suspend fun deleteByIds(ids: List<String>)

    // Regular ordering: high priority first, then oldest first
    @Query("SELECT * FROM outbox WHERE status = 'queued' AND nextTryAt <= :now ORDER BY priority DESC, createdAt ASC LIMIT :limit")
    suspend fun getPendingOldestFirst(now: Long, limit: Int = 100): List<OutboxEntity>

    // Alarm ordering (TRD 3.6): newest first because the latest position matters most
    @Query("SELECT * FROM outbox WHERE status = 'queued' AND nextTryAt <= :now ORDER BY priority DESC, createdAt DESC LIMIT :limit")
    suspend fun getPendingNewestFirst(now: Long, limit: Int = 100): List<OutboxEntity>

    @Query("SELECT COUNT(*) FROM outbox WHERE status = 'queued'")
    suspend fun getPendingCount(): Int

    // Clean up if table exceeds 50,000 entries (drop oldest non-event items first)
    @Query("DELETE FROM outbox WHERE id IN (SELECT id FROM outbox WHERE kind != 'event' ORDER BY createdAt ASC LIMIT 500)")
    suspend fun pruneOldestNonEvents()

    // Location cache
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertLocation(loc: LocationCacheEntity)

    @Query("SELECT * FROM locations_cache ORDER BY ts DESC LIMIT 1")
    suspend fun getLastKnownLocation(): LocationCacheEntity?
}
