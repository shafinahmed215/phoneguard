package com.phoneguard.app.triggers

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.phoneguard.app.data.pref.PreferencesManager
import com.phoneguard.app.service.GuardService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Geofence Transition Receiver
 * 
 * Handles geofence enter/exit events from the Google Play Services geofencing API.
 * This receiver is responsible for:
 * 1. Detecting when device enters/exits safe zones (home, work, campus)
 * 2. Triggering mode transitions in GuardService
 * 3. Managing trusted Wi-Fi detection for mode decisions
 */
class GeofenceReceiver : BroadcastReceiver() {
    
    companion object {
        private const val TAG = "GeofenceReceiver"
    }
    
    private val serviceScope = CoroutineScope(Dispatchers.IO)
    
    override fun onReceive(context: Context, intent: Intent) {
        Log.d(TAG, "Geofence event received: ${intent.action}")
        
        val geofencingEvent = GeofencingEvent.fromIntent(intent)
        if (geofencingEvent?.hasError() == true) {
            Log.w(TAG, "Geofence event error: ${geofencingEvent.errorCode}")
            return
        }
        
        if (geofencingEvent == null) {
            Log.w(TAG, "GeofencingEvent is null")
            return
        }
        
        val geofenceTransition = geofencingEvent.geofenceTransition
        val triggeringGeofences = geofencingEvent.triggeringGeofences
        
        Log.d(TAG, "Geofence transition type: $geofenceTransition")
        Log.d(TAG, "Triggering geofences: ${triggeringGeofences?.size ?: 0}")
        
        when (geofenceTransition) {
            Geofence.GEOFENCE_TRANSITION_ENTER -> {
                handleGeofenceEnter(context, triggeringGeofences)
            }
            Geofence.GEOFENCE_TRANSITION_EXIT -> {
                handleGeofenceExit(context, triggeringGeofences)
            }
            Geofence.GEOFENCE_TRANSITION_DWELL -> {
                handleGeofenceDwell(context, triggeringGeofences)
            }
            else -> {
                Log.w(TAG, "Unknown geofence transition: $geofenceTransition")
            }
        }
    }
    
    /**
     * Handle device entering a geofence (safe zone)
     * This should trigger transition to HOME mode if in a trusted zone
     */
    private fun handleGeofenceEnter(context: Context, geofences: List<com.google.android.gms.location.Geofence>?) {
        Log.d(TAG, "Device entered geofence: ${geofences?.size ?: 0} zones")
        
        serviceScope.launch {
            try {
                // Notify GuardService about zone entry
                val intent = Intent(context, GuardService::class.java).apply {
                    action = GuardService.ACTION_GEOFENCE_ENTER
                    putExtra(GuardService.EXTRA_GEOFENCE_COUNT, geofences?.size ?: 0)
                    
                    // Add geofence details if available
                    geofences?.forEachIndexed { index, geofence ->
                        putExtra("${GuardService.EXTRA_GEOFENCE_ID}_$index", geofence.requestId)
                        putExtra("${GuardService.EXTRA_GEOFENCE_LAT}_$index", geofence.latitude())
                        putExtra("${GuardService.EXTRA_GEOFENCE_LNG}_$index", geofence.longitude())
                    }
                }
                
                context.startService(intent)
                Log.d(TAG, "Notified GuardService about geofence entry")
                
            } catch (e: Exception) {
                Log.e(TAG, "Failed to handle geofence enter", e)
            }
        }
    }
    
    /**
     * Handle device exiting a geofence (leaving safe zone)
     * This should trigger transition to OUTSIDE mode if not in trusted Wi-Fi
     */
    private fun handleGeofenceExit(context: Context, geofences: List<com.google.android.gms.location.Geofence>?) {
        Log.d(TAG, "Device exited geofence: ${geofences?.size ?: 0} zones")
        
        serviceScope.launch {
            try {
                // Check if we're in trusted Wi-Fi before transitioning
                val prefs = PreferencesManager.getInstance(context)
                val trustedWifiSsids = prefs.trustedWifiSsids ?: emptySet()
                
                // This would typically check current Wi-Fi network
                // For now, we'll notify GuardService and let it decide based on current state
                
                val intent = Intent(context, GuardService::class.java).apply {
                    action = GuardService.ACTION_GEOFENCE_EXIT
                    putExtra(GuardService.EXTRA_GEOFENCE_COUNT, geofences?.size ?: 0)
                    
                    // Add geofence details if available
                    geofences?.forEachIndexed { index, geofence ->
                        putExtra("${GuardService.EXTRA_GEOFENCE_ID}_$index", geofence.requestId)
                        putExtra("${GuardService.EXTRA_GEOFENCE_LAT}_$index", geofence.latitude())
                        putExtra("${GuardService.EXTRA_GEOFENCE_LNG}_$index", geofence.longitude())
                    }
                }
                
                context.startService(intent)
                Log.d(TAG, "Notified GuardService about geofence exit")
                
            } catch (e: Exception) {
                Log.e(TAG, "Failed to handle geofence exit", e)
            }
        }
    }
    
    /**
     * Handle device dwelling in a geofence (staying in zone for extended period)
     * This could be used for fine-tuning mode decisions
     */
    private fun handleGeofenceDwell(context: Context, geofences: List<com.google.android.gms.location.Geofence>?) {
        Log.d(TAG, "Device dwelling in geofence: ${geofences?.size ?: 0} zones")
        
        // Dwelling events are less critical - could be used for:
        // - Confirming stable location in safe zone
        // - Triggering additional checks
        // - Adjusting tracking intervals
        
        serviceScope.launch {
            try {
                val intent = Intent(context, GuardService::class.java).apply {
                    action = GuardService.ACTION_GEOFENCE_DWELL
                    putExtra(GuardService.EXTRA_GEOFENCE_COUNT, geofences?.size ?: 0)
                }
                
                context.startService(intent)
                
            } catch (e: Exception) {
                Log.e(TAG, "Failed to handle geofence dwell", e)
            }
        }
    }
}