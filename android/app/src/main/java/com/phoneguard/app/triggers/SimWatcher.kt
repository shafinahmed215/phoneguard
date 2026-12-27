package com.phoneguard.app.triggers

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager

class SimWatcher(
    private val context: Context,
    private val onSimChanged: (details: String) -> Unit
) {
    private var lastSimCount: Int = -1
    private var isRegistered = false

    private val simReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            if (intent?.action == "android.intent.action.SIM_STATE_CHANGED") {
                checkSimStatus()
            }
        }
    }

    fun start() {
        if (!isRegistered) {
            val filter = IntentFilter("android.intent.action.SIM_STATE_CHANGED")
            context.registerReceiver(simReceiver, filter)
            isRegistered = true
            // Record initial baseline
            checkSimStatus(initial = true)
        }
    }

    fun stop() {
        if (isRegistered) {
            try {
                context.unregisterReceiver(simReceiver)
            } catch (_: Exception) {}
            isRegistered = false
        }
    }

    private fun checkSimStatus(initial: Boolean = false) {
        val telephonyManager = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
        val simState = telephonyManager?.simState ?: TelephonyManager.SIM_STATE_UNKNOWN

        // Dual SIM slot subscription check
        val subscriptionManager = context.getSystemService(Context.TELEPHONY_SERVICE) as? SubscriptionManager
        var activeSubCount = 0
        try {
            activeSubCount = subscriptionManager?.activeSubscriptionInfoCount ?: 0
        } catch (_: SecurityException) {}

        if (initial) {
            lastSimCount = activeSubCount
            return
        }

        // Detect removal or carrier change
        if (lastSimCount != -1 && activeSubCount < lastSimCount) {
            lastSimCount = activeSubCount
            onSimChanged("SIM pulled or slot state changed (Active SIMs: $activeSubCount, state: $simState)")
        } else if (simState == TelephonyManager.SIM_STATE_ABSENT) {
            onSimChanged("SIM state is ABSENT")
        }
    }
}
