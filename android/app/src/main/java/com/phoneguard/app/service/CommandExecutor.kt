package com.phoneguard.app.service

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.RingtoneManager
import android.os.Handler
import android.os.Looper
import com.phoneguard.app.data.api.ApiClient
import com.phoneguard.app.data.api.CommandResultRequest
import com.phoneguard.app.data.api.PendingCommandDto
import com.phoneguard.app.data.pref.PreferencesManager
import com.phoneguard.app.triggers.GuardAdminReceiver
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class CommandExecutor(
    private val context: Context,
    private val modeController: ModeController,
    private val onLocateNow: () -> Unit
) {
    private val prefs = PreferencesManager(context)
    private val scope = CoroutineScope(Dispatchers.IO)

    fun execute(command: PendingCommandDto) {
        val api = ApiClient.create(prefs.serverUrl)
        val token = "Bearer ${prefs.deviceToken}"

        scope.launch {
            // 1. Acknowledge command receipt
            try {
                api.ackCommand(token, command.id)
            } catch (_: Exception) {}

            var success = true
            val resultMap = mutableMapOf<String, String>()

            // 2. Execute command action
            try {
                when (command.type) {
                    "LOCATE_NOW" -> {
                        onLocateNow()
                        resultMap["action"] = "triggered_gps_fix"
                    }
                    "SET_LOST" -> {
                        modeController.transitionTo(GuardMode.LOST, force = true)
                        resultMap["mode"] = "LOST"
                    }
                    "CLEAR_LOST", "STAND_DOWN" -> {
                        modeController.transitionTo(GuardMode.OUTSIDE, force = true)
                        resultMap["mode"] = "OUTSIDE"
                    }
                    "PHOTO" -> {
                        val cam = command.params["cam"] ?: "both"
                        CaptureService.startCapture(context, cam, "COMMAND_PHOTO")
                        resultMap["cam"] = cam
                    }
                    "RING" -> {
                        val seconds = command.params["seconds"]?.toIntOrNull() ?: 30
                        playAlarmSiren(seconds)
                        resultMap["duration"] = "${seconds}s"
                    }
                    "LOCK" -> {
                        GuardAdminReceiver.lockNow(context)
                        resultMap["action"] = "locked_now"
                    }
                    "LIVE_START" -> {
                        modeController.transitionTo(GuardMode.ALARM, force = true)
                        resultMap["rate"] = "high_accuracy_live"
                    }
                    "LIVE_STOP" -> {
                        modeController.transitionTo(GuardMode.OUTSIDE, force = true)
                        resultMap["rate"] = "standard_outside"
                    }
                    else -> {
                        resultMap["info"] = "unknown_command_type"
                    }
                }
            } catch (e: Exception) {
                success = false
                resultMap["error"] = e.message ?: "execution_exception"
            }

            // 3. Report command result back to server
            try {
                api.reportCommandResult(
                    token = token,
                    commandId = command.id,
                    request = CommandResultRequest(
                        status = if (success) "done" else "failed",
                        result = resultMap
                    )
                )
            } catch (_: Exception) {}
        }
    }

    private fun playAlarmSiren(durationSeconds: Int) {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        val maxVolume = audioManager.getStreamMaxVolume(AudioManager.STREAM_ALARM)
        audioManager.setStreamVolume(AudioManager.STREAM_ALARM, maxVolume, 0)

        val alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)

        val ringtone = RingtoneManager.getRingtone(context, alarmUri)
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP) {
            ringtone.audioAttributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
        }

        ringtone.play()

        Handler(Looper.getMainLooper()).postDelayed({
            if (ringtone.isPlaying) {
                ringtone.stop()
            }
        }, durationSeconds * 1000L)
    }
}
