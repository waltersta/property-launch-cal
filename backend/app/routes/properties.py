from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..agent_service import ensure_super_agent
from ..auth import (
    ensure_passcode_hash,
    hash_passcode,
    property_query_for_admin,
    require_admin,
    set_client_passcode,
)
from ..database import get_db
from ..documents import add_starter_documents
from ..listing_parties import dump_listing_parties
from ..models import PropertyConfig, utcnow
from ..property import SLUG_RE, resolve_property, slugify_property
from ..schemas import PropertyCreate, PropertySummary
from ..seed import load_seed_data

router = APIRouter(prefix="/properties", tags=["properties"])


def _unique_slug(db: Session, base: str) -> str:
    slug = base
    n = 2
    while db.query(PropertyConfig).filter(PropertyConfig.property_slug == slug).first():
        slug = f"{base}-{n}"
        n += 1
    return slug


@router.get("", response_model=list[PropertySummary])
def list_properties(
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    rows = property_query_for_admin(db, ctx).order_by(PropertyConfig.id).all()
    return [
        PropertySummary(id=r.id, property_slug=r.property_slug, property_name=r.property_name)
        for r in rows
    ]


@router.post("", response_model=PropertySummary)
def create_property(
    body: PropertyCreate,
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    base_slug = slugify_property(body.property_slug or body.property_name)
    if not SLUG_RE.match(base_slug):
        raise HTTPException(status_code=400, detail="Invalid property slug")
    slug = _unique_slug(db, base_slug)

    first = db.query(PropertyConfig).order_by(PropertyConfig.id).first()
    admin_hash = first.admin_passcode_hash if first else hash_passcode("rainbow")

    agent_id = ensure_super_agent(db).id if ctx.is_super_admin else ctx.agent_id
    today = date.today()

    cfg = PropertyConfig(
        agent_id=agent_id,
        property_name=body.property_name.strip(),
        property_slug=slug,
        tagline=body.tagline,
        schedule_type_label=body.schedule_type_label or "Listing schedule",
        create_property_label=body.create_property_label or "New listing",
        launch_date_label="",
        hero_image_url="",
        header_image_url="/header.png",
        timezone="America/Los_Angeles",
        notifications_enabled=True,
        notify_email=first.notify_email if first else "",
        calendar_year=today.year,
        calendar_month_start=today.month - 1,
        calendar_end_year=today.year + (1 if today.month == 12 else 0),
        calendar_month_end=today.month % 12,
        calendar_auto=True,
        admin_passcode_hash=admin_hash,
    )
    set_client_passcode(cfg, body.client_passcode)
    if body.listing_parties is not None:
        parties_data = (
            body.listing_parties.model_dump()
            if hasattr(body.listing_parties, "model_dump")
            else body.listing_parties
        )
        cfg.listing_parties_json = dump_listing_parties(parties_data)
    cfg.updated_at = utcnow().isoformat()
    db.add(cfg)
    db.flush()
    add_starter_documents(db, cfg.id)
    db.commit()
    db.refresh(cfg)
    ensure_passcode_hash(db)
    return PropertySummary(id=cfg.id, property_slug=cfg.property_slug, property_name=cfg.property_name)
