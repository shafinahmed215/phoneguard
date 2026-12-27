import React, { useState, useEffect } from 'react';
import { api } from '../services/api.js';
import { QrCode, X, RefreshCw, KeyRound, Smartphone, Check } from 'lucide-react';

interface PairingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPaired?: () => void;
}

export const PairingModal: React.FC<PairingModalProps> = ({ isOpen, onClose, onPaired }) => {
  const [loading, setLoading] = useState(false);
  const [pairingData, setPairingData] = useState<{
    code: string;
    expiresAt: string;
    qrDataUrl: string;
    payload: any;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    generateCode();
    let initialCount: number | null = null;
    const poller = setInterval(async () => {
      try {
        const list = await api.getDevices();
        if (initialCount === null) {
          initialCount = list.length;
        } else if (list.length > initialCount) {
          onPaired?.();
        }
      } catch {}
    }, 3000);
    return () => clearInterval(poller);
  }, [isOpen]);

  async function generateCode() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPairingCode();
      setPairingData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to generate pairing QR');
    } finally {
      setLoading(false);
    }
  }

  function handleCopyCode() {
    if (pairingData?.code) {
      navigator.clipboard.writeText(pairingData.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="bg-guard-card border border-guard-border rounded-2xl w-full max-w-md p-6 shadow-2xl relative animate-in fade-in zoom-in-95 duration-200">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg transition"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center space-x-3 mb-5">
          <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20">
            <Smartphone className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">Pair Android Device</h3>
            <p className="text-xs text-slate-400">Scan with PhoneGuard APK on OnePlus 10T</p>
          </div>
        </div>

        {error ? (
          <div className="bg-red-500/10 border border-red-500/20 text-red-400 p-4 rounded-xl text-sm mb-4">
            <p>{error}</p>
            <button
              onClick={generateCode}
              className="mt-3 flex items-center space-x-2 text-xs bg-red-500/20 px-3 py-1.5 rounded-lg hover:bg-red-500/30 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Try Again</span>
            </button>
          </div>
        ) : loading ? (
          <div className="flex flex-col items-center justify-center py-12 space-y-3">
            <RefreshCw className="w-8 h-8 text-blue-400 animate-spin" />
            <p className="text-sm text-slate-400">Generating cryptographic pairing QR...</p>
          </div>
        ) : pairingData ? (
          <div className="flex flex-col items-center space-y-4">
            <div className="bg-white p-3 rounded-2xl shadow-inner border border-slate-200">
              <img
                src={pairingData.qrDataUrl}
                alt="Pairing QR Code"
                className="w-52 h-52 object-contain"
              />
            </div>

            <div className="text-center w-full">
              <p className="text-xs uppercase tracking-wider text-slate-400 mb-1">One-Time Pairing Code</p>
              <div
                onClick={handleCopyCode}
                className="cursor-pointer group flex items-center justify-center space-x-2 bg-guard-dark border border-guard-border py-2 px-4 rounded-xl hover:border-blue-500/50 transition"
              >
                <span className="font-mono text-xl font-bold tracking-widest text-blue-400">
                  {pairingData.code}
                </span>
                {copied ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <KeyRound className="w-4 h-4 text-slate-500 group-hover:text-blue-400" />
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-2">
                Valid for 5 minutes. Includes laptop X25519 public key.
              </p>
            </div>

            <div className="w-full bg-blue-500/5 border border-blue-500/10 rounded-xl p-3 text-xs text-slate-300">
              <ol className="list-decimal list-inside space-y-1 text-slate-400">
                <li>Install PhoneGuard APK on phone</li>
                <li>Tap <strong>Scan QR</strong> or enter 6-digit code</li>
                <li>Grant permissions on the self-check screen</li>
              </ol>
            </div>
          </div>
        ) : null}

        <div className="mt-6 flex justify-end">
          <button
            onClick={onClose}
            className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-sm font-medium transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
