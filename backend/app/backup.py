"""Backups: zip of the database and uploaded files, copied to Google Drive.

Google Drive set-up (environment variables in Render):
  GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN
The refresh token must carry the drive.file scope. The app creates its own
folder ("Property Launch Cal backups") and keeps the newest BACKUP_KEEP zips.
"""

from __future__ import annotations

import json
import os
import sqlite3
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy.orm import Session

from .app_settings import get_setting, set_setting
from .database import DATABASE_URL
from .db_migrate import sqlite_target
from .documents import upload_dir

FOLDER_NAME = "Property Launch Cal backups"
CHUNK = 8 * 1024 * 1024  # multiple of 256 KB, as Drive requires
TOKEN_URL = "https://oauth2.googleapis.com/token"
DRIVE = "https://www.googleapis.com/drive/v3/files"
UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"


def backup_keep() -> int:
    try:
        return max(1, int(os.getenv("BACKUP_KEEP", "14")))
    except ValueError:
        return 14


def drive_configured() -> bool:
    return all(os.getenv(k, "").strip() for k in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"))


def build_backup_zip(dest_dir: Path) -> Path:
    """Consistent copy of the SQLite database plus every uploaded file."""
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d_%H%M")
    zip_path = dest_dir / f"property-launch-cal_{stamp}.zip"
    db_path = sqlite_target(DATABASE_URL)
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        if db_path and db_path.is_file():
            snap = dest_dir / "schedule.db"
            src = sqlite3.connect(str(db_path))
            dst = sqlite3.connect(str(snap))
            with dst:
                src.backup(dst)
            src.close()
            dst.close()
            zf.write(snap, "schedule.db")
            snap.unlink()
        for f in sorted(upload_dir().iterdir()):
            if f.is_file():
                zf.write(f, f"uploads/{f.name}")
        photos = upload_dir() / "photos"
        if photos.is_dir():
            for f in sorted(photos.iterdir()):
                if f.is_file():
                    zf.write(f, f"uploads/photos/{f.name}")
    return zip_path


class DriveError(RuntimeError):
    pass


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Drive answers 308 between upload chunks; that is not a redirect to follow."""

    def redirect_request(self, *args, **kwargs):
        return None


_opener = urllib.request.build_opener(_NoRedirect)


def _request(method: str, url: str, token: str | None = None, data: bytes | None = None, headers: dict | None = None):
    req = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        return _opener.open(req, timeout=120)
    except urllib.error.HTTPError as exc:
        if exc.code == 308:  # resumable upload: chunk accepted, send the next
            return exc
        body = exc.read().decode("utf-8", "replace")[:300]
        raise DriveError(f"Google Drive {method} failed ({exc.code}): {body}") from exc


def _json(resp) -> dict:
    raw = resp.read()
    return json.loads(raw) if raw else {}


def access_token() -> str:
    form = urllib.parse.urlencode({
        "client_id": os.environ["GOOGLE_CLIENT_ID"],
        "client_secret": os.environ["GOOGLE_CLIENT_SECRET"],
        "refresh_token": os.environ["GOOGLE_REFRESH_TOKEN"],
        "grant_type": "refresh_token",
    }).encode()
    resp = _request("POST", TOKEN_URL, data=form, headers={"Content-Type": "application/x-www-form-urlencoded"})
    return _json(resp)["access_token"]


def _folder_id(db: Session, token: str) -> str:
    saved = get_setting(db, "drive_backup_folder_id")
    if saved:
        try:
            meta = _json(_request("GET", f"{DRIVE}/{saved}?fields=id,trashed", token))
            if not meta.get("trashed"):
                return saved
        except DriveError:
            pass
    body = json.dumps({"name": FOLDER_NAME, "mimeType": "application/vnd.google-apps.folder"}).encode()
    meta = _json(_request("POST", f"{DRIVE}?fields=id", token, body, {"Content-Type": "application/json"}))
    set_setting(db, "drive_backup_folder_id", meta["id"])
    db.commit()
    return meta["id"]


def _upload(token: str, folder_id: str, path: Path) -> str:
    size = path.stat().st_size
    meta = json.dumps({"name": path.name, "parents": [folder_id]}).encode()
    start = _request(
        "POST", f"{UPLOAD}?uploadType=resumable&fields=id", token, meta,
        {"Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "application/zip",
         "X-Upload-Content-Length": str(size)},
    )
    session = start.headers.get("Location")
    if not session:
        raise DriveError("Google Drive did not return an upload session")
    with path.open("rb") as fh:
        offset = 0
        while True:
            chunk = fh.read(CHUNK)
            end = offset + len(chunk) - 1
            headers = {"Content-Length": str(len(chunk))}
            if size:
                headers["Content-Range"] = f"bytes {offset}-{end}/{size}"
            resp = _request("PUT", session, None, chunk, headers)
            status = getattr(resp, "status", None) or getattr(resp, "code", None)
            if status in (200, 201):
                return _json(resp).get("id", "")
            offset += len(chunk)
            if not chunk:
                raise DriveError("Upload ended early")


def _prune(token: str, folder_id: str, keep: int) -> int:
    q = urllib.parse.quote(f"'{folder_id}' in parents and trashed = false")
    files = _json(_request("GET", f"{DRIVE}?q={q}&orderBy=createdTime desc&pageSize=200&fields=files(id,name)", token)).get("files", [])
    removed = 0
    for f in files[keep:]:
        _request("DELETE", f"{DRIVE}/{f['id']}", token)
        removed += 1
    return removed


def run_drive_backup(db: Session) -> dict:
    started = datetime.now(timezone.utc).isoformat()
    if not drive_configured():
        result = {"ok": False, "at": started, "error": "Google Drive is not set up (GOOGLE_* variables missing in Render)"}
        set_setting(db, "backup_last", result)
        db.commit()
        return result
    try:
        with tempfile.TemporaryDirectory() as tmp:
            zip_path = build_backup_zip(Path(tmp))
            size = zip_path.stat().st_size
            token = access_token()
            folder = _folder_id(db, token)
            file_id = _upload(token, folder, zip_path)
            removed = _prune(token, folder, backup_keep())
        result = {"ok": True, "at": started, "file": zip_path.name, "size": size, "drive_file_id": file_id, "pruned": removed}
    except Exception as exc:  # noqa: BLE001
        result = {"ok": False, "at": started, "error": str(exc)[:400]}
    set_setting(db, "backup_last", result)
    db.commit()
    return result
