package com.phoneguard.app.ui.screens

import android.content.Context
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.phoneguard.app.data.pref.PreferencesManager

@Composable
fun SafeScreen(
    prefs: PreferencesManager,
    onStandDownVerified: () -> Unit
) {
    val context = LocalContext.current
    var currentMode by remember { mutableStateOf(prefs.currentMode) }
    var authError by remember { mutableStateOf<String?>(null) }
    var authSuccess by remember { mutableStateOf(false) }

    fun triggerBiometricStandDown() {
        authError = null
        val activity = context as? FragmentActivity ?: return
        val executor = ContextCompat.getMainExecutor(context)

        val promptInfo = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Confirm You Are Safe")
            .setSubtitle("Strong Biometric Verification Required")
            .setDescription("A thief with your PIN cannot stand down PhoneGuard.")
            // Strictly BIOMETRIC_STRONG with no PIN/pattern fallback (TRD 3.2)
            .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
            .setNegativeButtonText("Cancel")
            .build()

        val biometricPrompt = BiometricPrompt(
            activity,
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    super.onAuthenticationSucceeded(result)
                    authSuccess = true
                    prefs.currentMode = "OUTSIDE"
                    currentMode = "OUTSIDE"
                    onStandDownVerified()
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    super.onAuthenticationError(errorCode, errString)
                    authError = "Biometric check failed: $errString"
                }
            }
        )

        biometricPrompt.authenticate(promptInfo)
    }

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = Color(0xFF0A0D14)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Text(
                text = "Flight Recorder Status",
                fontSize = 13.sp,
                color = Color(0xFF94A3B8)
            )

            Text(
                text = currentMode,
                fontSize = 32.sp,
                fontWeight = FontWeight.ExtraBold,
                color = when (currentMode) {
                    "ALARM" -> Color(0xFFEF4444)
                    "LOST" -> Color(0xFFF59E0B)
                    "OUTSIDE" -> Color(0xFF3B82F6)
                    else -> Color(0xFF10B981)
                },
                modifier = Modifier.padding(top = 4.dp, bottom = 24.dp)
            )

            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = Color(0xFF121722))
            ) {
                Column(
                    modifier = Modifier.padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    Text(
                        text = if (currentMode == "ALARM" || currentMode == "LOST") {
                            "⚠️ Device is currently in high-alert tracking mode. Tap below to verify fingerprint and stand down."
                        } else {
                            "Device is secure and logging flight telemetry according to current zone."
                        },
                        fontSize = 12.sp,
                        color = Color(0xFFE2E8F0),
                        lineHeight = 18.sp
                    )

                    if (authError != null) {
                        Text(authError!!, color = Color(0xFFEF4444), fontSize = 12.sp)
                    }

                    if (authSuccess) {
                        Text("Fingerprint verified! Alarm stood down.", color = Color(0xFF10B981), fontSize = 12.sp)
                    }

                    Button(
                        onClick = { triggerBiometricStandDown() },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (currentMode == "ALARM" || currentMode == "LOST") {
                                Color(0xFFEF4444)
                            } else {
                                Color(0xFF2563EB)
                            }
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                    ) {
                        Text(
                            text = "Fingerprint Check: I'm Safe",
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }

            Text(
                text = "Protected by Libsodium Sealed Box & Fused Location",
                fontSize = 11.sp,
                color = Color(0xFF64748B),
                modifier = Modifier.padding(top = 32.dp)
            )
        }
    }
}
