import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { requireAuth, requireCsrf } from './auth.js';
import { Device } from '../models/Device.js';
import { Location } from '../models/Location.js';
import { Event } from '../models/Event.js';
import { Media } from '../models/Media.js';
import { Command, CommandType } from '../models/Command.js';
import { Zone } from '../models/Zone.js';
import { Audit } from '../models/Audit.js';
import { storageService } from '../services/storage.js';
import { sendCommandFcmWakeup } from '../services/fcm.js';
import { generateEvidenceZip } from '../services/evidence.js';
import { broadcastLive } from '../ws/live.js';
import { logger } from '../services/logger.js';

export const dashboardRouter = Router();

// Protect all dashboard endpoints with auth and CSRF checks
dashboardRouter.use(requireAuth, requireCsrf);

// 1. List paired devices
dashboardRouter.get('/devices', async (req: Request, res: Response) => {
  try {
    const devices = await Device.find({ revoked: { $ne: true } }).sort({ lastSeenAt: -1 });
    res.json(
      devices.map((d) => ({
        id: d._id,
        name: d.name,
        model: d.model,
        osVersion: d.osVersion,
        pairedAt: d.pairedAt,
        lastSeenAt: d.lastSeenAt,
        lastState: d.lastState,
        config: d.config
      }))
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Get device status & state
dashboardRouter.get('/devices/:id', async (req: Request, res: Response) => {
  try {
    const device = await Device.findById(req.params.id);
    if (!device) {
      return res.status(404).json({ error: 'Device not found' });
    }
    res.json({
      id: device._id,
      name: device.name,
      model: device.model,
      osVersion: device.osVersion,
      pairedAt: device.pairedAt,
      lastSeenAt: device.lastSeenAt,
      lastState: device.lastState,
      config: device.config
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Location trail query
dashboardRouter.get('/devices/:id/locations', async (req: Request, res: Response) => {
  try {
    const { from, to, limit = '2000' } = req.query;
    const query: any = { deviceId: req.params.id };

    if (from || to) {
      query.ts = {};
      if (from) query.ts.$gte = Number(from);
      if (to) query.ts.$lte = Number(to);
    }

    const locations = await Location.find(query)
      .sort({ ts: 1 })
      .limit(Math.min(Number(limit), 5000));

    res.json(locations);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Security events query
dashboardRouter.get('/devices/:id/events', async (req: Request, res: Response) => {
  try {
    const { from, to, severity, limit = '500' } = req.query;
    const query: any = { deviceId: req.params.id };

    if (from || to) {
      query.ts = {};
      if (from) query.ts.$gte = Number(from);
      if (to) query.ts.$lte = Number(to);
    }
    if (severity) {
      query.severity = severity;
    }

    const events = await Event.find(query)
      .sort({ ts: -1 })
      .limit(Math.min(Number(limit), 1000));

    res.json(events);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Media gallery metadata
dashboardRouter.get('/devices/:id/media', async (req: Request, res: Response) => {
  try {
    const media = await Media.find({ deviceId: req.params.id })
      .sort({ ts: -1 })
      .select('-storageKey'); // Ensure file path is NEVER exposed in API response

    res.json(media);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Serve authenticated encrypted media blob
dashboardRouter.get('/media/:id/blob', async (req: Request, res: Response) => {
  try {
    const media = await Media.findById(req.params.id);
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    const buffer = await storageService.get(media.storageKey);
    if (!buffer) {
      return res.status(404).json({ error: 'Media file missing on storage vault' });
    }

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${media._id}.enc"`);
    res.setHeader('X-PhoneGuard-SHA256', media.sha256);
    res.send(buffer);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 7. Queue remote control command
dashboardRouter.post('/devices/:id/commands', async (req: Request, res: Response) => {
  try {
    const device = await Device.findById(req.params.id);
    if (!device) {
      return res.status(404).json({ error: 'Device not found' });
    }

    const { type, params, ttlDays = 7 } = req.body;
    if (!type) {
      return res.status(400).json({ error: 'Command type is required' });
    }

    const cmdId = uuidv4();
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    const command = new Command({
      _id: cmdId,
      deviceId: device._id,
      type: type as CommandType,
      params: params || {},
      status: 'queued',
      createdAt: new Date(),
      expiresAt
    });

    await command.save();

    // Audit log
    await Audit.create({
      _id: uuidv4(),
      adminId: (req as any).admin?._id,
      action: `COMMAND_${type}`,
      ip: req.ip || '127.0.0.1',
      meta: { deviceId: device._id, commandId: cmdId, params }
    });

    // Attempt high-priority FCM wake-up
    if (device.fcmToken) {
      const sent = await sendCommandFcmWakeup(device.fcmToken, cmdId);
      if (sent) {
        command.lastFcmSentAt = new Date();
        await command.save();
      }
    }

    broadcastLive('command', command.toObject(), device._id);

    res.status(201).json(command);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 8. Command execution history
dashboardRouter.get('/devices/:id/commands', async (req: Request, res: Response) => {
  try {
    const commands = await Command.find({ deviceId: req.params.id })
      .sort({ createdAt: -1 })
      .limit(100);

    res.json(commands);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 9. Get geofence zones
dashboardRouter.get('/devices/:id/zones', async (req: Request, res: Response) => {
  try {
    const zones = await Zone.find({ deviceId: req.params.id });
    res.json(zones);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 10. Update geofence zones
dashboardRouter.put('/devices/:id/zones', async (req: Request, res: Response) => {
  try {
    const { zones } = req.body;
    if (!Array.isArray(zones)) {
      return res.status(400).json({ error: 'Zones must be an array' });
    }

    await Zone.deleteMany({ deviceId: req.params.id });

    const newZones = [];
    for (const z of zones) {
      const providedId = typeof z._id === 'string' && !z._id.startsWith('temp_') ? z._id : (typeof z.id === 'string' && !z.id.startsWith('temp_') ? z.id : uuidv4());
      const zone = new Zone({
        _id: providedId,
        deviceId: req.params.id,
        name: z.name,
        kind: z.kind || 'home',
        lat: z.lat,
        lng: z.lng,
        radiusM: z.radiusM || 100,
        wifiBssids: Array.isArray(z.wifiBssids) ? z.wifiBssids : []
      });
      await zone.save();
      newZones.push(zone);
    }

    // Bump device configVersion
    await Device.updateOne({ _id: req.params.id }, { $inc: { 'config.configVersion': 1 } });

    await Audit.create({
      _id: uuidv4(),
      adminId: (req as any).admin?._id,
      action: 'ZONES_UPDATED',
      ip: req.ip || '127.0.0.1',
      meta: { deviceId: req.params.id, count: newZones.length }
    });

    res.json(newZones);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 11. Update device configuration (intervals, thresholds)
dashboardRouter.put('/devices/:id/config', async (req: Request, res: Response) => {
  try {
    const device = await Device.findById(req.params.id);
    if (!device) {
      return res.status(404).json({ error: 'Device not found' });
    }

    if (req.body.intervals) {
      device.config.intervals = { ...device.config.intervals, ...req.body.intervals };
    }
    if (req.body.thresholds) {
      device.config.thresholds = { ...device.config.thresholds, ...req.body.thresholds };
    }
    if (req.body.retention) {
      device.config.retention = { ...device.config.retention, ...req.body.retention };
    }

    device.config.configVersion += 1;
    await device.save();

    await Audit.create({
      _id: uuidv4(),
      adminId: (req as any).admin?._id,
      action: 'CONFIG_UPDATED',
      ip: req.ip || '127.0.0.1',
      meta: { deviceId: device._id, configVersion: device.config.configVersion }
    });

    res.json(device.config);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 12. Build & download evidence ZIP export
dashboardRouter.post('/devices/:id/export', async (req: Request, res: Response) => {
  try {
    const { fromTs, toTs } = req.body;
    const zipBuffer = await generateEvidenceZip({
      deviceId: req.params.id as string,
      fromTs: fromTs ? Number(fromTs) : undefined,
      toTs: toTs ? Number(toTs) : undefined
    });

    await Audit.create({
      _id: uuidv4(),
      adminId: (req as any).admin?._id,
      action: 'EVIDENCE_EXPORT_GENERATED',
      ip: req.ip || '127.0.0.1',
      meta: { deviceId: req.params.id, fromTs, toTs, zipSize: zipBuffer.length }
    });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="phoneguard_evidence_${req.params.id.slice(0, 8)}.zip"`);
    res.send(zipBuffer);
  } catch (err: any) {
    logger.error({ err: err.message }, 'Evidence export failed');
    res.status(500).json({ error: err.message });
  }
});

// 13. Audit logs
dashboardRouter.get('/audit', async (req: Request, res: Response) => {
  try {
    const logs = await Audit.find().sort({ ts: -1 }).limit(200);
    res.json(logs);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 14. Acknowledge a security event
dashboardRouter.post('/devices/:id/events/:eventId/ack', async (req: Request, res: Response) => {
  try {
    const evt = await Event.findOneAndUpdate(
      { _id: req.params.eventId, deviceId: req.params.id },
      { acknowledged: true },
      { new: true }
    );
    if (!evt) {
      return res.status(404).json({ error: 'Event not found' });
    }
    broadcastLive('event', evt.toObject(), req.params.id as string);
    res.json(evt);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 15. Revoke device token (TRD 6.1)
dashboardRouter.delete('/devices/:id', async (req: Request, res: Response) => {
  try {
    const device = await Device.findById(req.params.id);
    if (!device) {
      return res.status(404).json({ error: 'Device not found' });
    }
    device.revoked = true;
    device.revokedAt = new Date();
    device.fcmToken = undefined;
    await device.save();

    await Audit.create({
      _id: uuidv4(),
      adminId: (req as any).admin?._id,
      action: 'DEVICE_REVOKED',
      ip: req.ip || '127.0.0.1',
      meta: { deviceId: device._id, name: device.name }
    });

    res.json({ success: true, deviceId: device._id });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
