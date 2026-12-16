from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..agent_service import ensure_super_agent
from ..auth import assert_super_admin, create_admin_token, get_admin_context, require_admin, verify_passcode
from ..site_brand import get_site_header_url, set_site_header_url
from ..database import DATABASE_URL, get_db
from ..db_migrate import sqlite_target
from ..models import PropertyConfig
from ..schemas import AdminVerifyIn, AdminVerifyOut, SiteBrandOut, SiteBrandUpdate

router = APIRouter(prefix="/admin", tags=["admin"])

MAX_DB_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB ceiling for a tiny SQLite file


@router.post("/verify", response_model=AdminVerifyOut)
def verify_admin(body: AdminVerifyIn, db: Session = Depends(get_db)):
    cfg = db.get(PropertyConfig, 1)
    if not cfg or not verify_passcode(body.token, cfg.admin_passcode_hash):
        return AdminVerifyOut(valid=False)
    super_agent = ensure_super_agent(db)
    admin_token = create_admin_token(db, agent_id=super_agent.id)
    return AdminVerifyOut(valid=True, admin_token=admin_token)


def _live_sqlite_path() -> Path:
    target = sqlite_target(DATABASE_URL)
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Database is not SQLite; download/upload not supported.",
        )
    return target


@router.get("/site-brand", response_model=SiteBrandOut)
def get_site_brand(ctx=Depends(require_admin), db: Session = Depends(get_db)):
    assert_super_admin(ctx)
    return SiteBrandOut(header_image_url=get_site_header_url(db))


@router.put("/site-brand", response_model=SiteBrandOut)
def update_site_brand(
    body: SiteBrandUpdate,
    ctx=Depends(require_admin),
    db: Session = Depends(get_db),
):
    assert_super_admin(ctx)
    from .config import _remove_uploaded_photo

    old = get_site_header_url(db)
    row = set_site_header_url(db, body.header_image_url)
    if old != get_site_header_url(db):
        _remove_uploaded_photo(old)
    return SiteBrandOut(header_image_url=get_site_header_url(db))


@router.get("/db-download")
def db_download(ctx=Depends(require_admin)):
    assert_super_admin(ctx)
    path = _live_sqlite_path()
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Database file not found")
    return FileResponse(
        path,
        media_type="application/octet-stream",
        filename="schedule.db",
    )


@router.post("/db-upload")
async def db_upload(file: UploadFile, ctx=Depends(require_admin)):
    assert_super_admin(ctx)
    target = _live_sqlite_path()
    staging = target.parent / "migrate.db"
    staging.parent.mkdir(parents=True, exist_ok=True)

    written = 0
    with open(staging, "wb") as out:
        while chunk := await file.read(1024 * 1024):
            written += len(chunk)
            if written > MAX_DB_UPLOAD_BYTES:
                out.close()
                staging.unlink(missing_ok=True)
                raise HTTPException(status_code=413, detail="File too large")
            out.write(chunk)

    if written < 100 or not _looks_like_sqlite(staging):
        staging.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Not a valid SQLite file")

    return {
        "ok": True,
        "staged_bytes": written,
        "staged_path": str(staging),
        "message": "Restart the service to adopt this DB (auto-promoted on next boot).",
    }


def _looks_like_sqlite(path: Path) -> bool:
    try:
        with open(path, "rb") as f:
            header = f.read(16)
    except OSError:
        return False
    return header.startswith(b"SQLite format 3\x00")


@router.get("/reminders/preview")
def reminders_preview(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    from ..reminders import build_digests

    assert_super_admin(ctx)
    return {
        to: [{"property": cfg.property_name, "slug": cfg.property_slug, "items": items} for cfg, items in listings]
        for to, listings in build_digests(db).items()
    }


@router.post("/reminders/send")
def reminders_send_now(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    from ..reminders import send_reminders

    assert_super_admin(ctx)
    return send_reminders(db)


@router.get("/backup/status")
def backup_status(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    from ..app_settings import get_setting
    from ..backup import backup_keep, drive_configured

    assert_super_admin(ctx)
    return {"drive_configured": drive_configured(), "keep": backup_keep(), "last": get_setting(db, "backup_last")}


@router.post("/backup/run")
def backup_run_now(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    from ..backup import run_drive_backup

    assert_super_admin(ctx)
    return run_drive_backup(db)


@router.get("/backup/download")
def backup_download(background: BackgroundTasks, ctx=Depends(require_admin)):
    import shutil
    import tempfile

    from ..backup import build_backup_zip

    assert_super_admin(ctx)
    tmp = Path(tempfile.mkdtemp())
    zip_path = build_backup_zip(tmp)
    background.add_task(shutil.rmtree, tmp, True)
    return FileResponse(zip_path, media_type="application/zip", filename=zip_path.name)
