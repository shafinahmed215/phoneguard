package com.phoneguard.app.ui.screens

import android.Manifest
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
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
import com.phoneguard.app.triggers.GuardAdminReceiver

data class CheckItem(
    val title: String,
    val description: String,
    val isGranted: Boolean,
    val onFix: () -> Unit
)

@Composable
fun SelfCheckScreen(
    onNavigateSafe: () -> Unit
) {
    val context = LocalContext.current
    var refreshKey by remember { mutableStateOf(0) }

    fun checkPermission(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
    }

    val isBatteryExempt = remember(refreshKey) {
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pm?.isIgnoringBatteryOptimizations(context.packageName) ?: false
        } else true
    }

    val isAdminActive = remember(refreshKey) {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
        dpm?.isAdminActive(GuardAdminReceiver.getComponentName(context)) ?: false
    }

    val isBgLocation = remember(refreshKey) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            checkPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
        } else {
            checkPermission(Manifest.permission.ACCESS_FINE_LOCATION)
        }
    }

    val isCamera = remember(refreshKey) { checkPermission(Manifest.permission.CAMERA) }
    val isActivity = remember(refreshKey) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            checkPermission(Manifest.permission.ACTIVITY_RECOGNITION)
        } else true
    }

    val isNotif = remember(refreshKey) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            checkPermission(Manifest.permission.POST_NOTIFICATIONS)
        } else true
    }

    val checks = listOf(
        CheckItem(
            title = "Background Location",
            description = "Must be set to 'Allow all the time' for continuous flight recording.",
            isGranted = isBgLocation,
            onFix = {
                val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", context.packageName, null)
                }
                context.startActivity(intent)
            }
        ),
        CheckItem(
            title = "OxygenOS Battery Optimization",
            description = "Must be set to 'Don't optimize' to prevent background process killing.",
            isGranted = isBatteryExempt,
            onFix = {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                        data = Uri.parse("package:${context.packageName}")
                    }
                    context.startActivity(intent)
                }
            }
        ),
        CheckItem(
            title = "Device Admin (Theft Lock)",
            description = "Enables remote locking and wrong PIN trigger capture.",
            isGranted = isAdminActive,
            onFix = {
                val intent = Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN).apply {
                    putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, GuardAdminReceiver.getComponentName(context))
                    putExtra(DevicePolicyManager.EXTRA_ADD_EXPLANATION, "Enables remote screen lock and failed unlock detection")
                }
                context.startActivity(intent)
            }
        ),
        CheckItem(
            title = "Camera Permission",
            description = "Enables silent evidence photo capture from front and back cameras.",
            isGranted = isCamera,
            onFix = {
                val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", context.packageName, null)
                }
                context.startActivity(intent)
            }
        ),
        CheckItem(
            title = "Snatch Motion Recognition",
            description = "Enables accelerometer snatch spike detection in outside mode.",
            isGranted = isActivity,
            onFix = {
                val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", context.packageName, null)
                }
                context.startActivity(intent)
            }
        ),
        CheckItem(
            title = "Sync Notification",
            description = "Enables foreground service persistence channel.",
            isGranted = isNotif,
            onFix = {
                val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                }
                context.startActivity(intent)
            }
        )
    )

    val allGreen = checks.all { it.isGranted }

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = Color(0xFF0A0D14)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(20.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("Self-Check Diagnostics", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Color.White)
                    Text("All rows must be green for robust theft tracking", fontSize = 12.sp, color = Color(0xFF94A3B8))
                }
                TextButton(onClick = { refreshKey++ }) {
                    Text("Refresh", color = Color(0xFF3B82F6), fontSize = 12.sp)
                }
            }

            // Checklist cards
            checks.forEach { item ->
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(
                        containerColor = if (item.isGranted) Color(0xFF101B2B) else Color(0xFF1E1418)
                    )
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    text = if (item.isGranted) "✓" else "!",
                                    color = if (item.isGranted) Color(0xFF10B981) else Color(0xFFEF4444),
                                    fontWeight = FontWeight.Bold
                                )
                                Text(item.title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                            }
                            Text(item.description, fontSize = 11.sp, color = Color(0xFF94A3B8), modifier = Modifier.padding(top = 4.dp))
                        }

                        if (!item.isGranted) {
                            Button(
                                onClick = item.onFix,
                                shape = RoundedCornerShape(10.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFEF4444)),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                                modifier = Modifier.padding(start = 12.dp)
                            ) {
                                Text("Enable", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            Button(
                onClick = onNavigateSafe,
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (allGreen) Color(0xFF10B981) else Color(0xFF334155)
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
            ) {
                Text(
                    text = if (allGreen) "Protection Active (Go to Control)" else "Continue Anyway",
                    fontWeight = FontWeight.Bold
                )
            }
        }
    }
}
