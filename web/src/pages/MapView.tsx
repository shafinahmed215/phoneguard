import React, { useState, useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Circle, Polyline, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { useDevice } from '../context/DeviceContext.js';
import {
  Crosshair,
  Camera,
  BellRing,
  Lock,
  Radio,
  Clock,
  AlertCircle,
  RefreshCw,
  LocateFixed,
  AlertTriangle
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

function MapController({ center, trigger }: { center: [number, number]; trigger: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView(center);
  }, [trigger]);
  return null;
}

export const MapView: React.FC = () => {
  const { activeDevice, locations, zones, sendCommand } = useDevice();
  const [executingCmd, setExecutingCmd] = useState<string | null>(null);
  const [recenterTrigger, setRecenterTrigger] = useState(0);
  const [, setTick] = useState(0);

  // Tick every 15s so "last seen" age and color thresholds stay current
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 15000);
    return () => clearInterval(t);
  }, []);

  // Recenter automatically when active device changes
  useEffect(() => {
    setRecenterTrigger((x) => x + 1);
  }, [activeDevice?.id]);

  const lastState = activeDevice?.lastState;
  const lat = lastState?.lat ?? 23.8103; // Default to Dhaka
  const lng = lastState?.lng ?? 90.4125;
  const hasCoordinates = typeof lastState?.lat === 'number' && typeof lastState?.lng === 'number';

  const latestPoint = locations.length > 0 ? locations[locations.length - 1] : null;
  const hasClockSkew = Boolean(latestPoint?.skewFlagged);

  // Calculate age of last coordinate
  const lastTs = lastState?.ts || (activeDevice?.lastSeenAt ? new Date(activeDevice.lastSeenAt).getTime() : Date.now());
  const ageMs = Math.max(0, Date.now() - lastTs);
  const ageMinutes = Math.floor(ageMs / 60000);

  // TRD 5.2: Green < 2 min old, Amber < 15 min, Red older. Grey badge when mode is Home.
  let markerColor = '#10b981'; // Green
  if (lastState?.mode === 'HOME') {
    markerColor = '#64748b'; // Slate Grey
  } else if (ageMinutes >= 15) {
    markerColor = '#ef4444'; // Red
  } else if (ageMinutes >= 2) {
    markerColor = '#f59e0b'; // Amber
  }

  // Create custom pulsing Leaflet marker icon
  const customIcon = L.divIcon({
    className: 'custom-leaflet-marker',
    html: `
      <div style="position: relative; width: 28px; height: 28px;">
        <div style="
          position: absolute;
          width: 28px;
          height: 28px;
          border-radius: 50%;
          background: ${markerColor};
          opacity: 0.35;
          animation: ping 1.8s cubic-bezier(0, 0, 0.2, 1) infinite;
        "></div>
        <div style="
          position: absolute;
          top: 4px;
          left: 4px;
          width: 20px;
          height: 20px;
          border-radius: 50%;
          background: ${markerColor};
          border: 3px solid #ffffff;
          box-shadow: 0 0 10px rgba(0,0,0,0.5);
        "></div>
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });

  // Recent trail coordinates for polyline
  const trailPositions: [number, number][] = locations
    .slice(-100)
    .filter((p) => typeof p.lat === 'number' && typeof p.lng === 'number')
    .map((p) => [p.lat, p.lng]);

  async function handleCmd(type: string, params: Record<string, any> = {}) {
    setExecutingCmd(type);
    try {
      await sendCommand(type, params);
    } finally {
      setTimeout(() => setExecutingCmd(null), 1500);
    }
  }

  return (
    <div className="relative w-full h-[calc(100vh-53px)] bg-guard-dark overflow-hidden">
      {/* Leaflet Map Canvas */}
      <MapContainer
        center={[lat, lng]}
        zoom={16}
        scrollWheelZoom={true}
        className="dark-tiles w-full h-full z-0"
      >
        <MapController center={[lat, lng]} trigger={recenterTrigger} />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {/* Configured Safe Zones */}
        {zones.map((z) => (
          <Circle
            key={z._id}
            center={[z.lat, z.lng]}
            radius={z.radiusM}
            pathOptions={{
              color: '#10b981',
              fillColor: '#10b981',
              fillOpacity: 0.08,
              weight: 1,
              dashArray: '6, 6'
            }}
          />
        ))}

        {hasCoordinates && (
          <>
            {/* Accuracy circle */}
            <Circle
              center={[lat, lng]}
              radius={lastState?.acc || 25}
              pathOptions={{
                color: markerColor,
                fillColor: markerColor,
                fillOpacity: 0.12,
                weight: 1.5,
                dashArray: '4, 4'
              }}
            />

            {/* Polyline of recent positions */}
            {trailPositions.length > 1 && (
              <Polyline
                positions={trailPositions}
                pathOptions={{ color: '#3b82f6', weight: 4, opacity: 0.8 }}
              />
            )}

            {/* Live Marker */}
            <Marker position={[lat, lng]} icon={customIcon}>
              <Popup className="text-slate-900 font-sans">
                <div className="p-1">
                  <h4 className="font-bold text-sm text-slate-900">{activeDevice?.name || 'OnePlus 10T'}</h4>
                  <p className="text-xs text-slate-600">
                    Mode: <strong>{lastState?.mode}</strong>
                  </p>
                  <p className="text-xs text-slate-600">
                    Accuracy: ±{Math.round(lastState?.acc || 0)}m
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {formatDistanceToNow(new Date(lastTs), { addSuffix: true })}
                  </p>
                </div>
              </Popup>
            </Marker>
          </>
        )}
      </MapContainer>

      {/* Top Floating Telemetry HUD */}
      <div className="absolute top-4 left-4 z-10 max-w-sm w-[calc(100%-2rem)] bg-guard-card/90 backdrop-blur-md border border-guard-border p-4 rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center space-x-2">
            <span
              className="w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: markerColor }}
            />
            <h3 className="text-sm font-bold text-white tracking-wide">
              {activeDevice?.name || 'Device'}
            </h3>
          </div>
          <div className="flex items-center space-x-2">
            <span className="text-[11px] font-mono text-slate-400 flex items-center space-x-1">
              <Clock className="w-3 h-3 text-slate-500" />
              <span>{formatDistanceToNow(new Date(lastTs), { addSuffix: true })}</span>
            </span>
            <button
              onClick={() => setRecenterTrigger((x) => x + 1)}
              title="Recenter Map on Device"
              className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
            >
              <LocateFixed className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {hasClockSkew && (
          <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-[11px] text-amber-300 flex items-center space-x-1.5">
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
            <span>Device clock skew detected (&gt;5 min vs server time)</span>
          </div>
        )}

        {hasCoordinates ? (
          <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
            <div className="bg-guard-dark/80 p-2 rounded-xl border border-guard-border">
              <span className="text-slate-500 block text-[10px] uppercase font-mono">Coordinates</span>
              <span className="font-mono text-slate-200 font-medium">
                {lat.toFixed(5)}, {lng.toFixed(5)}
              </span>
            </div>
            <div className="bg-guard-dark/80 p-2 rounded-xl border border-guard-border">
              <span className="text-slate-500 block text-[10px] uppercase font-mono">Accuracy</span>
              <span className="font-mono text-slate-200 font-medium">
                ±{Math.round(lastState?.acc || 0)} m
              </span>
            </div>
            <div className="bg-guard-dark/80 p-2 rounded-xl border border-guard-border">
              <span className="text-slate-500 block text-[10px] uppercase font-mono">Mode</span>
              <span className="font-bold text-blue-400 tracking-wider">
                {lastState?.mode || 'OUTSIDE'}
              </span>
            </div>
            <div className="bg-guard-dark/80 p-2 rounded-xl border border-guard-border">
              <span className="text-slate-500 block text-[10px] uppercase font-mono">Battery</span>
              <span className="font-mono text-slate-200 font-medium">
                {lastState?.battery ?? 100}% {lastState?.charging ? '⚡' : ''}
              </span>
            </div>
          </div>
        ) : (
          <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-amber-300 flex items-center space-x-2 mt-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>Waiting for initial GPS location fix from phone...</span>
          </div>
        )}
      </div>

      {/* Bottom Floating Tactical Command Bar */}
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10 max-w-[95vw] overflow-x-auto bg-guard-card/95 backdrop-blur-md border border-guard-border p-2 rounded-2xl shadow-2xl flex items-center space-x-2">
        <button
          onClick={() => handleCmd('LOCATE_NOW')}
          disabled={executingCmd === 'LOCATE_NOW'}
          className="flex items-center space-x-2 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition disabled:opacity-50 whitespace-nowrap"
        >
          {executingCmd === 'LOCATE_NOW' ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <Crosshair className="w-4 h-4" />
          )}
          <span>Locate Now</span>
        </button>

        <button
          onClick={() => handleCmd('PHOTO', { cam: 'both' })}
          disabled={executingCmd === 'PHOTO'}
          className="flex items-center space-x-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-guard-border transition disabled:opacity-50 whitespace-nowrap"
        >
          {executingCmd === 'PHOTO' ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <Camera className="w-4 h-4 text-purple-400" />
          )}
          <span>Photo Both</span>
        </button>

        <button
          onClick={() => handleCmd('RING', { seconds: 30 })}
          disabled={executingCmd === 'RING'}
          className="flex items-center space-x-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-guard-border transition disabled:opacity-50 whitespace-nowrap"
        >
          {executingCmd === 'RING' ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <BellRing className="w-4 h-4 text-amber-400" />
          )}
          <span>Siren (30s)</span>
        </button>

        <button
          onClick={() => handleCmd('LOCK')}
          disabled={executingCmd === 'LOCK'}
          className="flex items-center space-x-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-guard-border transition disabled:opacity-50 whitespace-nowrap"
        >
          {executingCmd === 'LOCK' ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <Lock className="w-4 h-4 text-red-400" />
          )}
          <span>Lock Device</span>
        </button>

        <button
          onClick={() => handleCmd('LIVE_START', { durationMin: 15 })}
          disabled={executingCmd === 'LIVE_START'}
          className="flex items-center space-x-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-guard-border transition disabled:opacity-50 whitespace-nowrap"
        >
          {executingCmd === 'LIVE_START' ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <Radio className="w-4 h-4 text-emerald-400" />
          )}
          <span>Fast Track (15m)</span>
        </button>
      </div>
    </div>
  );
};
