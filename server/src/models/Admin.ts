import mongoose, { Schema, Document } from 'mongoose';

export interface IAdminPasskey {
  credentialID: string;
  credentialPublicKey: string;
  counter: number;
  transports?: string[];
  label?: string;
  createdAt?: Date;
}

export interface IAdmin extends Document {
  email: string;
  passwordHash?: string;
  totpSecretEnc?: string;
  totpEnabled: boolean;
  backupCodeHashes: string[];
  passkeys: IAdminPasskey[];
  e2eePublicKey?: string;
  failedLoginAttempts?: number;
  lockoutUntil?: Date;
  createdAt: Date;
}

const AdminSchema = new Schema<IAdmin>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String },
    totpSecretEnc: { type: String },
    totpEnabled: { type: Boolean, default: false },
    backupCodeHashes: { type: [String], default: [] },
    passkeys: [
      {
        credentialID: { type: String, required: true },
        credentialPublicKey: { type: String, required: true },
        counter: { type: Number, required: true, default: 0 },
        transports: { type: [String], default: [] },
        label: { type: String, default: 'Laptop Passkey' },
        createdAt: { type: Date, default: Date.now }
      }
    ],
    e2eePublicKey: { type: String },
    failedLoginAttempts: { type: Number, default: 0 },
    lockoutUntil: { type: Date }
  },
  { timestamps: true }
);

export const Admin = mongoose.model<IAdmin>('Admin', AdminSchema);
