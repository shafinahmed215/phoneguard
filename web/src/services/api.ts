export interface DeviceState {
  mode: 'HOME' | 'OUTSIDE' | 'ALARM' | 'LOST';
  battery: number;
  charging: boolean;
  net: string;
  carrier?: string;
  simSlots: boolean[];
  lat?: number;
  lng?: number;
  acc?: number;
  ts: number;
  selfCheck?: {
    bgLocation: boolean;
    batteryExempt: boolean;
    admin: boolean;
    camera: boolean;
    notif: boolean;
  };
  queueDepth?: number;
  appVersion?: string;
}

export interface DeviceInfo {
  id: string;
  name: string;
  model: string;
  osVersion: string;
  pairedAt: string;
  lastSeenAt: string;
  lastState?: DeviceState;
  config: any;
}

export interface LocationPoint {
  _id: string;
  deviceId: string;
  ts: number;
  recvTs: number;
  tsSkewMs?: number;
  skewFlagged?: boolean;
  lat: number;
  lng: number;
  acc?: number;
  speed?: number;
  bearing?: number;
  provider: string;
  mode: string;
  battery: number;
}

export interface SecurityEvent {
  _id: string;
  deviceId: string;
  type: string;
  severity: 'critical' | 'high' | 'medium' | 'info';
  ts: number;
  recvTs: number;
  data: Record<string, any>;
  acknowledged: boolean;
}

export interface MediaItem {
  _id: string;
  deviceId: string;
  eventId?: string;
  kind: 'photo' | 'audio';
  cam?: 'front' | 'back';
  ts: number;
  size: number;
  sha256: string;
  encAlg: string;
}

export interface CommandItem {
  _id: string;
  deviceId: string;
  type: string;
  params?: Record<string, any>;
  status: 'queued' | 'sent' | 'acked' | 'done' | 'failed' | 'expired';
  createdAt: string;
  expiresAt: string;
  sentAt?: string;
  ackAt?: string;
  doneAt?: string;
  result?: any;
}

export interface ZoneItem {
  _id: string;
  deviceId: string;
  name: string;
  kind: 'home' | 'safe' | 'work' | 'campus';
  lat: number;
  lng: number;
  radiusM: number;
  wifiBssids: string[];
}

const API_BASE = '/v1';

function getCsrfCookie(): string | null {
  const match = document.cookie.match(/(?:^|;\s*)pg_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

async function fetchJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('pg_auth_token');
  const csrf = getCsrfCookie();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>)
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (csrf && options.method && !['GET', 'HEAD', 'OPTIONS'].includes(options.method.toUpperCase())) {
    headers['X-CSRF-Token'] = csrf;
  }

  const res = await fetch(url, { credentials: 'include', ...options, headers });
  if (!res.ok) {
    let errMessage = `HTTP ${res.status}: ${res.statusText}`;
    try {
      const errJson = await res.json();
      if (errJson.error) errMessage = errJson.error;
    } catch {}
    throw new Error(errMessage);
  }
  return await res.json();
}

export const api = {
  // Auth
  async register(body: { email: string; password: string; e2eePublicKey: string }) {
    return await fetchJson<any>(`${API_BASE}/auth/register`, {
      method: 'POST',
      body: JSON.stringify(body)
    });
  },

  async login(body: { email: string; password: string; totpCode?: string; backupCode?: string; e2eePublicKey?: string }) {
    return await fetchJson<any>(`${API_BASE}/auth/login`, {
      method: 'POST',
      body: JSON.stringify(body)
    });
  },

  async getMe() {
    return await fetchJson<any>(`${API_BASE}/auth/me`);
  },

  async updateKey(e2eePublicKey: string) {
    return await fetchJson<any>(`${API_BASE}/auth/key`, {
      method: 'PUT',
      body: JSON.stringify({ e2eePublicKey })
    });
  },

  async logout() {
    localStorage.removeItem('pg_auth_token');
    return await fetchJson<any>(`${API_BASE}/auth/logout`, { method: 'POST' });
  },

  async setupTotp() {
    return await fetchJson<{ secret: string; qrCode: string; totpEnabled: boolean }>(`${API_BASE}/auth/totp/setup`, {
      method: 'POST'
    });
  },

  async enableTotp(code: string) {
    return await fetchJson<{ success: boolean; totpEnabled: boolean }>(`${API_BASE}/auth/totp/enable`, {
      method: 'POST',
      body: JSON.stringify({ code })
    });
  },

  async disableTotp(password: string) {
    return await fetchJson<{ success: boolean; totpEnabled: boolean }>(`${API_BASE}/auth/totp/disable`, {
      method: 'POST',
      body: JSON.stringify({ password })
    });
  },

  async regenerateBackupCodes(password: string) {
    return await fetchJson<{ backupCodes: string[] }>(`${API_BASE}/auth/backup-codes/regenerate`, {
      method: 'POST',
      body: JSON.stringify({ password })
    });
  },

  async getPasskeys() {
    return await fetchJson<Array<{ credentialID: string; label: string; counter: number; createdAt?: string }>>(
      `${API_BASE}/auth/passkeys`
    );
  },

  async getPasskeyRegisterOptions() {
    return await fetchJson<any>(`${API_BASE}/auth/passkey/register-options`, { method: 'POST' });
  },

  async verifyPasskeyRegister(response: any, label?: string) {
    return await fetchJson<{ verified: boolean; credentialID: string }>(`${API_BASE}/auth/passkey/register-verify`, {
      method: 'POST',
      body: JSON.stringify({ response, label })
    });
  },

  async getPasskeyLoginOptions(email?: string) {
    return await fetchJson<{ options: any; adminId: string }>(`${API_BASE}/auth/passkey/login-options`, {
      method: 'POST',
      body: JSON.stringify({ email })
    });
  },

  async verifyPasskeyLogin(payload: { adminId: string; response: any; e2eePublicKey?: string }) {
    return await fetchJson<any>(`${API_BASE}/auth/passkey/login-verify`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async deletePasskey(credentialID: string) {
    return await fetchJson<{ success: boolean }>(`${API_BASE}/auth/passkeys/${encodeURIComponent(credentialID)}`, {
      method: 'DELETE'
    });
  },

  async getPairingCode() {
    return await fetchJson<{ code: string; expiresAt: string; qrDataUrl: string; payload: any }>(
      `${API_BASE}/pairing/code`,
      { method: 'POST' }
    );
  },

  // Devices & Telemetry
  async getDevices(): Promise<DeviceInfo[]> {
    return await fetchJson<DeviceInfo[]>(`${API_BASE}/devices`);
  },

  async getDevice(id: string): Promise<DeviceInfo> {
    return await fetchJson<DeviceInfo>(`${API_BASE}/devices/${id}`);
  },

  async getLocations(id: string, from?: number, to?: number, limit = 2000): Promise<LocationPoint[]> {
    const params = new URLSearchParams();
    if (from) params.set('from', from.toString());
    if (to) params.set('to', to.toString());
    params.set('limit', limit.toString());
    return await fetchJson<LocationPoint[]>(`${API_BASE}/devices/${id}/locations?${params}`);
  },

  async getEvents(id: string, from?: number, to?: number, severity?: string): Promise<SecurityEvent[]> {
    const params = new URLSearchParams();
    if (from) params.set('from', from.toString());
    if (to) params.set('to', to.toString());
    if (severity) params.set('severity', severity);
    return await fetchJson<SecurityEvent[]>(`${API_BASE}/devices/${id}/events?${params}`);
  },

  async getMediaList(id: string): Promise<MediaItem[]> {
    return await fetchJson<MediaItem[]>(`${API_BASE}/devices/${id}/media`);
  },

  async getMediaBlob(id: string): Promise<ArrayBuffer> {
    const token = localStorage.getItem('pg_auth_token');
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${API_BASE}/media/${id}/blob`, {
      credentials: 'include',
      headers
    });
    if (!res.ok) throw new Error(`Failed to download encrypted blob: HTTP ${res.status}`);
    return await res.arrayBuffer();
  },

  async sendCommand(id: string, type: string, params: Record<string, any> = {}): Promise<CommandItem> {
    return await fetchJson<CommandItem>(`${API_BASE}/devices/${id}/commands`, {
      method: 'POST',
      body: JSON.stringify({ type, params })
    });
  },

  async getCommands(id: string): Promise<CommandItem[]> {
    return await fetchJson<CommandItem[]>(`${API_BASE}/devices/${id}/commands`);
  },

  async getZones(id: string): Promise<ZoneItem[]> {
    return await fetchJson<ZoneItem[]>(`${API_BASE}/devices/${id}/zones`);
  },

  async updateZones(id: string, zones: any[]): Promise<ZoneItem[]> {
    return await fetchJson<ZoneItem[]>(`${API_BASE}/devices/${id}/zones`, {
      method: 'PUT',
      body: JSON.stringify({ zones })
    });
  },

  async updateConfig(id: string, config: any): Promise<any> {
    return await fetchJson<any>(`${API_BASE}/devices/${id}/config`, {
      method: 'PUT',
      body: JSON.stringify(config)
    });
  },

  async downloadEvidenceZip(id: string, fromTs?: number, toTs?: number): Promise<Blob> {
    const token = localStorage.getItem('pg_auth_token');
    const csrf = getCsrfCookie();
    const res = await fetch(`${API_BASE}/devices/${id}/export`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(csrf ? { 'X-CSRF-Token': csrf } : {})
      },
      body: JSON.stringify({ fromTs, toTs })
    });
    if (!res.ok) throw new Error('Failed to generate evidence export');
    return await res.blob();
  },

  async ackEvent(deviceId: string, eventId: string): Promise<SecurityEvent> {
    return await fetchJson<SecurityEvent>(`${API_BASE}/devices/${deviceId}/events/${eventId}/ack`, {
      method: 'POST'
    });
  },

  async revokeDevice(deviceId: string): Promise<{ success: boolean }> {
    return await fetchJson<{ success: boolean }>(`${API_BASE}/devices/${deviceId}`, {
      method: 'DELETE'
    });
  },

  async getAuditLogs(): Promise<any[]> {
    return await fetchJson<any[]>(`${API_BASE}/audit`);
  }
};
