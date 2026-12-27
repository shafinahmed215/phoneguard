package com.phoneguard.app.triggers

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager

class ShutdownWatcher(
    private val context: Context,
    private val onShutdown: () -> Unit,
    private val onBatteryCheckpoint: (batteryLevel: Int) -> Unit
) {
    private var isRegistered = false
    private var lastReportedCheckpoint = 100

    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_SHUTDOWN, "android.intent.action.QUICKBOOT_POWEROFF" -> {
                    onShutdown()
                }
                Intent.ACTION_BATTERY_CHANGED -> {
                    val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
                    val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
                    if (level != -1 && scale != -1) {
                        val batteryPercent = (level * 100 / scale.toFloat()).toInt()

                        // Checkpoint triggers at 15% and 5% (TRD 3.4)
                        if (batteryPercent <= 5 && lastReportedCheckpoint > 5) {
                            lastReportedCheckpoint = 5
                            onBatteryCheckpoint(batteryPercent)
                        } else if (batteryPercent <= 15 && lastReportedCheckpoint > 15) {
                            lastReportedCheckpoint = 15
                            onBatteryCheckpoint(batteryPercent)
                        }
                    }
                }
            }
        }
    }

    fun start() {
        if (!isRegistered) {
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_SHUTDOWN)
                addAction("android.intent.action.QUICKBOOT_POWEROFF")
                addAction(Intent.ACTION_BATTERY_CHANGED)
            }
            context.registerReceiver(receiver, filter)
            isRegistered = true
        }
    }

    fun stop() {
        if (isRegistered) {
            try {
                context.unregisterReceiver(receiver)
            } catch (_: Exception) {}
            isRegistered = false
        }
    }
}
