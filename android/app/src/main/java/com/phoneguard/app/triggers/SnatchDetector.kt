package com.phoneguard.app.triggers

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import kotlin.math.sqrt

class SnatchDetector(
    private val context: Context,
    private val onSnatchDetected: (peakG: Double) -> Unit
) : SensorEventListener {

    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val accelerometer = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)

    private var spikeDetectedTs: Long = 0
    private var recordedPeakG: Double = 0.0
    private var isRegistered = false

    var peakGThreshold: Double = 2.8
    var sustainedMpsThreshold: Double = 2.0

    fun start() {
        if (!isRegistered && accelerometer != null) {
            // SENSOR_DELAY_GAME provides ~50Hz sampling without excessive battery drain (TRD 11 S5)
            sensorManager.registerListener(this, accelerometer, SensorManager.SENSOR_DELAY_GAME)
            isRegistered = true
        }
    }

    fun stop() {
        if (isRegistered) {
            sensorManager.unregisterListener(this)
            isRegistered = false
            spikeDetectedTs = 0
            recordedPeakG = 0.0
        }
    }

    override fun onSensorChanged(event: SensorEvent?) {
        if (event == null || event.sensor.type != Sensor.TYPE_ACCELEROMETER) return

        val x = event.values[0]
        val y = event.values[1]
        val z = event.values[2]

        // Calculate total acceleration magnitude in g (1g ≈ 9.81 m/s²)
        val magnitudeMs2 = sqrt(x * x + y * y + z * z)
        val currentG = magnitudeMs2 / SensorManager.GRAVITY_EARTH

        val now = System.currentTimeMillis()

        // 1. Detect jerk/snatch acceleration spike (> 2.8g)
        if (currentG >= peakGThreshold) {
            spikeDetectedTs = now
            recordedPeakG = currentG.toDouble()
        }

        // 2. Check if followed by sustained movement within 8 seconds
        if (spikeDetectedTs > 0 && (now - spikeDetectedTs) in 300..8000) {
            // Sustained motion check (above threshold)
            if (currentG >= (sustainedMpsThreshold / SensorManager.GRAVITY_EARTH + 0.8)) {
                val peak = recordedPeakG
                spikeDetectedTs = 0
                recordedPeakG = 0.0
                onSnatchDetected(peak)
            }
        } else if (spikeDetectedTs > 0 && (now - spikeDetectedTs) > 8000) {
            // Spike timed out without sustained escape motion (false alarm, e.g. dropped on bed)
            spikeDetectedTs = 0
            recordedPeakG = 0.0
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
}
