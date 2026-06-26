"""
PiVault — Real Pi 3 Server (reference, run on the Raspberry Pi itself).

NOTE: This file is intentionally **not** included in the project's main backend
runtime. Copy it onto your Pi (see ./README.md) and run with uvicorn.
"""
from __future__ import annotations

import base64
import io
import json
import os
import secrets
import shutil
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Literal, Optional

from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.security import HTTPBasic, HTTPBasicCredentials, HTTPBearer, HTTPAuthorizationCredentials
from fastapi.middleware.cors import CORSMiddleware
from passlib.hash import bcrypt
from pydantic import BaseModel, Field
from PIL import Image

ROOT = Path(__file__).parent
CFG_PATH = ROOT / "config.json"
DEFAULT_CFG = {
    "storage_root": str(ROOT / "data"),
    "users": {},               # username -> bcrypt hash
    "api_tokens": [],          # list of long-lived tokens
    "thumb_size": 320,
}


def load_cfg() -> dict:
    if not CFG_PATH.exists():
        CFG_PATH.write_text(json.dumps(DEFAULT_CFG, indent=2))
    return json.loads(CFG_PATH.read_text())


cfg = load_cfg()
STORAGE = Path(cfg["storage_root"]).expanduser()
THUMBS = STORAGE / ".pivault_thumbs"
INDEX_FILE = STORAGE / ".pivault_index.json"
STORAGE.mkdir(parents=True, exist_ok=True)
THUMBS.mkdir(parents=True, exist_ok=True)
if not INDEX_FILE.exists():
    INDEX_FILE.write_text("{}")


# ---------- Auth ----------
basic = HTTPBasic(auto_error=False)
bearer = HTTPBearer(auto_error=False)


def check_auth(b=Depends(basic), t=Depends(bearer)):
    cfg_now = load_cfg()
    if b and b.username in cfg_now["users"]:
        if bcrypt.verify(b.password, cfg_now["users"][b.username]):
            return b.username
    if t and t.credentials in cfg_now.get("api_tokens", []):
        return "token"
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid credentials")


# ---------- Models ----------
class MediaItem(BaseModel):
    id: str
    filename: str
    folder: str = "Camera"
    type: Literal["photo", "video"] = "photo"
    size_bytes: int
    width: int = 0
    height: int = 0
    thumb_b64: str
    sync_status: str = "synced"
    location: str = "pi"
    created_at: str
    modified_at: str


# ---------- Index helpers ----------
def read_index() -> dict:
    return json.loads(INDEX_FILE.read_text())


def write_index(idx: dict) -> None:
    INDEX_FILE.write_text(json.dumps(idx))


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _thumb_bytes(src_path: Path, size: int) -> bytes:
    img = Image.open(src_path)
    img.thumbnail((size, size), Image.LANCZOS)
    img = img.convert("RGB")
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=70)
    return buf.getvalue()


def _ensure_thumb(media_id: str, src: Path) -> str:
    thumb_path = THUMBS / f"{media_id}.jpg"
    if not thumb_path.exists():
        try:
            thumb_path.write_bytes(_thumb_bytes(src, cfg.get("thumb_size", 320)))
        except Exception:
            return ""
    return base64.b64encode(thumb_path.read_bytes()).decode("ascii")


# ---------- App ----------
app = FastAPI(title="PiVault Pi Server")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.get("/api/")
def root():
    return {"message": "PiVault Pi Server", "status": "online"}


@app.post("/api/server/connect")
def connect(_user: str = Depends(check_auth)):
    return {"connected": True, "host": os.uname().nodename, "last_connected": _now()}


@app.get("/api/server/storage")
def storage_info(_=Depends(check_auth)):
    usage = shutil.disk_usage(STORAGE)
    used_gb = (usage.total - usage.free) / (1024 ** 3)
    return {
        "phone_used_gb": 0,
        "phone_total_gb": 0,
        "pi_used_gb": round(used_gb, 2),
        "pi_total_gb": round(usage.total / (1024 ** 3), 2),
    }


@app.get("/api/media")
def list_media(
    type: Optional[str] = None,
    folder: Optional[str] = None,
    limit: int = 60,
    skip: int = 0,
    _=Depends(check_auth),
):
    idx = read_index()
    items = list(idx.values())
    if type:
        items = [i for i in items if i["type"] == type]
    if folder and folder != "All":
        items = [i for i in items if i["folder"] == folder]
    items.sort(key=lambda i: i["created_at"], reverse=True)
    return {"items": items[skip : skip + limit], "total": len(items)}


@app.post("/api/media/upload")
def upload(payload: dict, _=Depends(check_auth)):
    filename = payload["filename"]
    folder = payload.get("folder", "Camera")
    media_id = str(uuid.uuid4())
    raw = payload["data_b64"]
    if "," in raw:
        raw = raw.split(",", 1)[1]
    data = base64.b64decode(raw)
    target_dir = STORAGE / folder
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / f"{media_id}_{filename}"
    target.write_bytes(data)
    thumb_b64 = _ensure_thumb(media_id, target)
    try:
        im = Image.open(target)
        w, h = im.size
    except Exception:
        w, h = 0, 0
    item = MediaItem(
        id=media_id,
        filename=filename,
        folder=folder,
        type=payload.get("type", "photo"),
        size_bytes=len(data),
        width=w,
        height=h,
        thumb_b64=f"data:image/jpeg;base64,{thumb_b64}",
        created_at=_now(),
        modified_at=_now(),
    ).model_dump()
    idx = read_index()
    idx[media_id] = item
    write_index(idx)
    return item


@app.delete("/api/media/{mid}")
def delete_media(mid: str, _=Depends(check_auth)):
    idx = read_index()
    item = idx.pop(mid, None)
    if not item:
        raise HTTPException(404, "Not found")
    target = STORAGE / item["folder"] / f"{mid}_{item['filename']}"
    if target.exists():
        target.unlink()
    thumb = THUMBS / f"{mid}.jpg"
    if thumb.exists():
        thumb.unlink()
    write_index(idx)
    return {"ok": True}


@app.get("/api/sync/stats")
def sync_stats(_=Depends(check_auth)):
    idx = read_index()
    return {
        "synced": len(idx),
        "pending": 0,
        "active": 0,
        "failed": 0,
        "total": len(idx),
    }


@app.post("/api/admin/generate_token")
def gen_token(_=Depends(check_auth)):
    tok = secrets.token_urlsafe(32)
    c = load_cfg()
    c.setdefault("api_tokens", []).append(tok)
    CFG_PATH.write_text(json.dumps(c, indent=2))
    return {"token": tok}


# For local testing: `uvicorn server:app --host 0.0.0.0 --port 8080`
