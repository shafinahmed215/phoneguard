import mongoose, { Schema } from 'mongoose';

export interface IAudit {
  _id: string; // UUID
  adminId?: string;
  action: string;
  ts: Date;
  ip: string;
  meta?: Record<string, any>;
}

const AuditSchema = new Schema<IAudit>(
  {
    _id: { type: String, required: true },
    adminId: { type: String, index: true },
    action: { type: String, required: true },
    ts: { type: Date, default: Date.now, index: true },
    ip: { type: String, default: '127.0.0.1' },
    meta: { type: Schema.Types.Mixed }
  },
  { _id: false, timestamps: true }
);

AuditSchema.index({ action: 1, ts: -1 });

export const Audit = mongoose.model<IAudit>('Audit', AuditSchema);
