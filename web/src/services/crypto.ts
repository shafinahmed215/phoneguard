import _sodium from 'libsodium-wrappers';

let sodiumReady: Promise<typeof _sodium> | null = null;

export async function getSodium(): Promise<typeof _sodium> {
  if (!sodiumReady) {
    sodiumReady = _sodium.ready.then(() => _sodium);
  }
  return sodiumReady;
}

export interface KeyPairHex {
  publicKey: string;
  privateKey: string;
}

const STORAGE_KEY = 'phoneguard_e2ee_keys';
const IDB_NAME = 'phoneguard_keystore';
const IDB_STORE = 'keys';

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetKeyPair(): Promise<KeyPairHex | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openKeyDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(STORAGE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbPutKeyPair(pair: KeyPairHex): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openKeyDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(pair, STORAGE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
}

// Load or generate local X25519 keypair (persisted in IndexedDB + localStorage)
export async function getOrCreateKeyPair(): Promise<KeyPairHex> {
  const fromIdb = await idbGetKeyPair();
  if (fromIdb?.publicKey && fromIdb?.privateKey) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(fromIdb));
    return fromIdb;
  }

  const existing = localStorage.getItem(STORAGE_KEY);
  if (existing) {
    try {
      const parsed = JSON.parse(existing);
      if (parsed.publicKey && parsed.privateKey) {
        await idbPutKeyPair(parsed);
        return parsed;
      }
    } catch {}
  }

  const sodium = await getSodium();
  const keyPair = sodium.crypto_box_keypair();
  const hexPair: KeyPairHex = {
    publicKey: sodium.to_hex(keyPair.publicKey),
    privateKey: sodium.to_hex(keyPair.privateKey)
  };

  localStorage.setItem(STORAGE_KEY, JSON.stringify(hexPair));
  await idbPutKeyPair(hexPair);
  return hexPair;
}

// Decrypt sealed box ciphertext buffer using laptop private key
export async function decryptMediaBlob(
  encryptedBlob: ArrayBuffer | Uint8Array,
  privateKeyHex: string,
  publicKeyHex: string
): Promise<{ decryptedBytes: Uint8Array; verifiedSha256: string }> {
  const sodium = await getSodium();
  const cipherBytes = encryptedBlob instanceof Uint8Array ? encryptedBlob : new Uint8Array(encryptedBlob);
  const privKey = sodium.from_hex(privateKeyHex);
  const pubKey = sodium.from_hex(publicKeyHex);

  // crypto_box_seal_open decrypts anonymous sealed box
  const decryptedBytes = sodium.crypto_box_seal_open(cipherBytes, pubKey, privKey);

  // Calculate SHA-256 hash of plaintext for integrity verification
  const hashBuffer = await crypto.subtle.digest('SHA-256', decryptedBytes as unknown as BufferSource);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const verifiedSha256 = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');

  return { decryptedBytes, verifiedSha256 };
}

async function deriveKeyFromPassphrase(passphrase: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    256
  );
  return new Uint8Array(bits);
}

// Export encrypted backup of keypair with user passphrase (WebCrypto PBKDF2 + libsodium secretbox)
export async function exportKeyBackup(passphrase: string): Promise<string> {
  const sodium = await getSodium();
  const keyPair = await getOrCreateKeyPair();
  const jsonStr = JSON.stringify(keyPair);

  const iterations = 310000;
  const salt = sodium.randombytes_buf(16);
  const key = await deriveKeyFromPassphrase(passphrase, salt, iterations);
  const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);
  const ciphertext = sodium.crypto_secretbox_easy(jsonStr, nonce, key);

  return JSON.stringify({
    v: 2,
    kdf: 'pbkdf2-sha256',
    iterations,
    salt: sodium.to_hex(salt),
    nonce: sodium.to_hex(nonce),
    ciphertext: sodium.to_hex(ciphertext)
  });
}

// Restore keypair from passphrase-encrypted backup
export async function importKeyBackup(backupJson: string, passphrase: string): Promise<KeyPairHex> {
  const sodium = await getSodium();
  const data = JSON.parse(backupJson);

  const salt = sodium.from_hex(data.salt);
  const nonce = sodium.from_hex(data.nonce);
  const ciphertext = sodium.from_hex(data.ciphertext);
  const iterations = Number(data.iterations) || 310000;

  const key = await deriveKeyFromPassphrase(passphrase, salt, iterations);
  const decryptedStr = sodium.crypto_secretbox_open_easy(ciphertext, nonce, key, 'text');
  const keyPair: KeyPairHex = JSON.parse(decryptedStr);

  if (!keyPair.publicKey || !keyPair.privateKey) {
    throw new Error('Backup does not contain a valid keypair');
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(keyPair));
  await idbPutKeyPair(keyPair);
  return keyPair;
}
