import React, { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../services/api.js';
import { getOrCreateKeyPair, KeyPairHex } from '../services/crypto.js';
import { startPasskeyAuthentication } from '../services/webauthn.js';

interface AdminUser {
  email: string;
  totpEnabled: boolean;
  e2eePublicKey?: string;
  backupCodesRemaining?: number;
  passkeyCount?: number;
}

interface AuthContextType {
  user: AdminUser | null;
  keyPair: KeyPairHex | null;
  loading: boolean;
  login: (data: any) => Promise<void>;
  loginWithPasskey: (email?: string) => Promise<void>;
  register: (data: any) => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  reloadKeyPair: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [keyPair, setKeyPair] = useState<KeyPairHex | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    initAuth();
  }, []);

  async function initAuth() {
    try {
      // 1. Initialize browser E2E cryptographic keypair
      const pair = await getOrCreateKeyPair();
      setKeyPair(pair);

      // 2. Check if already logged in
      const me = await api.getMe();
      setUser(me);

      // Sync public key if needed
      if (me.e2eePublicKey !== pair.publicKey) {
        await api.updateKey(pair.publicKey);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }

  async function login(data: any) {
    const pair = keyPair || (await getOrCreateKeyPair());
    const res = await api.login({ ...data, e2eePublicKey: pair.publicKey });
    if (res.token) {
      localStorage.setItem('pg_auth_token', res.token);
    }
    setUser(res.admin);
  }

  async function loginWithPasskey(email?: string) {
    const pair = keyPair || (await getOrCreateKeyPair());
    const { options, adminId } = await api.getPasskeyLoginOptions(email);
    const assertion = await startPasskeyAuthentication(options);
    const res = await api.verifyPasskeyLogin({
      adminId,
      response: assertion,
      e2eePublicKey: pair.publicKey
    });
    if (res.token) {
      localStorage.setItem('pg_auth_token', res.token);
    }
    setUser(res.admin);
  }

  async function register(data: any) {
    const pair = keyPair || (await getOrCreateKeyPair());
    const res = await api.register({ ...data, e2eePublicKey: pair.publicKey });
    if (res.token) {
      localStorage.setItem('pg_auth_token', res.token);
    }
    setUser({ email: data.email, totpEnabled: false, e2eePublicKey: pair.publicKey });
    return res;
  }

  async function logout() {
    try {
      await api.logout();
    } catch {}
    setUser(null);
  }

  async function refreshMe() {
    try {
      const me = await api.getMe();
      setUser(me);
    } catch {}
  }

  async function reloadKeyPair() {
    const pair = await getOrCreateKeyPair();
    setKeyPair(pair);
    if (user && user.e2eePublicKey !== pair.publicKey) {
      await api.updateKey(pair.publicKey);
      await refreshMe();
    }
  }

  return (
    <AuthContext.Provider value={{ user, keyPair, loading, login, loginWithPasskey, register, logout, refreshMe, reloadKeyPair }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
