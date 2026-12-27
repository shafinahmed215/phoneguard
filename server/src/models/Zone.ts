import mongoose, { Schema } from 'mongoose';

export interface IZone {
  _id: string; // UUID
  deviceId: string;
  name: string;
  kind: 'home' | 'safe' | 'work' | 'campus';
  lat: number;
  lng: number;
  radiusM: number;
  wifiBssids: string[];
}

const ZoneSchema = new Schema<IZone>(
  {
    _id: { type: String, required: true },
    deviceId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    kind: { type: String, enum: ['home', 'safe', 'work', 'campus'], default: 'home' },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    radiusM: { type: Number, required: true, default: 100 },
    wifiBssids: { type: [String], default: [] }
  },
  { _id: false, timestamps: true }
);

export const Zone = mongoose.model<IZone>('Zone', ZoneSchema);
