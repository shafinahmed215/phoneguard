import { Router, Request, Response } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { Device, IDevice, DeviceDoc } from '../models/Device.js';
import { Location } from '../models/Location.js';
import { Event } from '../models/Event.js';
import { Media } from '../models/Media.js';
import { Command } from '../models/Command.js';
import { Zone } from '../models/Zone.js';
import { PairingCode } from '../models/PairingCode.js';
import { generateDeviceToken, hashToken } from '../services/crypto.js';
import { storageService } from '../services/storage.js';
import { sendTelegramAlert } from '../services/telegram.js';
import { broadcastLive } from '../ws/live.js';
import { logger } from '../services/logger.js';

export const pairRouter = Router();
export const deviceRouter = Router();

// Multer memory storage for encrypted blobs
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 } // 25 MB max
});

// Middleware: Verify Bearer Device Token
export async function requireDeviceAuth(req: Request, res: Response, next: Function) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Device token required' });
  }

  const rawToken = authHeader.substring(7).trim();
  const tokenHash = hashToken(rawToken);

  const device = await Device.findOne({ tokenHash, revoked: { $ne: true } });
  if (!device) {
    return res.status(401).json({ error: 'Invalid or revoked device authorization token' });
  }

  (req as any).device = device;
  next();
}

// 1. POST /v1/pair - Exchange pairing code for device token
pairRouter.post('/pair', async (req: Request, res: Response) => {
  try {
    const { code, fcmToken, name, model, osVersion } = req.body;
    if (!code) {
      return res.status(400).json({ error: 'Pairing code is required' });
    }

    const pairing = await PairingCode.findOne({
      code: code.trim().toUpperCase(),
      used: false,
      expiresAt: { $gt: new Date() }
    });

    if (!pairing) {
      return res.status(400).json({ error: 'Invalid or expired pairing code' });
    }

    // Mark pairing code used
    pairing.used = true;
    await pairing.save();

    const deviceId = uuidv4();
    const { rawToken, tokenHash } = generateDeviceToken();

    const device = new Device({
      _id: deviceId,
      name: name || 'OnePlus 10T',
      model: model || 'OnePlus 10T',
      osVersion: osVersion || 'Android 14 (OxygenOS)',
      fcmToken: fcmToken || '',
      tokenHash,
      pairedAt: new Date(),
      lastSeenAt: new Date()
    });

    await device.save();

    logger.info({ deviceId, name: device.name }, 'Device successfully paired');

    res.status(201).json({
      deviceId,
      token: rawToken,
      e2eePublicKey: pairing.e2eePublicKey,
      config: device.config
    });
  } catch (err: any) {
    logger.error({ err: err.message }, 'Device pairing failed');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 2. POST /v1/device/heartbeat
deviceRouter.post('/heartbeat', requireDeviceAuth, async (req: Request, res: Response) => {
  try {
    const device: DeviceDoc = (req as any).device;
    const {
      mode,
      battery,
      charging,
      net,
      carrier,
      simSlots,
      selfCheck,
      queueDepth,
      appVersion,
      fcmToken,
      lat,
      lng,
      acc,
      ts
    } = req.body;

    if (typeof fcmToken === 'string' && fcmToken.trim()) {
      device.fcmToken = fcmToken.trim();
    }

    // Detect permission revocation from selfCheck bitmap (PA-16 / TRD 3.4)
    const prevSelfCheck = device.lastState?.selfCheck;
    if (prevSelfCheck && selfCheck) {
      const revokedPerms = (['bgLocation', 'batteryExempt', 'admin', 'camera', 'notif'] as const).filter(
        (key) => prevSelfCheck[key] === true && selfCheck[key] === false
      );
      if (revokedPerms.length > 0) {
        const permEvt = await Event.create({
          _id: uuidv4(),
          deviceId: device._id,
          type: 'PERMISSION_LOST',
          severity: 'high',
          ts: ts || Date.now(),
          recvTs: Date.now(),
          data: { revoked: revokedPerms }
        });
        broadcastLive('event', permEvt.toObject(), device._id);
        await sendTelegramAlert({
          type: 'PERMISSION_LOST',
          severity: 'high',
          deviceId: device._id,
          deviceName: device.name,
          mode: mode || device.lastState?.mode || 'OUTSIDE',
          battery: typeof battery === 'number' ? battery : (device.lastState?.battery ?? 100),
          lat: typeof lat === 'number' ? lat : device.lastState?.lat,
          lng: typeof lng === 'number' ? lng : device.lastState?.lng,
          extra: { revoked: revokedPerms.join(', ') }
        });
      }
    }

    device.lastSeenAt = new Date();
    device.lastState = {
      mode: mode || device.lastState?.mode || 'HOME',
      battery: typeof battery === 'number' ? battery : (device.lastState?.battery ?? 100),
      charging: typeof charging === 'boolean' ? charging : false,
      net: net || device.lastState?.net || 'wifi',
      carrier: carrier || device.lastState?.carrier,
      simSlots: Array.isArray(simSlots) ? simSlots : [true, false],
      selfCheck: selfCheck || device.lastState?.selfCheck,
      queueDepth: queueDepth || 0,
      appVersion: appVersion || '1.0.0',
      lat: typeof lat === 'number' ? lat : device.lastState?.lat,
      lng: typeof lng === 'number' ? lng : device.lastState?.lng,
      acc: typeof acc === 'number' ? acc : device.lastState?.acc,
      ts: ts || Date.now()
    };

    await device.save();

    // Query pending commands to piggyback in reply
    const pendingCommands = await Command.find({
      deviceId: device._id,
      status: { $in: ['queued', 'sent'] },
      expiresAt: { $gt: new Date() }
    }).sort({ createdAt: 1 });

    // Mark queued commands as sent
    for (const cmd of pendingCommands) {
      if (cmd.status === 'queued') {
        cmd.status = 'sent';
        cmd.sentAt = new Date();
        await cmd.save();
        broadcastLive('command', cmd.toObject(), device._id);
      }
    }

    broadcastLive('status', { deviceId: device._id, lastState: device.lastState, lastSeenAt: device.lastSeenAt }, device._id);

    res.json({
      pendingCommands: pendingCommands.map((c) => ({
        id: c._id,
        type: c.type,
        params: c.params
      })),
      configVersion: device.config?.configVersion || 1
    });
  } catch (err: any) {
    logger.error({ err: err.message }, 'Heartbeat ingestion failed');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 3. POST /v1/device/locations - Batch location ingestion
deviceRouter.post('/locations', requireDeviceAuth, async (req: Request, res: Response) => {
  try {
    const device: DeviceDoc = (req as any).device;
    const { points } = req.body;

    if (!Array.isArray(points) || points.length === 0) {
      return res.status(400).json({ error: 'Array of points required' });
    }

    const insertedPoints = [];
    const now = Date.now();

    for (const p of points) {
      if (!p.id || typeof p.lat !== 'number' || typeof p.lng !== 'number') continue;

      // Deduplicate by UUID
      const existing = await Location.findById(p.id);
      if (existing) continue;

      const clientTs = Number(p.ts) || now;
      const skewMs = Math.abs(now - clientTs);
      const skewFlagged = skewMs > 5 * 60 * 1000;

      const loc = new Location({
        _id: p.id,
        deviceId: device._id,
        ts: clientTs,
        recvTs: now,
        tsSkewMs: skewFlagged ? skewMs : undefined,
        skewFlagged,
        lat: p.lat,
        lng: p.lng,
        acc: p.acc,
        speed: p.speed,
        bearing: p.bearing,
        provider: p.provider || 'fused',
        mode: p.mode || device.lastState?.mode || 'OUTSIDE',
        battery: p.battery ?? device.lastState?.battery ?? 100
      });

      await loc.save();
      insertedPoints.push(loc);
    }

    // Update device lastState position if new points arrived
    if (insertedPoints.length > 0) {
      const latest = insertedPoints.reduce((prev, curr) => (curr.ts > prev.ts ? curr : prev));
      if (!device.lastState) {
        device.lastState = {
          mode: latest.mode,
          battery: latest.battery,
          charging: false,
          net: 'cell',
          simSlots: [true, false],
          ts: latest.ts
        };
      }
      device.lastState.lat = latest.lat;
      device.lastState.lng = latest.lng;
      device.lastState.acc = latest.acc;
      device.lastState.ts = latest.ts;
      device.lastState.battery = latest.battery;
      device.lastState.mode = latest.mode;
      device.lastSeenAt = new Date();
      await device.save();

      for (const pt of insertedPoints) {
        broadcastLive('location', pt.toObject(), device._id);
      }
    }

    res.json({ accepted: insertedPoints.length });
  } catch (err: any) {
    logger.error({ err: err.message }, 'Location batch ingest failed');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 4. POST /v1/device/events - Security events ingestion
deviceRouter.post('/events', requireDeviceAuth, async (req: Request, res: Response) => {
  try {
    const device: DeviceDoc = (req as any).device;
    const { events } = req.body;

    if (!Array.isArray(events) || events.length === 0) {
      return res.status(400).json({ error: 'Array of events required' });
    }

    const now = Date.now();
    const insertedEvents = [];

    for (const e of events) {
      if (!e.id || !e.type) continue;

      const existing = await Event.findById(e.id);
      if (existing) continue;

      const evt = new Event({
        _id: e.id,
        deviceId: device._id,
        type: e.type,
        severity: e.severity || 'info',
        ts: e.ts || now,
        recvTs: now,
        data: e.data || {},
        acknowledged: false
      });

      await evt.save();
      insertedEvents.push(evt);

      broadcastLive('event', evt.toObject(), device._id);

      // Trigger Telegram notification for high/critical events
      if (evt.severity === 'critical' || evt.severity === 'high') {
        await sendTelegramAlert({
          type: evt.type,
          severity: evt.severity,
          deviceId: device._id,
          deviceName: device.name,
          mode: device.lastState?.mode || 'OUTSIDE',
          battery: e.data?.battery ?? device.lastState?.battery ?? 0,
          lat: e.data?.lat ?? device.lastState?.lat,
          lng: e.data?.lng ?? device.lastState?.lng,
          extra: e.data
        });
      }
    }

    res.json({ accepted: insertedEvents.length });
  } catch (err: any) {
    logger.error({ err: err.message }, 'Events ingest failed');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 5. POST /v1/device/media - Encrypted photo / audio upload
deviceRouter.post('/media', requireDeviceAuth, upload.single('file'), async (req: Request, res: Response) => {
  try {
    const device: DeviceDoc = (req as any).device;
    const file = req.file;

    if (!file) {
      return res.status(400).json({ error: 'Encrypted media blob file required' });
    }

    const { id, eventId, kind, cam, ts, sha256 } = req.body;
    const mediaId = id || uuidv4();

    if (!sha256) {
      return res.status(400).json({ error: 'Plaintext sha256 digest is required for integrity' });
    }

    // Deduplicate by UUID so retries are idempotent (TRD 1)
    const existing = await Media.findById(mediaId);
    if (existing) {
      return res.status(200).json({
        id: existing._id,
        size: existing.size,
        status: 'duplicate_ignored'
      });
    }

    // Save strictly outside public folder, named by UUID
    const storageKey = await storageService.save(mediaId, file.buffer);

    const media = new Media({
      _id: mediaId,
      deviceId: device._id,
      eventId: eventId || undefined,
      kind: kind || 'photo',
      cam: cam || undefined,
      ts: Number(ts) || Date.now(),
      size: file.size,
      sha256,
      storageKey,
      encAlg: 'sealed_box'
    });

    await media.save();

    // Broadcast media notification to dashboard without exposing internal paths
    broadcastLive(
      'media',
      {
        _id: media._id,
        deviceId: media.deviceId,
        eventId: media.eventId,
        kind: media.kind,
        cam: media.cam,
        ts: media.ts,
        size: media.size,
        sha256: media.sha256,
        encAlg: media.encAlg
      },
      device._id
    );

    res.status(201).json({
      id: media._id,
      size: media.size,
      status: 'stored'
    });
  } catch (err: any) {
    logger.error({ err: err.message }, 'Media upload failed');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 6. GET /v1/device/commands - Fetch pending commands (called after FCM wake-up)
deviceRouter.get('/commands', requireDeviceAuth, async (req: Request, res: Response) => {
  try {
    const device: DeviceDoc = (req as any).device;

    const commands = await Command.find({
      deviceId: device._id,
      status: { $in: ['queued', 'sent'] },
      expiresAt: { $gt: new Date() }
    }).sort({ createdAt: 1 });

    for (const cmd of commands) {
      if (cmd.status === 'queued') {
        cmd.status = 'sent';
        cmd.sentAt = new Date();
        await cmd.save();
        broadcastLive('command', cmd.toObject(), device._id);
      }
    }

    res.json({
      commands: commands.map((c) => ({
        id: c._id,
        type: c.type,
        params: c.params
      }))
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 7. POST /v1/device/commands/:id/ack - Command received by phone
deviceRouter.post('/commands/:id/ack', requireDeviceAuth, async (req: Request, res: Response) => {
  try {
    const device: DeviceDoc = (req as any).device;
    const cmd = await Command.findOne({ _id: req.params.id, deviceId: device._id });

    if (!cmd) {
      return res.status(404).json({ error: 'Command not found' });
    }

    cmd.status = 'acked';
    cmd.ackAt = new Date();
    await cmd.save();

    broadcastLive('command', cmd.toObject(), device._id);
    res.json({ success: true, status: cmd.status });
  } catch (err: any) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 8. POST /v1/device/commands/:id/result - Command execution completed
deviceRouter.post('/commands/:id/result', requireDeviceAuth, async (req: Request, res: Response) => {
  try {
    const device: DeviceDoc = (req as any).device;
    const { status, result } = req.body;
    const cmd = await Command.findOne({ _id: req.params.id, deviceId: device._id });

    if (!cmd) {
      return res.status(404).json({ error: 'Command not found' });
    }

    cmd.status = status === 'failed' ? 'failed' : 'done';
    cmd.doneAt = new Date();
    cmd.result = result || {};
    await cmd.save();

    broadcastLive('command', cmd.toObject(), device._id);
    res.json({ success: true, status: cmd.status });
  } catch (err: any) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 9. GET /v1/device/config - Fetch latest geofence zones & config
deviceRouter.get('/config', requireDeviceAuth, async (req: Request, res: Response) => {
  try {
    const device: DeviceDoc = (req as any).device;
    const zones = await Zone.find({ deviceId: device._id });

    res.json({
      config: device.config,
      zones: zones.map((z) => ({
        id: z._id,
        name: z.name,
        kind: z.kind,
        lat: z.lat,
        lng: z.lng,
        radiusM: z.radiusM,
        wifiBssids: z.wifiBssids
      }))
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Internal server error' });
  }
});
