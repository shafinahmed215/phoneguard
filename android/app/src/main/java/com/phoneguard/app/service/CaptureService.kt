package com.phoneguard.app.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import androidx.camera.core.*
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.lifecycleScope
import com.phoneguard.app.crypto.CryptoBox
import com.phoneguard.app.data.api.ApiClient
import com.phoneguard.app.data.db.GuardDatabase
import com.phoneguard.app.data.db.OutboxEntity
import com.phoneguard.app.data.pref.PreferencesManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID

class CaptureService : LifecycleService() {

    companion object {
        const val EXTRA_CAM = "cam" // "front", "back", "both"
        const val EXTRA_TRIGGER = "trigger"
        private const val NOTIF_ID = 2002
        private const val CHANNEL_ID = "channel_capture"

        fun startCapture(context: Context, cam: String = "both", triggerType: String = "MANUAL") {
            val intent = Intent(context, CaptureService::class.java).apply {
                putExtra(EXTRA_CAM, cam)
                putExtra(EXTRA_TRIGGER, triggerType)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(NOTIF_ID, buildSilentNotification())
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        val cam = intent?.getStringExtra(EXTRA_CAM) ?: "both"
        val trigger = intent?.getStringExtra(EXTRA_TRIGGER) ?: "MANUAL"

        lifecycleScope.launch(Dispatchers.IO) {
            try {
                if (cam == "front" || cam == "both") {
                    captureCamera(CameraSelector.LENS_FACING_FRONT, "front", trigger)
                }
                if (cam == "back" || cam == "both") {
                    captureCamera(CameraSelector.LENS_FACING_BACK, "back", trigger)
                }
            } catch (_: Exception) {
            } finally {
                stopSelf()
            }
        }

        return START_NOT_STICKY
    }

    private suspend fun captureCamera(lensFacing: Int, camLabel: String, trigger: String) {
        val prefs = PreferencesManager(this)
        val laptopPubKey = prefs.laptopPublicKey ?: return
        val deviceToken = prefs.deviceToken ?: return

        val cameraProvider = ProcessCameraProvider.getInstance(this).get()
        val imageCapture = ImageCapture.Builder()
            .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
            .build()

        val cameraSelector = CameraSelector.Builder()
            .requireLensFacing(lensFacing)
            .build()

        lifecycleScope.launch(Dispatchers.Main) {
            try {
                cameraProvider.unbindAll()
                cameraProvider.bindToLifecycle(this@CaptureService, cameraSelector, imageCapture)
            } catch (_: Exception) {}
        }

        val tempFile = File(cacheDir, "temp_${camLabel}_${System.currentTimeMillis()}.jpg")
        val outputOptions = ImageCapture.OutputFileOptions.Builder(tempFile).build()

        kotlinx.coroutines.suspendCancellableCoroutine { continuation ->
            imageCapture.takePicture(
                outputOptions,
                ContextCompat.getMainExecutor(this),
                object : ImageCapture.OnImageSavedCallback {
                    override fun onImageSaved(output: ImageCapture.OutputFileResults) {
                        continuation.resume(Unit, onCancellation = null)
                    }
                    override fun onError(exc: ImageCaptureException) {
                        continuation.resume(Unit, onCancellation = null)
                    }
                }
            )
        }

        if (!tempFile.exists() || tempFile.length() == 0L) return

        // 1. Resize image to ~1280px on long edge, quality 80 (TRD 3.5)
        val originalBytes = tempFile.readBytes()
        tempFile.delete()

        val resizedBytes = resizeJpeg(originalBytes, maxDimension = 1280, quality = 80)

        // 2. Compute plaintext SHA-256
        val plainSha256 = CryptoBox.computeSha256(resizedBytes)

        // 3. Seal ciphertext with laptop public key
        val encryptedBytes = CryptoBox.seal(resizedBytes, laptopPubKey)

        val mediaId = UUID.randomUUID().toString()
        val ts = System.currentTimeMillis()

        // 4. Try instant upload; if no network, queue into Room Outbox
        val api = ApiClient.create(prefs.serverUrl)
        try {
            val filePart = MultipartBody.Part.createFormData(
                "file",
                "$mediaId.enc",
                encryptedBytes.toRequestBody("application/octet-stream".toMediaTypeOrNull())
            )

            val res = api.uploadMedia(
                token = "Bearer $deviceToken",
                file = filePart,
                id = mediaId.toRequestBody("text/plain".toMediaTypeOrNull()),
                kind = "photo".toRequestBody("text/plain".toMediaTypeOrNull()),
                cam = camLabel.toRequestBody("text/plain".toMediaTypeOrNull()),
                ts = ts.toString().toRequestBody("text/plain".toMediaTypeOrNull()),
                sha256 = plainSha256.toRequestBody("text/plain".toMediaTypeOrNull())
            )

            if (!res.isSuccessful) {
                queueMediaToOutbox(mediaId, encryptedBytes, plainSha256, camLabel, ts)
            }
        } catch (_: Exception) {
            queueMediaToOutbox(mediaId, encryptedBytes, plainSha256, camLabel, ts)
        }
    }

    private suspend fun queueMediaToOutbox(
        mediaId: String,
        encryptedBytes: ByteArray,
        sha256: String,
        cam: String,
        ts: Long
    ) {
        // Save encrypted file to app storage vault
        val vaultFile = File(filesDir, "$mediaId.enc")
        vaultFile.writeBytes(encryptedBytes)

        val db = GuardDatabase.getInstance(this)
        val payload = """{"id":"$mediaId","cam":"$cam","ts":$ts,"sha256":"$sha256","path":"${vaultFile.absolutePath}"}"""
        db.outboxDao().insert(
            OutboxEntity(
                id = mediaId,
                kind = "media",
                payload = payload,
                priority = 50,
                status = "queued"
            )
        )
    }

    private fun resizeJpeg(data: ByteArray, maxDimension: Int, quality: Int): ByteArray {
        val bitmap = BitmapFactory.decodeByteArray(data, 0, data.size) ?: return data
        val width = bitmap.width
        val height = bitmap.height

        val scale = if (width > height) {
            maxDimension.toFloat() / width
        } else {
            maxDimension.toFloat() / height
        }

        if (scale >= 1.0f) {
            val out = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
            return out.toByteArray()
        }

        val scaled = Bitmap.createScaledBitmap(
            bitmap,
            (width * scale).toInt(),
            (height * scale).toInt(),
            true
        )
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, quality, out)
        return out.toByteArray()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Media Service",
                NotificationManager.IMPORTANCE_MIN
            )
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun buildSilentNotification(): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Sync Service")
            .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .build()
    }
}
