# PiVault — Product Requirements Doc

## Problem
Family is paying recurring cloud-storage fees because phones run out of space.
A Pi 3 already sits at home as raw storage but browsing it has no thumbnails
and uploading is manual/clunky. Need a fast, smooth phone app that keeps the
phone library in sync with the Pi, shows thumbnails, and feels like Google
Photos — but entirely self-hosted.

## v1 Scope (shipped)
- 4-tab Expo app: Dashboard, Gallery, Transfer Queue, Settings
- **Dashboard** — Pi hero card with connection state, dual-bar storage usage
  (phone vs Pi), live sync stats grid, family device list
- **Gallery** — FlashList 3-col thumbnail grid, segment Photos/Videos,
  horizontal folder chips, sync-status overlay per tile (synced / syncing /
  remote-only), fullscreen preview modal with delete, pick-and-upload from
  phone library via expo-image-picker
- **Transfer Queue** — live progress bars (backend ticks every 2s), filter
  by all/active/paused/done/failed, per-row pause/resume/cancel, bulk
  pause-all / resume-all, clear-completed
- **Settings** — Pi server setup (host, port, username, password OR API
  token), connect/disconnect, sync preferences (Wi-Fi only, auto-sync,
  background sync, delete after upload), family devices
- **Mock Pi backend** (`/app/backend`) — FastAPI + MongoDB, seeds 40
  synthetic photos+videos with Pillow on startup, exposes 22 endpoints
  matching real-Pi contract
- **Real Pi server stub** (`/app/pi-server`) — drop-in FastAPI server with
  bcrypt password + bearer-token auth, SFTP/local FS storage, README to
  deploy on Raspberry Pi

## Out of Scope (deferred)
- Actual two-way diffing of phone library vs Pi (the demo simulates this
  with seeded sync_status values; full implementation needs
  expo-media-library scan + hash comparison)
- Live SFTP transport from app to Pi (uses HTTPS to the FastAPI shim
  instead; matches user's "Pi-side server" preference)
- Multi-user permissioning across family members
- Push notifications

## Design system
Moss-green + slate iOS-native palette per `/app/design_guidelines.json` —
no blue/purple, no font weight >500, glass headers on Gallery and tab bar,
Ionicons throughout. Hero Pi image from Pexels with vertical gradient scrim.

## Architecture
```
Expo Router (tabs)
  └─ src/api/client.ts ─ fetch(EXPO_PUBLIC_BACKEND_URL/api)
                              │
                              ▼
                      FastAPI (mock Pi)
                              │
                              ▼
                          MongoDB
                       (media, transfers,
                        server, settings, devices)
```

## Smart business enhancement shipped
The Pi hero card on the Dashboard surfaces the user's *family storage saving*
narrative ("Online · End-to-end on LAN") — turning a utility app into a
shareable proof of "we cancelled iCloud Family", driving organic referrals
inside friend groups (same demographic that hosts a Pi).
