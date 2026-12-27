package com.phoneguard.app.data.pref

import android.content.Context
import android.content.SharedPreferences

class PreferencesManager(context: Context) {
    private val prefs: SharedPreferences

    init {
        val dpContext = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.N) {
            context.createDeviceProtectedStorageContext()
        } else {
            context
        }
        prefs = dpContext.getSharedPreferences("phoneguard_prefs", Context.MODE_PRIVATE)
    }

    var serverUrl: String
        get() = prefs.getString("server_url", "http://10.0.2.2:4000") ?: "http://10.0.2.2:4000"
        set(value) = prefs.edit().putString("server_url", value.trimEnd('/')).apply()

    var deviceId: String?
        get() = prefs.getString("device_id", null)
        set(value) = prefs.edit().putString("device_id", value).apply()

    var deviceToken: String?
        get() = prefs.getString("device_token", null)
        set(value) = prefs.edit().putString("device_token", value).apply()

    var laptopPublicKey: String?
        get() = prefs.getString("laptop_public_key", null)
        set(value) = prefs.edit().putString("laptop_public_key", value).apply()

    var currentMode: String
        get() = prefs.getString("current_mode", "OUTSIDE") ?: "OUTSIDE"
        set(value) = prefs.edit().putString("current_mode", value).apply()

    var fcmToken: String?
        get() = prefs.getString("fcm_token", null)
        set(value) = prefs.edit().putString("fcm_token", value).apply()

    var failedUnlockAttempts: Int
        get() = prefs.getInt("failed_unlock_attempts", 0)
        set(value) = prefs.edit().putInt("failed_unlock_attempts", value).apply()

    var configVersion: Int
        get() = prefs.getInt("config_version", 0)
        set(value) = prefs.edit().putInt("config_version", value).apply()

    var zonesJson: String
        get() = prefs.getString("zones_json", "[]") ?: "[]"
        set(value) = prefs.edit().putString("zones_json", value).apply()

    var intervalsJson: String
        get() = prefs.getString("intervals_json", "") ?: ""
        set(value) = prefs.edit().putString("intervals_json", value).apply()

    var thresholdsJson: String
        get() = prefs.getString("thresholds_json", "") ?: ""
        set(value) = prefs.edit().putString("thresholds_json", value).apply()

    var lastBatteryCheckpoint: Int
        get() = prefs.getInt("last_battery_checkpoint", 100)
        set(value) = prefs.edit().putInt("last_battery_checkpoint", value).apply()

    var recentPhotoTimestamps: String
        get() = prefs.getString("recent_photo_timestamps", "") ?: ""
        set(value) = prefs.edit().putString("recent_photo_timestamps", value).apply()

    var liveModeUntilMs: Long
        get() = prefs.getLong("live_mode_until_ms", 0L)
        set(value) = prefs.edit().putLong("live_mode_until_ms", value).apply()

    var lastSelfCheckMask: Int
        get() = prefs.getInt("last_self_check_mask", -1)
        set(value) = prefs.edit().putInt("last_self_check_mask", value).apply()

    val isPaired: Boolean
        get() = !deviceId.isNullOrEmpty() && !deviceToken.isNullOrEmpty()

    fun clear() {
        prefs.edit().clear().apply()
    }
}
