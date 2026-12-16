"""Change history helpers."""

from __future__ import annotations

from sqlalchemy.orm import Session

from .models import Activity, Agent

FIELD_LABELS = {
    "is_invoice": "invoice",
    "unattended": "no one on site",
    "paid_on": "paid on",
    "paid_method": "how paid",
    "payer": "who pays",
    "title": "title",
    "date": "date",
    "end_date": "end date",
    "time": "time",
    "end_time": "end time",
    "status": "status",
    "category": "category",
    "assigned_to": "assigned to",
    "completed": "done",
    "visibility": "visibility",
    "description": "description",
    "name": "name",
    "supplied_by": "supplied by",
    "supplier_email": "supplier email",
    "requested_on": "requested",
    "received_on": "received",
    "client_visible": "client can see",
    "link_url": "link",
    "notes": "notes",
    "responsible_party": "responsible party",
    "days": "days",
    "fixed_date": "date",
    "done": "done",
}


def actor_name(db: Session, ctx) -> str:
    if ctx is None:
        return "Client"
    if getattr(ctx, "agent_id", None):
        agent = db.get(Agent, ctx.agent_id)
        if agent and agent.name:
            return agent.name
    return "Admin"


def log_activity(db: Session, property_id: int | None, actor: str, area: str, summary: str) -> None:
    db.add(Activity(property_id=property_id, actor=actor[:128], area=area[:32], summary=summary))


def _fmt(value) -> str:
    if value is None or value == "":
        return "blank"
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, list):
        return f"{len(value)} item(s)"
    text = str(value)
    return text if len(text) <= 60 else text[:57] + "…"


def describe_changes(before: dict, after: dict, keys) -> str:
    parts = []
    for key in keys:
        if key not in after:
            continue
        old, new = before.get(key), after.get(key)
        if (old or None) == (new or None):
            continue
        label = FIELD_LABELS.get(key, key.replace("_", " "))
        if key in ("description", "notes"):
            parts.append(f"{label} edited")
        else:
            parts.append(f"{label}: {_fmt(old)} → {_fmt(new)}")
    return "; ".join(parts)
