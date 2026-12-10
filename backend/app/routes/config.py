from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..auth import assert_property_admin, optional_admin_context, require_admin, set_client_passcode
from ..database import get_db
from ..models import PropertyConfig, utcnow
from ..property import resolve_property
from ..schemas import ConfigOut, ConfigUpdate
from ..event_presets import dump_category_presets, dump_event_presets
from ..listing_parties import dump_listing_parties
from ..site_brand import DEFAULT_HEADER_IMAGE_URL, get_site_header_url
from ..serializers import config_to_out

from ..activity import actor_name, log_activity

router = APIRouter(prefix="/config", tags=["config"])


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
            "agent": {"name": "Walter", "email": "", "color": "#e0e7ff"},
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
    return config_to_out(cfg, header_image_url=get_site_header_url(db))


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
    return config_to_out(cfg, header_image_url=get_site_header_url(db))
