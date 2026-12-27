import mongoose, { Schema, Document } from 'mongoose';

export interface IPairingCode extends Document {
  code: string;
  e2eePublicKey: string;
  expiresAt: Date;
  used: boolean;
  createdAt: Date;
}

const PairingCodeSchema = new Schema<IPairingCode>(
  {
    code: { type: String, required: true, unique: true, index: true },
    e2eePublicKey: { type: String, required: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } }, // Auto TTL index
    used: { type: Boolean, default: false }
  },
  { timestamps: true }
);

export const PairingCode = mongoose.model<IPairingCode>('PairingCode', PairingCodeSchema);
