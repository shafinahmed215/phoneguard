import mongoose, { Schema } from 'mongoose';

export interface IMedia {
  _id: string; // UUID from client (mediaId)
  deviceId: string;
  eventId?: string;
  kind: 'photo' | 'audio';
  cam?: 'front' | 'back';
  ts: number;
  size: number;
  sha256: string; // Plaintext SHA-256 for verification
  storageKey: string; // File name (UUID) on disk or S3 key
  encAlg: 'sealed_box';
}

const MediaSchema = new Schema<IMedia>(
  {
    _id: { type: String, required: true },
    deviceId: { type: String, required: true, index: true },
    eventId: { type: String, index: true },
    kind: { type: String, enum: ['photo', 'audio'], default: 'photo' },
    cam: { type: String, enum: ['front', 'back'] },
    ts: { type: Number, required: true },
    size: { type: Number, required: true },
    sha256: { type: String, required: true },
    storageKey: { type: String, required: true },
    encAlg: { type: String, default: 'sealed_box' }
  },
  { _id: false, timestamps: true }
);

MediaSchema.index({ deviceId: 1, ts: -1 });

export const Media = mongoose.model<IMedia>('Media', MediaSchema);
