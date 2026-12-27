import cron from 'node-cron';
import { Device } from '../models/Device.js';
import { Location } from '../models/Location.js';
import { Media } from '../models/Media.js';
import { Event } from '../models/Event.js';
import { Audit } from '../models/Audit.js';
import { storageService } from '../services/storage.js';
import { logger } from '../services/logger.js';

export function initRetentionJob(): void {
  // Run once daily at 3:00 AM
  cron.schedule('0 3 * * *', async () => {
    logger.info('Starting daily data retention and cleanup job...');
    try {
      const devices = await Device.find();
      for (const dev of devices) {
        const mediaDays = dev.config?.retention?.mediaDays || 30;
        const locationDays = dev.config?.retention?.locationDays || 90;
        await purgeExpiredMedia(mediaDays, dev._id);
        await downsampleOldLocations(14, dev._id);
        await purgeExpiredLocations(locationDays, dev._id);
      }
      await purgeExpiredEventsAndAudits();
    } catch (err: any) {
      logger.error({ err: err.message }, 'Error in retention cleanup job');
    }
  });

  logger.info('Retention cleanup job scheduled (daily at 03:00)');
}

export async function purgeExpiredMedia(retentionDays = 30, deviceId?: string): Promise<number> {
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const query: any = { ts: { $lt: cutoffMs } };
  if (deviceId) query.deviceId = deviceId;
  const expiredMedia = await Media.find(query);

  let deletedCount = 0;
  for (const item of expiredMedia) {
    try {
      await storageService.delete(item.storageKey);
      await Media.deleteOne({ _id: item._id });
      deletedCount++;
    } catch (err: any) {
      logger.warn({ mediaId: item._id, err: err.message }, 'Failed to delete expired media item');
    }
  }

  if (deletedCount > 0) {
    logger.info({ deletedCount }, `Purged ${deletedCount} expired media files and disk blobs (> ${retentionDays} days)`);
  }
  return deletedCount;
}

/**
 * TRD 4.9: Locations older than 14 days are downsampled to one point per 10 minutes.
 */
export async function downsampleOldLocations(olderThanDays = 14, deviceId?: string, nowMs = Date.now()): Promise<number> {
  const cutoffMs = nowMs - olderThanDays * 24 * 60 * 60 * 1000;
  const query: any = { ts: { $lt: cutoffMs } };
  if (deviceId) query.deviceId = deviceId;

  const oldLocations = await Location.find(query).sort({ deviceId: 1, ts: 1 }).select('_id deviceId ts');
  if (oldLocations.length <= 1) return 0;

  const tenMinMs = 10 * 60 * 1000;
  const seenBuckets = new Set<string>();
  const idsToDelete: string[] = [];

  for (const loc of oldLocations) {
    const bucket = Math.floor(loc.ts / tenMinMs);
    const key = `${loc.deviceId}:${bucket}`;
    if (seenBuckets.has(key)) {
      idsToDelete.push(loc._id);
    } else {
      seenBuckets.add(key);
    }
  }

  if (idsToDelete.length > 0) {
    await Location.deleteMany({ _id: { $in: idsToDelete } });
    logger.info({ thinnedCount: idsToDelete.length }, `Downsampled ${idsToDelete.length} location points older than ${olderThanDays} days`);
  }
  return idsToDelete.length;
}

export async function purgeExpiredLocations(retentionDays = 90, deviceId?: string): Promise<number> {
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const query: any = { ts: { $lt: cutoffMs } };
  if (deviceId) query.deviceId = deviceId;
  const result = await Location.deleteMany(query);
  if (result.deletedCount > 0) {
    logger.info({ deletedCount: result.deletedCount }, `Purged ${result.deletedCount} old locations (> ${retentionDays} days)`);
  }
  return result.deletedCount || 0;
}

export async function purgeExpiredEventsAndAudits(retentionDays = 365): Promise<void> {
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const cutoffDate = new Date(cutoffMs);

  await Event.deleteMany({ ts: { $lt: cutoffMs } });
  await Audit.deleteMany({ ts: { $lt: cutoffDate } });
  logger.info('Purged expired events and audit logs older than 1 year');
}
