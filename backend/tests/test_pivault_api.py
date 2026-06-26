"""PiVault backend API tests."""
import os
import io
import base64
import time
import pytest
import requests
from PIL import Image

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://pi-photo-vault.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"


@pytest.fixture(scope="session")
def s():
    sess = requests.Session()
    sess.headers.update({"Content-Type": "application/json"})
    return sess


# ---------- Server config ----------
class TestServer:
    def test_get_server(self, s):
        r = s.get(f"{API}/server")
        assert r.status_code == 200
        d = r.json()
        assert d is not None
        assert "password" not in d and "api_token" not in d
        assert "host" in d

    def test_connect_missing_creds(self, s):
        r = s.post(f"{API}/server/connect", json={"host": "1.2.3.4", "username": "pi"})
        assert r.status_code == 400

    def test_connect_then_disconnect(self, s):
        r = s.post(f"{API}/server/connect", json={
            "name": "Test Pi", "host": "192.168.1.99", "port": 22,
            "username": "pi", "auth_method": "password", "password": "secret"
        })
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["connected"] is True
        assert d["host"] == "192.168.1.99"
        assert "password" not in d
        # verify GET persisted
        g = s.get(f"{API}/server").json()
        assert g["connected"] is True
        assert g["host"] == "192.168.1.99"
        # disconnect
        r = s.post(f"{API}/server/disconnect")
        assert r.status_code == 200
        g = s.get(f"{API}/server").json()
        assert g["connected"] is False

    def test_storage(self, s):
        r = s.get(f"{API}/server/storage")
        assert r.status_code == 200
        d = r.json()
        for k in ("phone_used_gb", "phone_total_gb", "pi_used_gb", "pi_total_gb"):
            assert k in d and isinstance(d[k], (int, float))


# ---------- Media ----------
class TestMedia:
    def test_list_default(self, s):
        r = s.get(f"{API}/media")
        assert r.status_code == 200
        d = r.json()
        assert "items" in d and "total" in d
        assert len(d["items"]) <= 60
        assert d["total"] >= 1
        # full_b64 excluded by default
        assert d["items"][0].get("full_b64") in (None, "") or "full_b64" not in d["items"][0]

    def test_list_filters(self, s):
        r = s.get(f"{API}/media", params={"type": "photo", "limit": 5})
        assert r.status_code == 200
        d = r.json()
        assert len(d["items"]) <= 5
        for it in d["items"]:
            assert it["type"] == "photo"
        # folder filter
        rf = s.get(f"{API}/media", params={"folder": "Camera", "limit": 10}).json()
        for it in rf["items"]:
            assert it["folder"] == "Camera"

    def test_get_full(self, s):
        listed = s.get(f"{API}/media", params={"type": "photo", "limit": 1}).json()
        mid = listed["items"][0]["id"]
        r = s.get(f"{API}/media/{mid}")
        assert r.status_code == 200
        d = r.json()
        assert d.get("full_b64")

    def test_upload_and_delete(self, s):
        # generate small jpeg
        img = Image.new("RGB", (32, 32), (200, 100, 50))
        buf = io.BytesIO()
        img.save(buf, format="JPEG")
        b64 = base64.b64encode(buf.getvalue()).decode()
        before = s.get(f"{API}/media").json()["total"]
        r = s.post(f"{API}/media/upload", json={
            "filename": "TEST_upload.jpg", "folder": "Camera",
            "type": "photo", "data_b64": f"data:image/jpeg;base64,{b64}"
        })
        assert r.status_code == 200, r.text
        item = r.json()
        assert item["filename"] == "TEST_upload.jpg"
        assert item["thumb_b64"].startswith("data:image/jpeg;base64,")
        after = s.get(f"{API}/media").json()["total"]
        assert after == before + 1
        # delete
        d = s.delete(f"{API}/media/{item['id']}")
        assert d.status_code == 200
        # 404 after
        g = s.get(f"{API}/media/{item['id']}")
        assert g.status_code == 404


# ---------- Folders ----------
class TestFolders:
    def test_folders(self, s):
        r = s.get(f"{API}/folders")
        assert r.status_code == 200
        rows = r.json()
        assert isinstance(rows, list) and len(rows) >= 1
        for row in rows:
            assert "name" in row and "item_count" in row and row["item_count"] >= 1


# ---------- Sync / Transfers ----------
class TestSync:
    def test_queue_and_stats(self, s):
        q = s.get(f"{API}/sync/queue").json()
        assert isinstance(q, list)
        st = s.get(f"{API}/sync/stats").json()
        for k in ("synced", "pending", "active", "failed", "total"):
            assert k in st

    def test_pause_resume_cancel(self, s):
        q = s.get(f"{API}/sync/queue").json()
        active = [t for t in q if t["status"] == "active"]
        if not active:
            s.post(f"{API}/sync/resume_all")
            time.sleep(0.5)
            q = s.get(f"{API}/sync/queue").json()
            active = [t for t in q if t["status"] == "active"]
        if active:
            tid = active[0]["id"]
            r = s.post(f"{API}/sync/transfer/{tid}/pause")
            assert r.status_code == 200
            q2 = s.get(f"{API}/sync/queue").json()
            t = next((x for x in q2 if x["id"] == tid), None)
            assert t and t["status"] == "paused"
            r = s.post(f"{API}/sync/transfer/{tid}/resume")
            assert r.status_code == 200
        # pause_all/resume_all
        assert s.post(f"{API}/sync/pause_all").status_code == 200
        assert s.post(f"{API}/sync/resume_all").status_code == 200
        # retry_failed / clear_done
        assert s.post(f"{API}/sync/retry_failed").status_code == 200
        assert s.post(f"{API}/sync/clear_done").status_code == 200

    def test_cancel_deletes(self, s):
        q = s.get(f"{API}/sync/queue").json()
        if not q:
            pytest.skip("no transfers")
        tid = q[0]["id"]
        r = s.post(f"{API}/sync/transfer/{tid}/cancel")
        assert r.status_code == 200
        q2 = s.get(f"{API}/sync/queue").json()
        assert all(x["id"] != tid for x in q2)

    def test_progress_tick_advances(self, s):
        # Ensure something active
        s.post(f"{API}/sync/resume_all")
        time.sleep(0.2)
        q1 = s.get(f"{API}/sync/queue").json()
        actives = [t for t in q1 if t["status"] == "active"]
        if not actives:
            pytest.skip("no active transfers to verify tick")
        before = actives[0]["progress"]
        tid = actives[0]["id"]
        time.sleep(3.0)
        q2 = s.get(f"{API}/sync/queue").json()
        t = next((x for x in q2 if x["id"] == tid), None)
        # either progress advanced, or completed and removed/marked done
        if t is None:
            return
        assert t["progress"] >= before


# ---------- Devices ----------
class TestDevices:
    def test_devices(self, s):
        r = s.get(f"{API}/devices")
        assert r.status_code == 200
        rows = r.json()
        assert any(d.get("is_current") for d in rows)


# ---------- Settings ----------
class TestSettings:
    def test_roundtrip(self, s):
        cur = s.get(f"{API}/settings").json()
        new = dict(cur)
        new["wifi_only"] = not cur["wifi_only"]
        new["auto_sync"] = not cur["auto_sync"]
        r = s.put(f"{API}/settings", json=new)
        assert r.status_code == 200
        got = s.get(f"{API}/settings").json()
        assert got["wifi_only"] == new["wifi_only"]
        assert got["auto_sync"] == new["auto_sync"]
        # restore
        s.put(f"{API}/settings", json=cur)
