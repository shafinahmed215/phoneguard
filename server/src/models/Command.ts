import mongoose, { Schema } from 'mongoose';

export type CommandType =
  | 'LOCATE_NOW'
  | 'LIVE_START'
  | 'LIVE_STOP'
  | 'SET_LOST'
  | 'CLEAR_LOST'
  | 'STAND_DOWN'
  | 'PHOTO'
  | 'RING'
  | 'LOCK'
  | 'AUDIO'
  | 'SET_CONFIG';

export type CommandStatus = 'queued' | 'sent' | 'acked' | 'done' | 'failed' | 'expired';

export interface ICommand {
  _id: string; // UUID
  deviceId: string;
  type: CommandType;
  params?: Record<string, any>;
  status: CommandStatus;
  createdAt: Date;
  expiresAt: Date;
  sentAt?: Date;
  lastFcmSentAt?: Date;
  ackAt?: Date;
  doneAt?: Date;
  result?: Record<string, any>;
}

const CommandSchema = new Schema<ICommand>(
  {
    _id: { type: String, required: true },
    deviceId: { type: String, required: true, index: true },
    type: { type: String, required: true },
    params: { type: Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['queued', 'sent', 'acked', 'done', 'failed', 'expired'],
      default: 'queued',
      index: true
    },
    createdAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true, index: true },
    sentAt: { type: Date },
    lastFcmSentAt: { type: Date },
    ackAt: { type: Date },
    doneAt: { type: Date },
    result: { type: Schema.Types.Mixed }
  },
  { _id: false, timestamps: true }
);

CommandSchema.index({ deviceId: 1, createdAt: -1 });

export const Command = mongoose.model<ICommand>('Command', CommandSchema);
