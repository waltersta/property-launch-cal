import re
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..auth import assert_property_admin, assert_super_admin, optional_admin_context, require_admin, set_client_passcode
from ..database import get_db
from ..models import PropertyConfig, utcnow
from ..property import resolve_property
from ..schemas import ConfigOut, ConfigUpdate
from ..event_presets import dump_category_presets, dump_event_presets
from ..listing_parties import dump_listing_parties
from ..site_brand import (
    DEFAULT_HEADER_IMAGE_URL,
    get_custom_default_photo_url,
    get_default_photo_url,
    get_site_header_url,
    set_default_photo_url,
    set_site_header_url,
)
from ..serializers import config_to_out
from ..owner import agent_name_for, owner_email, owner_name, set_owner, setup_needed

from ..activity import actor_name, log_activity

router = APIRouter(prefix="/config", tags=["config"])


def _out(db: Session, cfg: PropertyConfig) -> ConfigOut:
    return config_to_out(
        cfg,
        header_image_url=get_site_header_url(db),
        default_hero_image_url=get_default_photo_url(db),
        agent_name=agent_name_for(db, cfg),
        owner_name=owner_name(db),
        owner_email=owner_email(db),
    )


def _default_config_out() -> ConfigOut:
    return ConfigOut(
        property_slug="property",
        client_auth_required=False,
        property_name="Property",
        tagline="New Listing",
        schedule_email_intro="Here's the link to the calendar and timeline. This link will never change, but the events on the calendar and timeline might. Keep the link handy.<P>Our transaction coordinator is _______ (email: _____________).",
        launch_date_label="",
        deal_type="listing",
        event_presets=[],
        category_presets=[],
        hero_image_url="",
        header_image_url=DEFAULT_HEADER_IMAGE_URL,
        tzid="America/Los_Angeles",
        notifications_enabled=True,
        notify_email="",
        public_base_url="",
        calendar_year=2026,
        calendar_month_start=4,
        calendar_month_end=5,
        listing_parties={
            "agent": {"name": "Agent", "email": "", "color": "#e0e7ff"},
            "clients": [{"name": "Client", "email": "", "color": "#fef3c7"}],
        },
    )


@router.get("", response_model=ConfigOut)
def get_config(
    property: str | None = Query(None, description="Property slug from URL"),
    db: Session = Depends(get_db),
    admin_ctx=Depends(optional_admin_context),
):
    try:
        cfg = resolve_property(db, property)
    except HTTPException:
        return _default_config_out()
    if admin_ctx is not None:
        assert_property_admin(cfg, admin_ctx)
    return _out(db, cfg)


@router.put("", response_model=ConfigOut)
def update_config(
    body: ConfigUpdate,
    property: str | None = Query(None),
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    data = body.model_dump(exclude_unset=True)
    if "timezone" in data:
        cfg.timezone = data.pop("timezone")
    if "client_passcode" in data:
        set_client_passcode(cfg, data.pop("client_passcode"))
    if "listing_parties" in data:
        cfg.listing_parties_json = dump_listing_parties(data.pop("listing_parties"))
    if "event_presets" in data:
        raw = data.pop("event_presets")
        items = [x.model_dump() if hasattr(x, "model_dump") else x for x in raw]
        cfg.event_presets_json = dump_event_presets(items)
    if "category_presets" in data:
        raw = data.pop("category_presets")
        items = [x.model_dump() if hasattr(x, "model_dump") else x for x in raw]
        cfg.category_presets_json = dump_category_presets(items)
    data.pop("header_image_url", None)
    if "deal_type" in data and data["deal_type"] not in ("listing", "purchase"):
        data.pop("deal_type")
    for key in ("calendar_month_start", "calendar_month_end"):
        if key in data and data[key] is not None and not 0 <= data[key] <= 11:
            raise HTTPException(status_code=400, detail="Month must be 0–11")
    for key in ("calendar_year", "calendar_end_year"):
        if key in data and data[key] is not None and not 2000 <= data[key] <= 2100:
            raise HTTPException(status_code=400, detail="Year out of range")
    start_year = data.get("calendar_year", cfg.calendar_year)
    end_year = data.get("calendar_end_year", cfg.calendar_end_year) or start_year
    start_month = data.get("calendar_month_start", cfg.calendar_month_start)
    end_month = data.get("calendar_month_end", cfg.calendar_month_end)
    if (end_year, end_month) < (start_year, start_month):
        raise HTTPException(status_code=400, detail="Last month is before first month")
    for key in ("calendar_year", "calendar_end_year", "calendar_month_start", "calendar_month_end", "calendar_auto", "roll_to_business_day", "reminders_enabled", "active", "purchase_price", "initial_deposit"):
        if key in data and data[key] is None:
            data.pop(key)
    changed = sorted(k for k, v in data.items() if getattr(cfg, k, None) != v)
    if changed or set(body.model_dump(exclude_unset=True)) - set(data):
        names = changed + sorted(set(body.model_dump(exclude_unset=True)) - set(data))
        log_activity(db, cfg.id, actor_name(db, ctx), "settings", "Changed settings: " + ", ".join(n.replace("_", " ") for n in names))
    if "hero_image_url" in data and data["hero_image_url"] != cfg.hero_image_url:
        _remove_uploaded_photo(cfg.hero_image_url)
    resync = any(k in data for k in ("acceptance_date", "roll_to_business_day"))
    if "acceptance_date" in data:
        data["acceptance_date"] = data["acceptance_date"] or None
    for key, value in data.items():
        setattr(cfg, key, value)
    if resync:
        from ..deadlines import sync_all

        sync_all(db, cfg)
    cfg.updated_at = utcnow().isoformat()
    db.commit()
    db.refresh(cfg)
    return _out(db, cfg)


PHOTO_PREFIX = "/api/config/photo/"
PHOTO_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
MAX_PHOTO_BYTES = 20 * 1024 * 1024


def _photo_dir():
    from ..documents import upload_dir

    d = upload_dir() / "photos"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _remove_uploaded_photo(url: str) -> None:
    if (url or "").startswith(PHOTO_PREFIX):
        name = url[len(PHOTO_PREFIX):]
        if re.fullmatch(r"[0-9a-f]{32}\.[a-z]{3,4}", name):
            (_photo_dir() / name).unlink(missing_ok=True)


async def _save_photo(file: UploadFile) -> str:
    """Store an uploaded photo in the photos folder; return its file name."""
    ext = "." + (file.filename or "").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    if ext not in PHOTO_TYPES:
        raise HTTPException(status_code=400, detail="Use a JPG, PNG or WebP photo. iPhone HEIC photos: export as JPG first.")
    name = f"{uuid.uuid4().hex}{'.jpg' if ext == '.jpeg' else ext}"
    dest = _photo_dir() / name
    size = 0
    try:
        with dest.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_PHOTO_BYTES:
                    raise HTTPException(status_code=413, detail="Photo is larger than 20 MB")
                out.write(chunk)
    except HTTPException:
        dest.unlink(missing_ok=True)
        raise
    if size == 0:
        dest.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="File is empty")
    return name


@router.post("/photo", response_model=ConfigOut)
async def upload_photo(
    property: str | None = Query(None),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    """Upload the photo shown behind the listing name."""
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    name = await _save_photo(file)
    _remove_uploaded_photo(cfg.hero_image_url)
    cfg.hero_image_url = PHOTO_PREFIX + name
    cfg.updated_at = utcnow().isoformat()
    log_activity(db, cfg.id, actor_name(db, ctx), "settings", f"Changed the listing photo ({file.filename})")
    db.commit()
    return _out(db, cfg)


@router.get("/photo/{name}")
def get_photo(name: str):
    if not re.fullmatch(r"[0-9a-f]{32}\.[a-z]{3,4}", name):
        raise HTTPException(status_code=404, detail="Not found")
    path = _photo_dir() / name
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(path, media_type=PHOTO_TYPES.get(path.suffix, "application/octet-stream"),
                        headers={"Cache-Control": "public, max-age=31536000, immutable"})


class DefaultPhotoOut(BaseModel):
    default_photo_url: str
    custom: bool = False  # False: the built-in photo


def _default_out(db: Session) -> "DefaultPhotoOut":
    return DefaultPhotoOut(default_photo_url=get_default_photo_url(db), custom=bool(get_custom_default_photo_url(db)))


@router.get("/default-photo", response_model=DefaultPhotoOut)
def get_default_photo(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    return _default_out(db)


@router.post("/default-photo", response_model=DefaultPhotoOut)
async def upload_default_photo(file: UploadFile = File(...), db: Session = Depends(get_db), ctx=Depends(require_admin)):
    """Upload the photo shown on every listing that has no photo of its own."""
    assert_super_admin(ctx)
    name = await _save_photo(file)
    _remove_uploaded_photo(get_custom_default_photo_url(db))
    set_default_photo_url(db, PHOTO_PREFIX + name)
    log_activity(db, None, actor_name(db, ctx), "settings", f"Changed the default listing photo ({file.filename})")
    db.commit()
    return _default_out(db)


@router.delete("/default-photo", response_model=DefaultPhotoOut)
def remove_default_photo(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    assert_super_admin(ctx)
    _remove_uploaded_photo(get_custom_default_photo_url(db))
    set_default_photo_url(db, "")
    log_activity(db, None, actor_name(db, ctx), "settings", "Went back to the built-in default photo")
    db.commit()
    return _default_out(db)


class HeaderOut(BaseModel):
    header_image_url: str


@router.post("/header-image", response_model=HeaderOut)
async def upload_header_image(file: UploadFile = File(...), db: Session = Depends(get_db), ctx=Depends(require_admin)):
    """Upload the banner shown above the photo on every listing."""
    assert_super_admin(ctx)
    name = await _save_photo(file)
    _remove_uploaded_photo(get_site_header_url(db))
    set_site_header_url(db, PHOTO_PREFIX + name)
    log_activity(db, None, actor_name(db, ctx), "settings", f"Changed the header banner ({file.filename})")
    db.commit()
    return HeaderOut(header_image_url=get_site_header_url(db))


class OwnerOut(BaseModel):
    name: str
    email: str
    setup_needed: bool


class OwnerIn(BaseModel):
    name: str
    email: str = ""


def _owner_out(db: Session) -> OwnerOut:
    return OwnerOut(name=owner_name(db), email=owner_email(db), setup_needed=setup_needed(db))


@router.get("/owner", response_model=OwnerOut)
def get_owner_details(db: Session = Depends(get_db)):
    """The owner's name and email, shown in the built-in banner."""
    return _owner_out(db)


@router.put("/owner", response_model=OwnerOut)
def update_owner_details(body: OwnerIn, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    """First-time setup, and later changes: the owner's name and email."""
    assert_super_admin(ctx)
    name = (body.name or "").strip()
    email = (body.email or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Name is required")
    if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(status_code=400, detail="Email is not valid")
    set_owner(db, name, email)
    log_activity(db, None, actor_name(db, ctx), "settings", "Changed the owner name and email")
    db.commit()
    return _owner_out(db)
