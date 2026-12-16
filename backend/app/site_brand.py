from sqlalchemy.orm import Session

from .models import PropertyConfig, SiteBrand, utcnow

DEFAULT_HEADER_IMAGE_URL = ""  # empty = built-in banner with the owner's name and email
OLD_BUILTIN_HEADER = "/header.png"
BUILTIN_DEFAULT_PHOTO_URL = "/default-listing.jpg"  # ships with the app (frontend/public)


def ensure_site_brand(db: Session) -> SiteBrand:
    row = db.get(SiteBrand, 1)
    if row:
        return row

    migrated = DEFAULT_HEADER_IMAGE_URL
    first = db.query(PropertyConfig).order_by(PropertyConfig.id).first()
    if first and (first.header_image_url or "").strip():
        migrated = first.header_image_url.strip()

    row = SiteBrand(id=1, header_image_url=migrated, updated_at=utcnow().isoformat())
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def get_site_header_url(db: Session) -> str:
    row = ensure_site_brand(db)
    return (row.header_image_url or "").strip()


def set_site_header_url(db: Session, url: str) -> SiteBrand:
    row = ensure_site_brand(db)
    trimmed = (url or "").strip()
    row.header_image_url = trimmed if trimmed else DEFAULT_HEADER_IMAGE_URL
    row.updated_at = utcnow().isoformat()
    db.commit()
    db.refresh(row)
    return row


def get_custom_default_photo_url(db: Session) -> str:
    return (ensure_site_brand(db).default_photo_url or "").strip()


def get_default_photo_url(db: Session) -> str:
    """The uploaded default photo, else the built-in one."""
    return get_custom_default_photo_url(db) or BUILTIN_DEFAULT_PHOTO_URL


def set_default_photo_url(db: Session, url: str) -> None:
    row = ensure_site_brand(db)
    row.default_photo_url = (url or "").strip()
    row.updated_at = utcnow().isoformat()


def move_old_builtin_header(db: Session) -> None:
    """Older copies used /header.png (a personal banner that shipped with the app) as the built-in banner.

    Keep it for that copy by storing it as an uploaded banner. Copies that never used it get the
    new built-in banner (owner name and email). Runs at startup; does nothing once moved.
    """
    import shutil
    import uuid
    from pathlib import Path

    from .documents import upload_dir

    row = ensure_site_brand(db)
    if (row.header_image_url or "").strip() != OLD_BUILTIN_HEADER:
        return
    root = Path(__file__).resolve().parent.parent.parent / "frontend"
    src = next((p for p in (root / "dist" / "header.png", root / "public" / "header.png") if p.is_file()), None)
    if src is None:
        row.header_image_url = ""
    else:
        photos = upload_dir() / "photos"
        photos.mkdir(parents=True, exist_ok=True)
        name = f"{uuid.uuid4().hex}.png"
        shutil.copyfile(src, photos / name)
        row.header_image_url = f"/api/config/photo/{name}"
    row.updated_at = utcnow().isoformat()
    db.commit()
