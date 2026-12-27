import React, { useState } from 'react';
import { useDevice } from '../context/DeviceContext.js';
import { api } from '../services/api.js';
import { toLocalDatetimeInput } from '../utils/time.js';
import {
  FileArchive,
  Download,
  ShieldCheck,
  FileText,
  MapPin,
  Camera,
  CheckCircle,
  RefreshCw,
  AlertCircle
} from 'lucide-react';

export const EvidenceExportView: React.FC = () => {
  const { activeDevice } = useDevice();
  const [downloading, setDownloading] = useState(false);
  const [startDate, setStartDate] = useState(() => toLocalDatetimeInput(Date.now() - 7 * 24 * 60 * 60 * 1000));
  const [endDate, setEndDate] = useState(() => toLocalDatetimeInput(Date.now()));
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function applyPreset(hours: number) {
    const now = Date.now();
    setStartDate(toLocalDatetimeInput(now - hours * 60 * 60 * 1000));
    setEndDate(toLocalDatetimeInput(now));
  }

  async function handleExport() {
    if (!activeDevice) return;
    setDownloading(true);
    setCompleted(false);
    setError(null);

    try {
      const fromTs = new Date(startDate).getTime();
      const toTs = new Date(endDate).getTime();
      if (Number.isNaN(fromTs) || Number.isNaN(toTs) || fromTs > toTs) {
        throw new Error('Invalid time window: start must be before end timestamp.');
      }

      const blob = await api.downloadEvidenceZip(activeDevice.id, fromTs, toTs);

      // Trigger browser download
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `phoneguard_police_evidence_${activeDevice.name.replace(/\s+/g, '_')}_${Date.now()}.zip`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      setCompleted(true);
    } catch (err: any) {
      setError(err.message || 'Failed to build evidence export');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto p-4 lg:p-6 space-y-6">
      <div className="bg-guard-card p-6 rounded-2xl border border-guard-border">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex items-start space-x-4">
            <div className="p-3 bg-blue-600/10 text-blue-400 border border-blue-500/20 rounded-2xl">
              <FileArchive className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">One-Click Evidence Export</h2>
              <p className="text-xs text-slate-400 mt-1 max-w-xl">
                Generates a cryptographically verified ZIP archive containing GPX/CSV location trails,
                incident timeline logs, encrypted photos, and printable Police GD PDF &amp; HTML summary reports.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-1.5 text-[11px]">
            {[
              { label: '24h', hours: 24 },
              { label: '7d', hours: 24 * 7 },
              { label: '30d', hours: 24 * 30 }
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => applyPreset(p.hours)}
                className="px-2.5 py-1 rounded-lg bg-guard-dark hover:bg-slate-800 border border-guard-border text-slate-300 font-mono transition"
              >
                Last {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Date Range Selection */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-6 p-4 bg-guard-dark rounded-xl border border-guard-border">
          <div>
            <label className="text-[11px] font-mono text-slate-400 block mb-1">
              Start Timestamp (Local)
            </label>
            <input
              type="datetime-local"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200"
            />
          </div>
          <div>
            <label className="text-[11px] font-mono text-slate-400 block mb-1">
              End Timestamp (Local)
            </label>
            <input
              type="datetime-local"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200"
            />
          </div>
        </div>

        {/* What's in the ZIP */}
        <div className="mt-6 space-y-3">
          <h3 className="text-xs uppercase font-mono tracking-wider text-slate-400 font-bold">
            Contents of Evidence Package (.ZIP)
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-guard-dark/60 border border-guard-border flex items-start space-x-3 text-xs">
              <FileText className="w-5 h-5 text-blue-400 flex-shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-slate-200 block">police_gd_summary.pdf &amp; .html</span>
                <span className="text-slate-400 text-[11px]">
                  Formatted printable PDF &amp; HTML report for Bangladesh Police GD &amp; BTRC reporting.
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-guard-dark/60 border border-guard-border flex items-start space-x-3 text-xs">
              <MapPin className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-slate-200 block">trail.gpx &amp; trail.csv</span>
                <span className="text-slate-400 text-[11px]">
                  Complete trajectory coordinates with velocities and time stamps.
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-guard-dark/60 border border-guard-border flex items-start space-x-3 text-xs">
              <Camera className="w-5 h-5 text-purple-400 flex-shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-slate-200 block">media/*.enc</span>
                <span className="text-slate-400 text-[11px]">
                  All tamper-evident front/back photos captured during the incident.
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-guard-dark/60 border border-guard-border flex items-start space-x-3 text-xs">
              <ShieldCheck className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-slate-200 block">manifest.json &amp; events.json</span>
                <span className="text-slate-400 text-[11px]">
                  SHA-256 cryptographic chain-of-custody hashes for every asset.
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Export Button */}
        <div className="mt-8">
          <button
            onClick={handleExport}
            disabled={downloading || !activeDevice}
            className="w-full py-3.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-bold flex items-center justify-center space-x-2 transition shadow-lg shadow-blue-600/30 disabled:opacity-50"
          >
            {downloading ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Compiling Cryptographic Evidence ZIP...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Download Verified Evidence Package (.ZIP)</span>
              </>
            )}
          </button>

          {error && (
            <div className="mt-3 p-3 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center space-x-2 text-xs text-red-300">
              <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {completed && (
            <div className="mt-3 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-center space-x-2 text-xs text-emerald-300">
              <CheckCircle className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>Evidence package downloaded successfully! Ready for submission.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
