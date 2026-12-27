import cron from 'node-cron';
import { v4 as uuidv4 } from 'uuid';
import { Device, IDevice } from '../models/Device.js';
import { Event } from '../models/Event.js';
import { Command } from '../models/Command.js';
import { logger } from '../services/logger.js';
import { sendTelegramAlert } from '../services/telegram.js';
import { sendCommandFcmWakeup } from '../services/fcm.js';
import { broadcastLive } from '../ws/live.js';

// Map of deviceId -> silence status tracking
const silenceStateMap = new Map<string, { isSilent: boolean; lastAlertTs: number }>();

export function resetSilenceState(): void {
  silenceStateMap.clear();
}

export function initDeadmanJob(): void {
  // Run every minute
  cron.schedule('* * * * *', async () => {
    try {
      const now = Date.now();
      const devices = await Device.find({ revoked: { $ne: true } });

      for (const device of devices) {
        await checkDeviceSilence(device, now);
      }

      await processPendingCommandLifecycle(now);
    } catch (err: any) {
      logger.error({ err: err.message }, 'Error in Dead-man switch cron job');
    }
  });

  logger.info('Dead-man switch and command lifecycle jobs initialized (runs every 60s)');
}

/**
 * TRD 4.6: Expire commands past TTL and re-send FCM every 5 min for un-acked commands.
 */
export async function processPendingCommandLifecycle(now: number = Date.now()): Promise<void> {
  const nowDate = new Date(now);

  // 1. Mark expired commands
  const expiredCommands = await Command.find({
    status: { $in: ['queued', 'sent'] },
    expiresAt: { $lte: nowDate }
  });

  for (const cmd of expiredCommands) {
    cmd.status = 'expired';
    await cmd.save();
    broadcastLive('command', cmd.toObject(), cmd.deviceId);
  }

  // 2. Re-send FCM wakeup every 5 minutes if command is un-acked after 30s
  const retryThreshold = new Date(now - 5 * 60 * 1000);
  const createdThreshold = new Date(now - 30 * 1000);
  const unacked = await Command.find({
    status: { $in: ['queued', 'sent'] },
    expiresAt: { $gt: nowDate },
    createdAt: { $lte: createdThreshold },
    $or: [{ lastFcmSentAt: { $exists: false } }, { lastFcmSentAt: { $lte: retryThreshold } }]
  });

  if (unacked.length === 0) return;

  const deviceIds = [...new Set(unacked.map((c) => c.deviceId))];
  const devices = await Device.find({ _id: { $in: deviceIds }, revoked: { $ne: true } });
  const deviceMap = new Map(devices.map((d) => [d._id, d]));

  for (const cmd of unacked) {
    const dev = deviceMap.get(cmd.deviceId);
    if (dev?.fcmToken) {
      await sendCommandFcmWakeup(dev.fcmToken, cmd._id);
      cmd.lastFcmSentAt = nowDate;
      await cmd.save();
    }
  }
}

export async function checkDeviceSilence(device: IDevice, now: number): Promise<void> {
  const lastSeen = device.lastSeenAt ? new Date(device.lastSeenAt).getTime() : 0;
  if (!lastSeen) return;

  const diffMs = now - lastSeen;
  const mode = device.lastState?.mode || 'OUTSIDE';

  let thresholdMs = 15 * 60 * 1000; // default 15 min for Outside
  let severity: 'critical' | 'high' | 'info' = 'high';

  if (mode === 'ALARM' || mode === 'LOST') {
    // 3 x current interval (min 2 min)
    thresholdMs = Math.max(2 * 60 * 1000, 3 * (device.config?.intervals?.alarmLocationSec || 15) * 1000);
    severity = 'critical';
  } else if (mode === 'OUTSIDE') {
    thresholdMs = 15 * 60 * 1000; // 15 min
    severity = 'high';
  } else if (mode === 'HOME') {
    thresholdMs = 2 * 60 * 60 * 1000; // 2 hours
    severity = 'info';
  }

  const tracking = silenceStateMap.get(device._id) || { isSilent: false, lastAlertTs: 0 };

  if (diffMs > thresholdMs) {
    // Device is silent!
    const timeSinceLastAlert = now - tracking.lastAlertTs;
    // Alert immediately on breach, then re-alert at 1 hour (3600000ms), then daily (86400000ms)
    const shouldAlert =
      !tracking.isSilent ||
      (timeSinceLastAlert >= 60 * 60 * 1000 && timeSinceLastAlert < 65 * 60 * 1000) ||
      timeSinceLastAlert >= 24 * 60 * 60 * 1000;

    if (!tracking.isSilent) {
      tracking.isSilent = true;

      // Create device_silent event
      const eventId = uuidv4();
      const silentEvent = new Event({
        _id: eventId,
        deviceId: device._id,
        type: 'device_silent',
        severity: severity,
        ts: now,
        recvTs: now,
        data: {
          silentDurationMinutes: Math.round(diffMs / 60000),
          lastMode: mode,
          lastBattery: device.lastState?.battery,
          lastNet: device.lastState?.net,
          lat: device.lastState?.lat,
          lng: device.lastState?.lng
        }
      });
      await silentEvent.save();

      broadcastLive('event', silentEvent.toObject(), device._id);
      logger.warn(
        { deviceId: device._id, mode, silentMinutes: Math.round(diffMs / 60000) },
        'DEAD-MAN SWITCH TRIGGERED: Device went silent!'
      );
    }

    if (shouldAlert) {
      tracking.lastAlertTs = now;
      await sendTelegramAlert({
        type: 'DEVICE_SILENT',
        severity: severity,
        deviceId: device._id,
        deviceName: device.name,
        mode: mode,
        battery: device.lastState?.battery || 0,
        lat: device.lastState?.lat,
        lng: device.lastState?.lng,
        extra: {
          'Silent For': `${Math.round(diffMs / 60000)} minutes`,
          'Last Network': device.lastState?.net || 'unknown'
        }
      });
    }

    silenceStateMap.set(device._id, tracking);
  } else {
    // If it was marked silent and now has reported back
    if (tracking.isSilent) {
      tracking.isSilent = false;
      silenceStateMap.set(device._id, tracking);

      const eventId = uuidv4();
      const backEvent = new Event({
        _id: eventId,
        deviceId: device._id,
        type: 'device_back',
        severity: 'info',
        ts: now,
        recvTs: now,
        data: {
          resumedMode: mode,
          battery: device.lastState?.battery
        }
      });
      await backEvent.save();

      broadcastLive('event', backEvent.toObject(), device._id);

      await sendTelegramAlert({
        type: 'DEVICE_ONLINE_AGAIN',
        severity: 'info',
        deviceId: device._id,
        deviceName: device.name,
        mode: mode,
        battery: device.lastState?.battery || 0,
        lat: device.lastState?.lat,
        lng: device.lastState?.lng
      });
      logger.info({ deviceId: device._id }, 'Device reconnected after silence');
    }
  }
}
