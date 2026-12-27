import React, { useState, useEffect } from 'react';
import { useDevice } from '../context/DeviceContext.js';
import { useAuth } from '../context/AuthContext.js';
import { api } from '../services/api.js';
import { exportKeyBackup, importKeyBackup } from '../services/crypto.js';
import { startPasskeyRegistration } from '../services/webauthn.js';
import {
  Sliders,
  KeyRound,
  ShieldCheck,
  Save,
  Download,
  Upload,
  CheckCircle,
  Clock,
  RefreshCw,
  Fingerprint,
  Trash2,
  AlertTriangle
} from 'lucide-react';

export const SettingsView: React.FC = () => {
  const { activeDevice, refreshDevices, revokeActiveDevice } = useDevice();
  const { keyPair, user, refreshMe, reloadKeyPair } = useAuth();

  const [savingConfig, setSavingConfig] = useState(false);
  const [outsideSec, setOutsideSec] = useState(300);
  const [alarmSec, setAlarmSec] = useState(15);
  const [homeSec, setHomeSec] = useState(1800);
  const [snatchG, setSnatchG] = useState(2.8);
  const [snatchSpeed, setSnatchSpeed] = useState(2.0);
  const [locationDays, setLocationDays] = useState(90);
  const [mediaDays, setMediaDays] = useState(30);
  const [configSuccess, setConfigSuccess] = useState(false);

  // Key Backup States
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [backupJson, setBackupJson] = useState('');
  const [importJson, setImportJson] = useState('');
  const [importPassphrase, setImportPassphrase] = useState('');
  const [keyMessage, setKeyMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // TOTP & Passkey States
  const [totpSetup, setTotpSetup] = useState<{ secret: string; qrCode: string } | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [securityPassword, setSecurityPassword] = useState('');
  const [newBackupCodes, setNewBackupCodes] = useState<string[] | null>(null);
  const [passkeys, setPasskeys] = useState<Array<{ credentialID: string; label: string; counter: number; createdAt?: string }>>([]);
  const [passkeyLabel, setPasskeyLabel] = useState('Laptop Authenticator');
  const [securityMessage, setSecurityMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Revoke confirm
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  // Audit Logs
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  useEffect(() => {
    if (activeDevice?.config) {
      setOutsideSec(activeDevice.config.intervals?.outsideLocationSec || 300);
      setAlarmSec(activeDevice.config.intervals?.alarmLocationSec || 15);
      setHomeSec(activeDevice.config.intervals?.homeHeartbeatSec || 1800);
      setSnatchG(activeDevice.config.thresholds?.snatchPeakG || 2.8);
      setSnatchSpeed(activeDevice.config.thresholds?.snatchSustainedMps || 2.0);
      setLocationDays(activeDevice.config.retention?.locationDays || 90);
      setMediaDays(activeDevice.config.retention?.mediaDays || 30);
    }
  }, [activeDevice]);

  useEffect(() => {
    api.getAuditLogs().then(setAuditLogs).catch(() => {});
    api.getPasskeys().then(setPasskeys).catch(() => {});
  }, []);

  async function handleSaveConfig() {
    if (!activeDevice) return;
    setSavingConfig(true);
    setConfigSuccess(false);

    try {
      await api.updateConfig(activeDevice.id, {
        intervals: {
          outsideLocationSec: outsideSec,
          alarmLocationSec: alarmSec,
          homeHeartbeatSec: homeSec
        },
        thresholds: {
          snatchPeakG: snatchG,
          snatchSustainedMps: snatchSpeed
        },
        retention: {
          locationDays,
          mediaDays
        }
      });
      await refreshDevices();
      setConfigSuccess(true);
      setTimeout(() => setConfigSuccess(false), 3000);
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleExportKey() {
    if (!backupPassphrase || backupPassphrase.length < 8) {
      setKeyMessage({ ok: false, text: 'Passphrase must be at least 8 characters long.' });
      return;
    }
    try {
      const encryptedStr = await exportKeyBackup(backupPassphrase);
      setBackupJson(encryptedStr);
      setKeyMessage({ ok: true, text: 'Encrypted key backup generated! Save this JSON safely offline.' });
    } catch (err: any) {
      setKeyMessage({ ok: false, text: `Export failed: ${err.message}` });
    }
  }

  async function handleImportKey() {
    if (!importJson || !importPassphrase) {
      setKeyMessage({ ok: false, text: 'Provide both the backup JSON and your passphrase.' });
      return;
    }
    try {
      await importKeyBackup(importJson, importPassphrase);
      await reloadKeyPair();
      setKeyMessage({ ok: true, text: 'Cryptographic keypair restored and synced with server!' });
      setImportJson('');
      setImportPassphrase('');
    } catch (err: any) {
      setKeyMessage({ ok: false, text: `Restore failed: ${err.message}` });
    }
  }

  async function handleStartTotpSetup() {
    setSecurityMessage(null);
    try {
      const res = await api.setupTotp();
      setTotpSetup({ secret: res.secret, qrCode: res.qrCode });
    } catch (err: any) {
      setSecurityMessage({ ok: false, text: err.message });
    }
  }

  async function handleEnableTotp() {
    setSecurityMessage(null);
    try {
      await api.enableTotp(totpVerifyCode);
      setTotpSetup(null);
      setTotpVerifyCode('');
      await refreshMe();
      setSecurityMessage({ ok: true, text: 'TOTP Two-Factor Authentication is now enabled!' });
    } catch (err: any) {
      setSecurityMessage({ ok: false, text: err.message });
    }
  }

  async function handleDisableTotp() {
    setSecurityMessage(null);
    try {
      await api.disableTotp(securityPassword);
      setSecurityPassword('');
      await refreshMe();
      setSecurityMessage({ ok: true, text: 'TOTP 2FA disabled.' });
    } catch (err: any) {
      setSecurityMessage({ ok: false, text: err.message });
    }
  }

  async function handleRegenerateBackupCodes() {
    setSecurityMessage(null);
    try {
      const res = await api.regenerateBackupCodes(securityPassword);
      setNewBackupCodes(res.backupCodes);
      setSecurityPassword('');
      await refreshMe();
      setSecurityMessage({ ok: true, text: '10 fresh single-use backup codes generated. Print them immediately!' });
    } catch (err: any) {
      setSecurityMessage({ ok: false, text: err.message });
    }
  }

  async function handleRegisterPasskey() {
    setSecurityMessage(null);
    try {
      const options = await api.getPasskeyRegisterOptions();
      const attestation = await startPasskeyRegistration(options);
      await api.verifyPasskeyRegister(attestation, passkeyLabel.trim() || 'Laptop Passkey');
      const list = await api.getPasskeys();
      setPasskeys(list);
      await refreshMe();
      setSecurityMessage({ ok: true, text: 'Passkey registered for passwordless login!' });
    } catch (err: any) {
      setSecurityMessage({ ok: false, text: err.message || 'Passkey registration failed' });
    }
  }

  async function handleDeletePasskey(id: string) {
    try {
      await api.deletePasskey(id);
      setPasskeys((prev) => prev.filter((p) => p.credentialID !== id));
      await refreshMe();
    } catch (err: any) {
      setSecurityMessage({ ok: false, text: err.message });
    }
  }

  return (
    <div className="max-w-5xl mx-auto p-4 lg:p-6 space-y-6">
      {/* 1. Telemetry, Snatch & Retention */}
      <div className="bg-guard-card p-6 rounded-2xl border border-guard-border space-y-5">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-xl">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">Telemetry, Sensor Calibration &amp; Retention</h2>
            <p className="text-xs text-slate-400">
              Tune location tracking cadence, snatch detector thresholds, and server retention windows
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div className="p-3 bg-guard-dark rounded-xl border border-guard-border">
            <label className="text-[11px] font-mono text-slate-400 block mb-1">
              Outside Mode Interval (Seconds)
            </label>
            <input
              type="number"
              value={outsideSec}
              onChange={(e) => setOutsideSec(Number(e.target.value))}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200"
            />
            <span className="text-[10px] text-slate-500 mt-1 block">Default: 300s (5 min)</span>
          </div>

          <div className="p-3 bg-guard-dark rounded-xl border border-guard-border">
            <label className="text-[11px] font-mono text-slate-400 block mb-1">
              Alarm / Lost Mode Interval (Seconds)
            </label>
            <input
              type="number"
              value={alarmSec}
              onChange={(e) => setAlarmSec(Number(e.target.value))}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200"
            />
            <span className="text-[10px] text-slate-500 mt-1 block">Default: 15s (Aggressive)</span>
          </div>

          <div className="p-3 bg-guard-dark rounded-xl border border-guard-border">
            <label className="text-[11px] font-mono text-slate-400 block mb-1">
              Home Heartbeat (Seconds)
            </label>
            <input
              type="number"
              value={homeSec}
              onChange={(e) => setHomeSec(Number(e.target.value))}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200"
            />
            <span className="text-[10px] text-slate-500 mt-1 block">Default: 1800s (30 min)</span>
          </div>

          <div className="p-3 bg-guard-dark rounded-xl border border-guard-border">
            <label className="text-[11px] font-mono text-slate-400 block mb-1">
              Snatch Peak Spike Threshold (g-force)
            </label>
            <input
              type="number"
              step="0.1"
              value={snatchG}
              onChange={(e) => setSnatchG(Number(e.target.value))}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200"
            />
            <span className="text-[10px] text-slate-500 mt-1 block">Default: 2.8g spike</span>
          </div>

          <div className="p-3 bg-guard-dark rounded-xl border border-guard-border">
            <label className="text-[11px] font-mono text-slate-400 block mb-1">
              Snatch Sustained Escape Speed (m/s)
            </label>
            <input
              type="number"
              step="0.1"
              value={snatchSpeed}
              onChange={(e) => setSnatchSpeed(Number(e.target.value))}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-200"
            />
            <span className="text-[10px] text-slate-500 mt-1 block">Default: 2.0 m/s (~7 km/h)</span>
          </div>

          <div className="p-3 bg-guard-dark rounded-xl border border-guard-border grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-mono text-slate-400 block mb-1">Locations (Days)</label>
              <input
                type="number"
                value={locationDays}
                onChange={(e) => setLocationDays(Number(e.target.value))}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-2 text-slate-200"
              />
            </div>
            <div>
              <label className="text-[10px] font-mono text-slate-400 block mb-1">Media (Days)</label>
              <input
                type="number"
                value={mediaDays}
                onChange={(e) => setMediaDays(Number(e.target.value))}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-2 text-slate-200"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center space-x-3">
          <button
            onClick={handleSaveConfig}
            disabled={savingConfig || !activeDevice}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition flex items-center space-x-2 disabled:opacity-50"
          >
            {savingConfig ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save Device Settings</span>
          </button>
          {configSuccess && (
            <span className="text-xs text-emerald-400 flex items-center space-x-1">
              <CheckCircle className="w-4 h-4" />
              <span>Synced! Version incremented.</span>
            </span>
          )}
        </div>
      </div>

      {/* 2. Dashboard Security (Passkeys + TOTP + Backup Codes) */}
      <div className="bg-guard-card p-6 rounded-2xl border border-guard-border space-y-5">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-xl">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">Dashboard Authentication &amp; Passkeys</h2>
            <p className="text-xs text-slate-400">
              All auth factors live on your laptop or hardware key — never on the phone.
            </p>
          </div>
        </div>

        {securityMessage && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center space-x-2 ${
              securityMessage.ok
                ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                : 'bg-red-500/10 border-red-500/20 text-red-300'
            }`}
          >
            <CheckCircle className="w-4 h-4 flex-shrink-0" />
            <span>{securityMessage.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {/* WebAuthn Passkeys */}
          <div className="p-4 bg-guard-dark/60 rounded-xl border border-guard-border space-y-3">
            <h3 className="font-bold text-slate-200 flex items-center space-x-1.5">
              <Fingerprint className="w-4 h-4 text-purple-400" />
              <span>WebAuthn Passkeys ({passkeys.length})</span>
            </h3>
            <div className="flex space-x-2">
              <input
                type="text"
                value={passkeyLabel}
                onChange={(e) => setPasskeyLabel(e.target.value)}
                placeholder="Passkey label"
                className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200"
              />
              <button
                onClick={handleRegisterPasskey}
                className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg font-semibold transition"
              >
                Add Passkey
              </button>
            </div>
            <div className="space-y-1.5">
              {passkeys.map((pk) => (
                <div key={pk.credentialID} className="flex items-center justify-between bg-slate-900 p-2 rounded-lg border border-slate-800">
                  <div>
                    <span className="font-semibold text-slate-200 block">{pk.label}</span>
                    <span className="text-[10px] font-mono text-slate-500">ID: {pk.credentialID.slice(0, 18)}...</span>
                  </div>
                  <button
                    onClick={() => handleDeletePasskey(pk.credentialID)}
                    className="p-1 text-slate-500 hover:text-red-400 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* TOTP 2FA & Backup Codes */}
          <div className="p-4 bg-guard-dark/60 rounded-xl border border-guard-border space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-200">TOTP Authenticator (2FA)</h3>
              <span
                className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                  user?.totpEnabled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {user?.totpEnabled ? 'ENABLED' : 'DISABLED'}
              </span>
            </div>

            {!user?.totpEnabled ? (
              totpSetup ? (
                <div className="space-y-2 text-center">
                  <img src={totpSetup.qrCode} alt="TOTP QR" className="w-32 h-32 mx-auto rounded-lg bg-white p-1.5" />
                  <p className="text-[10px] font-mono text-slate-400 select-all">Secret: {totpSetup.secret}</p>
                  <div className="flex space-x-2">
                    <input
                      type="text"
                      maxLength={6}
                      placeholder="6-digit code"
                      value={totpVerifyCode}
                      onChange={(e) => setTotpVerifyCode(e.target.value)}
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-center font-mono text-white"
                    />
                    <button
                      onClick={handleEnableTotp}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-semibold"
                    >
                      Verify &amp; Enable
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={handleStartTotpSetup}
                  className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-semibold transition"
                >
                  Configure Laptop TOTP Authenticator
                </button>
              )
            ) : (
              <div className="space-y-2">
                <input
                  type="password"
                  placeholder="Enter password to manage TOTP / Backup codes"
                  value={securityPassword}
                  onChange={(e) => setSecurityPassword(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200"
                />
                <div className="flex space-x-2">
                  <button
                    onClick={handleRegenerateBackupCodes}
                    className="flex-1 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg font-semibold"
                  >
                    Regenerate Backup Codes
                  </button>
                  <button
                    onClick={handleDisableTotp}
                    className="px-3 py-1.5 bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/30 rounded-lg font-semibold"
                  >
                    Disable 2FA
                  </button>
                </div>
              </div>
            )}

            {newBackupCodes && (
              <div className="grid grid-cols-2 gap-1 font-mono text-[11px] text-blue-300 bg-slate-950 p-2.5 rounded-lg border border-slate-800 select-all">
                {newBackupCodes.map((c) => (
                  <div key={c}>{c}</div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Cryptographic Key Management */}
      <div className="bg-guard-card p-6 rounded-2xl border border-guard-border space-y-5">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-purple-500/10 text-purple-400 border border-purple-500/20 rounded-xl">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">E2E Cryptographic Key Management</h2>
            <p className="text-xs text-slate-400">
              Your browser holds the sole private key to decrypt stolen phone photos.
            </p>
          </div>
        </div>

        <div className="p-3 bg-guard-dark rounded-xl border border-guard-border text-xs space-y-1">
          <span className="text-[11px] uppercase font-mono text-slate-500 block">
            Laptop Public Key (Hex)
          </span>
          <p className="font-mono text-purple-300 break-all select-all">
            {keyPair?.publicKey || 'Loading keypair...'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 bg-guard-dark/60 rounded-xl border border-guard-border space-y-3 text-xs">
            <h3 className="font-bold text-slate-200 flex items-center space-x-1.5">
              <Download className="w-4 h-4 text-blue-400" />
              <span>Export Passphrase-Encrypted Key</span>
            </h3>
            <p className="text-slate-400 text-[11px]">
              Encrypts your private key with PBKDF2-SHA256 + XSalsa20-Poly1305 for offline backup.
            </p>
            <input
              type="password"
              placeholder="Enter strong passphrase (min 8 chars)"
              value={backupPassphrase}
              onChange={(e) => setBackupPassphrase(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-200"
            />
            <button
              onClick={handleExportKey}
              className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-semibold transition"
            >
              Generate Encrypted Backup String
            </button>
            {backupJson && (
              <textarea
                readOnly
                value={backupJson}
                rows={3}
                className="w-full bg-slate-950 font-mono text-[10px] text-emerald-300 p-2 rounded-lg border border-slate-800 select-all"
              />
            )}
          </div>

          <div className="p-4 bg-guard-dark/60 rounded-xl border border-guard-border space-y-3 text-xs">
            <h3 className="font-bold text-slate-200 flex items-center space-x-1.5">
              <Upload className="w-4 h-4 text-emerald-400" />
              <span>Restore Key from Backup</span>
            </h3>
            <p className="text-slate-400 text-[11px]">
              If accessing dashboard from a new laptop, import your backup string here.
            </p>
            <textarea
              placeholder="Paste encrypted backup JSON string"
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              rows={2}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-slate-200 font-mono text-[11px]"
            />
            <input
              type="password"
              placeholder="Enter your backup passphrase"
              value={importPassphrase}
              onChange={(e) => setImportPassphrase(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-200"
            />
            <button
              onClick={handleImportKey}
              className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-semibold transition"
            >
              Restore Private Key
            </button>
          </div>
        </div>

        {keyMessage && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center space-x-2 ${
              keyMessage.ok
                ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                : 'bg-red-500/10 border-red-500/20 text-red-300'
            }`}
          >
            <CheckCircle className="w-4 h-4 flex-shrink-0" />
            <span>{keyMessage.text}</span>
          </div>
        )}
      </div>

      {/* 4. Device Token Revocation */}
      {activeDevice && (
        <div className="bg-guard-card p-6 rounded-2xl border border-red-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-red-400 flex items-center space-x-2">
              <AlertTriangle className="w-4 h-4" />
              <span>Revoke Device Authorization ({activeDevice.name})</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Immediately invalidates this phone&apos;s bearer token while preserving existing trail and photo evidence.
            </p>
          </div>
          {confirmRevoke ? (
            <div className="flex items-center space-x-2">
              <button
                onClick={() => setConfirmRevoke(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  await revokeActiveDevice();
                  setConfirmRevoke(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs text-white font-bold"
              >
                Confirm Revoke
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmRevoke(true)}
              className="px-4 py-2 bg-red-600/15 hover:bg-red-600/25 border border-red-500/30 text-red-300 rounded-xl text-xs font-semibold transition"
            >
              Revoke Device Token
            </button>
          )}
        </div>
      )}

      {/* 5. Security Audit Trail */}
      <div className="bg-guard-card p-6 rounded-2xl border border-guard-border space-y-4">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-slate-700 text-slate-300 rounded-xl">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">Dashboard Audit Log</h2>
            <p className="text-xs text-slate-400">
              Cryptographic log of all logins, commands, exports, and security alterations
            </p>
          </div>
        </div>

        <div className="max-h-60 overflow-y-auto space-y-2">
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4">No audit logs available.</p>
          ) : (
            auditLogs.map((log) => (
              <div
                key={log._id}
                className="bg-guard-dark/80 p-2.5 rounded-xl border border-guard-border flex items-center justify-between text-xs"
              >
                <div>
                  <span className="font-mono font-bold text-slate-200 block">{log.action}</span>
                  <span className="text-[11px] font-mono text-slate-500">
                    IP: {log.ip} {log.meta ? `• ${JSON.stringify(log.meta)}` : ''}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  {new Date(log.ts).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
