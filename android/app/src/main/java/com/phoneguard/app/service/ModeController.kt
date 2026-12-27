package com.phoneguard.app.service

import android.content.Context
import com.phoneguard.app.data.pref.PreferencesManager

enum class GuardMode {
    HOME,
    OUTSIDE,
    ALARM,
    LOST
}

class ModeController(
    private val context: Context,
    private val onModeChanged: (oldMode: GuardMode, newMode: GuardMode) -> Unit
) {
    private val prefs = PreferencesManager(context)

    var currentMode: GuardMode = try {
        GuardMode.valueOf(prefs.currentMode)
    } catch (_: Exception) {
        GuardMode.OUTSIDE
    }
        private set

    /**
     * Attempts to transition to a new operating mode.
     */
    fun transitionTo(newMode: GuardMode, force: Boolean = false): Boolean {
        if (currentMode == newMode) return false

        // Alarm and Lost modes cannot be demoted automatically without explicit biometric or server command
        if (!force && (currentMode == GuardMode.ALARM || currentMode == GuardMode.LOST)) {
            if (newMode == GuardMode.HOME || newMode == GuardMode.OUTSIDE) {
                return false
            }
        }

        val old = currentMode
        currentMode = newMode
        prefs.currentMode = newMode.name
        onModeChanged(old, newMode)
        return true
    }

    /**
     * Calculates the battery-adaptive interval in seconds for location tracking (TRD 3.3 & PRD 6).
     */
    fun getAdaptiveLocationIntervalSec(batteryPercent: Int): Long {
        return when (currentMode) {
            GuardMode.HOME -> 1800L // 30 minutes
            GuardMode.OUTSIDE -> 300L // 5 minutes
            GuardMode.ALARM, GuardMode.LOST -> {
                // Adaptive intervals as battery depletes (TRD section 6 & 8)
                when {
                    batteryPercent >= 50 -> 15L // 15 s above 50%
                    batteryPercent in 20..49 -> 30L // 30 s at 20-50%
                    batteryPercent in 8..19 -> 60L // 60 s below 20%
                    else -> 300L // 5 min below 8%
                }
            }
        }
    }
}
