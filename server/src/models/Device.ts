import mongoose, { Schema, HydratedDocument } from 'mongoose';

export type OperatingMode = 'HOME' | 'OUTSIDE' | 'ALARM' | 'LOST';

export interface IDeviceState {
  mode: OperatingMode;
  battery: number;
  charging: boolean;
  net: string;
  carrier?: string;
  simSlots: boolean[];
  lat?: number;
  lng?: number;
  acc?: number;
  ts: number;
  selfCheck?: {
    bgLocation: boolean;
    batteryExempt: boolean;
    admin: boolean;
    camera: boolean;
    notif: boolean;
  };
  queueDepth?: number;
  appVersion?: string;
}

export interface IDeviceConfig {
  intervals: {
    homeHeartbeatSec: number;
    outsideLocationSec: number;
    outsideHeartbeatSec: number;
    alarmLocationSec: number;
  };
  thresholds: {
    snatchPeakG: number;
    snatchSustainedMps: number;
  };
  retention: {
    locationDays: number;
    mediaDays: number;
  };
  configVersion: number;
}

export interface IDevice {
  _id: string; // UUID
  name: string;
  model: string;
  osVersion: string;
  fcmToken?: string;
  tokenHash: string; // SHA-256 of bearer token
  revoked?: boolean;
  revokedAt?: Date;
  pairedAt: Date;
  lastSeenAt: Date;
  lastState?: IDeviceState;
  config: IDeviceConfig;
}

export type DeviceDoc = HydratedDocument<IDevice>;

const DeviceSchema = new Schema<IDevice>(
  {
    _id: { type: String, required: true },
    name: { type: String, default: 'OnePlus 10T' },
    model: { type: String, default: 'OnePlus 10T' },
    osVersion: { type: String, default: 'Android 14 (OxygenOS)' },
    fcmToken: { type: String },
    tokenHash: { type: String, required: true, index: true },
    revoked: { type: Boolean, default: false },
    revokedAt: { type: Date },
    pairedAt: { type: Date, default: Date.now },
    lastSeenAt: { type: Date, default: Date.now, index: true },
    lastState: {
      mode: { type: String, enum: ['HOME', 'OUTSIDE', 'ALARM', 'LOST'], default: 'HOME' },
      battery: { type: Number, default: 100 },
      charging: { type: Boolean, default: false },
      net: { type: String, default: 'wifi' },
      carrier: { type: String },
      simSlots: { type: [Boolean], default: [true, false] },
      lat: { type: Number },
      lng: { type: Number },
      acc: { type: Number },
      ts: { type: Number, default: () => Date.now() },
      selfCheck: {
        bgLocation: { type: Boolean, default: true },
        batteryExempt: { type: Boolean, default: true },
        admin: { type: Boolean, default: true },
        camera: { type: Boolean, default: true },
        notif: { type: Boolean, default: true }
      },
      queueDepth: { type: Number, default: 0 },
      appVersion: { type: String, default: '1.0.0' }
    },
    config: {
      intervals: {
        homeHeartbeatSec: { type: Number, default: 1800 },
        outsideLocationSec: { type: Number, default: 300 },
        outsideHeartbeatSec: { type: Number, default: 300 },
        alarmLocationSec: { type: Number, default: 15 }
      },
      thresholds: {
        snatchPeakG: { type: Number, default: 2.8 },
        snatchSustainedMps: { type: Number, default: 2.0 }
      },
      retention: {
        locationDays: { type: Number, default: 90 },
        mediaDays: { type: Number, default: 30 }
      },
      configVersion: { type: Number, default: 1 }
    }
  },
  { _id: false, timestamps: true }
);

export const Device = mongoose.model<IDevice>('Device', DeviceSchema);
