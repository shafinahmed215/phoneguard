import mongoose, { Schema } from 'mongoose';

export type EventSeverity = 'critical' | 'high' | 'medium' | 'info';

export type EventType =
  | 'SNATCH_DETECTED'
  | 'SIM_CHANGED'
  | 'UNLOCK_FAILED'
  | 'SHUTDOWN'
  | 'BATTERY_CHECKPOINT'
  | 'ADMIN_REMOVED'
  | 'PERMISSION_LOST'
  | 'MODE_CHANGED'
  | 'COMMAND_DONE'
  | 'device_silent'
  | 'device_back';

export interface IEvent {
  _id: string; // UUID from client
  deviceId: string;
  type: EventType | string;
  severity: EventSeverity;
  ts: number; // Client timestamp
  recvTs: number; // Server timestamp
  data: Record<string, any>;
  acknowledged: boolean;
}

const EventSchema = new Schema<IEvent>(
  {
    _id: { type: String, required: true },
    deviceId: { type: String, required: true, index: true },
    type: { type: String, required: true },
    severity: { type: String, enum: ['critical', 'high', 'medium', 'info'], default: 'info' },
    ts: { type: Number, required: true },
    recvTs: { type: Number, required: true, default: () => Date.now() },
    data: { type: Schema.Types.Mixed, default: {} },
    acknowledged: { type: Boolean, default: false }
  },
  { _id: false, timestamps: true }
);

EventSchema.index({ deviceId: 1, ts: -1 });
EventSchema.index({ severity: 1, ts: -1 });

export const Event = mongoose.model<IEvent>('Event', EventSchema);
