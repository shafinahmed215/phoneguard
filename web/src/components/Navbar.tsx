import React, { useState } from 'react';
import { useDevice } from '../context/DeviceContext.js';
import { useAuth } from '../context/AuthContext.js';
import { alarmAudio } from './AudioAlarm.js';
import {
  ShieldAlert,
  Smartphone,
  Battery,
  BatteryCharging,
  Wifi,
  Radio,
  Volume2,
  VolumeX,
  QrCode,
  LogOut,
  AlertTriangle,
  ChevronDown
} from 'lucide-react';

interface NavbarProps {
  onOpenPairing: () => void;
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onOpenPairing, activeTab, setActiveTab }) => {
  const { activeDevice, devices, setActiveDeviceId, socketConnected, sendCommand } = useDevice();
  const { logout } = useAuth();
  const [audioMuted, setAudioMuted] = useState(!alarmAudio.enabled);
  const [lostConfirmOpen, setLostConfirmOpen] = useState(false);

  const mode = activeDevice?.lastState?.mode || 'OUTSIDE';
  const battery = activeDevice?.lastState?.battery ?? 100;
  const charging = activeDevice?.lastState?.charging ?? false;
  const net = activeDevice?.lastState?.net || 'cell';
  const carrier = activeDevice?.lastState?.carrier;

  function toggleAudio() {
    alarmAudio.enabled = !alarmAudio.enabled;
    setAudioMuted(!alarmAudio.enabled);
  }

  async function handleTriggerLost() {
    await sendCommand('SET_LOST');
    setLostConfirmOpen(false);
  }

  return (
    <header className="bg-guard-card/90 backdrop-blur-md border-b border-guard-border sticky top-0 z-40 px-4 lg:px-6 py-2.5">
      <div className="flex items-center justify-between gap-4">
        {/* Brand & Navigation tabs */}
        <div className="flex items-center space-x-6">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-blue-600/10 text-blue-500 border border-blue-500/20">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <span className="font-extrabold text-base tracking-tight text-white flex items-center space-x-1.5">
                <span>PhoneGuard</span>
                <span className="hidden sm:inline-block text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 uppercase tracking-widest">
                  FLIGHT RECORDER
                </span>
              </span>
            </div>
          </div>

          <nav className="hidden md:flex items-center space-x-1">
            {[
              { id: 'map', label: 'Live Map' },
              { id: 'trail', label: 'Trail History' },
              { id: 'events', label: 'Alert Feed' },
              { id: 'gallery', label: 'Photo Vault' },
              { id: 'commands', label: 'Commands' },
              { id: 'zones', label: 'Safe Zones' },
              { id: 'export', label: 'Evidence Export' },
              { id: 'settings', label: 'Settings' }
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  activeTab === tab.id
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/20'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        {/* Telemetry badges & Controls */}
        <div className="flex items-center space-x-3">
          {/* Active Device Dropdown */}
          {devices.length > 1 ? (
            <div className="relative">
              <select
                value={activeDevice?.id || ''}
                onChange={(e) => setActiveDeviceId(e.target.value)}
                className="bg-guard-dark border border-guard-border text-slate-200 text-xs rounded-xl px-3 py-1.5 pr-8 appearance-none focus:outline-none focus:border-blue-500"
              >
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.model})
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          ) : activeDevice ? (
            <div className="hidden sm:flex items-center space-x-1.5 text-xs text-slate-300 font-medium px-2.5 py-1 bg-guard-dark border border-guard-border rounded-lg">
              <Smartphone className="w-3.5 h-3.5 text-slate-400" />
              <span>{activeDevice.name}</span>
            </div>
          ) : null}

          {/* Mode Pill */}
          <div
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wider flex items-center space-x-1.5 ${
              mode === 'ALARM'
                ? 'bg-red-500/20 text-red-400 border border-red-500/30 animate-pulse'
                : mode === 'LOST'
                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30 animate-pulse'
                : mode === 'OUTSIDE'
                ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                : 'bg-slate-700/30 text-slate-400 border border-slate-700/40'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                mode === 'ALARM'
                  ? 'bg-red-500'
                  : mode === 'LOST'
                  ? 'bg-amber-500'
                  : mode === 'OUTSIDE'
                  ? 'bg-blue-500'
                  : 'bg-slate-400'
              }`}
            />
            <span>{mode}</span>
          </div>

          {/* Battery Pill */}
          {activeDevice && (
            <div
              className={`hidden sm:flex items-center space-x-1 text-xs px-2.5 py-1 rounded-lg border ${
                battery < 20
                  ? 'bg-red-500/10 text-red-400 border-red-500/20'
                  : battery < 50
                  ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                  : 'bg-slate-800/80 text-emerald-400 border-guard-border'
              }`}
            >
              {charging ? (
                <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Battery className="w-3.5 h-3.5" />
              )}
              <span className="font-mono font-medium">{battery}%</span>
            </div>
          )}

          {/* Network Pill */}
          {activeDevice && (
            <div className="hidden md:flex items-center space-x-1 text-xs px-2.5 py-1 rounded-lg bg-slate-800/80 text-slate-300 border border-guard-border">
              {net === 'wifi' ? (
                <Wifi className="w-3.5 h-3.5 text-blue-400" />
              ) : (
                <Radio className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span className="capitalize">{carrier || net}</span>
            </div>
          )}

          {/* WebSocket indicator */}
          <div
            title={socketConnected ? 'Live real-time stream connected' : 'Connecting live stream...'}
            className="flex items-center"
          >
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                socketConnected ? 'bg-emerald-500 shadow-sm shadow-emerald-500/50' : 'bg-amber-500 animate-ping'
              }`}
            />
          </div>

          {/* Audio toggle */}
          <button
            onClick={toggleAudio}
            title={audioMuted ? 'Unmute Security Sirens' : 'Mute Sirens'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            {audioMuted ? <VolumeX className="w-4 h-4 text-slate-500" /> : <Volume2 className="w-4 h-4 text-blue-400" />}
          </button>

          {/* Emergency Lost Mode Quick Action */}
          {mode !== 'LOST' ? (
            <button
              onClick={() => setLostConfirmOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition shadow-sm shadow-red-600/30 flex items-center space-x-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>LOST MODE</span>
            </button>
          ) : (
            <button
              onClick={() => sendCommand('CLEAR_LOST')}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition flex items-center space-x-1.5"
            >
              <span>STAND DOWN</span>
            </button>
          )}

          {/* Pair Device QR trigger */}
          <button
            onClick={onOpenPairing}
            title="Pair New Phone"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 border border-guard-border transition"
          >
            <QrCode className="w-4 h-4" />
          </button>

          {/* Logout */}
          <button
            onClick={logout}
            title="Log Out"
            className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800 transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mobile navigation strip */}
      <nav className="flex md:hidden items-center space-x-1 overflow-x-auto pt-2 mt-2 border-t border-guard-border/70">
        {[
          { id: 'map', label: 'Map' },
          { id: 'trail', label: 'Trail' },
          { id: 'events', label: 'Events' },
          { id: 'gallery', label: 'Vault' },
          { id: 'commands', label: 'Cmds' },
          { id: 'zones', label: 'Zones' },
          { id: 'export', label: 'Export' },
          { id: 'settings', label: 'Settings' }
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition ${
              activeTab === tab.id
                ? 'bg-blue-600 text-white'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* Lost Mode Confirmation Dialog */}
      {lostConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-guard-card border border-red-500/40 rounded-2xl w-full max-w-sm p-6 shadow-2xl text-center">
            <div className="w-12 h-12 rounded-full bg-red-500/10 text-red-500 border border-red-500/20 mx-auto flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6 animate-pulse" />
            </div>
            <h3 className="text-lg font-bold text-white mb-2">Activate Lost Mode?</h3>
            <p className="text-xs text-slate-400 mb-6">
              PhoneGuard will immediately switch the phone to <strong>high-accuracy 10-15s location updates</strong>,
              trigger dual camera photo capture, and stream every movement live.
            </p>
            <div className="flex space-x-3">
              <button
                onClick={() => setLostConfirmOpen(false)}
                className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition"
              >
                Cancel
              </button>
              <button
                onClick={handleTriggerLost}
                className="flex-1 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition shadow-lg shadow-red-600/30"
              >
                Confirm Lost
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
