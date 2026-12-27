import crypto from 'crypto';
import argon2 from 'argon2';
import { authenticator } from 'otplib';

export async function hashPassword(password: string): Promise<string> {
  return await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3
  });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export function generateDeviceToken(): { rawToken: string; tokenHash: string } {
  // 256 bits of entropy
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateTotpSecret(): { secret: string; otpauth: string } {
  const secret = authenticator.generateSecret();
  const otpauth = authenticator.keyuri('admin', 'PhoneGuard', secret);
  return { secret, otpauth };
}

export function verifyTotpToken(secret: string, token: string): boolean {
  return authenticator.check(token, secret);
}

export function generateBackupCodes(count = 10): { codes: string[]; hashes: string[] } {
  const codes: string[] = [];
  const hashes: string[] = [];

  for (let i = 0; i < count; i++) {
    // 8-character alphanumeric code in format XXXX-XXXX
    const p1 = crypto.randomBytes(2).toString('hex').toUpperCase();
    const p2 = crypto.randomBytes(2).toString('hex').toUpperCase();
    const code = `${p1}-${p2}`;
    codes.push(code);
    hashes.push(hashToken(code));
  }

  return { codes, hashes };
}
