import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} from '@simplewebauthn/server';
import { Admin, IAdmin } from '../models/Admin.js';
import { PairingCode } from '../models/PairingCode.js';
import { Audit } from '../models/Audit.js';
import {
  hashPassword,
  verifyPassword,
  generateTotpSecret,
  verifyTotpToken,
  generateBackupCodes,
  hashToken
} from '../services/crypto.js';
import { config } from '../config.js';
import { logger } from '../services/logger.js';
import qrcode from 'qrcode';

export const authRouter = Router();

// Short-lived WebAuthn challenge store (challengeKey -> { challenge, expiresAt })
const webAuthnChallenges = new Map<string, { challenge: string; expiresAt: number }>();

function setChallenge(key: string, challenge: string) {
  webAuthnChallenges.set(key, { challenge, expiresAt: Date.now() + 5 * 60 * 1000 });
}

function consumeChallenge(key: string): string | null {
  const entry = webAuthnChallenges.get(key);
  webAuthnChallenges.delete(key);
  if (!entry || entry.expiresAt < Date.now()) return null;
  return entry.challenge;
}

function getRpConfig(req: Request): { rpID: string; origins: string[] } {
  const publicUrl = new URL(config.PUBLIC_URL);
  const origins = [publicUrl.origin];
  const reqOrigin = req.headers.origin;
  if (config.isDev && reqOrigin && !origins.includes(reqOrigin)) {
    origins.push(reqOrigin);
  }
  const hostHeader = req.headers.host?.split(':')[0];
  const rpID = config.isDev && hostHeader ? hostHeader : publicUrl.hostname;
  return { rpID, origins };
}

function issueSessionCookies(res: Response, token: string): string {
  const csrfToken = crypto.randomBytes(16).toString('hex');
  res.cookie('pg_token', token, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'strict',
    maxAge: 12 * 60 * 60 * 1000
  });
  res.cookie('pg_csrf', csrfToken, {
    httpOnly: false,
    secure: config.isProd,
    sameSite: 'strict',
    maxAge: 12 * 60 * 60 * 1000
  });
  return csrfToken;
}

export function requireCsrf(req: Request, res: Response, next: NextFunction) {
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) return next();

  // Bearer token API calls are not vulnerable to cookie CSRF
  if (req.headers.authorization?.startsWith('Bearer ')) {
    return next();
  }

  // If authenticated via cookie, verify double-submit CSRF header when pg_csrf cookie is present
  const cookieCsrf = req.cookies?.pg_csrf;
  const headerCsrf = req.headers['x-csrf-token'];
  if (req.cookies?.pg_token && cookieCsrf && headerCsrf !== cookieCsrf) {
    return res.status(403).json({ error: 'Invalid or missing CSRF token' });
  }
  next();
}

// Middleware: Authenticate Admin from JWT Cookie or Authorization header
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token =
    req.cookies?.pg_token ||
    req.headers.authorization?.replace('Bearer ', '');

  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Authentication required' });
  }

  try {
    const payload = jwt.verify(token, config.SESSION_SECRET) as { adminId: string; email: string };
    const admin = await Admin.findById(payload.adminId);
    if (!admin) {
      return res.status(401).json({ error: 'Admin account not found' });
    }
    (req as any).admin = admin;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session token' });
  }
}

// 1. Initial Admin Registration
authRouter.post('/auth/register', async (req: Request, res: Response) => {
  try {
    const { email, password, e2eePublicKey } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const existing = await Admin.findOne();
    if (existing) {
      return res.status(403).json({ error: 'Admin account already registered. Only single-tenant owner allowed.' });
    }

    const passwordHash = await hashPassword(password);
    const { secret: totpSecret, otpauth } = generateTotpSecret();
    const { codes: backupCodes, hashes: backupCodeHashes } = generateBackupCodes(10);

    const admin = new Admin({
      email,
      passwordHash,
      totpSecretEnc: totpSecret,
      totpEnabled: false,
      backupCodeHashes,
      e2eePublicKey: e2eePublicKey || ''
    });

    await admin.save();

    await Audit.create({
      _id: uuidv4(),
      adminId: admin._id,
      action: 'ADMIN_REGISTERED',
      ip: req.ip || '127.0.0.1',
      meta: { email }
    });

    const token = jwt.sign({ adminId: admin._id, email: admin.email }, config.SESSION_SECRET, {
      expiresIn: '12h'
    });

    const csrfToken = issueSessionCookies(res, token);

    const qrCodeDataUrl = await qrcode.toDataURL(otpauth);

    res.status(201).json({
      message: 'Admin registered successfully',
      token,
      csrfToken,
      backupCodes,
      totp: {
        secret: totpSecret,
        qrCode: qrCodeDataUrl
      }
    });
  } catch (err: any) {
    logger.error({ err: err.message }, 'Registration failed');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 2. Admin Login
authRouter.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const { email, password, totpCode, backupCode, e2eePublicKey } = req.body;

    const admin = await Admin.findOne({ email: email?.toLowerCase() });
    if (!admin || !admin.passwordHash) {
      return res.status(401).json({ error: 'Invalid email or credentials' });
    }

    // Lockout check (TRD 6.1)
    if (admin.lockoutUntil && admin.lockoutUntil.getTime() > Date.now()) {
      const minutesLeft = Math.ceil((admin.lockoutUntil.getTime() - Date.now()) / 60000);
      return res.status(429).json({
        error: `Account temporarily locked after repeated failures. Retry in ${minutesLeft} min.`
      });
    }

    const passwordValid = await verifyPassword(admin.passwordHash, password);
    if (!passwordValid) {
      admin.failedLoginAttempts = (admin.failedLoginAttempts || 0) + 1;
      if (admin.failedLoginAttempts >= 5) {
        admin.lockoutUntil = new Date(Date.now() + 15 * 60 * 1000);
      }
      await admin.save();
      await Audit.create({
        _id: uuidv4(),
        adminId: admin._id,
        action: 'LOGIN_FAILED',
        ip: req.ip || '127.0.0.1',
        meta: { reason: 'invalid_password', attempts: admin.failedLoginAttempts }
      });
      return res.status(401).json({ error: 'Invalid password' });
    }

    // Check TOTP if enabled
    if (admin.totpEnabled) {
      if (!totpCode && !backupCode) {
        return res.status(403).json({ error: 'TOTP code or backup code required', requiresTotp: true });
      }

      if (totpCode) {
        const valid = verifyTotpToken(admin.totpSecretEnc!, totpCode);
        if (!valid) {
          admin.failedLoginAttempts = (admin.failedLoginAttempts || 0) + 1;
          if (admin.failedLoginAttempts >= 5) {
            admin.lockoutUntil = new Date(Date.now() + 15 * 60 * 1000);
          }
          await admin.save();
          await Audit.create({
            _id: uuidv4(),
            adminId: admin._id,
            action: 'LOGIN_FAILED',
            ip: req.ip || '127.0.0.1',
            meta: { reason: 'invalid_totp' }
          });
          return res.status(401).json({ error: 'Invalid TOTP authenticator code' });
        }
      } else if (backupCode) {
        const inputHash = hashToken(backupCode.trim().toUpperCase());
        const codeIndex = admin.backupCodeHashes.indexOf(inputHash);
        if (codeIndex === -1) {
          return res.status(401).json({ error: 'Invalid backup code' });
        }
        // Burn single-use backup code
        admin.backupCodeHashes.splice(codeIndex, 1);
      }
    }

    admin.failedLoginAttempts = 0;
    admin.lockoutUntil = undefined;
    // Update public encryption key if provided during session
    if (e2eePublicKey && e2eePublicKey !== admin.e2eePublicKey) {
      admin.e2eePublicKey = e2eePublicKey;
    }
    await admin.save();

    const token = jwt.sign({ adminId: admin._id, email: admin.email }, config.SESSION_SECRET, {
      expiresIn: '12h'
    });

    const csrfToken = issueSessionCookies(res, token);

    await Audit.create({
      _id: uuidv4(),
      adminId: admin._id,
      action: 'LOGIN_SUCCESS',
      ip: req.ip || '127.0.0.1'
    });

    res.json({
      message: 'Login successful',
      token,
      csrfToken,
      admin: {
        email: admin.email,
        totpEnabled: admin.totpEnabled,
        e2eePublicKey: admin.e2eePublicKey,
        backupCodesRemaining: admin.backupCodeHashes.length
      }
    });
  } catch (err: any) {
    logger.error({ err: err.message }, 'Login failed');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 3. Current Session & CSRF Token
authRouter.get('/auth/me', requireAuth, async (req: Request, res: Response) => {
  const admin: IAdmin = (req as any).admin;
  if (!req.cookies?.pg_csrf) {
    res.cookie('pg_csrf', crypto.randomBytes(16).toString('hex'), {
      httpOnly: false,
      secure: config.isProd,
      sameSite: 'strict',
      maxAge: 12 * 60 * 60 * 1000
    });
  }
  res.json({
    email: admin.email,
    totpEnabled: admin.totpEnabled,
    e2eePublicKey: admin.e2eePublicKey,
    backupCodesRemaining: admin.backupCodeHashes.length,
    passkeyCount: admin.passkeys?.length || 0
  });
});

// 3b. TOTP 2FA Management (TRD 4.3 / 6.4)
authRouter.post('/auth/totp/setup', requireAuth, requireCsrf, async (req: Request, res: Response) => {
  const admin: IAdmin = (req as any).admin;
  const { secret, otpauth } = admin.totpSecretEnc
    ? {
        secret: admin.totpSecretEnc,
        otpauth: `otpauth://totp/PhoneGuard:${encodeURIComponent(admin.email)}?secret=${admin.totpSecretEnc}&issuer=PhoneGuard`
      }
    : generateTotpSecret();

  if (!admin.totpSecretEnc) {
    admin.totpSecretEnc = secret;
    await admin.save();
  }

  const qrCode = await qrcode.toDataURL(otpauth);
  res.json({ secret, qrCode, totpEnabled: admin.totpEnabled });
});

authRouter.post('/auth/totp/enable', requireAuth, requireCsrf, async (req: Request, res: Response) => {
  const admin: IAdmin = (req as any).admin;
  const { code } = req.body;
  if (!code || !admin.totpSecretEnc) {
    return res.status(400).json({ error: 'Verification code is required' });
  }
  if (!verifyTotpToken(admin.totpSecretEnc, String(code).trim())) {
    return res.status(400).json({ error: 'Invalid authenticator code' });
  }
  admin.totpEnabled = true;
  await admin.save();
  await Audit.create({
    _id: uuidv4(),
    adminId: admin._id,
    action: 'TOTP_ENABLED',
    ip: req.ip || '127.0.0.1'
  });
  res.json({ success: true, totpEnabled: true });
});

authRouter.post('/auth/totp/disable', requireAuth, requireCsrf, async (req: Request, res: Response) => {
  const admin: IAdmin = (req as any).admin;
  const { password } = req.body;
  if (!password || !admin.passwordHash || !(await verifyPassword(admin.passwordHash, password))) {
    return res.status(401).json({ error: 'Valid password required to disable 2FA' });
  }
  admin.totpEnabled = false;
  await admin.save();
  await Audit.create({
    _id: uuidv4(),
    adminId: admin._id,
    action: 'TOTP_DISABLED',
    ip: req.ip || '127.0.0.1'
  });
  res.json({ success: true, totpEnabled: false });
});

authRouter.post('/auth/backup-codes/regenerate', requireAuth, requireCsrf, async (req: Request, res: Response) => {
  const admin: IAdmin = (req as any).admin;
  const { password } = req.body;
  if (!password || !admin.passwordHash || !(await verifyPassword(admin.passwordHash, password))) {
    return res.status(401).json({ error: 'Valid password required to regenerate backup codes' });
  }
  const { codes, hashes } = generateBackupCodes(10);
  admin.backupCodeHashes = hashes;
  await admin.save();
  await Audit.create({
    _id: uuidv4(),
    adminId: admin._id,
    action: 'BACKUP_CODES_REGENERATED',
    ip: req.ip || '127.0.0.1'
  });
  res.json({ backupCodes: codes });
});

// 3c. WebAuthn Passkeys (TRD 4.3 / 6.4)
authRouter.get('/auth/passkeys', requireAuth, async (req: Request, res: Response) => {
  const admin: IAdmin = (req as any).admin;
  res.json(
    (admin.passkeys || []).map((pk) => ({
      credentialID: pk.credentialID,
      label: pk.label || 'Laptop Passkey',
      counter: pk.counter,
      createdAt: pk.createdAt
    }))
  );
});

authRouter.post('/auth/passkey/register-options', requireAuth, requireCsrf, async (req: Request, res: Response) => {
  const admin: IAdmin = (req as any).admin;
  const { rpID } = getRpConfig(req);
  const options = await generateRegistrationOptions({
    rpName: 'PhoneGuard Command Center',
    rpID,
    userID: String(admin._id),
    userName: admin.email,
    attestationType: 'none',
    excludeCredentials: (admin.passkeys || []).map((pk) => ({
      id: Buffer.from(pk.credentialID, 'base64url'),
      type: 'public-key',
      transports: pk.transports as any
    })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred'
    }
  });
  setChallenge(`reg:${admin._id}`, options.challenge);
  res.json(options);
});

authRouter.post('/auth/passkey/register-verify', requireAuth, requireCsrf, async (req: Request, res: Response) => {
  const admin: IAdmin = (req as any).admin;
  const { response, label } = req.body;
  const expectedChallenge = consumeChallenge(`reg:${admin._id}`);
  if (!expectedChallenge) {
    return res.status(400).json({ error: 'Passkey challenge expired or missing' });
  }

  const { rpID, origins } = getRpConfig(req);
  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge,
    expectedOrigin: origins,
    expectedRPID: rpID,
    requireUserVerification: false
  });

  if (!verification.verified || !verification.registrationInfo) {
    return res.status(400).json({ error: 'Passkey registration verification failed' });
  }

  const { credentialID, credentialPublicKey, counter } = verification.registrationInfo;
  const idStr = Buffer.from(credentialID).toString('base64url');
  const pubKeyStr = Buffer.from(credentialPublicKey).toString('base64url');

  admin.passkeys.push({
    credentialID: idStr,
    credentialPublicKey: pubKeyStr,
    counter,
    transports: response?.response?.transports || [],
    label: label || 'Laptop Passkey',
    createdAt: new Date()
  });
  await admin.save();

  await Audit.create({
    _id: uuidv4(),
    adminId: admin._id,
    action: 'PASSKEY_REGISTERED',
    ip: req.ip || '127.0.0.1',
    meta: { credentialID: idStr, label }
  });

  res.json({ verified: true, credentialID: idStr });
});

authRouter.post('/auth/passkey/login-options', async (req: Request, res: Response) => {
  const { email } = req.body || {};
  const admin = email ? await Admin.findOne({ email: email.toLowerCase() }) : await Admin.findOne();
  if (!admin || !admin.passkeys || admin.passkeys.length === 0) {
    return res.status(404).json({ error: 'No passkeys registered for this account' });
  }

  const { rpID } = getRpConfig(req);
  const options = await generateAuthenticationOptions({
    rpID,
    allowCredentials: admin.passkeys.map((pk) => ({
      id: Buffer.from(pk.credentialID, 'base64url'),
      type: 'public-key',
      transports: pk.transports as any
    })),
    userVerification: 'preferred'
  });

  setChallenge(`auth:${admin._id}`, options.challenge);
  res.json({ options, adminId: String(admin._id) });
});

authRouter.post('/auth/passkey/login-verify', async (req: Request, res: Response) => {
  const { adminId, response, e2eePublicKey } = req.body;
  const admin = adminId ? await Admin.findById(adminId) : await Admin.findOne();
  if (!admin) {
    return res.status(401).json({ error: 'Admin account not found' });
  }

  const expectedChallenge = consumeChallenge(`auth:${admin._id}`);
  if (!expectedChallenge) {
    return res.status(400).json({ error: 'Passkey login challenge expired or missing' });
  }

  const passkey = admin.passkeys.find((pk) => pk.credentialID === response?.id);
  if (!passkey) {
    return res.status(401).json({ error: 'Passkey credential not recognized' });
  }

  const { rpID, origins } = getRpConfig(req);
  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: origins,
    expectedRPID: rpID,
    authenticator: {
      credentialID: Buffer.from(passkey.credentialID, 'base64url'),
      credentialPublicKey: Buffer.from(passkey.credentialPublicKey, 'base64url'),
      counter: passkey.counter,
      transports: passkey.transports as any
    },
    requireUserVerification: false
  });

  if (!verification.verified) {
    return res.status(401).json({ error: 'Passkey verification failed' });
  }

  passkey.counter = verification.authenticationInfo.newCounter;
  if (e2eePublicKey && e2eePublicKey !== admin.e2eePublicKey) {
    admin.e2eePublicKey = e2eePublicKey;
  }
  await admin.save();

  const token = jwt.sign({ adminId: admin._id, email: admin.email }, config.SESSION_SECRET, {
    expiresIn: '12h'
  });
  const csrfToken = issueSessionCookies(res, token);

  await Audit.create({
    _id: uuidv4(),
    adminId: admin._id,
    action: 'LOGIN_SUCCESS_PASSKEY',
    ip: req.ip || '127.0.0.1'
  });

  res.json({
    message: 'Passkey login successful',
    token,
    csrfToken,
    admin: {
      email: admin.email,
      totpEnabled: admin.totpEnabled,
      e2eePublicKey: admin.e2eePublicKey,
      backupCodesRemaining: admin.backupCodeHashes.length
    }
  });
});

authRouter.delete('/auth/passkeys/:id', requireAuth, requireCsrf, async (req: Request, res: Response) => {
  const admin: IAdmin = (req as any).admin;
  admin.passkeys = (admin.passkeys || []).filter((pk) => pk.credentialID !== req.params.id);
  await admin.save();
  res.json({ success: true });
});

// 4. Update Public Encryption Key
authRouter.put('/auth/key', requireAuth, requireCsrf, async (req: Request, res: Response) => {
  const admin: IAdmin = (req as any).admin;
  const { e2eePublicKey } = req.body;
  if (!e2eePublicKey) {
    return res.status(400).json({ error: 'e2eePublicKey is required' });
  }
  admin.e2eePublicKey = e2eePublicKey;
  await admin.save();
  res.json({ success: true, e2eePublicKey });
});

// 5. Logout
authRouter.post('/auth/logout', (req: Request, res: Response) => {
  res.clearCookie('pg_token');
  res.clearCookie('pg_csrf');
  res.json({ success: true, message: 'Logged out successfully' });
});

// 6. Pairing Code Generation (Generates QR payload for phone)
authRouter.post('/pairing/code', requireAuth, requireCsrf, async (req: Request, res: Response) => {
  const admin: IAdmin = (req as any).admin;

  if (!admin.e2eePublicKey) {
    return res.status(400).json({
      error: 'Laptop public encryption key not found. Please initialize your encryption key first.'
    });
  }

  // 6-digit uppercase alphanumeric code
  const code = Math.random().toString(36).substring(2, 8).toUpperCase();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes validity

  await PairingCode.create({
    code,
    e2eePublicKey: admin.e2eePublicKey,
    expiresAt,
    used: false
  });

  const payload = {
    url: config.PUBLIC_URL,
    code,
    e2eePublicKey: admin.e2eePublicKey
  };

  const qrDataUrl = await qrcode.toDataURL(JSON.stringify(payload));

  await Audit.create({
    _id: uuidv4(),
    adminId: admin._id,
    action: 'PAIRING_CODE_GENERATED',
    ip: req.ip || '127.0.0.1',
    meta: { code }
  });

  res.json({
    code,
    expiresAt,
    qrDataUrl,
    payload
  });
});
