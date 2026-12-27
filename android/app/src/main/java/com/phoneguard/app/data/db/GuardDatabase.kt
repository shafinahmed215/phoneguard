package com.phoneguard.app.data.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(entities = [OutboxEntity::class, LocationCacheEntity::class], version = 1, exportSchema = false)
abstract class GuardDatabase : RoomDatabase() {
    abstract fun outboxDao(): OutboxDao

    companion object {
        @Volatile
        private var INSTANCE: GuardDatabase? = null

        fun getInstance(context: Context): GuardDatabase {
            return INSTANCE ?: synchronized(this) {
                // Device-protected storage context for Direct Boot (TRD 3.8)
                val deviceProtectedContext = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.N) {
                    context.createDeviceProtectedStorageContext()
                } else {
                    context
                }

                val instance = Room.databaseBuilder(
                    deviceProtectedContext,
                    GuardDatabase::class.java,
                    "phoneguard_outbox.db"
                ).fallbackToDestructiveMigration().build()
                INSTANCE = instance
                instance
            }
        }
    }
}
