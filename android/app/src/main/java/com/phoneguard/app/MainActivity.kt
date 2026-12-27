package com.phoneguard.app

import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.compose.runtime.*
import androidx.fragment.app.FragmentActivity
import com.phoneguard.app.data.pref.PreferencesManager
import com.phoneguard.app.service.GuardService
import com.phoneguard.app.ui.screens.PairingScreen
import com.phoneguard.app.ui.screens.SafeScreen
import com.phoneguard.app.ui.screens.SelfCheckScreen

class MainActivity : FragmentActivity() {

    private lateinit var prefs: PreferencesManager

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = PreferencesManager(this)

        if (prefs.isPaired) {
            startGuardService()
        }

        setContent {
            var currentScreen by remember {
                mutableStateOf(if (prefs.isPaired) "selfcheck" else "pair")
            }

            when (currentScreen) {
                "pair" -> {
                    PairingScreen(
                        prefs = prefs,
                        onPairSuccess = {
                            startGuardService()
                            currentScreen = "selfcheck"
                        }
                    )
                }
                "selfcheck" -> {
                    SelfCheckScreen(
                        onNavigateSafe = {
                            currentScreen = "safe"
                        }
                    )
                }
                "safe" -> {
                    SafeScreen(
                        prefs = prefs,
                        onStandDownVerified = {
                            val intent = Intent(this@MainActivity, GuardService::class.java).apply {
                                action = GuardService.ACTION_SECURITY_EVENT
                                putExtra("type", "BIOMETRIC_STAND_DOWN")
                                putExtra("severity", "info")
                            }
                            startService(intent)
                        }
                    )
                }
            }
        }
    }

    private fun startGuardService() {
        val serviceIntent = Intent(this, GuardService::class.java).apply {
            action = GuardService.ACTION_START_TRACKING
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(serviceIntent)
        } else {
            startService(serviceIntent)
        }
    }
}
