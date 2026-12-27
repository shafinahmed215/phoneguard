# TRD: PhoneGuard (working title)

**Version:** 0.1 draft | **Date:** 2026-10-10 | **Owner:** Shafin
**Companion doc:** PRD.md (requirement IDs like PA-04 refer to it)

---

## 1. System overview

Three parts: an Android app on the 10T, a hosted backend, and a laptop dashboard. The backend sits in the middle so alerts and queued commands work even when the laptop is asleep or the phone is offline.

```
 ┌──────────────────────┐        HTTPS         ┌───────────────────────────┐
 │  Android app (10T)   │ ───────────────────► │  Backend (Node/Express)   │
 │  - GuardService      │  locations, events,  │  - REST + Socket.IO       │
 │  - triggers          │  media, heartbeat    │  - MongoDB                │
 │  - Room outbox       │ ◄─────────────────── │  - object storage (media) │
 └──────────▲───────────┘  commands in the     │  - cron: dead-man switch  │
            │              heartbeat reply     └──────┬───────────┬────────┘
            │ FCM high-priority                       │           │
            └─────────────────────────────────────────┘           │ Bot API
                          (wake-up + command)                     ▼
                                                        ┌──────────────────┐
              ┌─────────────────────────┐               │ Telegram alerts  │
              │ Laptop dashboard (React)│ ◄── HTTPS/WS ─┤ (text only)      │
              │ map, trail, gallery,    │               └──────────────────┘
              │ commands, export        │
              └─────────────────────────┘
```

**Design rules**

- The phone only ever talks to the backend (HTTPS) and receives FCM. It never talks to the laptop directly.
- Photos and audio are encrypted on the phone with the laptop's public key. The server stores ciphertext only.
- Location and event metadata are readable by the server (needed for geofence checks, silence detection, and alerts). They're protected by TLS in transit and disk encryption at rest.
- Every upload carries a client-generated UUID, so retries never create duplicates.

---

## 2. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| Android | Kotlin, minSdk 31, targetSdk 34 or newer | Single module, package-by-feature |
| Android UI | Jetpack Compose | Only the pairing, self-check, and "I'm safe" screens |
| Local storage | Room (outbox), DataStore (settings) | Both in device-protected storage for Direct Boot |
| Background | Foreground service, WorkManager | WorkManager is the backup path, not the hot path |
| Location | Play Services: FusedLocationProvider, Geofencing, ActivityRecognition | |
| Camera | CameraX with a `LifecycleService` | |
| Crypto | lazysodium-android (libsodium sealed boxes), Android Keystore | |
| Networking | OkHttp, Retrofit, kotlinx.serialization | |
| Push | Firebase Cloud Messaging | Free |
| QR pairing | CameraX plus ML Kit barcode scanning | |
| Backend | Node.js LTS, Express, Mongoose, Socket.IO | Matches your MERN experience |
| Backend libs | zod, helmet, express-rate-limit, pino, firebase-admin, @simplewebauthn/server, otplib, argon2, node-cron | |
| Database | MongoDB Atlas free tier or MongoDB on the VPS | |
| Media storage | S3-compatible bucket (Cloudflare R2 is one option) | Open decision |
| Dashboard | React 18, Vite, TypeScript, TanStack Query, Tailwind | Served by Express, same origin, no CORS |
| Map | React-Leaflet | Check the tile provider's terms. Public OSM tiles aren't meant for heavy use. |
| Dashboard crypto | libsodium-wrappers | Decrypts photos in the browser |
| Export | JSZip, pdfkit (server) | |
| Hosting | Small VPS in Singapore (low latency to Dhaka) behind Caddy for automatic HTTPS | Any host with a stable HTTPS endpoint works |

---

## 3. Android app

### 3.1 Components

| Component | Type | Job |
|---|---|---|
| `GuardService` | Foreground service, type `location` | Owns the mode state machine, location requests, sensors, and live upload loop |
| `ModeController` | Class inside the service | Home / Outside / Alarm / Lost transitions |
| `LocationTracker` | Class | FusedLocation requests, adaptive interval, last-fix cache |
| `ZoneManager` | Class | Geofences from the server config plus trusted Wi-Fi matching |
| `TriggerManager` | Class | Registers and unregisters all detectors per mode |
| `SnatchDetector` | Detector | Accelerometer spike plus motion-state change |
| `SimWatcher` | Detector | SIM state and subscription changes |
| `ShutdownWatcher` | Detector | `ACTION_SHUTDOWN` and low-battery checkpoints |
| `GuardAdminReceiver` | `DeviceAdminReceiver` | Failed-unlock callback, admin-disable alert, `lockNow()` |
| `NetworkWatcher` | Detector | Connectivity callback, new Wi-Fi, flushes outbox on reconnect |
| `CaptureService` | Foreground service, types `camera`/`microphone`, short-lived | Takes photos and audio, then stops itself |
| `Outbox` | Room DAO plus `SyncWorker` | Queue, batching, retry |
| `GuardFcmService` | `FirebaseMessagingService` | Receives high-priority wake-ups and commands |
| `CommandExecutor` | Class | Runs commands and reports results |
| `BootReceiver` | Receiver | Restarts the service on boot and app update |
| `CryptoBox` | Class | Sealed-box encryption with the laptop's public key |
| `SelfCheck` | Compose screen | Shows permission and battery-exemption status |

### 3.2 Mode state machine

```
        zone exit && no trusted wifi             trigger
  HOME ─────────────────────────────► OUTSIDE ───────────► ALARM
   ▲  ◄───────────────────────────────  │  ▲                  │
   │     zone enter OR trusted wifi 2min│  └──────────────────┘
   │                                    │      stand-down / biometric "I'm safe"
   │                                    │
   └────────────── any mode ◄─── LOST ◄─┴── command SET_LOST (from any mode)
                  clear-lost command / biometric
```

- Alarm and Lost don't exit on their own. A thief who has the PIN still can't tap "I'm safe", because that action requires `BiometricPrompt` with `BIOMETRIC_STRONG` only (no PIN fallback).
- Transition debounce: leaving Outside needs 2 minutes on trusted Wi-Fi or a geofence enter, to avoid flapping at a gate.
- Mode is persisted in device-protected storage, so a reboot returns to the same mode.

### 3.3 Location pipeline

| Mode | Priority | Interval | Min distance | Upload |
|---|---|---|---|---|
| Home | none | none | none | heartbeat only |
| Outside | `PRIORITY_BALANCED_POWER_ACCURACY` | 5 min | 50 m | batched with heartbeat |
| Alarm / Lost | `PRIORITY_HIGH_ACCURACY` | 10-15 s (battery-adaptive) | 0 | immediate, newest first |

- ActivityRecognition transitions adjust Outside mode: still for 10+ min stretches the interval to 10 min, walking or vehicle returns it to 5 min.
- Each point stores: lat, lng, accuracy, speed, bearing, provider, mode, battery, device time, UUID.
- If no fix arrives within the interval, record a "no fix" marker. Silence with no marker means the service was killed, which is useful when you review gaps.
- Cache the last good fix to disk on every update so the last-gasp path doesn't wait on GPS.

### 3.4 Triggers

| Trigger | Mechanism | Permission | Notes |
|---|---|---|---|
| Snatch | `TYPE_ACCELEROMETER` (batched) gated by `TYPE_SIGNIFICANT_MOTION`, plus ActivityRecognition | `ACTIVITY_RECOGNITION`, `HIGH_SAMPLING_RATE_SENSORS` not needed under 200 Hz | Starting rule: peak above ~2.5-3 g for under 300 ms, then sustained movement above ~2 m/s within 8 s. These numbers are guesses. Tune them with recorded data. Only runs in Outside mode. |
| SIM removed/changed | Runtime-registered receiver for `ACTION_SIM_STATE_CHANGED`, plus `SubscriptionManager.OnSubscriptionsChangedListener` | `READ_PHONE_STATE`, `READ_PHONE_NUMBERS` | The 10T is dual SIM, so handle both slots. ICCID and IMEI aren't readable on Android 10+. Compare slot state, MCC/MNC, carrier name, and subscription IDs. |
| Failed unlock | `DeviceAdminReceiver.onPasswordFailed()` | Device admin with `<watch-login/>` policy | Count attempts. Capture the front camera on the 2nd failure. Counter resets on success. |
| Shutdown | Runtime receiver for `ACTION_SHUTDOWN` | none | Best effort, you get a few seconds. Send the cached fix and the event only, no photo. |
| Critical battery | `ACTION_BATTERY_LOW` plus polling | none | Checkpoint uploads at 15% and 5%. |
| Admin removal | `onDisableRequested()` and `onDisabled()` | Device admin | Alert before removal when the OS gives the chance. |
| Permission revoked | Periodic self-check in heartbeat | none | Heartbeat includes the self-check bitmap. |
| Unknown Wi-Fi (P2) | `ConnectivityManager.NetworkCallback` with `FLAG_INCLUDE_LOCATION_INFO` | Location | Log SSID and BSSID. |
| Bluetooth drop (P2) | `BluetoothDevice.ACTION_ACL_DISCONNECTED` | `BLUETOOTH_CONNECT` | Only for a chosen watch or earbuds. |

Register receivers at runtime from `GuardService` wherever Android's implicit-broadcast limits apply.

### 3.5 Photo and audio capture

- `CaptureService` starts only on a trigger or command, captures, hands the file to the Outbox, and stops.
- Sequence: open front camera, capture one JPEG, close, open back camera, capture, close. Target about 300 KB per JPEG (resize to ~1280 px on the long edge, quality 80).
- Rate limit: max 6 photos per 10 minutes in Alarm mode.
- Hash first, encrypt second: SHA-256 of the plaintext JPEG goes into the event metadata, then the bytes are sealed with the laptop's public key.
- **Background start problem.** Since Android 14 a camera foreground service can't start from the background without an exemption. Plans, in order:
  - **A.** High-priority FCM message (a documented exemption). Works for laptop commands.
  - **B.** Failed-unlock and snatch triggers: test whether the admin receiver or the `SYSTEM_ALERT_WINDOW` permission gives the exemption on the 10T.
  - **C.** Launch a show-when-locked activity with a 1 px preview for the capture. A thief might notice a flicker.
  - Decide in spike S1.

### 3.6 Outbox and sync

Room tables (device-protected storage):

```
outbox(id TEXT PK, kind TEXT, payload BLOB, created_at INT, attempts INT,
       next_try_at INT, priority INT, status TEXT)   -- queued | sending | done | dead
media_files(id TEXT PK, path TEXT, sha256 TEXT, event_id TEXT, size INT)
```

- Kinds: `location`, `event`, `heartbeat`, `media`.
- Batching: up to 100 locations per request.
- Retry: exponential backoff from 15 s up to 1 h. In Alarm mode, the service retries every 15 s and skips WorkManager.
- Ordering: newest first in Alarm mode (the latest position matters most), oldest first otherwise.
- On network regain (`NetworkCallback.onAvailable`), flush immediately.
- Caps: 50,000 location rows, 200 MB media. Drop the oldest non-event rows first.
- Fallback: `SyncWorker` runs periodically (15 min minimum) in case the service is dead.

### 3.7 Command handling

- Commands arrive two ways: an FCM data message (`{type:"cmd", id}`) that makes the phone call `GET /v1/device/commands`, and piggybacked in the heartbeat reply. The second path covers FCM being dropped by OxygenOS.
- Every command is acknowledged on receipt and reported again with its result.
- Execution table:

| Command | Action |
|---|---|
| `LOCATE_NOW` | One high-accuracy fix, upload immediately |
| `LIVE_START` / `LIVE_STOP` | Temporary Alarm-rate tracking for N minutes |
| `SET_LOST` / `CLEAR_LOST` | Enter or leave Lost mode |
| `STAND_DOWN` | Leave Alarm mode |
| `PHOTO` | `CaptureService` with `cam` = front, back, or both |
| `RING` | Max alarm volume via `AudioManager`, play the alarm stream for N seconds |
| `LOCK` | `DevicePolicyManager.lockNow()` |
| `AUDIO` (P2) | Record up to 30 s |
| `SET_CONFIG` | Update zones, intervals, thresholds |

### 3.8 Persistence across reboot and kill

- `BootReceiver` handles `LOCKED_BOOT_COMPLETED`, `BOOT_COMPLETED`, and `MY_PACKAGE_REPLACED`. Mark the receiver, service, and FCM service `directBootAware`.
- Keep config, token, and the outbox in device-protected storage (`createDeviceProtectedStorageContext()`).
- Use `START_STICKY` plus a self-restart `AlarmManager` exact alarm (needs `USE_EXACT_ALARM` or `SCHEDULE_EXACT_ALARM`).
- Starting a location foreground service from the background is allowed when the app holds `ACCESS_BACKGROUND_LOCATION`. Verify this on the 10T.
- Keystore keys used for the device token must not require an unlocked device. Verify in spike S2.

### 3.9 Permissions

| Permission | Why |
|---|---|
| `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION` | Tracking |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `_CAMERA`, `_MICROPHONE` | Service types |
| `CAMERA`, `RECORD_AUDIO` | Capture |
| `POST_NOTIFICATIONS` | Foreground notification |
| `ACTIVITY_RECOGNITION` | Motion state |
| `READ_PHONE_STATE`, `READ_PHONE_NUMBERS` | SIM watch |
| `RECEIVE_BOOT_COMPLETED` | Restart after boot |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | Doze exemption |
| `USE_EXACT_ALARM` or `SCHEDULE_EXACT_ALARM` | Self-restart |
| `BIND_DEVICE_ADMIN` (via receiver) | Failed unlock, lock |
| `SYSTEM_ALERT_WINDOW` | Only if spike S1 needs it |
| `BLUETOOTH_CONNECT` | P2 |
| `RECEIVE_SMS`, `SEND_SMS` | P2 |
| `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `INTERNET` | Networking |

### 3.10 OnePlus setup checklist (menu names vary by OxygenOS version)

1. Battery: set the app to "Don't optimize" or "Allow background activity".
2. Enable auto-launch for the app.
3. Lock the app in the recents screen.
4. Keep location at "Allow all the time".
5. Turn off permission auto-reset ("Remove permissions if app isn't used").
6. Notification channel for the foreground service: set to the lowest importance, but don't disable it.

The self-check screen should deep-link to each setting it flags.

### 3.11 Foreground notification

- Channel "Sync", importance MIN, lock-screen visibility SECRET, generic text ("Sync active"), neutral icon.
- Android 14+ lets users swipe away foreground notifications. The service keeps running.

---

## 4. Backend

### 4.1 Folder layout

```
server/
  src/
    app.ts              express setup, helmet, rate limits
    routes/             auth, pair, device, devices, commands, zones, export
    services/           fcm, telegram, deadman, retention, evidence, crypto
    models/             Device, Location, Event, Media, Command, Zone, Admin, Audit
    ws/                 socket.io namespace /live
    jobs/               deadman.ts, retention.ts
  web/                  built dashboard (static)
```

### 4.2 Device API (Bearer device token)

| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/pair` | Exchange a one-time code for a device token. Body: code, FCM token, device info. |
| POST | `/v1/device/heartbeat` | Status in, `{pendingCommands[], config?}` out |
| POST | `/v1/device/locations` | Batch of up to 100 points |
| POST | `/v1/device/events` | One or more events |
| POST | `/v1/device/media` | Multipart: encrypted blob plus metadata |
| POST | `/v1/device/commands/:id/ack` | Command received |
| POST | `/v1/device/commands/:id/result` | Command result |
| GET | `/v1/device/commands` | Pending commands (called after FCM wake-up) |
| GET | `/v1/device/config` | Zones, intervals, thresholds |

### 4.3 Dashboard API (session cookie, CSRF token)

| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/auth/register`, `/v1/auth/login`, `/v1/auth/passkey/*`, `/v1/auth/totp/*` | Login flows |
| POST | `/v1/pairing/code` | Generate QR payload |
| GET | `/v1/devices/:id` | Status, last state |
| GET | `/v1/devices/:id/locations?from&to&limit` | Trail |
| GET | `/v1/devices/:id/events?from&to&severity` | Events |
| GET | `/v1/devices/:id/media` and `/v1/media/:id/blob` | Gallery and ciphertext |
| POST | `/v1/devices/:id/commands` | Queue a command |
| GET | `/v1/devices/:id/commands` | Command history and status |
| PUT | `/v1/devices/:id/zones` | Replace zones |
| POST | `/v1/devices/:id/export` | Build evidence ZIP |
| GET | `/v1/audit` | Dashboard action log |

### 4.4 Live channel

Socket.IO namespace `/live`, authenticated by the session cookie. Events: `location`, `event`, `media`, `status`, `command`. The dashboard keeps a REST fallback poll every 15 s if the socket drops.

### 4.5 Data models (MongoDB)

```
devices   { _id, name, model, osVersion, fcmToken, tokenHash, pairedAt, lastSeenAt,
            lastState{mode,battery,charging,net,simState,lat,lng,acc,ts}, config }
locations { _id(uuid), deviceId, ts, recvTs, lat, lng, acc, speed, bearing,
            provider, mode, battery }       // idx (deviceId, ts desc), unique _id
events    { _id(uuid), deviceId, type, severity, ts, recvTs, data, acknowledged }
media     { _id(uuid), deviceId, eventId, kind, cam, ts, size, sha256,
            storageKey, encAlg:"sealed_box" }
commands  { _id(uuid), deviceId, type, params, status, createdAt, expiresAt,
            sentAt, ackAt, doneAt, result }
zones     { _id, deviceId, name, kind, lat, lng, radiusM, wifiBssids[] }
admins    { _id, email, passkeys[], passwordHash?, totpSecretEnc, backupCodeHashes[],
            e2eePublicKey }
audit     { _id, adminId, action, ts, ip, meta }
```

Command status: `queued` → `sent` → `acked` → `done` | `failed` | `expired`.

### 4.6 Command dispatch

1. Dashboard creates a command (status `queued`, TTL default 7 days).
2. Backend sends an FCM data message with `priority: high`. FCM TTL matches the command TTL (max 4 weeks).
3. Phone wakes and fetches `/v1/device/commands`. Any heartbeat also returns pending commands.
4. If a command isn't acked within 30 s, the dashboard shows "waiting for phone" and the server re-sends FCM every 5 minutes until the TTL ends.

### 4.7 Dead-man's switch

Cron every minute. For each device:

| Last known mode | Silence threshold | Severity |
|---|---|---|
| Alarm / Lost | 3 × current interval (min 2 min) | critical |
| Outside | 15 min (3 × heartbeat) | high |
| Home | 2 h | info |

On breach, create a `device_silent` event with the last position, last battery, and last network, then send a Telegram alert. Re-alert at 1 h, then daily. A returning heartbeat creates a `device_back` event.

### 4.8 Telegram alerts

- Text only: type, time, battery, mode, last known position as a map link, and the dashboard link.
- Throttle: max 1 alert per type per 2 minutes. Critical events skip the throttle once.
- No photos in Telegram. Media is encrypted and only the dashboard can decrypt it.

### 4.9 Retention

| Data | Default |
|---|---|
| Locations | 90 days (older than 14 days downsampled to one point per 10 min) |
| Media | 30 days |
| Events | 1 year |
| Audit log | 1 year |

Evidence exports can be generated before expiry and stored by you.

---

## 5. Dashboard

### 5.1 Pages

| Page | Content |
|---|---|
| Map | Live marker, accuracy circle, mode badge, battery, last-seen age, recent trail, command buttons |
| Trail | Date range, speed-colored polyline, playback slider, stop detection |
| Events | Filterable feed, severity colors, links to photos |
| Gallery | Thumbnails, decrypt on click, verify SHA-256 |
| Commands | History with status, new command form with confirm dialog |
| Zones | Draw circles on the map, add trusted Wi-Fi names |
| Settings | Intervals, thresholds, retention, Telegram chat ID, key backup |
| Export | Pick a range, build ZIP |

### 5.2 Behavior

- Marker colors: green < 2 min old, amber < 15 min, red older. Grey badge when mode is Home.
- A `critical` event plays a sound and raises a desktop notification if the tab is open.
- The Lost mode button asks for one confirmation. No wipe command exists.

---

## 6. Security

### 6.1 Threat model

| Threat | Mitigation |
|---|---|
| Thief removes SIM / powers off | Dead-man's switch, SIM alert, last gasp, battery checkpoints |
| Thief reboots | Direct Boot restart |
| Thief opens the app | App behind biometric (P2). Settings can't change without it. |
| Thief uninstalls or removes admin | Device admin disable alert. Uninstall needs unlock. |
| Network eavesdropping | TLS everywhere, certificate pinning (P2) |
| Server breach | Media is E2E encrypted. Device tokens stored hashed. Location is readable, so keep the DB on an encrypted disk with a firewall. |
| Dashboard takeover | Passkey or TOTP, argon2 passwords, rate limiting, lockout, audit log |
| Locked out by theft | No factor lives on the phone. Printed backup codes. |
| Forged device uploads | Per-device token, 256 bits, hashed server-side, revocable |
| Replay | UUID dedupe, timestamp skew check (flag over 5 min) |
| Command abuse | Only logged-in admins can queue commands. Audit log records each one. |

### 6.2 Device pairing

1. Dashboard calls `/v1/pairing/code`. Server returns a code (valid 5 min, single use) and the QR payload `{url, code, e2eePublicKey}`.
2. Phone scans the QR and calls `/v1/pair` with the code, FCM token, and device info.
3. Server returns a device token. The phone stores it encrypted with an Android Keystore key.
4. The phone stores the laptop's public key in the same way.

### 6.3 End-to-end encryption for media

- Laptop generates an X25519 keypair in the browser on first login. The private key never leaves the laptop. It's stored in IndexedDB, wrapped with a passphrase (Argon2id via libsodium).
- Export an encrypted key backup file during setup and keep it offline.
- Phone encrypts each photo or audio file with `crypto_box_seal`. The server stores the sealed blob.
- Dashboard decrypts with the private key, then checks the SHA-256 from the event metadata.
- Open decision: also seal location payloads for stronger privacy. The cost is that Telegram alerts can't include a map link.

### 6.4 Dashboard authentication

- Primary: WebAuthn passkey on the laptop (platform authenticator or a hardware key).
- Alternative: password (argon2id) plus TOTP. The TOTP secret goes in a laptop password manager, not on the phone.
- Ten single-use backup codes, printed.
- No SMS codes, no email-only reset.
- Sessions: HTTP-only, Secure, SameSite=Strict cookie, 12 h idle expiry, CSRF token on mutations.

### 6.5 Operational security

- Secrets (Mongo URI, FCM service account, Telegram token, session secret) in environment variables, not in the repo.
- helmet, strict CSP, rate limits (login 5 per 15 min per IP, device endpoints 120 per minute per device).
- Backups: nightly Mongo dump, encrypted, stored off the server.
- Don't log coordinates or tokens in application logs.

---

## 7. Data formats

### Location batch

```json
POST /v1/device/locations
{
  "points": [
    { "id": "6f1c...", "ts": 1760086500000, "lat": 23.8103, "lng": 90.4125,
      "acc": 18.5, "speed": 1.2, "bearing": 140, "provider": "fused",
      "mode": "OUTSIDE", "battery": 71 }
  ]
}
```

### Event

```json
POST /v1/device/events
{
  "events": [
    { "id": "a9d2...", "type": "SNATCH_DETECTED", "severity": "critical",
      "ts": 1760086620000,
      "data": { "peakG": 3.1, "lat": 23.8104, "lng": 90.4127, "battery": 71,
                "autoLocked": true } }
  ]
}
```

Event types: `SNATCH_DETECTED`, `SIM_CHANGED`, `UNLOCK_FAILED`, `SHUTDOWN`, `BATTERY_CHECKPOINT`, `ADMIN_REMOVED`, `PERMISSION_LOST`, `MODE_CHANGED`, `COMMAND_DONE`, `device_silent`, `device_back`.

### Heartbeat

```json
POST /v1/device/heartbeat
{ "ts": 1760086800000, "mode": "OUTSIDE", "battery": 70, "charging": false,
  "net": "cell", "carrier": "Grameenphone", "simSlots": [true, false],
  "selfCheck": { "bgLocation": true, "batteryExempt": true, "admin": true,
                 "camera": true, "notif": true },
  "queueDepth": 0, "appVersion": "0.1.0" }
```

Reply:

```json
{ "pendingCommands": [ { "id": "c1...", "type": "PHOTO", "params": { "cam": "both" } } ],
  "configVersion": 4 }
```

### FCM wake-up

```json
{ "token": "...", "android": { "priority": "high", "ttl": "604800s" },
  "data": { "type": "cmd", "id": "c1..." } }
```

---

## 8. Reliability and offline behavior

| Situation | Behavior |
|---|---|
| No network | Write to outbox. Retry on reconnect. |
| Network up but server unreachable | Backoff. Keep logging. |
| FCM dropped by OxygenOS | Commands arrive on the next heartbeat. In Alarm mode the heartbeat is at most 15-60 s. |
| Service killed | `START_STICKY`, exact-alarm restart, WorkManager heartbeat. Gap shows on the dashboard. |
| GPS unavailable indoors | Use balanced provider (Wi-Fi/cell). Mark provider in the point. |
| Clock changed by thief | Server stores `recvTs`. Dashboard flags points with skew over 5 min. |
| Reboot before unlock | Device-protected storage plus direct-boot-aware components. Verify in spike S2. |

---

## 9. Testing

### 9.1 Automated

- Unit: mode state machine (all transitions and debounce), outbox ordering and backoff, SIM diff logic, crypto round trip (Android seals, browser opens).
- Backend: API tests with Supertest, dedupe, command lifecycle, dead-man's switch thresholds with a fake clock.
- Dashboard: Playwright smoke test for login, map load, command send.

### 9.2 Field test matrix

| Test | Pass condition |
|---|---|
| Walk out of home | Outside mode in under 2 min. First fix on laptop in under 10 min. |
| Rickshaw or bus ride | Trail has no gaps over 10 min |
| Drop the phone on a bed | No alarm |
| Shake or throw the phone onto a sofa, then walk fast | Snatch alert (calibration data) |
| Toggle airplane mode while outside | Silence alert, then backfill after reconnect |
| Pull the SIM | `SIM_CHANGED` event on laptop within 60 s (on Wi-Fi) |
| Two wrong PINs | Front photo on laptop |
| Power off | `SHUTDOWN` event with last fix |
| Reboot | Tracking resumes in under 2 min, before unlock if possible |
| Overnight Doze | Home heartbeat still arrives |
| 2 hours offline, then reconnect | All points backfilled |
| Battery drops to 5% | Checkpoint uploaded |
| Laptop sleeping | Telegram alert arrives anyway |

### 9.3 Battery measurement

Run `adb shell dumpsys batterystats --reset`, use the phone for a normal day in each mode, then compare against the PRD targets. Keep a log of results per build.

---

## 10. Deployment

- One small VPS (Singapore region). Caddy for HTTPS, Node under `pm2` or systemd, MongoDB Atlas free tier or local Mongo.
- Domain or subdomain for the server. HTTPS is required for passkeys.
- Firebase project (FCM only). Put `google-services.json` in the app and the service account key on the server.
- Telegram: create a bot with BotFather, message it once, store the chat ID.
- Environment variables:

```
MONGO_URI, SESSION_SECRET, FCM_SERVICE_ACCOUNT_JSON, TELEGRAM_BOT_TOKEN,
TELEGRAM_CHAT_ID, S3_ENDPOINT, S3_BUCKET, S3_KEY, S3_SECRET, PUBLIC_URL
```

- CI: GitHub Actions runs lint, tests, and builds the APK and the web bundle.
- Release: sideload the signed APK. Keep the signing key off the server.

---

## 11. Spikes (M0)

Do these first. Each one can reshape the design.

| # | Question | Pass | If it fails |
|---|---|---|---|
| S1 | Can the camera capture start from the background on the 10T (Android 14+) on a failed unlock, on a snatch trigger, and on an FCM command? | Photo saved in all three cases with the screen off | Use plan B or C from section 3.5 |
| S2 | Does the service, FCM, and outbox run after reboot before the first unlock? | First heartbeat arrives before PIN entry | Resume after unlock only, and rely on the dead-man's switch |
| S3 | Does `ACTION_SHUTDOWN` fire on a power-menu shutdown, and can an upload finish? | Event reaches server | Rely on cached last fix and silence detection |
| S4 | Does `onPasswordFailed()` fire reliably on the 10T with a PIN or fingerprint? | Event on every failed attempt | Use a lock-screen activity overlay or skip the trigger |
| S5 | What's the real battery cost of 50 Hz accelerometer batching plus significant-motion gating? | At or under the PRD target | Lower sample rate or gate on ActivityRecognition only |
| S6 | Does OxygenOS keep the service alive for 24 h with all exemptions on? | No gaps over 10 min | Add watchdog alarm, review OEM-specific settings |
| S7 | Can a location foreground service start from the boot receiver on the installed Android version? | Service running within 2 min of boot | Use a short-lived worker plus visible notification |

---

## 12. Milestones and tasks

### M0 Spikes (1 week)
- Build a throwaway app per spike. Record results in a table in this doc.
- Update sections 3.5, 3.8, and 3.4 with what you learn.

### M1 MVP (2-3 weeks)
- Backend: auth (passkey and TOTP), pairing, ingest APIs, heartbeat, command queue, FCM, Telegram, dead-man's switch.
- Android: pairing, `GuardService`, `ModeController`, location pipeline, outbox, SIM watcher, `CommandExecutor` (locate, live, lost, stand down), self-check screen, boot restart.
- Dashboard: login, map, trail, events, zones, command panel.
- Exit test: the field matrix rows for walking, airplane toggle, SIM pull, reboot.

### M2 Triggers and media (2-3 weeks)
- Snatch detector with a recording mode for tuning, failed-unlock capture, last gasp, `CaptureService`, E2E encryption, gallery, ring, lock, evidence export, desktop notifications.
- Exit test: full theft drill with a friend playing the thief (agreed in advance, safe place).

### M3 Hardening (2 weeks)
- Admin and permission alerts, Wi-Fi/cell logging, SMS fallback, Bluetooth trigger, biometric app lock, disguised label, retention jobs, certificate pinning, key-backup flow, backup and restore drill.
- Exit test: a week of normal use with no gap alerts and battery inside target.

---

## 13. Open decisions

1. Seal location payloads end to end or keep them readable by the server (section 6.3).
2. Object store: R2, S3, or local disk.
3. Map tile provider.
4. Whether auto-lock on snatch is on by default (it duplicates the system feature, but it's a useful backup).
5. SMS fallback phrase handling and which trusted numbers to allow.
6. Whether to add a second device later (the data model already carries `deviceId`).
