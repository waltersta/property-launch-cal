"""Dashboard across listings and the closing-file export."""

import re
import shutil
import tempfile
import zipfile
from datetime import date, timedelta
from html import escape
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..activity import actor_name, log_activity
from ..auth import assert_property_admin, property_query_for_admin, require_admin
from ..database import get_db
from ..documents import stored_path
from ..models import (
    Activity,
    Contact,
    Deadline,
    Document,
    Event,
    ListingContact,
    PropertyConfig,
    ScheduleNote,
)
from ..property import resolve_property
from ..reminders import REQUEST_OVERDUE_DAYS, local_today

router = APIRouter(tags=["transaction"])


def _inbox_count(db: Session, property_id: int) -> int:
    try:
        from ..models import InboxItem
    except ImportError:
        return 0
    return db.query(InboxItem).filter(InboxItem.property_id == property_id, InboxItem.filed.is_(False)).count()


@router.get("/dashboard")
def dashboard(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    today = local_today()
    t = today.isoformat()
    late = (today - timedelta(days=REQUEST_OVERDUE_DAYS)).isoformat()
    out = []
    for cfg in property_query_for_admin(db, ctx).order_by(PropertyConfig.property_name).all():
        deadlines = db.query(Deadline).filter(Deadline.property_id == cfg.id, Deadline.done.is_(False)).all()
        upcoming = sorted((d for d in deadlines if d.due_on), key=lambda d: d.due_on)
        overdue = [d for d in upcoming if d.due_on < t]
        nxt = next((d for d in upcoming if d.due_on >= t), None)
        events = (
            db.query(Event)
            .filter(Event.property_id == cfg.id, Event.deadline_id.is_(None), Event.date >= t)
            .order_by(Event.date, Event.time)
            .all()
        )
        next_event = next((e for e in events if not e.completed), None)
        docs = db.query(Document).filter(Document.property_id == cfg.id).all()
        active = [d for d in docs if d.status != "Not applicable"]
        out.append({
            "slug": cfg.property_slug,
            "name": cfg.property_name,
            "deal_type": cfg.deal_type or "listing",
            "active": cfg.active is not False,
            "acceptance_date": cfg.acceptance_date,
            "updated_at": cfg.updated_at,
            "next_deadline": {"name": nxt.name, "due_on": nxt.due_on, "days": (date.fromisoformat(nxt.due_on) - today).days} if nxt else None,
            "overdue_deadlines": [{"name": d.name, "due_on": d.due_on} for d in overdue],
            "next_event": {"title": next_event.title, "date": next_event.date, "time": next_event.time} if next_event else None,
            "docs_total": len(active),
            "docs_received": sum(1 for d in active if d.status == "Received"),
            "docs_needed": sum(1 for d in active if d.status == "Needed"),
            "docs_overdue": sum(1 for d in active if d.status == "Requested" and d.requested_on and d.requested_on <= late),
            "signatures_outstanding": sum(1 for d in active for s in d.signers if not s.get("signed")),
            "inbox": _inbox_count(db, cfg.id),
        })
    return out


@router.get("/calendar/all")
def all_listings_calendar(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    """Events of every active listing this admin can see, for one combined calendar."""
    from ..serializers import event_to_out

    listings = [c for c in property_query_for_admin(db, ctx).order_by(PropertyConfig.id).all() if c.active is not False]
    out = []
    for cfg in listings:
        for ev in db.query(Event).filter(Event.property_id == cfg.id).all():
            row = event_to_out(ev).model_dump()
            row["property_slug"] = cfg.property_slug
            row["property_name"] = cfg.property_name
            out.append(row)
    return {"listings": [{"slug": c.property_slug, "name": c.property_name, "id": c.id} for c in listings], "events": out}


def _safe(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9 ._()&-]+", "", name).strip()[:80] or "file"


def _table(headers: list[str], rows: list[list[str]]) -> str:
    head = "".join(f"<th>{escape(h)}</th>" for h in headers)
    body = "".join("<tr>" + "".join(f"<td>{escape(str(c or ''))}</td>" for c in r) + "</tr>" for r in rows)
    return f"<table><thead><tr>{head}</tr></thead><tbody>{body or '<tr><td colspan=99>None</td></tr>'}</tbody></table>"


@router.get("/export")
def export_closing_file(
    background: BackgroundTasks,
    property: str | None = Query(None),
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    tmp = Path(tempfile.mkdtemp())
    zip_path = tmp / f"{_safe(cfg.property_name)} closing file {local_today().isoformat()}.zip"

    docs = db.query(Document).filter(Document.property_id == cfg.id).order_by(Document.order).all()
    deadlines = db.query(Deadline).filter(Deadline.property_id == cfg.id).all()
    deadlines.sort(key=lambda d: (d.due_on or "9999", d.order))
    events = db.query(Event).filter(Event.property_id == cfg.id).order_by(Event.date, Event.time).all()
    notes = db.query(ScheduleNote).filter(ScheduleNote.property_id == cfg.id).order_by(ScheduleNote.recorded_at).all()
    lcs = db.query(ListingContact).filter(ListingContact.property_id == cfg.id).order_by(ListingContact.order).all()
    history = db.query(Activity).filter(Activity.property_id == cfg.id).order_by(Activity.at).all()

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        doc_rows = []
        for i, d in enumerate(docs, 1):
            path = stored_path(d)
            filed = ""
            if path and path.is_file():
                filed = f"documents/{i:02d} {_safe(d.name)} - {_safe(d.file_name)}"
                zf.write(path, filed)
            signers = ", ".join(f"{s['role']} {'signed ' + (s.get('signed_on') or '') if s.get('signed') else 'not signed'}" for s in d.signers)
            doc_rows.append([d.name, d.supplied_by, d.status, d.requested_on, d.received_on, signers, filed or d.link_url])
        contacts = []
        for lc in lcs:
            c = db.get(Contact, lc.contact_id)
            if c:
                contacts.append([lc.role or c.role, c.name, c.company, c.phone, c.email])
        html = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>{escape(cfg.property_name)} closing file</title>
<style>body{{font-family:Arial,sans-serif;margin:32px;color:#18181b}}table{{border-collapse:collapse;width:100%;margin-bottom:28px;font-size:13px}}
th,td{{border:1px solid #d4d4d8;padding:5px 7px;text-align:left;vertical-align:top}}th{{background:#f4f4f5}}h2{{margin-top:28px}}</style></head><body>
<h1>{escape(cfg.property_name)}</h1>
<p>Deal type: {escape(cfg.deal_type or 'listing')} · Acceptance: {escape(cfg.acceptance_date or '—')} · Price: {escape(cfg.purchase_price or '—')} · Initial deposit: {escape(cfg.initial_deposit or '—')}<br>
Exported {escape(local_today().isoformat())}</p>
<h2>Documents</h2>{_table(["Document", "Supplied by", "Status", "Requested", "Received", "Signatures", "File or link"], doc_rows)}
<h2>Deadlines</h2>{_table(["Deadline", "Due", "Rule", "Done"], [[d.name, d.due_on, f"{d.days} days after acceptance" if d.basis == "days" and d.days is not None else d.fixed_date, d.done_on if d.done else "no"] for d in deadlines])}
<h2>Contacts</h2>{_table(["Role", "Name", "Company", "Phone", "Email"], contacts)}
<h2>Calendar</h2>{_table(["Date", "Time", "Event", "Assigned", "Done"], [[e.date, e.time, e.title, e.assigned_to, "yes" if e.completed else ""] for e in events if not e.deadline_id])}
<h2>Notes</h2>{_table(["Recorded", "Responsible", "Status", "Description"], [[n.recorded_at[:16].replace("T", " "), n.responsible_party, n.status, n.description] for n in notes])}
<h2>Change history</h2>{_table(["When (UTC)", "Who", "What"], [[h.at[:16].replace("T", " "), h.actor, h.summary] for h in history])}
</body></html>"""
        zf.writestr("summary.html", html)

    log_activity(db, cfg.id, actor_name(db, ctx), "export", "Downloaded closing file")
    db.commit()
    background.add_task(shutil.rmtree, tmp, True)
    return FileResponse(zip_path, media_type="application/zip", filename=zip_path.name)
