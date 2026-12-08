"""Contract deadline dates and their calendar events."""

from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy.orm import Session

from .models import Deadline, Event, PropertyConfig, utcnow

STARTER_DEADLINES = [
    "Initial deposit due",
    "Seller delivers disclosures",
    "Buyer’s investigation contingency removal",
    "Loan contingency removal",
    "Appraisal contingency removal",
    "Close of escrow",
]


def _nth_weekday(year: int, month: int, weekday: int, n: int) -> date:
    d = date(year, month, 1)
    d += timedelta(days=(weekday - d.weekday()) % 7)
    return d + timedelta(weeks=n - 1)


def _last_weekday(year: int, month: int, weekday: int) -> date:
    d = date(year + (month == 12), month % 12 + 1, 1) - timedelta(days=1)
    return d - timedelta(days=(d.weekday() - weekday) % 7)


def federal_holidays(year: int) -> set[date]:
    """US federal holidays on their actual dates (not the observed weekday)."""
    return {
        date(year, 1, 1),
        _nth_weekday(year, 1, 0, 3),  # Martin Luther King Jr. Day
        _nth_weekday(year, 2, 0, 3),  # Presidents' Day
        _last_weekday(year, 5, 0),  # Memorial Day
        date(year, 6, 19),
        date(year, 7, 4),
        _nth_weekday(year, 9, 0, 1),  # Labor Day
        _nth_weekday(year, 10, 0, 2),  # Columbus / Indigenous Peoples' Day
        date(year, 11, 11),
        _nth_weekday(year, 11, 3, 4),  # Thanksgiving
        date(year, 12, 25),
    }


def next_business_day(d: date) -> date:
    while d.weekday() >= 5 or d in federal_holidays(d.year):
        d += timedelta(days=1)
    return d


def parse_iso(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


def compute_due(cfg: PropertyConfig, dl: Deadline) -> str | None:
    if dl.basis == "date":
        due = parse_iso(dl.fixed_date)
    else:
        start = parse_iso(cfg.acceptance_date)
        due = start + timedelta(days=dl.days) if start and dl.days is not None else None
    if due and cfg.roll_to_business_day and dl.basis != "date":
        due = next_business_day(due)
    return due.isoformat() if due else None


def sync_deadline(db: Session, cfg: PropertyConfig, dl: Deadline) -> None:
    """Recompute the due date and keep the linked calendar event in step."""
    dl.due_on = compute_due(cfg, dl)
    ev = db.get(Event, dl.event_id) if dl.event_id else None
    if not dl.due_on:
        if ev:
            db.delete(ev)
        dl.event_id = None
        return
    if not ev:
        count = db.query(Event).filter(Event.property_id == cfg.id).count()
        ev = Event(property_id=cfg.id, order=count + 1, category="deadline", status="confirmed",
                   title=dl.name, date=dl.due_on, deadline_id=dl.id)
        ev.date_options = []
        ev.required_parties = []
        ev.pick_history = []
        db.add(ev)
        db.flush()
        dl.event_id = ev.id
    ev.deadline_id = dl.id
    ev.title = dl.name
    ev.date = dl.due_on
    ev.end_date = None
    ev.category = "deadline"
    ev.completed = bool(dl.done)
    ev.visibility = "public" if dl.client_visible else "admin_only"
    ev.updated_at = utcnow().isoformat()


def sync_all(db: Session, cfg: PropertyConfig) -> None:
    for dl in db.query(Deadline).filter(Deadline.property_id == cfg.id).all():
        sync_deadline(db, cfg, dl)


def delete_deadline(db: Session, dl: Deadline) -> None:
    if dl.event_id:
        ev = db.get(Event, dl.event_id)
        if ev:
            db.delete(ev)
    db.delete(dl)
