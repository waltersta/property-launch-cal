import json
from pathlib import Path

from sqlalchemy.orm import Session

from sqlalchemy import text

from .agent_service import assign_unowned_properties, ensure_super_agent
from .auth import ensure_passcode_hash
from .links import ensure_pick_token
from .event_factory import event_from_seed
from .models import Event, PropertyConfig, ScheduleNote, utcnow
from .property import slugify_property
from .owner import fill_notify_email
from .site_brand import DEFAULT_HEADER_IMAGE_URL, ensure_site_brand, move_old_builtin_header, set_site_header_url

SEED_PATH = Path(__file__).resolve().parent.parent / "seed.json"


def load_seed_data() -> dict:
    with open(SEED_PATH, encoding="utf-8") as f:
        return json.load(f)


def apply_seed(db: Session, preserve_passcode: bool = True) -> None:
    data = load_seed_data()
    cfg_data = data["config"]
    existing = db.get(PropertyConfig, 1)
    saved_hash = existing.admin_passcode_hash if existing and preserve_passcode else ""

    if existing:
        db.delete(existing)
        db.flush()

    super_agent = ensure_super_agent(db)
    property_name = cfg_data.get("property_name", "Property")
    cfg = PropertyConfig(
        id=1,
        agent_id=super_agent.id,
        property_slug=cfg_data.get("property_slug") or slugify_property(property_name),
        property_name=property_name,
        tagline=cfg_data.get("tagline", "New Listing"),
        launch_date_label=cfg_data.get("launch_date_label", ""),
        hero_image_url=cfg_data.get("hero_image_url", ""),
        header_image_url="",
        timezone=cfg_data.get("timezone", "America/Los_Angeles"),
        notifications_enabled=cfg_data.get("notifications_enabled", True),
        notify_email=cfg_data.get("notify_email", ""),
        public_base_url=cfg_data.get("public_base_url", ""),
        calendar_year=cfg_data.get("calendar_year", 2026),
        calendar_month_start=cfg_data.get("calendar_month_start", 4),
        calendar_month_end=cfg_data.get("calendar_month_end", 5),
        admin_passcode_hash=saved_hash,
    )
    db.add(cfg)
    db.flush()
    set_site_header_url(db, cfg_data.get("header_image_url", DEFAULT_HEADER_IMAGE_URL))

    db.query(Event).filter(Event.property_id == 1).delete()
    db.query(ScheduleNote).filter(ScheduleNote.property_id == 1).delete()
    for item in data.get("events", []):
        db.add(event_from_seed(item, property_id=1))
    for item in data.get("notes", []):
        db.add(
            ScheduleNote(
                property_id=1,
                order=item.get("order", 0),
                recorded_at=item.get("recorded_at", utcnow().isoformat()),
                responsible_party=item.get("responsible_party", ""),
                status=item.get("status", "Open"),
                description=item.get("description", ""),
            )
        )

    db.commit()
    ensure_passcode_hash(db)
    for ev in db.query(Event).filter(Event.status == "awaiting_pick").all():
        ensure_pick_token(db, ev)


def _migrate_sqlite_columns(engine) -> None:
    if not str(engine.url).startswith("sqlite"):
        return
    with engine.connect() as conn:
        cols = {row[1] for row in conn.execute(text("PRAGMA table_info(property_config)"))}
        if "notify_email" not in cols:
            conn.execute(text("ALTER TABLE property_config ADD COLUMN notify_email VARCHAR(255) DEFAULT ''"))
        if "public_base_url" not in cols:
            conn.execute(text("ALTER TABLE property_config ADD COLUMN public_base_url VARCHAR(512) DEFAULT ''"))
        if "property_slug" not in cols:
            conn.execute(
                text("ALTER TABLE property_config ADD COLUMN property_slug VARCHAR(64) DEFAULT 'property'")
            )
        if "client_passcode_hash" not in cols:
            conn.execute(
                text("ALTER TABLE property_config ADD COLUMN client_passcode_hash VARCHAR(255) DEFAULT ''")
            )
        if "listing_parties_json" not in cols:
            conn.execute(text("ALTER TABLE property_config ADD COLUMN listing_parties_json TEXT DEFAULT ''"))
        if "schedule_type_label" not in cols:
            conn.execute(
                text("ALTER TABLE property_config ADD COLUMN schedule_type_label VARCHAR(128) DEFAULT 'Transaction schedule'")
            )
        if "create_property_label" not in cols:
            conn.execute(
                text("ALTER TABLE property_config ADD COLUMN create_property_label VARCHAR(128) DEFAULT 'New listing'")
            )
        if "schedule_email_intro" not in cols:
            conn.execute(text("ALTER TABLE property_config ADD COLUMN schedule_email_intro TEXT DEFAULT ''"))
        if "updated_at" not in cols:
            conn.execute(text("ALTER TABLE property_config ADD COLUMN updated_at VARCHAR(64) DEFAULT ''"))
        if "deal_type" not in cols:
            conn.execute(text("ALTER TABLE property_config ADD COLUMN deal_type VARCHAR(16) DEFAULT 'listing'"))
        if "event_presets_json" not in cols:
            conn.execute(text("ALTER TABLE property_config ADD COLUMN event_presets_json TEXT DEFAULT ''"))
        if "category_presets_json" not in cols:
            conn.execute(text("ALTER TABLE property_config ADD COLUMN category_presets_json TEXT DEFAULT ''"))
        if "agent_id" not in cols:
            conn.execute(text("ALTER TABLE property_config ADD COLUMN agent_id INTEGER"))
        if "calendar_end_year" not in cols:
            conn.execute(text("ALTER TABLE property_config ADD COLUMN calendar_end_year INTEGER DEFAULT 0"))
        if "calendar_auto" not in cols:
            conn.execute(text("ALTER TABLE property_config ADD COLUMN calendar_auto BOOLEAN DEFAULT 1"))
        for col, ddl in (
            ("acceptance_date", "VARCHAR(10)"),
            ("purchase_price", "VARCHAR(64) DEFAULT ''"),
            ("initial_deposit", "VARCHAR(64) DEFAULT ''"),
            ("roll_to_business_day", "BOOLEAN DEFAULT 0"),
            ("reminders_enabled", "BOOLEAN DEFAULT 1"),
            ("active", "BOOLEAN DEFAULT 1"),
        ):
            if col not in cols:
                conn.execute(text(f"ALTER TABLE property_config ADD COLUMN {col} {ddl}"))
        agent_cols = {row[1] for row in conn.execute(text("PRAGMA table_info(agents)"))}
        if not agent_cols:
            conn.execute(
                text(
                    "CREATE TABLE IF NOT EXISTS agents ("
                    "id INTEGER PRIMARY KEY AUTOINCREMENT, "
                    "name VARCHAR(128) DEFAULT 'Agent', "
                    "email VARCHAR(255) DEFAULT '', "
                    "invite_token VARCHAR(64) NOT NULL UNIQUE, "
                    "is_super_admin BOOLEAN DEFAULT 0, "
                    "onboarding_completed_at VARCHAR(64) DEFAULT '', "
                    "created_at VARCHAR(64) DEFAULT ''"
                    ")"
                )
            )
        admin_cols = {row[1] for row in conn.execute(text("PRAGMA table_info(admin_tokens)"))}
        if "agent_id" not in admin_cols:
            conn.execute(text("ALTER TABLE admin_tokens ADD COLUMN agent_id INTEGER"))
        event_cols = {row[1] for row in conn.execute(text("PRAGMA table_info(events)"))}
        if event_cols and "deadline_id" not in event_cols:
            conn.execute(text("ALTER TABLE events ADD COLUMN deadline_id VARCHAR(36)"))
        doc_cols = {row[1] for row in conn.execute(text("PRAGMA table_info(documents)"))}
        if doc_cols and "supplier_email" not in doc_cols:
            conn.execute(text("ALTER TABLE documents ADD COLUMN supplier_email VARCHAR(255) DEFAULT ''"))
        for col, ddl in (("is_invoice", "BOOLEAN DEFAULT 0"), ("paid", "BOOLEAN DEFAULT 0"),
                         ("paid_on", "VARCHAR(10)"), ("payer", "VARCHAR(64) DEFAULT ''"),
                         ("paid_method", "VARCHAR(64) DEFAULT ''")):
            if doc_cols and col not in doc_cols:
                conn.execute(text(f"ALTER TABLE documents ADD COLUMN {col} {ddl}"))
        if "property_id" not in event_cols:
            conn.execute(text("ALTER TABLE events ADD COLUMN property_id INTEGER DEFAULT 1"))
        if "visibility" not in event_cols:
            conn.execute(text("ALTER TABLE events ADD COLUMN visibility VARCHAR(16) DEFAULT 'public'"))
        if "required_parties_json" not in event_cols:
            conn.execute(text("ALTER TABLE events ADD COLUMN required_parties_json TEXT DEFAULT '[]'"))
        brand_cols = {row[1] for row in conn.execute(text("PRAGMA table_info(site_brand)"))}
        if brand_cols and "default_photo_url" not in brand_cols:
            conn.execute(text("ALTER TABLE site_brand ADD COLUMN default_photo_url TEXT DEFAULT ''"))
        inbox_cols = {row[1] for row in conn.execute(text("PRAGMA table_info(inbox_items)"))}
        if inbox_cols and "auto_filed" not in inbox_cols:
            conn.execute(text("ALTER TABLE inbox_items ADD COLUMN auto_filed BOOLEAN DEFAULT 0"))
        if inbox_cols and "undo_json" not in inbox_cols:
            conn.execute(text("ALTER TABLE inbox_items ADD COLUMN undo_json TEXT DEFAULT ''"))
        offer_cols = {row[1] for row in conn.execute(text("PRAGMA table_info(offers)"))}
        if offer_cols and "accepted_on" not in offer_cols:
            conn.execute(text("ALTER TABLE offers ADD COLUMN accepted_on VARCHAR(10)"))
        if "completed" not in event_cols:
            conn.execute(text("ALTER TABLE events ADD COLUMN completed BOOLEAN DEFAULT 0"))
        if "unattended" not in event_cols:
            conn.execute(text("ALTER TABLE events ADD COLUMN unattended BOOLEAN DEFAULT 0"))
        conn.commit()


def _add_roof_inspection_preset(db: Session) -> None:
    """Add “Roof inspection” to every listing’s common events, once (Dec 2026)."""
    from .app_settings import get_setting, set_setting
    from .event_presets import add_preset_to_saved

    if get_setting(db, "preset_roof_inspection_added"):
        return
    for cfg in db.query(PropertyConfig).all():
        updated = add_preset_to_saved(cfg.event_presets_json, "Roof inspection", "inspection", after="Pest inspection")
        if updated:
            cfg.event_presets_json = updated
    set_setting(db, "preset_roof_inspection_added", True)
    db.commit()


def init_db(db: Session) -> None:
    from .database import Base, engine

    Base.metadata.create_all(bind=engine)
    _migrate_sqlite_columns(engine)
    ensure_super_agent(db)
    assign_unowned_properties(db)
    _add_roof_inspection_preset(db)
    cfg = db.get(PropertyConfig, 1)
    if not cfg:
        apply_seed(db, preserve_passcode=False)
    else:
        ensure_passcode_hash(db)
        fill_notify_email(db)
        ensure_site_brand(db)
        move_old_builtin_header(db)
        db.execute(
            text(
                "UPDATE property_config SET schedule_type_label = 'Transaction schedule' "
                "WHERE schedule_type_label = 'Listing schedule'"
            )
        )
        if not (cfg.property_slug or "").strip() or cfg.property_slug == "property":
            cfg.property_slug = slugify_property(cfg.property_name or "property")
        db.execute(text("UPDATE events SET property_id = 1 WHERE property_id IS NULL"))
        db.commit()
        for ev in db.query(Event).filter(Event.status == "awaiting_pick").all():
            if not ev.pick_token:
                ensure_pick_token(db, ev)
