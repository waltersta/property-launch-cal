"""Daily reminder email: what needs attention across listings."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from html import escape
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from .links import public_base_url
from .models import Deadline, Document, Event, PropertyConfig
from .notify import agent_email, send_email

TZ = "America/Los_Angeles"
DEADLINE_WINDOW_DAYS = 3
REQUEST_OVERDUE_DAYS = 3


def local_today() -> date:
    try:
        return datetime.now(ZoneInfo(TZ)).date()
    except Exception:  # no tz database
        return datetime.utcnow().date()


def _nice(iso: str | None) -> str:
    try:
        return date.fromisoformat(iso).strftime("%a %b %-d")
    except (TypeError, ValueError):
        return iso or ""


def listing_items(db: Session, cfg: PropertyConfig, today: date) -> list[str]:
    items: list[str] = []
    soon = (today + timedelta(days=DEADLINE_WINDOW_DAYS)).isoformat()
    t = today.isoformat()
    for dl in db.query(Deadline).filter(Deadline.property_id == cfg.id, Deadline.done.is_(False)).all():
        if dl.due_on and dl.due_on <= soon:
            days = (date.fromisoformat(dl.due_on) - today).days
            when = "OVERDUE" if days < 0 else "today" if days == 0 else f"in {days} day{'s' if days != 1 else ''}"
            items.append(f"Deadline: {dl.name} due {_nice(dl.due_on)} ({when})")
    late = (today - timedelta(days=REQUEST_OVERDUE_DAYS)).isoformat()
    for doc in db.query(Document).filter(Document.property_id == cfg.id).all():
        if doc.status == "Requested" and doc.requested_on and doc.requested_on <= late:
            who = f" from {doc.supplied_by}" if doc.supplied_by else ""
            items.append(f"Document: {doc.name} requested{who} on {_nice(doc.requested_on)}, not received")
        if doc.status == "Received":
            unsigned = [s["role"] for s in doc.signers if not s.get("signed")]
            if unsigned:
                items.append(f"Signatures: {doc.name} needs {', '.join(unsigned)}")
    tomorrow = (today + timedelta(days=1)).isoformat()
    for ev in db.query(Event).filter(Event.property_id == cfg.id).all():
        if ev.deadline_id or ev.completed:
            continue
        if ev.date in (t, tomorrow):
            when = "Today" if ev.date == t else "Tomorrow"
            at = f" at {ev.time}" if ev.time else ""
            who = f" ({ev.assigned_to})" if ev.assigned_to else ""
            items.append(f"{when}: {ev.title}{at}{who}")
    return items


def build_digests(db: Session, today: date | None = None) -> dict[str, list[tuple[PropertyConfig, list[str]]]]:
    today = today or local_today()
    out: dict[str, list] = defaultdict(list)
    for cfg in db.query(PropertyConfig).order_by(PropertyConfig.property_name).all():
        if cfg.reminders_enabled is False:
            continue
        to = (cfg.notify_email or agent_email(cfg)).strip()
        if not to:
            continue
        items = listing_items(db, cfg, today)
        if items:
            out[to].append((cfg, items))
    return out


def send_reminders(db: Session, today: date | None = None) -> dict:
    today = today or local_today()
    digests = build_digests(db, today)
    sent, errors = 0, []
    base = public_base_url(None, None)
    for to, listings in digests.items():
        count = sum(len(i) for _, i in listings)
        subject = f"Today’s transaction reminders: {count} item{'s' if count != 1 else ''}"
        text_parts, html_parts = [], []
        for cfg, items in listings:
            url = f"{base}/?property={cfg.property_slug}&admin=1"
            text_parts.append(cfg.property_name + "\n" + "\n".join(f"  - {i}" for i in items) + f"\n  {url}\n")
            html_parts.append(
                f"<h3 style='margin:16px 0 4px'>{escape(cfg.property_name)}</h3><ul>"
                + "".join(f"<li>{escape(i)}</li>" for i in items)
                + f"</ul><p><a href='{escape(url)}'>Open {escape(cfg.property_name)}</a></p>"
            )
        ok, err = send_email([to], subject, "\n".join(text_parts), "".join(html_parts))
        if ok:
            sent += 1
        else:
            errors.append(err)
    return {"date": today.isoformat(), "recipients": len(digests), "sent": sent, "errors": errors}
