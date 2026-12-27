# PRD: PhoneGuard (working title)

**Version:** 0.1 draft | **Date:** 2026-10-10 | **Owner:** Shafin
**Target device:** OnePlus 10T (OxygenOS) | **Distribution:** sideloaded APK, personal use
**Control surface:** laptop web dashboard

---

## 1. Overview

**Problem.** Phones get snatched in Dhaka all the time, and the first thing a thief does is cut the phone off: SIM out, airplane mode, power off. After that there's nothing to trace. The owner is left with an IMEI number and a police report.

**Idea.** An Android app that works like a flight recorder. While the phone is outside, it logs location and uploads it whenever any network is available. When something suspicious happens (snatch, SIM pulled, failed unlocks, shutdown), it switches to alarm mode: fast location updates, photos from both cameras, and an instant alert. Everything is viewed and controlled from a laptop dashboard, so you never need the stolen phone's own screen.

**Goal in one line.** Capture a usable location trail and photo evidence in the first minutes after a theft, and keep tracking if the phone ever reconnects.

---

## 2. Baseline: what the 10T already does

| Protection | State | What it doesn't cover |
|---|---|---|
| Google Find Hub | On | Needs the phone online or near other Android devices. No photos, no trail history, no SIM-change alert. |
| Find Hub offline finding | On | Same as above. Location pings are sparse and you don't control them. |
| Location always on | On | Only a setting. Nothing collects or uploads the data. |
| Control panel blocked on lock screen | On | Stops airplane mode from the lock screen. Doesn't stop power-off or pulling the SIM tray. |
| Snatch detection (system feature) | On | Locks the phone, but doesn't tell you anything happened. |

The app doesn't replace any of these. It fills the gaps: history, evidence, alerts, and laptop control.

---

## 3. Goals and non-goals

### Goals

1. A location fix reaches the server at least every 10 minutes while the phone is outside and online.
2. An alert reaches the laptop within 60 seconds of a trigger when the phone has any data connection.
3. Alerts carry front and back camera photos when Android allows the capture.
4. Tracking restarts on its own after reboot, app update, or being killed.
5. Locate, lost mode, ring, lock, and photo all work from the laptop.
6. One-click evidence export that's usable for a police GD.
7. Idle battery cost is low enough that you never feel like switching the app off.

### Non-goals

- Play Store release, multiple users, or multiple phones (v1).
- Surviving a factory reset or reflash. Factory Reset Protection and Find Hub cover that layer.
- Remote wipe in v1. Find Hub already has erase, and a wipe would destroy the trail.
- Tracking a phone that's powered off with no connectivity. Nothing can.
- Recording people who aren't involved. Photos and audio only happen in alarm/lost mode or on explicit command.
- Confronting the thief. The app produces evidence for police. It isn't a recovery tool.
- iOS.

---

## 4. Scenarios

| # | Scenario | What the app should do |
|---|---|---|
| S1 | Phone snatched while in use (street, rickshaw, bus window) | Detect the snatch, lock the screen, enter alarm mode, send an alert with location, stream fast fixes. |
| S2 | Phone lifted from a bag, still locked. Thief pulls the SIM or powers off. | Alert on SIM removal. Send a last-gasp upload on shutdown. Laptop shows silence plus last known position. |
| S3 | Phone left in a ride or shop | Owner turns on lost mode from the laptop, rings the phone, watches the map. |
| S4 | Thief reboots the phone | Tracking resumes after boot, before the first unlock if Android allows it. |
| S5 | False alarm (dropped phone, running for a bus) | Alarm stands down after a biometric check on the phone or a one-click stand-down on the laptop. |

---

## 5. Product principles

1. **Laptop is the command center.** The phone is a sensor and transmitter. Nothing important should need the phone's own UI.
2. **No auth factor lives on the phone.** Dashboard login can't depend on SMS codes, phone authenticator apps, or the phone's Google prompt. A stolen phone must never lock you out.
3. **Cheap when idle, aggressive when threatened.** Low-rate logging by default, fast and loud only in alarm mode.
4. **Offline first.** Record locally, upload when any network shows up.
5. **Quiet.** No sounds, toasts, or screens that tell a thief what's running. Android requires one foreground notification, so it gets a low-key generic channel.
6. **Evidence quality.** Every photo and event carries timestamps and a hash.

---

## 6. Operating modes

| Mode | Entered when | Behavior | Exits when |
|---|---|---|---|
| **Home** | Inside a home/safe zone, or on a trusted Wi-Fi | Heartbeat every 30 min. No location logging. Sensors off. | Leaves all zones and trusted Wi-Fi |
| **Outside** | Leaves all zones with no trusted Wi-Fi | Location every ~5 min (adaptive), heartbeat every 5 min, snatch detector on | Enters a zone, or trusted Wi-Fi for 2+ min |
| **Alarm** | Any trigger fires | Location every 10-15 s, photos, immediate alert, uploads newest-first | Stand-down from laptop, or biometric "I'm safe" on the phone |
| **Lost** | Owner sets it from the laptop | Same as Alarm, with battery-adaptive intervals | Owner clears it from the laptop, or biometric on the phone |

Alarm and Lost intervals stretch as the battery drops: 15 s above 50%, 30 s at 20-50%, 60 s below 20%, 5 min below 8%.

---

## 7. Requirements

Priority: **P0** = MVP, **P1** = v1, **P2** = later.

### 7.1 Phone app

| ID | Requirement | Pri |
|---|---|---|
| PA-01 | Pair with the backend by scanning a QR code (or typing a one-time code) from the dashboard | P0 |
| PA-02 | Foreground tracking service restarts after reboot, app update, and process kill | P0 |
| PA-03 | Home/Outside detection from geofences plus trusted Wi-Fi | P0 |
| PA-04 | Outside mode logs location about every 5 min. Alarm mode logs every 10-15 s. | P0 |
| PA-05 | Local outbox. Nothing is lost during 72+ hours offline. Uploads resume when a network returns. | P0 |
| PA-06 | Heartbeat with battery, charging state, network type, SIM state, and mode | P0 |
| PA-07 | Alert when a SIM is removed or changed | P0 |
| PA-08 | Execute commands from the laptop: locate now, live tracking, lost mode, stand down | P0 |
| PA-09 | Self-check screen showing missing permissions and battery exemptions, in plain language | P0 |
| PA-10 | Snatch detector: enter alarm mode, send alert, optionally lock the screen | P1 |
| PA-11 | Front-camera photo on the 2nd failed unlock | P1 |
| PA-12 | Last-gasp upload on shutdown and at critical battery | P1 |
| PA-13 | Front and back photos on trigger or command, uploaded encrypted | P1 |
| PA-14 | Ring at full volume on command | P1 |
| PA-15 | Remote lock on command | P1 |
| PA-16 | Alert when device admin is removed, the app is uninstalled, or a key permission is revoked | P1 |
| PA-17 | Audio clip (max 30 s) on command | P2 |
| PA-18 | Log new Wi-Fi BSSIDs and cell tower IDs for coarse positioning without GPS | P2 |
| PA-19 | Bluetooth disconnect trigger (watch or earbuds) | P2 |
| PA-20 | SMS fallback: a trusted number texts a secret phrase, phone replies with location | P2 |
| PA-21 | App opens only behind biometric. Disguised app name and icon. | P2 |

### 7.2 Laptop dashboard

| ID | Requirement | Pri |
|---|---|---|
| DB-01 | Login with passkey, or password plus TOTP, with printed backup codes | P0 |
| DB-02 | Live map: last position, accuracy circle, mode badge, battery, "last seen" age | P0 |
| DB-03 | Trail history with time filter and playback | P0 |
| DB-04 | Event feed with severity levels | P0 |
| DB-05 | Command panel with confirmation: locate, live tracking, lost mode, stand down | P0 |
| DB-06 | Zone editor for home/safe zones and trusted Wi-Fi | P0 |
| DB-07 | Photo gallery linked to events, decrypted in the browser | P1 |
| DB-08 | Commands for photo, ring, and lock | P1 |
| DB-09 | Evidence export: ZIP with GPX/CSV trail, photos, event log, SHA-256 manifest, PDF summary | P1 |
| DB-10 | Settings for intervals, thresholds, retention, and alert channels | P1 |
| DB-11 | Desktop notification and sound on new alarm events | P1 |

### 7.3 Backend and alerts

| ID | Requirement | Pri |
|---|---|---|
| BE-01 | Ingest APIs for locations, events, media, with de-duplication | P0 |
| BE-02 | Dead-man's switch: alert when a phone that was Outside goes silent | P0 |
| BE-03 | Telegram alerts with throttling | P0 |
| BE-04 | Command queue with expiry and status tracking | P0 |
| BE-05 | Retention and thinning jobs | P1 |
| BE-06 | Audit log of every dashboard action | P1 |
| BE-07 | Email fallback alert | P2 |

---

## 8. Key flows

### 8.1 First-time setup

1. Deploy the backend and open the dashboard on the laptop. Register with a passkey (or password + TOTP) and print the backup codes.
2. Dashboard generates the pairing QR. It contains the server URL, a one-time code, and the laptop's public encryption key.
3. Install the APK on the phone and scan the QR.
4. Grant permissions: location (all the time), camera, notifications, device admin, activity recognition, battery exemption, autostart.
5. Open the self-check screen. Every row must be green.
6. Draw home and campus zones on the dashboard map and add trusted Wi-Fi names.
7. Do a field test: walk out, confirm Outside mode and the first fix on the laptop.

### 8.2 Theft response (laptop runbook)

1. Alert arrives on Telegram. Open the dashboard.
2. Check the mode badge, last position, and photos.
3. Turn on Lost mode. Send "photo both" and "locate now".
4. Watch the trail. If the phone goes silent, note the last position and time.
5. Export the evidence ZIP.
6. File a GD with the police. Give them the IMEI (dial `*#06#` earlier and keep a copy off the phone) and the export.
7. Report the IMEI to your operator and BTRC for blocking. Check the current process, since it may have changed.
8. Don't go after the phone yourself.

---

## 9. Success metrics

| Metric | Target |
|---|---|
| Snatch to first laptop alert (phone online) | 60 s or less |
| Outside periods with a fix at least every 10 min | 95% or more |
| Commands delivered to an online phone | 95% within 30 s |
| Tracking resumes after reboot | Within 2 min of boot |
| False alarms | 1 per week or fewer |
| Home-mode battery cost | 1% per day or less |
| Outside-mode battery cost | About 0.5% per hour or less |

The battery numbers are first targets. Measure them in M1 and adjust.

---

## 10. Assumptions and constraints

- One user, one phone, sideloaded APK. Play Store policies on SMS, device admin, and background location don't apply.
- The backend is hosted on a public server, not on the laptop. Alerts and the command queue keep working while the laptop sleeps.
- Android 10+ hides IMEI and ICCID from normal apps, so SIM-change detection uses slot state, carrier code, and subscription IDs. The new number is included only when the OS exposes it.
- Android 9+ restricts background camera access. Photo capture needs the workarounds listed in the TRD spikes.
- OxygenOS kills background apps aggressively. The self-check screen and setup steps exist because of this.
- Target running cost: free tiers or one small VPS.

---

## 11. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Background camera blocked on Android 14+ | No photos on some triggers | Spike S1 in M0. Fallbacks: overlay permission, show-when-locked activity. |
| OxygenOS stops the service | Gaps in tracking | Foreground service, battery exemption, autostart, self-check, heartbeat gap alerts |
| Thief powers off quickly | No upload | Dead-man's switch gives last known position. Checkpoints at 15% and 5% battery. |
| Snatch detector too sensitive or too dull | False alarms or misses | Record real motion data, tune thresholds, keep a "label this ride" test mode |
| Laptop key lost | Photos unreadable | Passphrase-wrapped key backup stored offline |
| Dashboard account takeover | Attacker sees your location trail | Passkey or TOTP, rate limits, audit log, no SMS recovery |
| Battery drain makes you disable the app | Protection lost | Mode-based design, measured budgets, adaptive intervals |
| Thief factory-resets | App gone | Out of scope. FRP and Find Hub remain. |

---

## 12. Release plan

Rough estimates for a solo build alongside coursework.

| Milestone | Scope | Time |
|---|---|---|
| **M0 Spikes** | Camera from background, direct boot, shutdown broadcast, unlock-failure callback, battery baseline (see TRD section 11) | 1 week |
| **M1 MVP** | Pairing, modes, location logging, outbox, heartbeat, SIM alert, dead-man's switch, Telegram, dashboard map/trail/events, locate and lost mode, self-check | 2-3 weeks |
| **M2 Triggers and media** | Snatch detector, failed-unlock selfie, last gasp, photos with E2E encryption, ring, lock, gallery, evidence export | 2-3 weeks |
| **M3 Hardening** | Uninstall alerts, Wi-Fi/cell fallback, SMS fallback, Bluetooth trigger, biometric lock, disguised label, retention jobs, field testing | 2 weeks |

---

## 13. Open questions

1. Is the phone's snatch detection Google's Theft Detection Lock or a OnePlus feature? It affects how much the app's own detector duplicates.
2. Can the 10T's power menu be disabled on the lock screen? If yes, turn it off.
3. Hosting choice: small VPS in Singapore or a free-tier platform?
4. Which object store for photos: Cloudflare R2, S3, or the VPS disk?
5. Should alerts go to one private Telegram chat only, or also to a second trusted person?
