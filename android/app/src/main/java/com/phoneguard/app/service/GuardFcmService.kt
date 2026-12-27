package com.phoneguard.app.service

import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.phoneguard.app.data.api.GuardApiService
import com.phoneguard.app.data.pref.PreferencesManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Firebase Cloud Messaging Service for handling high-priority wake-ups and commands
 * 
 * This service receives FCM messages from the backend server and:
 * 1. Wakes up the GuardService when commands are queued
 * 2. Triggers immediate command fetching from the server
 * 3. Handles device token refresh
 */
class GuardFcmService : FirebaseMessagingService() {
    
    companion object {
        private const val TAG = "GuardFcmService"
        private const val CHANNEL_ID = "phoneguard_fcm"
    }
    
    private val serviceScope = CoroutineScope(Dispatchers.IO)
    
    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Log.d(TAG, "FCM token refreshed: ${token.take(20)}...")
        
        // Store the new token and notify server on next heartbeat
        serviceScope.launch {
            try {
                PreferencesManager.getInstance(applicationContext).fcmToken = token
                Log.d(TAG, "FCM token stored locally")
            } catch (e: Exception) {
                Log.e(TAG, "Failed to store FCM token", e)
            }
        }
    }
    
    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        
        Log.d(TAG, "FCM message received: ${message.messageId}")
        
        // Handle data payload messages
        message.data.let { data ->
            when (data["type"]) {
                "cmd" -> {
                    val commandId = data["id"]
                    Log.d(TAG, "Command wake-up received: $commandId")
                    
                    // Trigger immediate command fetch from server
                    serviceScope.launch {
                        try {
                            fetchPendingCommands()
                        } catch (e: Exception) {
                            Log.e(TAG, "Failed to fetch pending commands", e)
                        }
                    }
                }
                "heartbeat" -> {
                    Log.d(TAG, "Heartbeat trigger received")
                    // Could trigger immediate heartbeat if needed
                }
                else -> {
                    Log.d(TAG, "Unknown message type: ${data["type"]}")
                }
            }
        }
        
        // Handle notification payload (fallback)
        message.notification?.let { notification ->
            Log.d(TAG, "Notification received: ${notification.title}")
            // For high-priority alerts, could show notification here
            // But main app should use foreground service notifications instead
        }
    }
    
    override fun onDeletedMessages() {
        super.onDeletedMessages()
        Log.w(TAG, "FCM messages deleted - device may have been offline for extended period")
        // Could trigger immediate sync here
    }
    
    /**
     * Fetch pending commands from the server and execute them
     */
    private suspend fun fetchPendingCommands() {
        try {
            val prefs = PreferencesManager.getInstance(applicationContext)
            val deviceToken = prefs.deviceToken ?: return
            val baseUrl = prefs.serverUrl ?: return
            
            // Create API service instance
            val apiService = GuardApiService.create(baseUrl, deviceToken)
            
            // Fetch pending commands
            val response = apiService.getPendingCommands()
            
            if (response.isSuccessful) {
                val commands = response.body()?.commands ?: emptyList()
                Log.d(TAG, "Fetched ${commands.size} pending commands")
                
                // Forward commands to GuardService for execution
                commands.forEach { command ->
                    Log.d(TAG, "Executing command: ${command.type}")
                    
                    // Create intent to start GuardService with command
                    val intent = android.content.Intent(applicationContext, GuardService::class.java).apply {
                        action = GuardService.ACTION_EXECUTE_COMMAND
                        putExtra(GuardService.EXTRA_COMMAND_ID, command.id)
                        putExtra(GuardService.EXTRA_COMMAND_TYPE, command.type)
                        putExtra(GuardService.EXTRA_COMMAND_PARAMS, command.params)
                    }
                    
                    applicationContext.startForegroundService(intent)
                }
                
            } else {
                Log.w(TAG, "Failed to fetch commands: ${response.code()}")
            }
            
        } catch (e: Exception) {
            Log.e(TAG, "Error fetching pending commands", e)
        }
    }
}