import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { api, DeviceInfo, LocationPoint, SecurityEvent, MediaItem, CommandItem, ZoneItem } from '../services/api.js';
import { useAuth } from './AuthContext.js';
import { alarmAudio } from '../components/AudioAlarm.js';

interface DeviceContextType {
  devices: DeviceInfo[];
  activeDevice: DeviceInfo | null;
  locations: LocationPoint[];
  events: SecurityEvent[];
  mediaList: MediaItem[];
  commands: CommandItem[];
  zones: ZoneItem[];
  loading: boolean;
  socketConnected: boolean;
  setActiveDeviceId: (id: string) => void;
  refreshDevices: () => Promise<void>;
  refreshTelemetry: () => Promise<void>;
  sendCommand: (type: string, params?: Record<string, any>) => Promise<void>;
  ackEvent: (eventId: string) => Promise<void>;
  revokeActiveDevice: () => Promise<void>;
}

const DeviceContext = createContext<DeviceContextType | null>(null);

export const DeviceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [activeDevice, setActiveDevice] = useState<DeviceInfo | null>(null);
  const [locations, setLocations] = useState<LocationPoint[]>([]);
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [mediaList, setMediaList] = useState<MediaItem[]>([]);
  const [commands, setCommands] = useState<CommandItem[]>([]);
  const [zones, setZones] = useState<ZoneItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);

  const activeDeviceRef = useRef<DeviceInfo | null>(null);
  activeDeviceRef.current = activeDevice;

  // Request browser desktop notification permission
  useEffect(() => {
    if (user && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, [user]);

  // Fetch paired devices whenever authenticated user changes
  useEffect(() => {
    if (user) {
      loadDevices();
    } else {
      setDevices([]);
      setActiveDevice(null);
      setLocations([]);
      setEvents([]);
      setMediaList([]);
      setCommands([]);
      setZones([]);
    }
  }, [user?.email]);

  async function loadDevices() {
    try {
      setLoading(true);
      const list = await api.getDevices();
      setDevices(list);
      if (list.length > 0) {
        const currentId = activeDeviceRef.current?.id;
        const matched = currentId ? list.find((d) => d.id === currentId) : null;
        setActiveDevice(matched || list[0]);
      } else {
        setActiveDevice(null);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }

  // Load telemetry when active device changes
  useEffect(() => {
    if (user && activeDevice) {
      loadTelemetry(activeDevice.id);
    }
  }, [user?.email, activeDevice?.id]);

  async function loadTelemetry(deviceId: string) {
    try {
      const [dev, locs, evts, meds, cmds, devZones] = await Promise.all([
        api.getDevice(deviceId),
        api.getLocations(deviceId),
        api.getEvents(deviceId),
        api.getMediaList(deviceId),
        api.getCommands(deviceId),
        api.getZones(deviceId)
      ]);
      setActiveDevice((prev) => (prev && prev.id === dev.id ? dev : prev));
      setLocations(locs);
      setEvents(evts);
      setMediaList(meds);
      setCommands(cmds);
      setZones(devZones);
    } catch {}
  }

  // Socket.IO real-time stream subscription
  useEffect(() => {
    if (!user) return;
    const token = localStorage.getItem('pg_auth_token') || '';
    const socket: Socket = io('/live', {
      auth: { token },
      withCredentials: true,
      path: '/socket.io',
      transports: ['websocket', 'polling']
    });

    socket.on('connect', () => {
      setSocketConnected(true);
      if (activeDeviceRef.current) {
        socket.emit('join_device', activeDeviceRef.current.id);
      }
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
    });

    socket.on('status', (data: any) => {
      const target = activeDeviceRef.current;
      if (target && data.deviceId === target.id) {
        setActiveDevice((prev) => (prev ? { ...prev, lastState: data.lastState, lastSeenAt: data.lastSeenAt } : null));
      }
      setDevices((prevList) =>
        prevList.map((d) => (d.id === data.deviceId ? { ...d, lastState: data.lastState, lastSeenAt: data.lastSeenAt } : d))
      );
    });

    socket.on('location', (loc: LocationPoint) => {
      const target = activeDeviceRef.current;
      if (target && loc.deviceId === target.id) {
        setLocations((prev) => (prev.some((p) => p._id === loc._id) ? prev : [...prev, loc]));
        setActiveDevice((prev) =>
          prev
            ? {
                ...prev,
                lastSeenAt: new Date().toISOString(),
                lastState: {
                  ...prev.lastState!,
                  lat: loc.lat,
                  lng: loc.lng,
                  acc: loc.acc,
                  mode: loc.mode as any,
                  battery: loc.battery,
                  ts: loc.ts
                }
              }
            : null
        );
        alarmAudio.playPing();
      }
    });

    socket.on('event', (evt: SecurityEvent) => {
      const target = activeDeviceRef.current;
      if (target && evt.deviceId === target.id) {
        let isNew = false;
        setEvents((prev) => {
          const idx = prev.findIndex((e) => e._id === evt._id);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = evt;
            return copy;
          }
          isNew = true;
          return [evt, ...prev];
        });

        if (isNew && (evt.severity === 'critical' || evt.severity === 'high')) {
          alarmAudio.playAlarmSiren();
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification(`🚨 PhoneGuard Alert: ${evt.type}`, {
              body: `Mode: ${target.lastState?.mode || 'OUTSIDE'} | Battery: ${target.lastState?.battery || 0}%\nLocation update available.`
            });
          }
        }
      }
    });

    socket.on('media', (m: MediaItem) => {
      const target = activeDeviceRef.current;
      if (target && m.deviceId === target.id) {
        setMediaList((prev) => (prev.some((x) => x._id === m._id) ? prev : [m, ...prev]));
      }
    });

    socket.on('command', (cmd: CommandItem) => {
      const target = activeDeviceRef.current;
      if (target && cmd.deviceId === target.id) {
        setCommands((prev) => {
          const index = prev.findIndex((c) => c._id === cmd._id);
          if (index >= 0) {
            const updated = [...prev];
            updated[index] = cmd;
            return updated;
          }
          return [cmd, ...prev];
        });
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [user?.email, activeDevice?.id]);

  // TRD 4.4: 15-second REST fallback poll when Socket.IO is disconnected
  useEffect(() => {
    if (!user || !activeDevice || socketConnected) return;
    const interval = setInterval(() => {
      loadTelemetry(activeDevice.id);
    }, 15000);
    return () => clearInterval(interval);
  }, [user?.email, activeDevice?.id, socketConnected]);

  async function sendCommand(type: string, params: Record<string, any> = {}) {
    if (!activeDevice) return;
    const cmd = await api.sendCommand(activeDevice.id, type, params);
    setCommands((prev) => [cmd, ...prev]);
  }

  async function ackEvent(eventId: string) {
    if (!activeDevice) return;
    const updated = await api.ackEvent(activeDevice.id, eventId);
    setEvents((prev) => prev.map((e) => (e._id === updated._id ? updated : e)));
  }

  async function revokeActiveDevice() {
    if (!activeDevice) return;
    await api.revokeDevice(activeDevice.id);
    await loadDevices();
  }

  function setActiveDeviceId(id: string) {
    const found = devices.find((d) => d.id === id);
    if (found) setActiveDevice(found);
  }

  return (
    <DeviceContext.Provider
      value={{
        devices,
        activeDevice,
        locations,
        events,
        mediaList,
        commands,
        zones,
        loading,
        socketConnected,
        setActiveDeviceId,
        refreshDevices: loadDevices,
        refreshTelemetry: () => (activeDevice ? loadTelemetry(activeDevice.id) : Promise.resolve()),
        sendCommand,
        ackEvent,
        revokeActiveDevice
      }}
    >
      {children}
    </DeviceContext.Provider>
  );
};

export const useDevice = () => {
  const ctx = useContext(DeviceContext);
  if (!ctx) throw new Error('useDevice must be used within DeviceProvider');
  return ctx;
};
