from .event_presets import parse_category_presets, parse_event_presets
from .listing_parties import parse_listing_parties
from .models import Event, PropertyConfig, ScheduleNote
from .property import client_auth_required
from .schemas import ConfigOut, EventOut, NoteOut


def _inbound_address(slug: str) -> str:
    import os

    domain = os.getenv("INBOUND_DOMAIN", "").strip().lower()
    return f"{slug}@{domain}" if domain and slug else ""


def config_to_out(
    cfg: PropertyConfig,
    *,
    header_image_url: str,
    default_hero_image_url: str = "",
    agent_name: str = "Agent",
    owner_name: str = "",
    owner_email: str = "",
) -> ConfigOut:
    return ConfigOut(
        property_slug=cfg.property_slug or "property",
        client_auth_required=client_auth_required(cfg),
        property_name=cfg.property_name,
        tagline=cfg.tagline,
        schedule_type_label=cfg.schedule_type_label or "Transaction schedule",
        create_property_label=cfg.create_property_label or "New listing",
        schedule_email_intro=cfg.schedule_email_intro or "",
        launch_date_label=cfg.launch_date_label,
        deal_type=(cfg.deal_type or "listing") if (cfg.deal_type or "listing") in ("listing", "purchase") else "listing",
        event_presets=parse_event_presets(cfg.event_presets_json),
        category_presets=parse_category_presets(cfg.category_presets_json),
        hero_image_url=cfg.hero_image_url,
        default_hero_image_url=default_hero_image_url,
        header_image_url=header_image_url,
        tzid=cfg.timezone,
        notifications_enabled=cfg.notifications_enabled,
        notify_email=cfg.notify_email or "",
        public_base_url=cfg.public_base_url or "",
        calendar_year=cfg.calendar_year,
        calendar_month_start=cfg.calendar_month_start,
        calendar_month_end=cfg.calendar_month_end,
        calendar_end_year=cfg.calendar_end_year or cfg.calendar_year,
        calendar_auto=True if cfg.calendar_auto is None else bool(cfg.calendar_auto),
        acceptance_date=cfg.acceptance_date,
        inbound_address=_inbound_address(cfg.property_slug or ""),
        purchase_price=cfg.purchase_price or "",
        initial_deposit=cfg.initial_deposit or "",
        roll_to_business_day=bool(cfg.roll_to_business_day),
        reminders_enabled=True if cfg.reminders_enabled is None else bool(cfg.reminders_enabled),
        active=True if cfg.active is None else bool(cfg.active),
        listing_parties=parse_listing_parties(cfg.listing_parties_json, agent_name),
        owner_name=owner_name,
        owner_email=owner_email,
        updated_at=cfg.updated_at or "",
    )


def event_to_out(ev: Event) -> EventOut:
    return EventOut(
        id=ev.id,
        deadline_id=getattr(ev, "deadline_id", None),
        order=ev.order,
        title=ev.title,
        description=ev.description,
        category=ev.category,
        status=ev.status,
        date=ev.date,
        end_date=ev.end_date,
        time=ev.time,
        end_time=ev.end_time,
        date_options=ev.date_options,
        pick_owner=ev.pick_owner,
        picked_by=ev.picked_by,
        picked_at=ev.picked_at,
        pick_history=ev.pick_history,
        assigned_to=ev.assigned_to,
        assigned_phone=ev.assigned_phone,
        assigned_email=ev.assigned_email,
        visibility=ev.visibility or "public",
        required_parties=ev.required_parties,
        completed=bool(ev.completed),
        unattended=bool(ev.unattended),
        pick_token=ev.pick_token,
        pick_token_created_at=ev.pick_token_created_at,
        created_at=ev.created_at,
        updated_at=ev.updated_at,
    )


def note_to_out(note: ScheduleNote) -> NoteOut:
    return NoteOut(
        id=note.id,
        order=note.order,
        recorded_at=note.recorded_at,
        responsible_party=note.responsible_party,
        status=note.status,
        description=note.description,
        created_at=note.created_at,
        updated_at=note.updated_at,
    )
