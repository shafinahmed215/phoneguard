package com.phoneguard.app.triggers

import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import com.phoneguard.app.service.CaptureService
import com.phoneguard.app.service.GuardService

class GuardAdminReceiver : DeviceAdminReceiver() {

    companion object {
        private var failedAttempts = 0

        fun getComponentName(context: Context): ComponentName {
            return ComponentName(context, GuardAdminReceiver::class.java)
        }

        fun lockNow(context: Context) {
            val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
            val adminComponent = getComponentName(context)
            if (dpm != null && dpm.isAdminActive(adminComponent)) {
                dpm.lockNow()
            }
        }
    }

    override fun onPasswordFailed(context: Context, intent: Intent) {
        super.onPasswordFailed(context, intent)
        failedAttempts++

        // TRD 3.4 & PA-11: Capture front-camera photo on the 2nd failed unlock
        if (failedAttempts >= 2) {
            // Trigger CaptureService for front camera
            CaptureService.startCapture(context, cam = "front", triggerType = "UNLOCK_FAILED")

            // Instruct GuardService to switch to ALARM mode
            val alarmIntent = Intent(context, GuardService::class.java).apply {
                action = GuardService.ACTION_TRIGGER_ALARM
                putExtra("reason", "UNLOCK_FAILED_ATTEMPTS_$failedAttempts")
            }
            context.startService(alarmIntent)
        }
    }

    override fun onPasswordSucceeded(context: Context, intent: Intent) {
        super.onPasswordSucceeded(context, intent)
        failedAttempts = 0
    }

    override fun onDisableRequested(context: Context, intent: Intent): CharSequence {
        // Alert that protection is about to be compromised
        val alertIntent = Intent(context, GuardService::class.java).apply {
            action = GuardService.ACTION_SECURITY_EVENT
            putExtra("type", "ADMIN_REMOVAL_ATTEMPT")
            putExtra("severity", "critical")
        }
        context.startService(alertIntent)

        return "Warning: Removing Device Admin removes PhoneGuard theft tracking and auto-lock capability!"
    }
}
