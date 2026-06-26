# PiVault — Real Pi 3 Server (Reference Implementation)

This folder contains a **drop-in FastAPI server** that you deploy on your Raspberry Pi 3.
It exposes the exact same `/api` surface that the PiVault mobile app talks to, but
instead of mock data it reads from / writes to a real folder on your Pi over SFTP/SSH
(falling back to the local filesystem since the API runs on the Pi itself).

> ⚠️ This is shipped as separate, runnable Python code. The mobile app you are
> previewing today talks to the **mock** backend (`/app/backend`) so you can
> experience the full UX before flashing your Pi.

## Quick start on your Pi

```bash
# SSH into the Pi
ssh pi@raspberrypi.local

# 1. Install Python deps
sudo apt update && sudo apt install -y python3-venv libjpeg-dev
python3 -m venv ~/pivault-venv
source ~/pivault-venv/bin/activate
pip install fastapi uvicorn[standard] pillow python-multipart aiofiles passlib[bcrypt]

# 2. Copy server.py and config.json to ~/pivault/
mkdir -p ~/pivault && cp server.py config.json ~/pivault/

# 3. Edit config.json
nano ~/pivault/config.json
#   storage_root: where to keep family media (e.g. /mnt/usbdrive/pivault)
#   users: username -> bcrypt password hash, OR set api_tokens

# 4. Run it
cd ~/pivault
uvicorn server:app --host 0.0.0.0 --port 8080

# 5. (optional) auto-start with systemd
sudo cp pivault.service /etc/systemd/system/
sudo systemctl enable --now pivault
```

In the mobile app's **Settings → Pi Server**, enter:
- Host: your Pi's LAN IP
- Port: 8080
- Auth: Password or API Token (matching `config.json`)

## API contract (parity with mock backend)

```
GET    /api/server               -> { connected, host, … }
POST   /api/server/connect       -> verifies credentials
GET    /api/server/storage       -> disk usage from `df`
GET    /api/media                -> { items, total }
GET    /api/media/{id}           -> full media payload (base64 or stream)
POST   /api/media/upload         -> accepts base64 from phone
DELETE /api/media/{id}
GET    /api/folders
GET    /api/sync/queue
GET    /api/sync/stats
POST   /api/sync/transfer/{id}/{pause|resume|cancel}
GET    /api/devices
GET/PUT /api/settings
```

## Auth
Two modes — both honored simultaneously:
1. **Username/password** — bcrypt-hashed in `config.json`, sent via `Authorization: Basic ...`
2. **API token** — long-lived random strings in `config.json`, sent via `Authorization: Bearer <token>`

## Hardware tips for Pi 3
- USB 3 SSD on a powered hub > the Pi 3's SD card.
- Pi 3 has only Fast Ethernet (100 Mbps) — bottleneck for large libraries.
- Generate thumbnails **once** at upload and cache them. Browsing must not
  touch the original files.
- Use `Pillow` with the simd fork for ~3x faster thumbnailing.

See `server.py` in this folder for the full implementation.
