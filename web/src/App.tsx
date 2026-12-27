import React, { useState } from 'react';
import { useAuth } from './context/AuthContext.js';
import { useDevice } from './context/DeviceContext.js';
import { Navbar } from './components/Navbar.js';
import { PairingModal } from './components/PairingModal.js';
import { LoginView } from './pages/LoginView.js';
import { MapView } from './pages/MapView.js';
import { TrailView } from './pages/TrailView.js';
import { EventsView } from './pages/EventsView.js';
import { GalleryView } from './pages/GalleryView.js';
import { CommandsView } from './pages/CommandsView.js';
import { ZonesView } from './pages/ZonesView.js';
import { EvidenceExportView } from './pages/EvidenceExportView.js';
import { SettingsView } from './pages/SettingsView.js';
import { Smartphone, Plus } from 'lucide-react';

export const App: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const { devices, loading: devicesLoading, refreshDevices } = useDevice();
  const [activeTab, setActiveTab] = useState('map');
  const [isPairingOpen, setIsPairingOpen] = useState(false);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-guard-dark flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <LoginView />;
  }

  return (
    <div className="min-h-screen bg-guard-dark text-slate-100 flex flex-col font-sans">
      <Navbar
        onOpenPairing={() => setIsPairingOpen(true)}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
      />

      <main className="flex-1 overflow-hidden relative">
        {devices.length === 0 && !devicesLoading ? (
          <div className="max-w-md mx-auto mt-20 p-8 bg-guard-card border border-guard-border rounded-3xl text-center shadow-2xl">
            <div className="w-14 h-14 bg-blue-600/10 text-blue-400 border border-blue-500/20 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <Smartphone className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-bold text-white mb-2">No Phone Paired Yet</h2>
            <p className="text-xs text-slate-400 mb-6 leading-relaxed">
              Pair your OnePlus 10T with the command center by scanning a pairing QR code.
              The phone will immediately link its location recorder and security triggers.
            </p>
            <button
              onClick={() => setIsPairingOpen(true)}
              className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition flex items-center justify-center space-x-2 shadow-lg shadow-blue-600/30"
            >
              <Plus className="w-4 h-4" />
              <span>Pair Android Device</span>
            </button>
          </div>
        ) : (
          <>
            {activeTab === 'map' && <MapView />}
            {activeTab === 'trail' && <TrailView />}
            {activeTab === 'events' && (
              <EventsView
                onSelectPhotoEvent={() => {
                  setActiveTab('gallery');
                }}
              />
            )}
            {activeTab === 'gallery' && <GalleryView />}
            {activeTab === 'commands' && <CommandsView />}
            {activeTab === 'zones' && <ZonesView />}
            {activeTab === 'export' && <EvidenceExportView />}
            {activeTab === 'settings' && <SettingsView />}
          </>
        )}
      </main>

      <PairingModal
        isOpen={isPairingOpen}
        onClose={() => setIsPairingOpen(false)}
        onPaired={() => {
          setIsPairingOpen(false);
          refreshDevices();
        }}
      />
    </div>
  );
};
