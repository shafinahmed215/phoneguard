import React, { useState, useEffect } from 'react';
import { MapContainer, TileLayer, Circle, Marker, useMapEvents, useMap } from 'react-leaflet';
import { useDevice } from '../context/DeviceContext.js';
import { api, ZoneItem } from '../services/api.js';
import { ShieldCheck, Trash2, Wifi, MapPin, Save, RefreshCw, CheckCircle, AlertCircle } from 'lucide-react';

function MapClickHandler({ onMapClick }: { onMapClick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e) {
      onMapClick(e.latlng.lat, e.latlng.lng);
    }
  });
  return null;
}

function RecenterZoneMap({ center }: { center: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.setView(center);
  }, [center[0], center[1]]);
  return null;
}

export const ZonesView: React.FC = () => {
  const { activeDevice, refreshTelemetry } = useDevice();
  const [zones, setZones] = useState<ZoneItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [selectedZoneIndex, setSelectedZoneIndex] = useState<number | null>(null);
  const [wifiInput, setWifiInput] = useState('');

  useEffect(() => {
    if (activeDevice) {
      loadZones();
    }
  }, [activeDevice?.id]);

  async function loadZones() {
    if (!activeDevice) return;
    setLoading(true);
    try {
      const res = await api.getZones(activeDevice.id);
      setZones(res);
      if (res.length > 0) setSelectedZoneIndex(0);
    } finally {
      setLoading(false);
    }
  }

  function handleMapClick(lat: number, lng: number) {
    if (!activeDevice) return;
    const newZone: ZoneItem = {
      _id: 'temp_' + Date.now(),
      deviceId: activeDevice.id,
      name: `Safe Zone ${zones.length + 1}`,
      kind: zones.length === 0 ? 'home' : 'safe',
      lat,
      lng,
      radiusM: 150,
      wifiBssids: []
    };
    const next = [...zones, newZone];
    setZones(next);
    setSelectedZoneIndex(next.length - 1);
    setSaveMessage(null);
  }

  async function handleSave() {
    if (!activeDevice) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const updated = await api.updateZones(activeDevice.id, zones);
      setZones(updated);
      await refreshTelemetry();
      setSaveMessage({ kind: 'ok', text: 'Zones saved and queued for device sync.' });
    } catch (err: any) {
      setSaveMessage({ kind: 'err', text: err.message || 'Failed to save zones.' });
    } finally {
      setSaving(false);
    }
  }

  function removeZone(index: number) {
    const next = zones.filter((_, i) => i !== index);
    setZones(next);
    setSelectedZoneIndex(next.length > 0 ? Math.min(index, next.length - 1) : null);
    setSaveMessage(null);
  }

  function addWifiToSelected() {
    if (selectedZoneIndex === null || !wifiInput.trim()) return;
    const val = wifiInput.trim();
    const next = zones.map((z, idx) =>
      idx === selectedZoneIndex && !z.wifiBssids.includes(val)
        ? { ...z, wifiBssids: [...z.wifiBssids, val] }
        : z
    );
    setZones(next);
    setWifiInput('');
  }

  function removeWifi(bssid: string) {
    if (selectedZoneIndex === null) return;
    const next = zones.map((z, idx) =>
      idx === selectedZoneIndex ? { ...z, wifiBssids: z.wifiBssids.filter((w) => w !== bssid) } : z
    );
    setZones(next);
  }

  const selectedZone = selectedZoneIndex !== null ? zones[selectedZoneIndex] : null;
  const mapCenter: [number, number] = selectedZone
    ? [selectedZone.lat, selectedZone.lng]
    : [activeDevice?.lastState?.lat || 23.8103, activeDevice?.lastState?.lng || 90.4125];

  return (
    <div className="relative w-full h-[calc(100vh-53px)] bg-guard-dark flex flex-col md:flex-row overflow-hidden">
      {/* Sidebar Editor */}
      <div className="w-full md:w-96 bg-guard-card border-r border-guard-border p-4 flex flex-col justify-between z-10 overflow-y-auto">
        <div className="space-y-4">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center space-x-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Safe Zones &amp; Trusted Wi-Fi</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Phone enters Home mode inside safe zones or on trusted Wi-Fi (2 min debounce), saving battery.
            </p>
          </div>

          {/* Zones list */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-semibold uppercase tracking-wider text-[10px]">Configured Geofences</span>
              <span className="font-mono text-slate-500">{loading ? 'Loading...' : 'Click map to add'}</span>
            </div>

            {zones.length === 0 ? (
              <p className="text-xs text-slate-500 p-4 border border-dashed border-guard-border rounded-xl text-center">
                Click anywhere on the map to place a safe zone.
              </p>
            ) : (
              zones.map((z, idx) => (
                <div
                  key={z._id || idx}
                  onClick={() => setSelectedZoneIndex(idx)}
                  className={`p-3 rounded-xl border text-xs cursor-pointer transition flex items-center justify-between ${
                    selectedZoneIndex === idx
                      ? 'bg-blue-600/15 border-blue-500 text-white'
                      : 'bg-guard-dark border-guard-border text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center space-x-2.5">
                    <MapPin className="w-4 h-4 text-blue-400 flex-shrink-0" />
                    <div>
                      <span className="font-semibold block">{z.name}</span>
                      <span className="text-[11px] text-slate-400 capitalize">
                        {z.kind} • {z.radiusM}m radius • {z.wifiBssids.length} Wi-Fi
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      removeZone(idx);
                    }}
                    className="p-1 text-slate-500 hover:text-red-400 transition"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Selected Zone Configuration Form */}
          {selectedZone && (
            <div className="bg-guard-dark/80 border border-guard-border p-3.5 rounded-xl space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="text-[11px] font-mono text-slate-400 block mb-1">Zone Name</label>
                  <input
                    type="text"
                    value={selectedZone.name}
                    onChange={(e) => {
                      const next = zones.map((z, i) => (i === selectedZoneIndex ? { ...z, name: e.target.value } : z));
                      setZones(next);
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-mono text-slate-400 block mb-1">Kind</label>
                  <select
                    value={selectedZone.kind}
                    onChange={(e) => {
                      const next = zones.map((z, i) =>
                        i === selectedZoneIndex ? { ...z, kind: e.target.value as ZoneItem['kind'] } : z
                      );
                      setZones(next);
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200"
                  >
                    <option value="home">Home</option>
                    <option value="safe">Safe</option>
                    <option value="work">Work</option>
                    <option value="campus">Campus</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-mono text-slate-400 block mb-1">
                  Radius: {selectedZone.radiusM} meters
                </label>
                <input
                  type="range"
                  min={50}
                  max={1000}
                  step={25}
                  value={selectedZone.radiusM}
                  onChange={(e) => {
                    const next = zones.map((z, i) =>
                      i === selectedZoneIndex ? { ...z, radiusM: Number(e.target.value) } : z
                    );
                    setZones(next);
                  }}
                  className="w-full accent-blue-500"
                />
              </div>

              {/* Trusted Wi-Fi SSIDs / BSSIDs */}
              <div>
                <label className="text-[11px] font-mono text-slate-400 block mb-1">
                  Trusted Wi-Fi SSIDs or BSSIDs
                </label>
                <div className="flex space-x-2 mb-2">
                  <input
                    type="text"
                    placeholder="e.g. Home_5G or aa:bb:cc:dd:ee:ff"
                    value={wifiInput}
                    onChange={(e) => setWifiInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addWifiToSelected();
                      }
                    }}
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={addWifiToSelected}
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs"
                  >
                    Add
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {selectedZone.wifiBssids.map((w) => (
                    <span
                      key={w}
                      className="bg-slate-800 text-slate-300 px-2 py-0.5 rounded-md text-[11px] font-mono flex items-center space-x-1"
                    >
                      <Wifi className="w-3 h-3 text-blue-400" />
                      <span>{w}</span>
                      <button
                        type="button"
                        onClick={() => removeWifi(w)}
                        className="text-slate-500 hover:text-red-400 ml-1"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Save button & Feedback */}
        <div className="pt-4 border-t border-guard-border space-y-2">
          {saveMessage && (
            <div
              className={`p-2.5 rounded-xl border text-xs flex items-center space-x-2 ${
                saveMessage.kind === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                  : 'bg-red-500/10 border-red-500/20 text-red-300'
              }`}
            >
              {saveMessage.kind === 'ok' ? (
                <CheckCircle className="w-4 h-4 flex-shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
              )}
              <span>{saveMessage.text}</span>
            </div>
          )}

          <button
            onClick={handleSave}
            disabled={saving || !activeDevice}
            className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-2 transition disabled:opacity-50"
          >
            {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? 'Syncing with Server...' : 'Save & Push to Phone'}</span>
          </button>
        </div>
      </div>

      {/* Interactive Map */}
      <div className="flex-1 relative h-full">
        <MapContainer
          center={mapCenter}
          zoom={15}
          scrollWheelZoom={true}
          className="dark-tiles w-full h-full z-0"
        >
          <RecenterZoneMap center={mapCenter} />
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <MapClickHandler onMapClick={handleMapClick} />

          {zones.map((z, idx) => (
            <React.Fragment key={z._id || idx}>
              <Circle
                center={[z.lat, z.lng]}
                radius={z.radiusM}
                pathOptions={{
                  color: selectedZoneIndex === idx ? '#10b981' : '#3b82f6',
                  fillColor: selectedZoneIndex === idx ? '#10b981' : '#3b82f6',
                  fillOpacity: 0.18,
                  weight: 2
                }}
              />
              <Marker
                position={[z.lat, z.lng]}
                draggable={true}
                eventHandlers={{
                  click: () => setSelectedZoneIndex(idx),
                  dragend: (e) => {
                    const pos = e.target.getLatLng();
                    const next = zones.map((item, i) =>
                      i === idx ? { ...item, lat: pos.lat, lng: pos.lng } : item
                    );
                    setZones(next);
                    setSelectedZoneIndex(idx);
                  }
                }}
              />
            </React.Fragment>
          ))}
        </MapContainer>
      </div>
    </div>
  );
};
