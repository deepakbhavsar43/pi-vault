"""
PiVault - Mock Pi Backend Server (Demo)
========================================
Simulates a Raspberry-Pi-as-storage server so the mobile app can be
exercised end-to-end without a real Pi on the network.

In production, this same API surface is implemented on the real Pi by
shelling out to the local filesystem via SFTP/SSH (see /app/pi-server).
"""
from fastapi import FastAPI, APIRouter, HTTPException, Query
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import io
import base64
import random
import logging
import asyncio
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional, Literal
from datetime import datetime, timezone, timedelta
import uuid
from PIL import Image, ImageDraw, ImageFont

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

app = FastAPI(title="PiVault Mock Pi Server")
api_router = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


# ---------- Models ----------

class PiServerConfig(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str = "My Pi 3"
    host: str
    port: int = 22
    username: str
    auth_method: Literal["password", "token"] = "password"
    password: Optional[str] = None
    api_token: Optional[str] = None
    connected: bool = False
    last_connected: Optional[str] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class PiServerCreate(BaseModel):
    name: str = "My Pi 3"
    host: str
    port: int = 22
    username: str
    auth_method: Literal["password", "token"] = "password"
    password: Optional[str] = None
    api_token: Optional[str] = None


class MediaItem(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    filename: str
    folder: str = "Camera"
    type: Literal["photo", "video"] = "photo"
    size_bytes: int
    width: int
    height: int
    duration_sec: Optional[float] = None  # video only
    thumb_b64: str  # data URI
    full_b64: Optional[str] = None  # data URI (lazy)
    sync_status: Literal["remote_only", "local_only", "synced", "syncing"] = "remote_only"
    location: Literal["phone", "pi", "both"] = "pi"
    created_at: str
    modified_at: str


class MediaUpload(BaseModel):
    filename: str
    folder: str = "Camera"
    type: Literal["photo", "video"] = "photo"
    data_b64: str  # data URI from phone


class TransferItem(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    media_id: str
    filename: str
    thumb_b64: str
    direction: Literal["upload", "download"]
    size_bytes: int
    progress: float = 0.0  # 0-1
    speed_mbps: float = 0.0
    status: Literal["queued", "active", "paused", "done", "failed"] = "queued"
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class Folder(BaseModel):
    name: str
    item_count: int
    cover_thumb_b64: Optional[str] = None


class Device(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    owner: str
    last_seen: str
    items_synced: int
    is_current: bool = False


class Settings(BaseModel):
    wifi_only: bool = True
    auto_sync: bool = True
    background_sync: bool = True
    delete_after_upload: bool = False
    selected_folders: List[str] = ["Camera"]


class StorageInfo(BaseModel):
    phone_used_gb: float
    phone_total_gb: float
    pi_used_gb: float
    pi_total_gb: float


# ---------- Helpers ----------

def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _strip_id(doc):
    if doc and "_id" in doc:
        doc.pop("_id")
    return doc


def _make_synth_image(seed: int, w: int = 800, h: int = 800, label: str = "PiVault") -> bytes:
    """Generate a deterministic colorful synthetic photo."""
    random.seed(seed)
    img = Image.new("RGB", (w, h))
    # Diagonal gradient
    c1 = (random.randint(40, 220), random.randint(40, 220), random.randint(40, 220))
    c2 = (random.randint(40, 220), random.randint(40, 220), random.randint(40, 220))
    for y in range(h):
        for x in range(w):
            t = (x + y) / (w + h)
            r = int(c1[0] * (1 - t) + c2[0] * t)
            g = int(c1[1] * (1 - t) + c2[1] * t)
            b = int(c1[2] * (1 - t) + c2[2] * t)
            img.putpixel((x, y), (r, g, b))
    draw = ImageDraw.Draw(img)
    # Soft circles to add texture
    for _ in range(8):
        cx = random.randint(0, w)
        cy = random.randint(0, h)
        r = random.randint(40, 200)
        col = (random.randint(0, 255), random.randint(0, 255), random.randint(0, 255), 80)
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=col, width=4)
    try:
        font = ImageFont.load_default()
        draw.text((20, h - 40), f"{label} #{seed:03d}", fill=(255, 255, 255), font=font)
    except Exception:
        pass
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=82)
    return buf.getvalue()


def _to_data_uri(b: bytes, mime: str = "image/jpeg") -> str:
    return f"data:{mime};base64,{base64.b64encode(b).decode('ascii')}"


def _thumb(full_bytes: bytes, size: int = 320) -> bytes:
    img = Image.open(io.BytesIO(full_bytes))
    img.thumbnail((size, size), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=70)
    return buf.getvalue()


FOLDERS_SEED = ["Camera", "Family", "Travel", "Screenshots", "Documents"]


async def _ensure_seed():
    count = await db.media.count_documents({})
    if count > 0:
        return
    logger.info("Seeding demo media…")
    items = []
    # Create ~36 photos + 4 "videos"
    for i in range(40):
        is_video = i >= 36
        folder = FOLDERS_SEED[i % len(FOLDERS_SEED)]
        size_var = random.choice([(800, 800), (1200, 800), (800, 1200), (1024, 768)])
        full = _make_synth_image(i + 7, w=size_var[0], h=size_var[1], label=folder)
        thumb = _thumb(full, 320)
        created = datetime.now(timezone.utc) - timedelta(days=random.randint(0, 90), hours=random.randint(0, 23))
        items.append(MediaItem(
            filename=f"IMG_{i:04d}.{'mp4' if is_video else 'jpg'}",
            folder=folder,
            type="video" if is_video else "photo",
            size_bytes=len(full) * (8 if is_video else 1),
            width=size_var[0],
            height=size_var[1],
            duration_sec=random.uniform(5, 60) if is_video else None,
            thumb_b64=_to_data_uri(thumb),
            full_b64=_to_data_uri(full),
            sync_status=random.choice(["synced", "remote_only", "synced", "synced", "syncing"]),
            location="pi" if random.random() < 0.7 else "both",
            created_at=created.isoformat(),
            modified_at=created.isoformat(),
        ).dict())
    await db.media.insert_many(items)

    # Seed default server (disconnected)
    server_exists = await db.server.find_one({})
    if not server_exists:
        await db.server.insert_one(PiServerConfig(
            host="192.168.1.42",
            username="pi",
            auth_method="password",
            password="raspberry",
            connected=False,
        ).dict())

    # Seed devices
    if await db.devices.count_documents({}) == 0:
        await db.devices.insert_many([
            Device(name="iPhone 15 (You)", owner="You", last_seen=_now(), items_synced=312, is_current=True).dict(),
            Device(name="Mom's Pixel 8", owner="Mom", last_seen=(datetime.now(timezone.utc) - timedelta(hours=3)).isoformat(), items_synced=189).dict(),
            Device(name="Dad's iPhone", owner="Dad", last_seen=(datetime.now(timezone.utc) - timedelta(days=1)).isoformat(), items_synced=421).dict(),
        ])

    # Seed settings
    if await db.settings.count_documents({}) == 0:
        await db.settings.insert_one(Settings().dict())

    # Seed a couple of active transfers
    if await db.transfers.count_documents({}) == 0:
        sample = await db.media.find({}, {"_id": 0}).limit(6).to_list(6)
        transfers = []
        for idx, m in enumerate(sample):
            status = ["active", "active", "queued", "paused", "done", "failed"][idx]
            transfers.append(TransferItem(
                media_id=m["id"],
                filename=m["filename"],
                thumb_b64=m["thumb_b64"],
                direction="upload" if idx % 2 == 0 else "download",
                size_bytes=m["size_bytes"],
                progress=[0.42, 0.78, 0.0, 0.31, 1.0, 0.0][idx],
                speed_mbps=[2.4, 4.1, 0.0, 0.0, 0.0, 0.0][idx],
                status=status,
            ).dict())
        await db.transfers.insert_many(transfers)
    logger.info("Seed complete.")


# ---------- Routes ----------

@api_router.get("/")
async def root():
    return {"message": "PiVault Mock Pi Server", "status": "online"}


@api_router.post("/seed")
async def seed_endpoint():
    # Allow forced reseed via API
    await db.media.delete_many({})
    await db.transfers.delete_many({})
    await _ensure_seed()
    return {"ok": True}


# Server connection
@api_router.get("/server")
async def get_server():
    doc = await db.server.find_one({}, {"_id": 0})
    if not doc:
        return None
    # Redact secrets
    doc.pop("password", None)
    doc.pop("api_token", None)
    return doc


@api_router.post("/server/connect")
async def connect_server(cfg: PiServerCreate):
    # Simulate connection check
    await asyncio.sleep(0.6)
    ok = bool(cfg.host) and bool(cfg.username) and (cfg.password or cfg.api_token)
    if not ok:
        raise HTTPException(status_code=400, detail="Missing credentials")
    server = PiServerConfig(**cfg.dict(), connected=True, last_connected=_now())
    await db.server.delete_many({})
    await db.server.insert_one(server.dict())
    out = server.dict()
    out.pop("password", None)
    out.pop("api_token", None)
    return out


@api_router.post("/server/disconnect")
async def disconnect_server():
    await db.server.update_many({}, {"$set": {"connected": False}})
    return {"ok": True}


@api_router.get("/server/storage", response_model=StorageInfo)
async def storage_info():
    # Compute Pi used from media sizes
    pipeline = [{"$group": {"_id": None, "total": {"$sum": "$size_bytes"}}}]
    res = await db.media.aggregate(pipeline).to_list(1)
    pi_used_b = res[0]["total"] if res else 0
    pi_used_gb = pi_used_b / (1024 ** 3)
    # Fake but realistic numbers; bound Pi used to a reasonable demo value
    return StorageInfo(
        phone_used_gb=104.2,
        phone_total_gb=128.0,
        pi_used_gb=round(38.7 + pi_used_gb, 2),
        pi_total_gb=500.0,
    )


# Media
@api_router.get("/media")
async def list_media(
    type: Optional[Literal["photo", "video"]] = None,
    folder: Optional[str] = None,
    limit: int = Query(60, le=200),
    skip: int = 0,
    include_full: bool = False,
):
    q = {}
    if type:
        q["type"] = type
    if folder and folder != "All":
        q["folder"] = folder
    projection = {"_id": 0}
    if not include_full:
        projection["full_b64"] = 0
    cursor = db.media.find(q, projection).sort("created_at", -1).skip(skip).limit(limit)
    items = await cursor.to_list(limit)
    total = await db.media.count_documents(q)
    return {"items": items, "total": total}


@api_router.get("/media/{media_id}")
async def get_media(media_id: str):
    doc = await db.media.find_one({"id": media_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Not found")
    return doc


@api_router.post("/media/upload")
async def upload_media(payload: MediaUpload):
    # Decode incoming data URI (or raw b64), regenerate thumbnail
    raw = payload.data_b64
    if "," in raw:
        raw = raw.split(",", 1)[1]
    try:
        full_bytes = base64.b64decode(raw)
    except Exception:
        raise HTTPException(400, "Invalid base64")
    width = height = 0
    if payload.type == "photo":
        try:
            im = Image.open(io.BytesIO(full_bytes))
            width, height = im.size
            thumb = _thumb(full_bytes, 320)
        except Exception:
            raise HTTPException(400, "Invalid image")
    else:
        # For demo video upload we synthesise a poster
        thumb_img = _make_synth_image(random.randint(0, 9999), 480, 360, "Video")
        thumb = _thumb(thumb_img, 320)
    item = MediaItem(
        filename=payload.filename,
        folder=payload.folder,
        type=payload.type,
        size_bytes=len(full_bytes),
        width=width,
        height=height,
        thumb_b64=_to_data_uri(thumb),
        full_b64=_to_data_uri(full_bytes) if payload.type == "photo" else None,
        sync_status="synced",
        location="both",
        created_at=_now(),
        modified_at=_now(),
    )
    await db.media.insert_one(item.dict())
    out = item.dict()
    out.pop("full_b64", None)
    return out


@api_router.delete("/media/{media_id}")
async def delete_media(media_id: str):
    res = await db.media.delete_one({"id": media_id})
    if res.deleted_count == 0:
        raise HTTPException(404, "Not found")
    return {"ok": True}


# Folders
@api_router.get("/folders")
async def list_folders():
    pipeline = [
        {"$group": {"_id": "$folder", "count": {"$sum": 1}, "cover": {"$first": "$thumb_b64"}}},
        {"$sort": {"count": -1}},
    ]
    rows = await db.media.aggregate(pipeline).to_list(50)
    return [{"name": r["_id"], "item_count": r["count"], "cover_thumb_b64": r.get("cover")} for r in rows]


# Sync / Transfer
@api_router.get("/sync/queue")
async def get_queue():
    rows = await db.transfers.find({}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return rows


@api_router.get("/sync/stats")
async def sync_stats():
    synced = await db.media.count_documents({"sync_status": "synced"})
    pending = await db.transfers.count_documents({"status": {"$in": ["queued", "active", "paused"]}})
    failed = await db.transfers.count_documents({"status": "failed"})
    active = await db.transfers.count_documents({"status": "active"})
    total = await db.media.count_documents({})
    return {"synced": synced, "pending": pending, "failed": failed, "active": active, "total": total}


@api_router.post("/sync/transfer/{tid}/pause")
async def pause_transfer(tid: str):
    res = await db.transfers.update_one({"id": tid, "status": "active"}, {"$set": {"status": "paused", "speed_mbps": 0}})
    if res.matched_count == 0:
        raise HTTPException(404, "Active transfer not found")
    return {"ok": True}


@api_router.post("/sync/transfer/{tid}/resume")
async def resume_transfer(tid: str):
    res = await db.transfers.update_one({"id": tid, "status": {"$in": ["paused", "failed", "queued"]}}, {"$set": {"status": "active", "speed_mbps": round(random.uniform(1.5, 5.5), 1)}})
    if res.matched_count == 0:
        raise HTTPException(404, "Transfer not found")
    return {"ok": True}


@api_router.post("/sync/transfer/{tid}/cancel")
async def cancel_transfer(tid: str):
    await db.transfers.delete_one({"id": tid})
    return {"ok": True}


@api_router.post("/sync/pause_all")
async def pause_all():
    await db.transfers.update_many({"status": "active"}, {"$set": {"status": "paused", "speed_mbps": 0}})
    return {"ok": True}


@api_router.post("/sync/resume_all")
async def resume_all():
    await db.transfers.update_many({"status": {"$in": ["paused", "failed"]}}, {"$set": {"status": "active", "speed_mbps": round(random.uniform(1.5, 5.5), 1)}})
    return {"ok": True}


@api_router.post("/sync/retry_failed")
async def retry_failed():
    await db.transfers.update_many({"status": "failed"}, {"$set": {"status": "queued", "progress": 0}})
    return {"ok": True}


@api_router.post("/sync/clear_done")
async def clear_done():
    await db.transfers.delete_many({"status": "done"})
    return {"ok": True}


# Devices
@api_router.get("/devices")
async def list_devices():
    return await db.devices.find({}, {"_id": 0}).to_list(50)


# Settings
@api_router.get("/settings")
async def get_settings():
    s = await db.settings.find_one({}, {"_id": 0})
    return s or Settings().dict()


@api_router.put("/settings")
async def update_settings(s: Settings):
    await db.settings.delete_many({})
    await db.settings.insert_one(s.dict())
    return s.dict()


# ---------- Background tick: progress transfers, "syncing" status ----------

async def progress_tick():
    while True:
        try:
            actives = await db.transfers.find({"status": "active"}, {"_id": 0}).to_list(50)
            for t in actives:
                new_progress = min(1.0, t["progress"] + random.uniform(0.04, 0.12))
                new_speed = round(random.uniform(1.2, 6.0), 1)
                upd = {"progress": new_progress, "speed_mbps": new_speed}
                if new_progress >= 1.0:
                    upd["status"] = "done"
                    upd["speed_mbps"] = 0
                await db.transfers.update_one({"id": t["id"]}, {"$set": upd})
                if new_progress >= 1.0:
                    await db.media.update_one({"id": t["media_id"]}, {"$set": {"sync_status": "synced", "location": "both"}})
        except Exception as e:
            logger.exception("progress_tick error: %s", e)
        await asyncio.sleep(2.0)


@app.on_event("startup")
async def on_startup():
    await _ensure_seed()
    asyncio.create_task(progress_tick())


@app.on_event("shutdown")
async def on_shutdown():
    client.close()


app.include_router(api_router)
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
