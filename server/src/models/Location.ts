import mongoose, { Schema } from 'mongoose';

export interface ILocation {
  _id: string; // UUID from client
  deviceId: string;
  ts: number; // Client timestamp (epoch ms)
  recvTs: number; // Server reception timestamp
  tsSkewMs?: number; // |recvTs - ts| if > 5 min
  skewFlagged?: boolean;
  lat: number;
  lng: number;
  acc?: number; // Accuracy in meters
  speed?: number; // Speed in m/s
  bearing?: number; // Heading in degrees
  provider: string; // 'fused', 'gps', 'network'
  mode: 'HOME' | 'OUTSIDE' | 'ALARM' | 'LOST';
  battery: number;
}

const LocationSchema = new Schema<ILocation>(
  {
    _id: { type: String, required: true },
    deviceId: { type: String, required: true, index: true },
    ts: { type: Number, required: true },
    recvTs: { type: Number, required: true, default: () => Date.now() },
    tsSkewMs: { type: Number },
    skewFlagged: { type: Boolean, default: false },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    acc: { type: Number },
    speed: { type: Number },
    bearing: { type: Number },
    provider: { type: String, default: 'fused' },
    mode: { type: String, enum: ['HOME', 'OUTSIDE', 'ALARM', 'LOST'], default: 'OUTSIDE' },
    battery: { type: Number, required: true }
  },
  { _id: false, timestamps: true }
);

LocationSchema.index({ deviceId: 1, ts: -1 });

export const Location = mongoose.model<ILocation>('Location', LocationSchema);
