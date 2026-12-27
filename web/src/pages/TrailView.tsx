import React, { useState, useEffect, useMemo } from 'react';
import { MapContainer, TileLayer, Polyline, Popup, CircleMarker, useMap } from 'react-leaflet';
import { useDevice } from '../context/DeviceContext.js';
import { api, LocationPoint } from '../services/api.js';
import { toLocalDatetimeInput } from '../utils/time.js';
import { Play, Pause, RotateCcw, Filter, Compass, MapPin } from 'lucide-react';
import { format } from 'date-fns';

function TrailMapView({ center, follow }: { center: [number, number]; follow: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (follow) {
      map.setView(center);
    }
  }, [center[0], center[1], follow]);
  return null;
}

interface DetectedStop {
  lat: number;
  lng: number;
  startTs: number;
  endTs: number;
  durationMin: number;
  pointCount: number;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const TrailView: React.FC = () => {
  const { activeDevice } = useDevice();
  const [locations, setLocations] = useState<LocationPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [playbackIndex, setPlaybackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [followPlayhead, setFollowPlayhead] = useState(true);

  // Time filters (default last 24h in local time)
  const [startDate, setStartDate] = useState(() => toLocalDatetimeInput(Date.now() - 24 * 60 * 60 * 1000));
  const [endDate, setEndDate] = useState(() => toLocalDatetimeInput(Date.now()));

  useEffect(() => {
    if (activeDevice) {
      loadTrail();
    }
  }, [activeDevice?.id]);

  async function loadTrail() {
    if (!activeDevice) return;
    setLoading(true);
    setIsPlaying(false);
    try {
      const fromTs = new Date(startDate).getTime();
      const toTs = new Date(endDate).getTime();
      const res = await api.getLocations(activeDevice.id, fromTs, toTs, 3000);
      setLocations(res);
      setPlaybackIndex(res.length > 0 ? res.length - 1 : 0);
    } catch {
    } finally {
      setLoading(false);
    }
  }

  // Playback animation effect
  useEffect(() => {
    let timer: any;
    if (isPlaying && locations.length > 0) {
      timer = setInterval(() => {
        setPlaybackIndex((prev) => {
          if (prev >= locations.length - 1) {
            setIsPlaying(false);
            return prev;
          }
          return prev + 1;
        });
      }, 300);
    }
    return () => clearInterval(timer);
  }, [isPlaying, locations.length]);

  const currentPoint = locations[playbackIndex] || locations[0];
  const center: [number, number] = currentPoint
    ? [currentPoint.lat, currentPoint.lng]
    : [activeDevice?.lastState?.lat || 23.8103, activeDevice?.lastState?.lng || 90.4125];

  // Divide trail into colored segments based on speed (m/s)
  const segments = useMemo(() => {
    const list: { positions: [number, number][]; color: string }[] = [];
    for (let i = 0; i < locations.length - 1; i++) {
      const p1 = locations[i];
      const p2 = locations[i + 1];
      const speed = p2.speed || 0;
      let color = '#3b82f6';
      if (speed > 8) color = '#ef4444';
      else if (speed > 3) color = '#f59e0b';
      else if (speed > 1) color = '#10b981';

      list.push({
        positions: [
          [p1.lat, p1.lng],
          [p2.lat, p2.lng]
        ],
        color
      });
    }
    return list;
  }, [locations]);

  // TRD 5.1: Stop detection (stays within 50m radius for >= 5 minutes)
  const detectedStops = useMemo<DetectedStop[]>(() => {
    if (locations.length < 2) return [];
    const stops: DetectedStop[] = [];
    let anchor = locations[0];
    let cluster = [anchor];

    const flushCluster = () => {
      if (cluster.length >= 2) {
        const startTs = cluster[0].ts;
        const endTs = cluster[cluster.length - 1].ts;
        const durationMin = Math.round((endTs - startTs) / 60000);
        if (durationMin >= 5) {
          const avgLat = cluster.reduce((s, p) => s + p.lat, 0) / cluster.length;
          const avgLng = cluster.reduce((s, p) => s + p.lng, 0) / cluster.length;
          stops.push({
            lat: avgLat,
            lng: avgLng,
            startTs,
            endTs,
            durationMin,
            pointCount: cluster.length
          });
        }
      }
    };

    for (let i = 1; i < locations.length; i++) {
      const pt = locations[i];
      if (haversineMeters(anchor.lat, anchor.lng, pt.lat, pt.lng) <= 50) {
        cluster.push(pt);
      } else {
        flushCluster();
        anchor = pt;
        cluster = [pt];
      }
    }
    flushCluster();
    return stops;
  }, [locations]);

  return (
    <div className="relative w-full h-[calc(100vh-53px)] bg-guard-dark flex flex-col md:flex-row overflow-hidden">
      {/* Sidebar Controls */}
      <div className="w-full md:w-80 bg-guard-card border-r border-guard-border p-4 flex flex-col gap-4 z-10 overflow-y-auto">
        <div>
          <h2 className="text-sm font-bold text-white flex items-center space-x-2">
            <Compass className="w-4 h-4 text-blue-400" />
            <span>Trail History &amp; Playback</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">Filter time window to reconstruct theft route</p>
        </div>

        {/* Date Filter Form */}
        <div className="bg-guard-dark/60 border border-guard-border p-3 rounded-xl space-y-3">
          <div>
            <label className="text-[11px] font-mono text-slate-400 block mb-1">From (Local)</label>
            <input
              type="datetime-local"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="text-[11px] font-mono text-slate-400 block mb-1">To (Local)</label>
            <input
              type="datetime-local"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>
          <button
            onClick={loadTrail}
            disabled={loading}
            className="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold flex items-center justify-center space-x-2 transition disabled:opacity-50"
          >
            <Filter className="w-3.5 h-3.5" />
            <span>{loading ? 'Querying...' : 'Load Trail Window'}</span>
          </button>
        </div>

        {/* Trail Metrics */}
        <div className="bg-guard-dark/60 border border-guard-border p-3 rounded-xl space-y-2 text-xs">
          <div className="flex justify-between text-slate-400">
            <span>Points Logged:</span>
            <span className="font-mono text-white font-medium">{locations.length}</span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>Stops Detected (&ge;5m):</span>
            <span className="font-mono text-amber-400 font-medium">{detectedStops.length}</span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>Current Playback Step:</span>
            <span className="font-mono text-blue-400 font-medium">
              {locations.length > 0 ? playbackIndex + 1 : 0} / {locations.length}
            </span>
          </div>
          {currentPoint && (
            <>
              <div className="flex justify-between text-slate-400">
                <span>Point Timestamp:</span>
                <span className="font-mono text-slate-200">
                  {format(new Date(currentPoint.ts), 'HH:mm:ss (dd MMM)')}
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Speed:</span>
                <span className="font-mono text-emerald-400">
                  {((currentPoint.speed || 0) * 3.6).toFixed(1)} km/h
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Battery at Fix:</span>
                <span className="font-mono text-slate-200">{currentPoint.battery}%</span>
              </div>
            </>
          )}
          <label className="flex items-center justify-between pt-2 border-t border-guard-border/70 text-slate-400 cursor-pointer">
            <span>Follow Playhead</span>
            <input
              type="checkbox"
              checked={followPlayhead}
              onChange={(e) => setFollowPlayhead(e.target.checked)}
              className="accent-blue-500"
            />
          </label>
        </div>

        {/* Detected Stops List */}
        {detectedStops.length > 0 && (
          <div className="bg-guard-dark/60 border border-guard-border p-3 rounded-xl space-y-2 text-xs">
            <span className="text-[10px] uppercase font-mono text-amber-400 block font-bold">
              Stationary Stop Clusters
            </span>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {detectedStops.map((stop, idx) => (
                <div key={idx} className="p-2 rounded-lg bg-slate-900/80 border border-slate-800 flex items-start space-x-2">
                  <MapPin className="w-3.5 h-3.5 text-amber-400 mt-0.5 flex-shrink-0" />
                  <div>
                    <p className="text-slate-200 font-semibold">{stop.durationMin} min stop</p>
                    <p className="text-[10px] font-mono text-slate-400">
                      {format(new Date(stop.startTs), 'HH:mm')}–{format(new Date(stop.endTs), 'HH:mm')} ({stop.lat.toFixed(4)}, {stop.lng.toFixed(4)})
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Legend */}
        <div className="bg-guard-dark/60 border border-guard-border p-3 rounded-xl text-xs space-y-1.5">
          <span className="text-[10px] uppercase font-mono text-slate-500 block mb-1">Speed Legend</span>
          <div className="flex items-center space-x-2 text-slate-300">
            <span className="w-3 h-1 bg-blue-500 rounded" />
            <span>Stationary / Drift (&lt; 3 km/h)</span>
          </div>
          <div className="flex items-center space-x-2 text-slate-300">
            <span className="w-3 h-1 bg-emerald-500 rounded" />
            <span>Walking / Slow (3–10 km/h)</span>
          </div>
          <div className="flex items-center space-x-2 text-slate-300">
            <span className="w-3 h-1 bg-amber-500 rounded" />
            <span>Rickshaw / Run (10–30 km/h)</span>
          </div>
          <div className="flex items-center space-x-2 text-slate-300">
            <span className="w-3 h-1 bg-red-500 rounded" />
            <span>Vehicle / Bus (&gt; 30 km/h)</span>
          </div>
        </div>
      </div>

      {/* Map & Playback Canvas */}
      <div className="flex-1 relative h-full">
        <MapContainer
          center={center}
          zoom={15}
          scrollWheelZoom={true}
          className="dark-tiles w-full h-full z-0"
        >
          <TrailMapView center={center} follow={followPlayhead} />
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          {/* Speed-colored line segments */}
          {segments.map((seg, idx) => (
            <Polyline
              key={idx}
              positions={seg.positions}
              pathOptions={{ color: seg.color, weight: 5, opacity: 0.85 }}
            />
          ))}

          {/* Stationary Stop Markers */}
          {detectedStops.map((stop, idx) => (
            <CircleMarker
              key={`stop-${idx}`}
              center={[stop.lat, stop.lng]}
              radius={10}
              pathOptions={{
                color: '#f59e0b',
                fillColor: '#f59e0b',
                fillOpacity: 0.35,
                weight: 2
              }}
            >
              <Popup>
                <div className="p-1 text-slate-900 text-xs">
                  <p className="font-bold">Stop #{idx + 1} ({stop.durationMin} min)</p>
                  <p>{format(new Date(stop.startTs), 'HH:mm')} – {format(new Date(stop.endTs), 'HH:mm')}</p>
                  <p>{stop.pointCount} fixes recorded here</p>
                </div>
              </Popup>
            </CircleMarker>
          ))}

          {/* Current Animated Playhead Marker */}
          {currentPoint && (
            <CircleMarker
              center={[currentPoint.lat, currentPoint.lng]}
              radius={8}
              pathOptions={{
                color: '#ffffff',
                fillColor: '#3b82f6',
                fillOpacity: 1,
                weight: 3
              }}
            >
              <Popup>
                <div className="p-1 text-slate-900 text-xs">
                  <p className="font-bold">{format(new Date(currentPoint.ts), 'pp (dd MMM)')}</p>
                  <p>Speed: {((currentPoint.speed || 0) * 3.6).toFixed(1)} km/h</p>
                  <p>Battery: {currentPoint.battery}%</p>
                  <p>Mode: {currentPoint.mode}</p>
                </div>
              </Popup>
            </CircleMarker>
          )}
        </MapContainer>

        {/* Floating Playback Bar */}
        {locations.length > 0 && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10 w-11/12 max-w-xl bg-guard-card/95 backdrop-blur-md border border-guard-border p-3 rounded-2xl shadow-2xl flex items-center space-x-4">
            <button
              onClick={() => setIsPlaying(!isPlaying)}
              className="p-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white transition flex-shrink-0"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>

            <button
              onClick={() => {
                setIsPlaying(false);
                setPlaybackIndex(0);
              }}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition flex-shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <div className="flex-1 flex flex-col justify-center">
              <input
                type="range"
                min={0}
                max={locations.length - 1}
                value={playbackIndex}
                onChange={(e) => {
                  setIsPlaying(false);
                  setPlaybackIndex(Number(e.target.value));
                }}
                className="w-full accent-blue-500 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-1">
                <span>Start</span>
                <span>
                  {currentPoint ? format(new Date(currentPoint.ts), 'HH:mm:ss') : ''}
                </span>
                <span>End</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
