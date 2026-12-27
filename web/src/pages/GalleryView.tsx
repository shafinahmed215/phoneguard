import React, { useState, useEffect, useRef } from 'react';
import { useDevice } from '../context/DeviceContext.js';
import { useAuth } from '../context/AuthContext.js';
import { api, MediaItem } from '../services/api.js';
import { decryptMediaBlob } from '../services/crypto.js';
import {
  Camera,
  ShieldCheck,
  ShieldAlert,
  Download,
  Eye,
  RefreshCw,
  Image,
  Sparkles,
  X,
  Volume2
} from 'lucide-react';
import { format } from 'date-fns';

export const GalleryView: React.FC = () => {
  const { mediaList } = useDevice();
  const { keyPair } = useAuth();
  const [decryptedUrls, setDecryptedUrls] = useState<Record<string, { url: string; verified: boolean }>>({});
  const [errorIds, setErrorIds] = useState<Record<string, string>>({});
  const [loadingIds, setLoadingIds] = useState<Record<string, boolean>>({});
  const [selectedPhoto, setSelectedPhoto] = useState<{
    item: MediaItem;
    url: string;
    verified: boolean;
  } | null>(null);

  const createdUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    return () => {
      createdUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  // Auto-decrypt first few recent items
  useEffect(() => {
    if (keyPair && mediaList.length > 0) {
      mediaList.slice(0, 4).forEach((m) => {
        if (!decryptedUrls[m._id] && !loadingIds[m._id] && !errorIds[m._id]) {
          decryptItem(m);
        }
      });
    }
  }, [mediaList, keyPair]);

  async function decryptItem(item: MediaItem) {
    if (!keyPair) return;
    setLoadingIds((prev) => ({ ...prev, [item._id]: true }));
    setErrorIds((prev) => {
      const next = { ...prev };
      delete next[item._id];
      return next;
    });

    try {
      const encryptedBlob = await api.getMediaBlob(item._id);
      const { decryptedBytes, verifiedSha256 } = await decryptMediaBlob(
        encryptedBlob,
        keyPair.privateKey,
        keyPair.publicKey
      );

      const isVerified = verifiedSha256.toLowerCase() === item.sha256.toLowerCase();
      const blob = new Blob([decryptedBytes as unknown as BlobPart], {
        type: item.kind === 'photo' ? 'image/jpeg' : 'audio/mp4'
      });
      const objectUrl = URL.createObjectURL(blob);
      createdUrlsRef.current.push(objectUrl);

      setDecryptedUrls((prev) => ({
        ...prev,
        [item._id]: { url: objectUrl, verified: isVerified }
      }));
    } catch (err: any) {
      setErrorIds((prev) => ({
        ...prev,
        [item._id]: err?.message || 'Decryption failed (verify laptop private key)'
      }));
    } finally {
      setLoadingIds((prev) => ({ ...prev, [item._id]: false }));
    }
  }

  function handleDownload(item: MediaItem, url: string) {
    const ext = item.kind === 'photo' ? 'jpg' : 'm4a';
    const a = document.createElement('a');
    a.href = url;
    a.download = `phoneguard_${item.cam || item.kind}_${item._id.slice(0, 8)}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  return (
    <div className="max-w-6xl mx-auto p-4 lg:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-guard-card p-4 rounded-2xl border border-guard-border">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center space-x-2">
            <Camera className="w-5 h-5 text-purple-400" />
            <span>End-to-End Encrypted Media Vault</span>
          </h2>
          <p className="text-xs text-slate-400">
            Plaintext photos and audio never touch the server. Decrypted on-the-fly directly in your browser.
          </p>
        </div>

        <div className="flex items-center space-x-2 text-xs font-mono text-slate-400 bg-guard-dark px-3 py-1.5 rounded-xl border border-guard-border">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>X25519 Sealed Box</span>
        </div>
      </div>

      {mediaList.length === 0 ? (
        <div className="bg-guard-card border border-guard-border rounded-2xl p-16 text-center">
          <Image className="w-12 h-12 text-slate-600 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-slate-200">No Captured Media Yet</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            Photos and audio are automatically captured during alarm triggers or via remote Commands.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {mediaList.map((m) => {
            const dec = decryptedUrls[m._id];
            const isLoading = loadingIds[m._id];
            const errMsg = errorIds[m._id];

            return (
              <div
                key={m._id}
                className="bg-guard-card border border-guard-border rounded-2xl overflow-hidden flex flex-col group hover:border-slate-600 transition"
              >
                {/* Preview Canvas */}
                <div className="relative aspect-video bg-black flex items-center justify-center overflow-hidden">
                  {dec ? (
                    m.kind === 'audio' ? (
                      <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-slate-950 space-y-3">
                        <Volume2 className="w-8 h-8 text-purple-400" />
                        <audio controls src={dec.url} className="w-full max-w-xs" />
                      </div>
                    ) : (
                      <img
                        src={dec.url}
                        alt="Decrypted evidence photo"
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-300 cursor-pointer"
                        onClick={() => setSelectedPhoto({ item: m, url: dec.url, verified: dec.verified })}
                      />
                    )
                  ) : (
                    <div className="flex flex-col items-center justify-center p-6 text-center">
                      {m.kind === 'audio' ? (
                        <Volume2 className="w-8 h-8 text-slate-600 mb-2" />
                      ) : (
                        <Camera className="w-8 h-8 text-slate-600 mb-2" />
                      )}
                      <span className="text-[11px] font-mono text-slate-500 mb-2">
                        Encrypted Blob ({(m.size / 1024).toFixed(0)} KB)
                      </span>
                      {errMsg && (
                        <span className="text-[10px] text-red-400 mb-2 max-w-[220px] truncate" title={errMsg}>
                          {errMsg}
                        </span>
                      )}
                      <button
                        onClick={() => decryptItem(m)}
                        disabled={isLoading}
                        className="px-3.5 py-1.5 rounded-xl bg-blue-600/20 text-blue-400 border border-blue-500/30 text-xs font-semibold hover:bg-blue-600/30 transition flex items-center space-x-1.5"
                      >
                        {isLoading ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>{isLoading ? 'Decrypting...' : 'Decrypt Now'}</span>
                      </button>
                    </div>
                  )}

                  {/* Top Bar Badges */}
                  <div className="absolute top-2.5 left-2.5 flex items-center space-x-1.5">
                    <span className="bg-black/70 backdrop-blur-md text-[10px] uppercase font-mono font-bold text-white px-2 py-0.5 rounded-md border border-white/10">
                      {m.cam || m.kind}
                    </span>
                  </div>

                  {dec && (
                    <div className="absolute top-2.5 right-2.5">
                      {dec.verified ? (
                        <span className="bg-emerald-500/90 text-white text-[10px] font-mono font-bold px-2 py-0.5 rounded-md flex items-center space-x-1 shadow">
                          <ShieldCheck className="w-3 h-3" />
                          <span>Verified</span>
                        </span>
                      ) : (
                        <span className="bg-red-500/90 text-white text-[10px] font-mono font-bold px-2 py-0.5 rounded-md flex items-center space-x-1 shadow">
                          <ShieldAlert className="w-3 h-3" />
                          <span>Mismatch</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer Info */}
                <div className="p-3 bg-guard-card flex items-center justify-between text-xs border-t border-guard-border">
                  <span className="text-slate-400 font-mono text-[11px]">
                    {format(new Date(m.ts), 'HH:mm:ss (dd MMM)')}
                  </span>

                  {dec && (
                    <div className="flex items-center space-x-2">
                      {m.kind === 'photo' && (
                        <button
                          onClick={() => setSelectedPhoto({ item: m, url: dec.url, verified: dec.verified })}
                          className="p-1 text-slate-400 hover:text-white transition"
                          title="View Fullscreen"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => handleDownload(m, dec.url)}
                        className="p-1 text-slate-400 hover:text-blue-400 transition"
                        title="Download Plaintext File"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox Modal */}
      {selectedPhoto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 backdrop-blur-md p-4">
          <button
            onClick={() => setSelectedPhoto(null)}
            className="absolute top-4 right-4 text-slate-400 hover:text-white p-2 rounded-xl transition"
          >
            <X className="w-6 h-6" />
          </button>

          <div className="max-w-4xl w-full flex flex-col items-center">
            <img
              src={selectedPhoto.url}
              alt="Evidence photo"
              className="max-h-[80vh] w-auto rounded-2xl shadow-2xl border border-white/10 object-contain"
            />

            <div className="mt-4 flex items-center justify-between w-full max-w-lg bg-guard-card border border-guard-border p-3 rounded-2xl text-xs">
              <div>
                <p className="font-bold text-white capitalize">
                  {selectedPhoto.item.cam} Camera Capture
                </p>
                <p className="text-[11px] font-mono text-slate-400">
                  {format(new Date(selectedPhoto.item.ts), 'PPpp')}
                </p>
                <p className="text-[10px] font-mono text-slate-500 mt-1">
                  SHA-256: {selectedPhoto.item.sha256.slice(0, 24)}...
                </p>
              </div>

              <button
                onClick={() => handleDownload(selectedPhoto.item, selectedPhoto.url)}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
