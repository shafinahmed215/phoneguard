# ??? PhoneGuard — Theft Protection System

**PhoneGuard** turns your Android phone into a theft "flight recorder." It continuously logs location, detects theft triggers (snatch, SIM removal, shutdown, failed unlocks), uploads encrypted evidence to a backend, and lets you monitor and remotely control everything from a laptop web dashboard — even while your laptop is asleep.

---

## ?? Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [Deployment](#deployment)
- [API Reference](#api-reference)
- [Testing](#testing)
- [Android Setup](#android-setup)
- [Security Model](#security-model)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)

---

## ?? Overview

### The Problem

Phones get snatched, and the first thing a thief does is cut the phone off: SIM out, airplane mode, power off. After that, Google Find Hub has nothing to trace — no location history, no photos, no SIM-change alert, no laptop control.

### The Solution

PhoneGuard works like a flight recorder:
- **Logs location continuously** and uploads whenever any network is available
- **Detects theft triggers** — snatch, SIM removal, shutdown, failed unlocks
- **Uploads encrypted evidence** (photos, location trail, events) to a backend
- **Laptop dashboard** — live map, trail playback, event feed, remote commands (locate, ring, lock, lost mode, stand down)
- **Works while your laptop sleeps** — the backend holds the command queue and sends alerts via Telegram

### Target Device

OnePlus 10T (OxygenOS), sideloaded APK, personal use. Android 10+ (minSdk 31).

---

## ??? Architecture

```
+----------------------+        HTTPS         +---------------------------+
¦  Android app (10T)   ¦ -------------------? ¦  Backend (Node/Express)   ¦
¦  - GuardService      ¦  locations, events,  ¦  - REST + Socket.IO       ¦
¦  - triggers          ¦  media, heartbeat    ¦  - MongoDB                ¦
¦  - Room outbox       ¦ ?------------------- ¦  - object storage (media) ¦
+----------?-----------+  commands in the     ¦  - cron: dead-man switch  ¦
           ¦              heartbeat reply     +---------------------------+
           ¦ FCM high-priority                       ¦           ¦
           +-----------------------------------------+           ¦ Bot API
                           (wake-up + command)                     ?
              +-------------------------+               +------------------+
              ¦ Laptop dashboard (React)¦ ?-- HTTPS/WS -¦ Telegram alerts  ¦
              ¦ map, trail, gallery,    ¦               ¦ (text only)      ¦
              ¦ commands, export        ¦               +------------------+
              +-------------------------+
```

**Three components:**

| Component | Location | Role |
|-----------|----------|------|
| **Android App** | `android/` | Foreground tracking, mode state machine, security triggers, encrypted media capture, offline outbox, boot persistence |
| **Backend Server** | `server/` | REST + WebSocket API, auth, pairing, telemetry ingestion, command queue, FCM push, Telegram alerts, dead-man's switch, retention jobs, evidence export |
| **Web Dashboard** | `web/` | Laptop control center: login, live map, trail playback, event feed, media gallery, command panel, zone editor, evidence export, settings |

**Data flow:** Phone ? Backend (HTTPS) ? Dashboard (HTTPS/WebSocket). The phone never talks directly to the laptop.

---

## ? Features

### ?? Android App

| Feature | Description |
|---------|-------------|
| **Pairing** | QR code or one-time code from dashboard |
| **Foreground tracking service** | Restarts on reboot, app update, process kill |
| **Mode state machine** | Home ? Outside ? Alarm ? Lost |
| **Adaptive location tracking** | 5 min (Outside), 10–15 s (Alarm/Lost), battery-adaptive |
| **Offline outbox** | Room DB, 72+ hours offline, resume on reconnect |
| **Heartbeat** | Battery, charging, network, SIM state, mode |
| **SIM removal/change alert** | Instant alert when SIM is pulled or changed |
| **Security triggers** | Snatch detection, failed unlock (camera capture), shutdown last-gasp, battery checkpoints, admin removal |
| **Remote commands** | Locate now, live tracking, lost mode, stand down, photo (front/back/both), ring, lock |
| **Self-check screen** | Permission and battery-exemption status in plain language |
| **End-to-end encryption** | Media encrypted with laptop's public key (libsodium sealed boxes) |
| **Device admin** | Failed-unlock callback, lockNow(), admin-disable alert |

### ??? Backend Server

| Feature | Description |
|---------|-------------|
| **Authentication** | Passkey (WebAuthn) + TOTP + password fallback, backup codes, lockout |
| **Device pairing** | One-time code ? device token (hashed, revocable) |
| **Telemetry ingestion** | Locations, events, media, heartbeat with UUID dedupe |
| **Command queue** | FCM high-priority wake-up, expiry, status tracking |
| **Real-time updates** | Socket.IO `/live` namespace (REST fallback poll every 15 s) |
| **Telegram alerts** | Text-only alerts with throttling |
| **Dead-man's switch** | Silence detection per mode (Alarm/Lost, Outside, Home) |
| **Retention jobs** | Locations 90 days, media 30 days, events/audit 1 year |
| **Evidence export** | ZIP with GPX/CSV trail, photos, event log, SHA-256 manifest, PDF |
| **Security** | helmet, rate limiting, CSRF (double-submit), CORS, audit log |

### ?? Web Dashboard

| Feature | Description |
|---------|-------------|
| **Authentication** | Passkey, TOTP, password, backup codes |
| **Live map** | Leaflet: marker, accuracy circle, mode badge, battery, last-seen age |
| **Trail playback** | Date range, speed-colored polyline, stop detection |
| **Event feed** | Filterable, severity levels, links to photos |
| **Media gallery** | Thumbnails, client-side decryption, SHA-256 verification |
| **Command panel** | Locate, live, lost mode, photo, ring, lock, stand down |
| **Zone editor** | Geofences + trusted Wi-Fi names |
| **Evidence export** | Download ZIP reports |
| **Settings** | Intervals, thresholds, retention, Telegram chat ID, key backup |
| **Alerts** | Desktop notifications + audio on critical events |

---

## ??? Tech Stack

| Layer | Technology |
|-------|------------|
| Android | Kotlin, Jetpack Compose, minSdk 31, targetSdk 34 |
| Local storage | Room (outbox), DataStore (settings) |
| Background | Foreground service, WorkManager |
| Location | Play Services FusedLocation, Geofencing, ActivityRecognition |
| Camera | CameraX |
| Crypto | libsodium (lazysodium-android), Android Keystore |
| Networking | Retrofit, OkHttp, kotlinx.serialization |
| Push | Firebase Cloud Messaging |
| Backend | Node.js LTS, Express, TypeScript, Mongoose/MongoDB, Socket.IO |
| Backend libs | zod, helmet, express-rate-limit, pino, firebase-admin, @simplewebauthn/server, otplib, argon2, node-cron, qrcode, jszip, pdfkit |
| Dashboard | React 18, Vite, TypeScript, Tailwind, Leaflet, TanStack Query, Socket.IO client, libsodium-wrappers |
| Hosting | VPS behind Caddy (automatic HTTPS) |

---

## ?? Project Structure

```
E:\THEFT PROTECTION\
+-- android/                 # Android app (Kotlin + Compose)
¦   +-- app/src/main/java/com/phoneguard/app/
¦       +-- service/         # GuardService, CaptureService, CommandExecutor, GuardFcmService
¦       +-- triggers/        # SnatchDetector, SimWatcher, ShutdownWatcher, BootReceiver, GeofenceReceiver, GuardAdminReceiver
¦       +-- data/            # Room DB, outbox, API client (Retrofit), preferences
¦       +-- crypto/          # CryptoBox (libsodium sealed boxes)
¦       +-- ui/              # Compose screens (Pairing, SelfCheck, SafeScreen)
+-- server/                  # Backend (Node/Express/TypeScript)
¦   +-- src/
¦       +-- app.ts           # Express setup, helmet, CORS, rate limits
¦       +-- server.ts        # Bootstrap, Socket.IO, jobs, graceful shutdown
¦       +-- config.ts        # Zod-validated env config
¦       +-- db.ts            # Mongoose connection (MongoDB Atlas or in-memory fallback)
¦       +-- routes/          # auth.ts, device.ts, dashboard.ts
¦       +-- models/          # Device, Location, Event, Media, Command, Zone, Admin, Audit, PairingCode
¦       +-- services/        # logger, crypto, fcm, telegram, storage, evidence
¦       +-- jobs/            # deadman.ts, retention.ts
¦       +-- ws/live.ts       # Socket.IO /live namespace
+-- web/                     # Dashboard (React/Vite/TypeScript)
¦   +-- src/
¦   ¦   +-- pages/           # Login, Map, Trail, Events, Gallery, Commands, Zones, Settings, EvidenceExport
¦   ¦   +-- components/      # PairingModal, Navbar, AudioAlarm
¦   ¦   +-- context/         # AuthContext, DeviceContext
¦   ¦   +-- services/        # API client, crypto, WebAuthn
¦   +-- dist/                # Built dashboard (served by Express)
+-- PRD.md                   # Product Requirements Document
+-- TRD.md                   # Technical Requirements Document
+-- PLAN.md                  # Multi-agent setup plan
+-- IMPLEMENTATION_SUMMARY.md
+-- PROJECT_COMPLETE.md
+-- CLAUDE.md                # Project instructions
+-- .gitignore
+-- server/.env              # Dev environment (NOT committed)
+-- server/.env.example      # Environment template
+-- README.md                # This file
```

---

## ?? Prerequisites

- **Node.js** 22+ (for backend and web)
- **Android Studio** with SDK 34+ (for building the APK)
- **MongoDB** (Atlas free tier or self-hosted)
- **Firebase project** with Cloud Messaging enabled
- **Telegram bot** (via @BotFather)
- **Domain name** with DNS access (for HTTPS/passkeys)
- **Git**

---

## ?? Quick Start

### 1. Clone the Repository

```bash
git clone https://github.com/shafinahmed215/phoneguard.git
cd phoneguard
```

### 2. Backend Setup

```bash
cd server

# Copy environment template
cp .env.example .env

# Edit .env with your values (see Configuration section)
# At minimum: MONGO_URI, SESSION_SECRET, PUBLIC_URL

# Install dependencies
npm install

# Build TypeScript
npm run build

# Start the server (development)
npm run dev

# Or start production build
npm start
```

The server will run on `http://localhost:4000` (or your configured PORT).

### 3. Web Dashboard

The dashboard is already built and served by the Express server. To rebuild:

```bash
cd web
npm install
npm run build
```

### 4. Android App

1. Open `android/` in Android Studio
2. Add your `google-services.json` to `android/app/src/main/assets/`
3. Configure signing (see Android Setup below)
4. Build and install the APK on your OnePlus 10T
5. Grant all required permissions (location all-the-time, camera, notifications, device admin, battery exemption, autostart)
6. Open the app and scan the pairing QR code from the dashboard

### 5. First-Time Setup (End-to-End)

1. Deploy the backend and open the dashboard on your laptop
2. Register with passkey (or password + TOTP) and print backup codes
3. Dashboard generates the pairing QR (contains server URL, one-time code, laptop's public encryption key)
4. Install the APK on the phone and scan the QR
5. Grant all permissions; every row on the self-check screen should be green
6. Draw home/safe zones and add trusted Wi-Fi names on the dashboard map
7. Walk outside — confirm Outside mode and first fix appear on the laptop

---

## ?? Configuration

### Server Environment Variables (`server/.env`)

```env
# Environment
NODE_ENV=production
PORT=4000
PUBLIC_URL=https://your-domain.com

# Database (REQUIRED in production)
MONGO_URI=mongodb+srv://user:pass@cluster.mongodb.net/phoneguard

# Authentication & Sessions
SESSION_SECRET=super-secure-random-string-min-32-chars

# Telegram Bot Alerts
TELEGRAM_BOT_TOKEN=123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11
TELEGRAM_CHAT_ID=123456789

# Firebase Cloud Messaging
FCM_SERVICE_ACCOUNT_JSON={"type":"service_account",...}

# Media Storage
MEDIA_STORAGE_TYPE=local        # local | s3
MEDIA_VAULT_PATH=./data/media_vault
S3_ENDPOINT=
S3_BUCKET=
S3_KEY=
S3_SECRET=
```

### Required External Services

| Service | Purpose | Setup |
|---------|---------|-------|
| MongoDB | Primary database | Atlas free tier or self-hosted |
| Firebase | FCM push notifications | Create project, enable Cloud Messaging, download service account JSON |
| Telegram | Alerts | Create bot via @BotFather, get token and chat ID |
| Domain + Caddy | HTTPS reverse proxy | Required for passkeys in production |

---

## ?? Deployment

### Production Checklist

1. **Set `NODE_ENV=production`** in `server/.env`
2. **Set a real `MONGO_URI`** — the server fatally exits if missing in production
3. **Rotate `SESSION_SECRET`** — never use the dev default in production
4. **Set `PUBLIC_URL=https://your-domain.com`** — passkeys require HTTPS
5. **Configure Caddy** (or nginx) for automatic HTTPS termination
6. **Add Firebase `google-services.json`** to `android/app/src/main/assets/`
7. **Add Firebase service account JSON** to server via `FCM_SERVICE_ACCOUNT_JSON`
8. **Configure Telegram bot** token and chat ID
9. **Generate Android release keystore** and add `signingConfig` to `android/app/build.gradle.kts`
10. **Build the server** (`cd server && npm run build`) so `dist/` exists
11. **Set up a process manager** (pm2 or systemd) for auto-restart
12. **Configure backups** — nightly encrypted Mongo dump, stored off-server

### Recommended Stack

- **VPS**: Small instance in Singapore (low latency to Dhaka)
- **Reverse proxy**: Caddy (automatic Let's Encrypt HTTPS)
- **Process manager**: pm2 or systemd
- **Database**: MongoDB Atlas free tier
- **Media storage**: Local disk (or Cloudflare R2 / S3)
- **CI/CD**: GitHub Actions (lint, test, build)

---

## ?? API Reference

### Device API (Bearer device token)

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/v1/pair` | Exchange one-time code for device token |
| POST | `/v1/device/heartbeat` | Status in, pending commands out |
| POST | `/v1/device/locations` | Batch of up to 100 location points |
| POST | `/v1/device/events` | Security events |
| POST | `/v1/device/media` | Multipart: encrypted blob + metadata |
| POST | `/v1/device/commands/:id/ack` | Command received |
| POST | `/v1/device/commands/:id/result` | Command result |
| GET | `/v1/device/commands` | Pending commands |
| GET | `/v1/device/config` | Zones, intervals, thresholds |

### Dashboard API (session cookie + CSRF)

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/v1/auth/register` | Admin registration |
| POST | `/v1/auth/login` | Password + TOTP login |
| POST | `/v1/auth/passkey/*` | WebAuthn passkey flows |
| POST | `/v1/auth/totp/*` | TOTP management |
| POST | `/v1/pairing/code` | Generate QR pairing payload |
| GET | `/v1/devices/:id` | Device status |
| GET | `/v1/devices/:id/locations` | Trail history |
| GET | `/v1/devices/:id/events` | Event feed |
| GET | `/v1/devices/:id/media` | Media gallery |
| POST | `/v1/devices/:id/commands` | Queue a command |
| PUT | `/v1/devices/:id/zones` | Replace zones |
| POST | `/v1/devices/:id/export` | Build evidence ZIP |
| GET | `/v1/audit` | Audit log |

### Health Check

```http
GET /health
```

Returns `{ status: "ok", app, env, time }`.

---

## ?? Testing

### Backend E2E Tests

```bash
cd server
node test_e2e.js
```

Tests health check, admin registration, pairing, phone pairing, heartbeat, locations, events, media, and commands.

### Field Test Matrix (from TRD §9.2)

| Test | Pass Condition |
|------|---------------|
| Walk out of home | Outside mode in < 2 min, first fix on laptop in < 10 min |
| Rickshaw/bus ride | Trail has no gaps over 10 min |
| Drop phone on bed | No alarm |
| Shake/throw phone, then walk fast | Snatch alert |
| Toggle airplane mode | Silence alert, then backfill after reconnect |
| Pull SIM | SIM_CHANGED event within 60 s (on Wi-Fi) |
| Two wrong PINs | Front photo on laptop |
| Power off | SHUTDOWN event with last fix |
| Reboot | Tracking resumes in < 2 min |
| 2 hours offline, then reconnect | All points backfilled |

---

## ?? Android Setup (OnePlus 10T / OxygenOS)

1. **Battery**: Set app to "Don't optimize" or "Allow background activity"
2. **Auto-launch**: Enable for the app
3. **Recents**: Lock the app in the recents screen
4. **Location**: Set to "Allow all the time"
5. **Permission auto-reset**: Turn off ("Remove permissions if app isn't used")
6. **Notification channel**: Set to lowest importance, but don't disable

Open the self-check screen — every row should be green.

### Required Permissions

| Permission | Purpose |
|------------|---------|
| `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION` | Tracking |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION/CAMERA/MICROPHONE` | Service types |
| `CAMERA`, `RECORD_AUDIO` | Photo/audio capture |
| `POST_NOTIFICATIONS` | Foreground notification |
| `ACTIVITY_RECOGNITION` | Motion state |
| `READ_PHONE_STATE`, `READ_PHONE_NUMBERS` | SIM watch |
| `RECEIVE_BOOT_COMPLETED` | Restart after boot |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | Doze exemption |
| `USE_EXACT_ALARM` / `SCHEDULE_EXACT_ALARM` | Self-restart |
| `BIND_DEVICE_ADMIN` | Failed unlock, lock |
| `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `INTERNET` | Networking |

---

## ?? Security Model

- **No auth factor on the phone** — no SMS recovery, no phone authenticator
- **Passkey or TOTP + printed backup codes** for dashboard login
- **E2E encrypted media** — laptop's public key encrypts; server stores ciphertext only
- **Device tokens** — 256-bit entropy, hashed server-side, revocable
- **TLS in transit**, encrypted disk at rest recommended
- **Rate limiting** — login 5/15 min per IP, device endpoints 120/min
- **CSRF protection** — double-submit cookie pattern
- **Audit log** — every dashboard action recorded
- **No logging** of coordinates or tokens in application logs
- **Secrets** in environment variables, never in the repo

---

## ??? Roadmap

| Milestone | Scope | Status |
|-----------|-------|--------|
| M0 Spikes | Camera from background, direct boot, shutdown broadcast, unlock-failure callback, battery baseline | ? Complete |
| M1 MVP | Pairing, modes, location, outbox, heartbeat, SIM alert, dead-man's switch, Telegram, dashboard | ? Complete |
| M2 Triggers & Media | Snatch detector, failed-unlock selfie, last gasp, E2E media, ring, lock, gallery, evidence export | ? Complete |
| M3 Hardening | Admin/permission alerts, Wi-Fi/cell logging, SMS fallback, Bluetooth trigger, biometric lock, retention | ?? In Progress |

### Open Decisions

1. Seal location payloads E2E or keep server-readable
2. Object store: Cloudflare R2, AWS S3, or local disk
3. Map tile provider (check OSM terms)
4. Auto-lock on snatch on by default?
5. SMS fallback phrase and trusted numbers

---

## ?? Contributing

1. **Create a feature branch** from `main`: `git checkout -b feature/your-feature-name`
2. **Make your changes** and test thoroughly
3. **Commit** with a descriptive message
4. **Push** to your branch: `git push origin feature/your-feature-name`
5. **Open a pull request** against `main`

> **Note**: For error tracking, all changes are committed to feature branches. If a branch introduces issues, it can be identified and reverted without affecting `main`.

---

## ?? License

This project is for personal use. Not for redistribution.

---

## ?? Support

For issues, bugs, or feature requests, open a GitHub issue in this repository.

**Repository**: https://github.com/shafinahmed215/phoneguard

---

*Built for theft protection — not for confrontation. The app produces evidence for police. It is not a recovery tool. Do not go after the phone yourself.*
