import React, { useState } from 'react';
import { useDevice } from '../context/DeviceContext.js';
import {
  ShieldAlert,
  AlertTriangle,
  Info,
  Smartphone,
  Lock,
  PowerOff,
  BatteryWarning,
  Camera,
  CheckCircle,
  Check
} from 'lucide-react';
import { formatDistanceToNow, format } from 'date-fns';

interface EventsViewProps {
  onSelectPhotoEvent?: (eventId: string) => void;
}

export const EventsView: React.FC<EventsViewProps> = ({ onSelectPhotoEvent }) => {
  const { events, mediaList, activeDevice, ackEvent } = useDevice();
  const [severityFilter, setSeverityFilter] = useState<string>('all');

  const filteredEvents = events.filter((e) => {
    if (severityFilter === 'all') return true;
    return e.severity === severityFilter;
  });

  function hasLinkedMedia(evtId: string, evtTs: number): boolean {
    return mediaList.some(
      (m) => m.eventId === evtId || Math.abs(m.ts - evtTs) <= 2 * 60 * 1000
    );
  }

  function getEventIcon(type: string) {
    if (type.includes('SNATCH')) return <ShieldAlert className="w-5 h-5 text-red-400" />;
    if (type.includes('SIM')) return <Smartphone className="w-5 h-5 text-amber-400" />;
    if (type.includes('UNLOCK')) return <Lock className="w-5 h-5 text-red-400" />;
    if (type.includes('SHUTDOWN')) return <PowerOff className="w-5 h-5 text-slate-300" />;
    if (type.includes('BATTERY')) return <BatteryWarning className="w-5 h-5 text-amber-400" />;
    if (type.includes('silent')) return <AlertTriangle className="w-5 h-5 text-red-400" />;
    if (type.includes('back')) return <CheckCircle className="w-5 h-5 text-emerald-400" />;
    return <Info className="w-5 h-5 text-blue-400" />;
  }

  return (
    <div className="max-w-5xl mx-auto p-4 lg:p-6 space-y-6">
      {/* Header & Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-guard-card p-4 rounded-2xl border border-guard-border">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center space-x-2">
            <ShieldAlert className="w-5 h-5 text-blue-400" />
            <span>Security Incident Feed</span>
          </h2>
          <p className="text-xs text-slate-400">
            Real-time security triggers, tamper alerts, and dead-man switch events
          </p>
        </div>

        <div className="flex items-center space-x-2 bg-guard-dark p-1 rounded-xl border border-guard-border">
          {['all', 'critical', 'high', 'info'].map((sev) => (
            <button
              key={sev}
              onClick={() => setSeverityFilter(sev)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize transition ${
                severityFilter === sev
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {sev}
            </button>
          ))}
        </div>
      </div>

      {/* Events List */}
      <div className="space-y-3">
        {filteredEvents.length === 0 ? (
          <div className="bg-guard-card border border-guard-border rounded-2xl p-12 text-center">
            <CheckCircle className="w-12 h-12 text-emerald-400/40 mx-auto mb-3" />
            <h3 className="text-sm font-bold text-slate-200">No Security Incidents Detected</h3>
            <p className="text-xs text-slate-500 mt-1">
              Events will appear in real-time when triggers fire on {activeDevice?.name || 'the device'}.
            </p>
          </div>
        ) : (
          filteredEvents.map((evt) => {
            const showMediaLink = Boolean(evt.data?.photoCaptured) || hasLinkedMedia(evt._id, evt.ts);

            return (
              <div
                key={evt._id}
                className={`bg-guard-card border rounded-2xl p-4 transition hover:border-slate-600 ${
                  evt.severity === 'critical'
                    ? 'border-red-500/40 bg-red-500/5'
                    : evt.severity === 'high'
                    ? 'border-amber-500/30 bg-amber-500/5'
                    : 'border-guard-border'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start space-x-3.5">
                    <div
                      className={`p-2.5 rounded-xl border flex-shrink-0 ${
                        evt.severity === 'critical'
                          ? 'bg-red-500/10 border-red-500/30'
                          : evt.severity === 'high'
                          ? 'bg-amber-500/10 border-amber-500/30'
                          : 'bg-slate-800/80 border-guard-border'
                      }`}
                    >
                      {getEventIcon(evt.type)}
                    </div>

                    <div>
                      <div className="flex items-center flex-wrap gap-2">
                        <span className="font-bold text-sm text-white tracking-wide">
                          {evt.type.replace(/_/g, ' ')}
                        </span>
                        <span
                          className={`text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded-md ${
                            evt.severity === 'critical'
                              ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                              : evt.severity === 'high'
                              ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                              : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                          }`}
                        >
                          {evt.severity}
                        </span>
                        {evt.acknowledged && (
                          <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-md">
                            Acknowledged
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-400 mt-1">
                        {format(new Date(evt.ts), 'PPpp')} •{' '}
                        <span className="text-slate-500">
                          {formatDistanceToNow(new Date(evt.ts), { addSuffix: true })}
                        </span>
                      </p>

                      {/* Metadata attributes */}
                      {evt.data && Object.keys(evt.data).length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] font-mono">
                          {Object.entries(evt.data).map(([key, value]) => (
                            <div
                              key={key}
                              className="bg-guard-dark/80 px-2.5 py-1 rounded-lg border border-guard-border text-slate-300"
                            >
                              <span className="text-slate-500">{key}: </span>
                              <span className="font-semibold text-slate-200">
                                {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Direct Actions */}
                  <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2 flex-shrink-0">
                    {showMediaLink && onSelectPhotoEvent && (
                      <button
                        onClick={() => onSelectPhotoEvent(evt._id)}
                        className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-purple-600/20 border border-purple-500/30 text-purple-300 text-xs font-medium hover:bg-purple-600/30 transition"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>View Media</span>
                      </button>
                    )}
                    {!evt.acknowledged && (
                      <button
                        onClick={() => ackEvent(evt._id)}
                        className="flex items-center space-x-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-guard-border text-slate-300 text-xs transition"
                      >
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Ack</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
