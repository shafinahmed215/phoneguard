import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext.js';
import { ShieldAlert, Lock, Mail, CheckCircle, AlertCircle, Fingerprint } from 'lucide-react';

export const LoginView: React.FC = () => {
  const { login, loginWithPasskey, register } = useAuth();
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [backupCode, setBackupCode] = useState('');
  const [requiresTotp, setRequiresTotp] = useState(false);
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Setup completion data (for new registrations)
  const [setupData, setSetupData] = useState<{
    backupCodes: string[];
    totp: { secret: string; qrCode: string };
  } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (isRegister) {
        const res: any = await register({ email, password });
        if (res?.backupCodes) {
          setSetupData({ backupCodes: res.backupCodes, totp: res.totp });
        }
      } else {
        await login({
          email,
          password,
          totpCode: !useBackupCode ? totpCode : undefined,
          backupCode: useBackupCode ? backupCode : undefined
        });
      }
    } catch (err: any) {
      if (err.message?.includes('TOTP') || err.message?.includes('backup code')) {
        setRequiresTotp(true);
      }
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  async function handlePasskeySignIn() {
    setError(null);
    setLoading(true);
    try {
      await loginWithPasskey(email.trim() || undefined);
    } catch (err: any) {
      setError(err.message || 'Passkey sign-in failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-guard-dark flex items-center justify-center p-4 relative overflow-hidden">
      {/* Background ambient lighting */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md bg-guard-card border border-guard-border p-8 rounded-3xl shadow-2xl relative z-10">
        <div className="text-center mb-6">
          <div className="inline-flex p-3 rounded-2xl bg-blue-600/10 text-blue-500 border border-blue-500/20 mb-3">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-extrabold text-white tracking-tight">PhoneGuard Command Hub</h1>
          <p className="text-xs text-slate-400 mt-1">
            Zero-Trust Laptop Command Center for OnePlus 10T
          </p>
        </div>

        {setupData ? (
          <div className="space-y-4 animate-in fade-in">
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-xs text-emerald-300 flex items-center space-x-2">
              <CheckCircle className="w-4 h-4 flex-shrink-0" />
              <span>Admin account initialized! Save your backup credentials.</span>
            </div>

            <div className="bg-guard-dark p-4 rounded-xl border border-guard-border text-center">
              <p className="text-xs font-bold text-white mb-2">Authenticator App Setup (TOTP)</p>
              <img
                src={setupData.totp.qrCode}
                alt="TOTP QR Code"
                className="w-40 h-40 mx-auto rounded-lg bg-white p-2"
              />
              <p className="text-[11px] font-mono text-slate-400 mt-2 select-all">
                Key: {setupData.totp.secret}
              </p>
            </div>

            <div className="bg-guard-dark p-4 rounded-xl border border-guard-border">
              <p className="text-xs font-bold text-white mb-1">
                Printable Emergency Backup Codes (10 Single-Use)
              </p>
              <p className="text-[11px] text-slate-400 mb-2">
                Keep these printed off your phone. If your phone is stolen, use one to log in.
              </p>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-xs text-blue-400 font-bold select-all bg-slate-900 p-2.5 rounded-lg border border-slate-800">
                {setupData.backupCodes.map((code) => (
                  <div key={code}>{code}</div>
                ))}
              </div>
            </div>

            <button
              onClick={() => window.location.reload()}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition"
            >
              Enter Command Dashboard
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl text-xs flex items-center space-x-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label className="text-[11px] font-mono text-slate-400 block mb-1">Owner Email</label>
              <div className="relative">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="shafin@example.com"
                  className="w-full bg-slate-900 border border-guard-border rounded-xl px-3.5 py-2.5 text-xs text-white pl-9 focus:outline-none focus:border-blue-500"
                />
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-mono text-slate-400 block mb-1">Password</label>
              <div className="relative">
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full bg-slate-900 border border-guard-border rounded-xl px-3.5 py-2.5 text-xs text-white pl-9 focus:outline-none focus:border-blue-500"
                />
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {requiresTotp && (
              <div className="p-3 bg-guard-dark rounded-xl border border-guard-border space-y-2">
                <div className="flex justify-between items-center text-[11px]">
                  <span className="font-mono text-slate-400">
                    {useBackupCode ? 'Single-Use Backup Code' : '6-Digit Authenticator Code'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setUseBackupCode(!useBackupCode)}
                    className="text-blue-400 hover:underline"
                  >
                    {useBackupCode ? 'Use TOTP app' : 'Use Backup Code'}
                  </button>
                </div>

                {useBackupCode ? (
                  <input
                    type="text"
                    placeholder="XXXX-XXXX"
                    value={backupCode}
                    onChange={(e) => setBackupCode(e.target.value.toUpperCase())}
                    className="w-full bg-slate-900 border border-guard-border rounded-lg px-3 py-2 text-xs font-mono text-white text-center tracking-widest uppercase"
                  />
                ) : (
                  <input
                    type="text"
                    maxLength={6}
                    placeholder="123456"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    className="w-full bg-slate-900 border border-guard-border rounded-lg px-3 py-2 text-xs font-mono text-white text-center tracking-widest"
                  />
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-blue-600/30 disabled:opacity-50"
            >
              {loading ? 'Authenticating...' : isRegister ? 'Initialize Command Center' : 'Unlock Dashboard'}
            </button>

            {!isRegister && typeof window !== 'undefined' && 'PublicKeyCredential' in window && (
              <button
                type="button"
                onClick={handlePasskeySignIn}
                disabled={loading}
                className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-guard-border rounded-xl text-xs font-semibold transition flex items-center justify-center space-x-2 disabled:opacity-50"
              >
                <Fingerprint className="w-4 h-4 text-purple-400" />
                <span>Sign in with Passkey</span>
              </button>
            )}

            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsRegister(!isRegister);
                  setError(null);
                }}
                className="text-xs text-slate-400 hover:text-blue-400 transition"
              >
                {isRegister
                  ? 'Already initialized? Switch to Login'
                  : 'First time setup? Register Master Account'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
