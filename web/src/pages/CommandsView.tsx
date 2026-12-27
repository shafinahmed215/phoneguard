import React, { useState, useEffect } from 'react';
import { useDevice } from '../context/DeviceContext.js';
import {
  Terminal,
  Crosshair,
  Camera,
  BellRing,
  Lock,
  Radio,
  CheckCircle,
  Clock,
  Mic,
  AlertTriangle
} from 'lucide-react';
import { format } from 'date-fns';

export const CommandsView: React.FC = () => {
  const { activeDevice, commands, sendCommand } = useDevice();
  const [submitting, setSubmitting] = useState(false);
  const [photoCam, setPhotoCam] = useState<'both' | 'front' | 'back'>('both');
  const [ringSeconds, setRingSeconds] = useState(30);
  const [liveMinutes, setLiveMinutes] = useState(15);
  const [audioSeconds, setAudioSeconds] = useState(15);
  const [confirmPending, setConfirmPending] = useState<{
    type: string;
    params: Record<string, any>;
    description: string;
  } | null>(null);
  const [, setTick] = useState(0);

  // Tick every 10s so "Waiting for phone..." badge updates accurately after 30s (TRD 4.6)
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 10000);
    return () => clearInterval(t);
  }, []);

  function requestConfirm(type: string, params: Record<string, any>, description: string) {
    setConfirmPending({ type, params, description });
  }

  async function confirmAndExecute() {
    if (!confirmPending) return;
    setSubmitting(true);
    try {
      await sendCommand(confirmPending.type, confirmPending.params);
      setConfirmPending(null);
    } finally {
      setSubmitting(false);
    }
  }

  function getStatusBadge(status: string, createdAt: string) {
    const ageMs = Date.now() - new Date(createdAt).getTime();
    const isWaitingForPhone = (status === 'queued' || status === 'sent') && ageMs > 30000;

    if (isWaitingForPhone) {
      return (
        <span className="bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded">
          Waiting for phone...
        </span>
      );
    }

    switch (status) {
      case 'done':
        return (
          <span className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded">
            Executed
          </span>
        );
      case 'acked':
        return (
          <span className="bg-blue-500/20 text-blue-400 border border-blue-500/30 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded">
            Acknowledged
          </span>
        );
      case 'sent':
        return (
          <span className="bg-purple-500/20 text-purple-400 border border-purple-500/30 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded">
            Dispatched
          </span>
        );
      case 'queued':
        return (
          <span className="bg-amber-500/20 text-amber-400 border border-amber-500/30 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded">
            Queued
          </span>
        );
      case 'failed':
      case 'expired':
        return (
          <span className="bg-red-500/20 text-red-400 border border-red-500/30 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded">
            {status}
          </span>
        );
      default:
        return (
          <span className="bg-slate-700 text-slate-300 text-[10px] uppercase font-mono px-2 py-0.5 rounded">
            {status}
          </span>
        );
    }
  }

  return (
    <div className="max-w-5xl mx-auto p-4 lg:p-6 space-y-6">
      {/* Header */}
      <div className="bg-guard-card p-4 rounded-2xl border border-guard-border flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center space-x-2">
            <Terminal className="w-5 h-5 text-blue-400" />
            <span>Remote Command Center</span>
          </h2>
          <p className="text-xs text-slate-400">
            Commands dispatch immediately via FCM high-priority push, with heartbeat fallback
          </p>
        </div>
        <span className="text-xs font-mono text-slate-400 bg-guard-dark px-3 py-1 rounded-xl border border-guard-border">
          Target: {activeDevice?.name || 'OnePlus 10T'}
        </span>
      </div>

      {/* Action Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* 1. Locate Now */}
        <div className="bg-guard-card border border-guard-border p-4 rounded-2xl flex flex-col justify-between">
          <div>
            <div className="flex items-center space-x-2 text-blue-400 mb-2">
              <Crosshair className="w-5 h-5" />
              <h3 className="font-bold text-sm text-white">Instant Fix</h3>
            </div>
            <p className="text-xs text-slate-400 mb-4">
              Wakes GPS on the phone, records high-accuracy fix, and pushes upload immediately.
            </p>
          </div>
          <button
            onClick={() => requestConfirm('LOCATE_NOW', {}, 'Request immediate high-accuracy GPS fix from phone?')}
            disabled={submitting}
            className="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold transition"
          >
            Locate Now
          </button>
        </div>

        {/* 2. Photo Capture */}
        <div className="bg-guard-card border border-guard-border p-4 rounded-2xl flex flex-col justify-between">
          <div>
            <div className="flex items-center space-x-2 text-purple-400 mb-2">
              <Camera className="w-5 h-5" />
              <h3 className="font-bold text-sm text-white">Evidence Photo</h3>
            </div>
            <p className="text-xs text-slate-400 mb-3">
              Takes silent photo, hashes plaintext, seals with laptop public key, and uploads.
            </p>
            <div className="flex items-center space-x-1.5 mb-4 bg-guard-dark p-1 rounded-xl border border-guard-border">
              {(['both', 'front', 'back'] as const).map((cam) => (
                <button
                  key={cam}
                  onClick={() => setPhotoCam(cam)}
                  className={`flex-1 py-1 rounded-lg text-[11px] font-medium capitalize transition ${
                    photoCam === cam ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {cam}
                </button>
              ))}
            </div>
          </div>
          <button
            onClick={() =>
              requestConfirm('PHOTO', { cam: photoCam }, `Capture encrypted photo (${photoCam} camera)?`)
            }
            disabled={submitting}
            className="w-full py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-semibold transition"
          >
            Capture {photoCam.toUpperCase()}
          </button>
        </div>

        {/* 3. Ring Siren */}
        <div className="bg-guard-card border border-guard-border p-4 rounded-2xl flex flex-col justify-between">
          <div>
            <div className="flex items-center space-x-2 text-amber-400 mb-2">
              <BellRing className="w-5 h-5" />
              <h3 className="font-bold text-sm text-white">Loud Siren</h3>
            </div>
            <p className="text-xs text-slate-400 mb-3">
              Forces maximum alarm volume on phone even if silenced or in Do Not Disturb.
            </p>
            <div className="flex items-center space-x-1.5 mb-4 bg-guard-dark p-1 rounded-xl border border-guard-border">
              {[15, 30, 60].map((sec) => (
                <button
                  key={sec}
                  onClick={() => setRingSeconds(sec)}
                  className={`flex-1 py-1 rounded-lg text-[11px] font-medium transition ${
                    ringSeconds === sec ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>
          <button
            onClick={() =>
              requestConfirm('RING', { seconds: ringSeconds }, `Play maximum-volume alarm siren for ${ringSeconds} seconds?`)
            }
            disabled={submitting}
            className="w-full py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-semibold transition"
          >
            Play Siren ({ringSeconds}s)
          </button>
        </div>

        {/* 4. Remote Lock */}
        <div className="bg-guard-card border border-guard-border p-4 rounded-2xl flex flex-col justify-between">
          <div>
            <div className="flex items-center space-x-2 text-red-400 mb-2">
              <Lock className="w-5 h-5" />
              <h3 className="font-bold text-sm text-white">Remote Lock</h3>
            </div>
            <p className="text-xs text-slate-400 mb-4">
              Invokes DevicePolicyManager.lockNow() to lock the screen instantly.
            </p>
          </div>
          <button
            onClick={() => requestConfirm('LOCK', {}, 'Immediately lock the phone screen via Device Admin?')}
            disabled={submitting}
            className="w-full py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-semibold transition"
          >
            Lock Screen Now
          </button>
        </div>

        {/* 5. Fast Tracking */}
        <div className="bg-guard-card border border-guard-border p-4 rounded-2xl flex flex-col justify-between">
          <div>
            <div className="flex items-center space-x-2 text-emerald-400 mb-2">
              <Radio className="w-5 h-5" />
              <h3 className="font-bold text-sm text-white">Fast Tracking</h3>
            </div>
            <p className="text-xs text-slate-400 mb-3">
              Switches phone to high-rate updates (10-15s) for a temporary window.
            </p>
            <div className="flex items-center space-x-1.5 mb-4 bg-guard-dark p-1 rounded-xl border border-guard-border">
              {[5, 15, 30].map((min) => (
                <button
                  key={min}
                  onClick={() => setLiveMinutes(min)}
                  className={`flex-1 py-1 rounded-lg text-[11px] font-medium transition ${
                    liveMinutes === min ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {min}m
                </button>
              ))}
            </div>
          </div>
          <button
            onClick={() =>
              requestConfirm('LIVE_START', { durationMin: liveMinutes }, `Start high-frequency live tracking for ${liveMinutes} minutes?`)
            }
            disabled={submitting}
            className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold transition"
          >
            Start Fast Track ({liveMinutes}m)
          </button>
        </div>

        {/* 6. Audio Clip (P2) */}
        <div className="bg-guard-card border border-guard-border p-4 rounded-2xl flex flex-col justify-between">
          <div>
            <div className="flex items-center space-x-2 text-indigo-400 mb-2">
              <Mic className="w-5 h-5" />
              <h3 className="font-bold text-sm text-white">Audio Clip</h3>
            </div>
            <p className="text-xs text-slate-400 mb-3">
              Records short ambient audio (max 30s), encrypts with sealed box, and uploads.
            </p>
            <div className="flex items-center space-x-1.5 mb-4 bg-guard-dark p-1 rounded-xl border border-guard-border">
              {[10, 15, 30].map((sec) => (
                <button
                  key={sec}
                  onClick={() => setAudioSeconds(sec)}
                  className={`flex-1 py-1 rounded-lg text-[11px] font-medium transition ${
                    audioSeconds === sec ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>
          <button
            onClick={() =>
              requestConfirm('AUDIO', { seconds: audioSeconds }, `Record ${audioSeconds}s encrypted audio clip?`)
            }
            disabled={submitting}
            className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition"
          >
            Record Audio ({audioSeconds}s)
          </button>
        </div>

        {/* 7. Lost Mode / Stand Down */}
        <div className="bg-guard-card border border-guard-border p-4 rounded-2xl flex flex-col justify-between md:col-span-2 lg:col-span-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center space-x-2 text-slate-200 mb-1">
                <CheckCircle className="w-5 h-5 text-blue-400" />
                <h3 className="font-bold text-sm text-white">Emergency Mode Controls</h3>
              </div>
              <p className="text-xs text-slate-400">
                Toggle Lost Mode (persistent battery-adaptive high-rate tracking) or Stand Down from Alarm/Lost.
              </p>
            </div>
            <div className="flex items-center space-x-3">
              <button
                onClick={() =>
                  requestConfirm('SET_LOST', {}, 'Activate Lost Mode? Phone will track aggressively until explicitly cleared.')
                }
                disabled={submitting}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-semibold transition"
              >
                Activate Lost Mode
              </button>
              <button
                onClick={() =>
                  requestConfirm('STAND_DOWN', {}, 'Clear Alarm / Lost mode and return phone to normal Outside/Home tracking?')
                }
                disabled={submitting}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-guard-border rounded-xl text-xs font-semibold transition"
              >
                Stand Down
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation Dialog (TRD 5.1) */}
      {confirmPending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-guard-card border border-guard-border rounded-2xl w-full max-w-sm p-6 shadow-2xl text-center">
            <div className="w-11 h-11 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 mx-auto flex items-center justify-center mb-3">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-white mb-1">Confirm Command: {confirmPending.type}</h3>
            <p className="text-xs text-slate-400 mb-5">{confirmPending.description}</p>
            <div className="flex space-x-3">
              <button
                onClick={() => setConfirmPending(null)}
                disabled={submitting}
                className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition"
              >
                Cancel
              </button>
              <button
                onClick={confirmAndExecute}
                disabled={submitting}
                className="flex-1 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition disabled:opacity-50"
              >
                {submitting ? 'Sending...' : 'Confirm & Send'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Execution Queue History */}
      <div className="bg-guard-card border border-guard-border rounded-2xl p-4 overflow-hidden">
        <h3 className="text-sm font-bold text-white mb-3 flex items-center space-x-2">
          <Clock className="w-4 h-4 text-slate-400" />
          <span>Command Dispatch History</span>
        </h3>

        {commands.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">No commands issued yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] uppercase font-mono text-slate-400 border-b border-guard-border">
                <tr>
                  <th className="py-2.5 px-3">Command</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Parameters</th>
                  <th className="py-2.5 px-3">Issued</th>
                  <th className="py-2.5 px-3">Completed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-guard-border">
                {commands.map((cmd) => (
                  <tr key={cmd._id} className="hover:bg-guard-dark/50 transition">
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-200">
                      {cmd.type}
                    </td>
                    <td className="py-2.5 px-3">{getStatusBadge(cmd.status, cmd.createdAt)}</td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">
                      {cmd.params && Object.keys(cmd.params).length > 0
                        ? JSON.stringify(cmd.params)
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-400 font-mono text-[11px]">
                      {format(new Date(cmd.createdAt), 'HH:mm:ss')}
                    </td>
                    <td className="py-2.5 px-3 text-slate-400 font-mono text-[11px]">
                      {cmd.doneAt ? format(new Date(cmd.doneAt), 'HH:mm:ss') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
