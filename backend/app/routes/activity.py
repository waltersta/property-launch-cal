from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..auth import assert_property_admin, require_admin
from ..database import get_db
from ..models import Activity
from ..property import resolve_property

router = APIRouter(prefix="/activity", tags=["activity"])


@router.get("")
def list_activity(
    property: str | None = Query(None),
    limit: int = Query(200, ge=1, le=2000),
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    rows = (
        db.query(Activity)
        .filter(Activity.property_id == cfg.id)
        .order_by(Activity.at.desc())
        .limit(limit)
        .all()
    )
    return [{"id": r.id, "at": r.at, "actor": r.actor, "area": r.area, "summary": r.summary} for r in rows]
