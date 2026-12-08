from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy.orm import Session

from ..activity import actor_name, describe_changes, log_activity
from ..auth import assert_property_admin, require_admin
from ..database import get_db
from ..deadlines import STARTER_DEADLINES, delete_deadline, sync_deadline
from ..models import Deadline, PropertyConfig, utcnow
from ..property import _admin_may_access_property, require_listing_access, resolve_property
from ..schemas import DeadlineIn, DeadlineOut, DeadlineUpdate

router = APIRouter(prefix="/deadlines", tags=["deadlines"])

KEYS = ("name", "days", "fixed_date", "done", "client_visible", "notes")


def deadline_to_out(dl: Deadline) -> DeadlineOut:
    return DeadlineOut(
        id=dl.id, order=dl.order or 0, name=dl.name, basis=dl.basis or "days", days=dl.days,
        fixed_date=dl.fixed_date, due_on=dl.due_on, done=bool(dl.done), done_on=dl.done_on,
        client_visible=bool(dl.client_visible), notes=dl.notes or "", event_id=dl.event_id,
    )


def _next_order(db: Session, property_id: int) -> int:
    last = db.query(Deadline.order).filter(Deadline.property_id == property_id).order_by(Deadline.order.desc()).first()
    return (last[0] if last else 0) + 1


def _for_admin(db: Session, deadline_id: str, ctx) -> tuple[Deadline, PropertyConfig]:
    dl = db.get(Deadline, deadline_id)
    if not dl:
        raise HTTPException(status_code=404, detail="Deadline not found")
    cfg = db.get(PropertyConfig, dl.property_id)
    if not cfg:
        raise HTTPException(status_code=404, detail="Property not found")
    assert_property_admin(cfg, ctx)
    return dl, cfg


def _touch(cfg: PropertyConfig) -> None:
    cfg.updated_at = utcnow().isoformat()


@router.get("", response_model=list[DeadlineOut])
def list_deadlines(
    cfg=Depends(require_listing_access),
    x_admin_token: str | None = Header(default=None, alias="X-Admin-Token"),
    db: Session = Depends(get_db),
):
    q = db.query(Deadline).filter(Deadline.property_id == cfg.id)
    if not _admin_may_access_property(db, x_admin_token, cfg):
        q = q.filter(Deadline.client_visible.is_(True))
    rows = q.all()
    rows.sort(key=lambda d: (d.due_on or "9999", d.order))
    return [deadline_to_out(d) for d in rows]


@router.post("", response_model=DeadlineOut)
def create_deadline(body: DeadlineIn, property: str | None = Query(None), db: Session = Depends(get_db), ctx=Depends(require_admin)):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Name required")
    data = body.model_dump()
    data["name"] = data["name"].strip()
    if data.get("order") is None:
        data["order"] = _next_order(db, cfg.id)
    dl = Deadline(property_id=cfg.id, **data)
    db.add(dl)
    db.flush()
    sync_deadline(db, cfg, dl)
    log_activity(db, cfg.id, actor_name(db, ctx), "deadline", f"Added deadline “{dl.name}”" + (f" due {dl.due_on}" if dl.due_on else ""))
    _touch(cfg)
    db.commit()
    db.refresh(dl)
    return deadline_to_out(dl)


@router.post("/starter")
def add_starter(property: str | None = Query(None), db: Session = Depends(get_db), ctx=Depends(require_admin)):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    have = {d.name.strip().lower() for d in db.query(Deadline).filter(Deadline.property_id == cfg.id)}
    added = 0
    for name in STARTER_DEADLINES:
        if name.lower() in have:
            continue
        db.add(Deadline(property_id=cfg.id, name=name, basis="days", order=_next_order(db, cfg.id) + added))
        added += 1
    if added:
        log_activity(db, cfg.id, actor_name(db, ctx), "deadline", f"Added starter deadlines ({added})")
        _touch(cfg)
    db.commit()
    return {"added": added}


@router.put("/{deadline_id}", response_model=DeadlineOut)
def update_deadline(deadline_id: str, body: DeadlineUpdate, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    dl, cfg = _for_admin(db, deadline_id, ctx)
    data = body.model_dump(exclude_unset=True)
    before_due = dl.due_on
    change = describe_changes({k: getattr(dl, k) for k in KEYS}, data, KEYS)
    for k, v in data.items():
        if k == "name":
            v = (v or "").strip() or dl.name
        setattr(dl, k, v)
    if "done" in data and not dl.done:
        dl.done_on = None
    elif dl.done and not dl.done_on:
        from ..routes.documents import _local_today

        dl.done_on = _local_today(db, cfg.id)
    dl.updated_at = utcnow().isoformat()
    sync_deadline(db, cfg, dl)
    if before_due != dl.due_on:
        change = "; ".join(filter(None, [change, f"due: {before_due or 'blank'} → {dl.due_on or 'blank'}"]))
    if change:
        log_activity(db, cfg.id, actor_name(db, ctx), "deadline", f"Changed deadline “{dl.name}”: {change}")
    _touch(cfg)
    db.commit()
    db.refresh(dl)
    return deadline_to_out(dl)


@router.delete("/{deadline_id}")
def remove_deadline(deadline_id: str, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    dl, cfg = _for_admin(db, deadline_id, ctx)
    log_activity(db, cfg.id, actor_name(db, ctx), "deadline", f"Deleted deadline “{dl.name}”")
    delete_deadline(db, dl)
    _touch(cfg)
    db.commit()
    return {"ok": True}
