"""OMRON cloud sync: read blood-pressure readings straight from OMRON's
own cloud (the community-documented OMRON connect API) and merge them
into the app's BP records — no Apple Health in the middle.

  POST https://oi-api.ohiomron.com/app/login
       {app: 'OCM', country: 'US', emailAddress, password}
       -> {success, accessToken, expiresIn}
  GET  https://oi-api.ohiomron.com/app/v2/sync/bp
       ?nextpaginationKey=0&lastSyncedTime=0&phoneIdentifier=
       -> {success, data: [{measurementDate (ms, UTC), systolic,
            diastolic, pulse, ...}], lastSyncedTime, nextPaginationKey?}

Credentials live ONLY in omron_config.json in the project folder
(git-ignored, never committed) — the same pattern as the Dexcom keys.
The BP page drives it:
  GET  /api/omron/status  -> {configured, last_sync}
  POST /api/omron/config  -> save {email, password}
  POST /api/omron/sync    -> login, pull, merge into BP records
"""
from __future__ import annotations

import json
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from api import config
from api.bp import BPMixin
from api.core import CoreMixin
from api.labs import LabsMixin
from api.uploads import UploadsMixin
from api.weight import WeightMixin

AUTO_SYNC_HOUR = 7  # daily auto-sync: first server tick at/after 7 AM local
_last_auto_attempt: datetime | None = None

API_BASE = "https://oi-api.ohiomron.com"
CONFIG_PATH = config.PROJECT_DIR / "omron_config.json"
LOCAL_TZ = ZoneInfo("America/Los_Angeles")
SOURCE = "OMRON cloud sync"
SYNC_LOCK = threading.Lock()


def _load_cfg() -> dict:
    try:
        return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _save_cfg(cfg: dict) -> None:
    CONFIG_PATH.write_text(json.dumps(cfg, indent=2), encoding="utf-8")


def _api_post(path: str, payload: dict, token: str | None = None) -> dict:
    req = urllib.request.Request(
        API_BASE + path,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", **({"Authorization": token} if token else {})},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.URLError:
        raise RuntimeError("OMRON cloud unreachable — check the connection and try again.") from None


def _api_get(path: str, token: str) -> dict:
    req = urllib.request.Request(
        API_BASE + path,
        headers={"Authorization": token},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.URLError:
        raise RuntimeError("OMRON cloud unreachable — check the connection and try again.") from None


def _login(cfg: dict) -> str:
    body = _api_post("/app/login", {
        "app": "OCM",
        "country": "US",
        "emailAddress": cfg.get("email", ""),
        "password": cfg.get("password", ""),
    })
    if not body.get("success") or not body.get("accessToken"):
        raise RuntimeError("OMRON sign-in failed — check the email and password, then try again.")
    return body["accessToken"]


def _pull_readings(token: str) -> list[dict]:
    readings: list[dict] = []
    key = "0"
    for _ in range(25):  # pagination safety cap
        body = _api_get(
            f"/app/v2/sync/bp?nextpaginationKey={key}&lastSyncedTime=0&phoneIdentifier=",
            token,
        )
        if not body.get("success"):
            raise RuntimeError("OMRON cloud answered unexpectedly — try again.")
        for rec in body.get("data") or []:
            try:
                local = datetime.fromtimestamp(int(rec["measurementDate"]) / 1000, tz=LOCAL_TZ)
                readings.append({
                    "date": local.strftime("%Y-%m-%d"),
                    "time": local.strftime("%H:%M"),
                    "systolic": int(rec["systolic"]),
                    "diastolic": int(rec["diastolic"]),
                    "pulse": int(rec["pulse"]),
                    "source_file": SOURCE,
                })
            except (KeyError, TypeError, ValueError):
                continue
        nxt = body.get("nextPaginationKey", body.get("nextpaginationKey"))
        if not nxt or str(nxt) in ("0", ""):
            break
        key = str(nxt)
    return readings


class _SyncRunner(BPMixin, UploadsMixin, LabsMixin, WeightMixin, CoreMixin):
    """Bare runner so the auto-sync thread can use the same file helpers
    (BP read/merge/write + static export) as the request handler, with no
    request context. Same pattern as the server's StaticExporter."""


def run_omron_sync() -> dict:
    """Login, pull every cloud reading, merge into the BP records.
    Shared by the Sync button handler and the daily auto-sync thread.
    Raises RuntimeError: "not_configured" or a user-facing message.
    Callers own SYNC_LOCK."""
    cfg = _load_cfg()
    if not (cfg.get("email") and cfg.get("password")):
        raise RuntimeError("not_configured")
    token = _login(cfg)
    incoming = _pull_readings(token)
    if not incoming:
        raise RuntimeError("OMRON cloud returned no readings.")
    runner = _SyncRunner()
    existing = runner._read_existing_bp()
    merged, added = runner._merge_bp_rows(existing, incoming)
    runner._write_bp_rows(merged)
    runner._export_static_files()
    cfg = _load_cfg()
    cfg["last_sync"] = datetime.now().strftime("%Y-%m-%d %H:%M")
    _save_cfg(cfg)
    dates = sorted(r["date"] for r in incoming)
    return {
        "pulled": len(incoming),
        "appended": added,
        "total_rows": len(merged),
        "range": {"start": dates[0], "end": dates[-1]},
        "synced_at": cfg["last_sync"],
    }


def _auto_sync_due(cfg: dict) -> bool:
    if not (cfg.get("email") and cfg.get("password")):
        return False
    now = datetime.now()
    if now.hour < AUTO_SYNC_HOUR:
        return False
    last = cfg.get("last_sync") or ""
    return not last.startswith(now.strftime("%Y-%m-%d"))


def omron_auto_sync_loop() -> None:
    """Daily in-app auto-sync: checks every 10 minutes; on the first tick
    at/after 7 AM local with no sync yet today, runs one sync. Retries a
    failed attempt at most hourly. Started once from the server's main().
    Zero Muse tokens — the app does it itself, like the Dexcom loop."""
    global _last_auto_attempt
    while True:
        time.sleep(600)
        try:
            cfg = _load_cfg()
            if not _auto_sync_due(cfg):
                continue
            if _last_auto_attempt and datetime.now() - _last_auto_attempt < timedelta(hours=1):
                continue
            if not SYNC_LOCK.acquire(blocking=False):
                continue
            _last_auto_attempt = datetime.now()
            try:
                res = run_omron_sync()
                print(f"[omron] auto-sync ok: {res['pulled']} readings, {res['appended']} new", flush=True)
            except Exception as e:
                print(f"[omron] auto-sync failed: {e}", flush=True)
            finally:
                SYNC_LOCK.release()
        except Exception as e:
            print(f"[omron] auto-sync tick skipped: {e}", flush=True)


class OmronMixin:
    def _handle_omron_status(self) -> None:
        cfg = _load_cfg()
        self._json(200, {
            "ok": True,
            "configured": bool(cfg.get("email") and cfg.get("password")),
            "last_sync": cfg.get("last_sync"),
            "auto_sync": "daily",
        })

    def _handle_omron_config(self) -> None:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length else b"{}"
        try:
            body = json.loads(raw.decode("utf-8"))
        except Exception:
            self._json(400, {"ok": False, "error": "Invalid JSON"})
            return
        email = (body.get("email") or "").strip()
        password = body.get("password") or ""
        if not email or not password:
            self._json(400, {"ok": False, "error": "Enter both the OMRON account email and password."})
            return
        cfg = _load_cfg()
        cfg["email"] = email
        cfg["password"] = password
        _save_cfg(cfg)
        self._json(200, {"ok": True})

    def _handle_omron_sync(self) -> None:
        if not SYNC_LOCK.acquire(blocking=False):
            self._json(409, {"ok": False, "error": "A sync is already running — one moment."})
            return
        try:
            try:
                res = run_omron_sync()
            except RuntimeError as e:
                if str(e) == "not_configured":
                    self._json(400, {"ok": False, "error": "not_configured"})
                else:
                    self._json(502, {"ok": False, "error": str(e)})
                return
            self._json(200, {"ok": True, **res})
        finally:
            SYNC_LOCK.release()
