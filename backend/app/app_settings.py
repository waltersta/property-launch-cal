"""Global app settings stored as JSON (starter lists, job state)."""

from __future__ import annotations

import json

from sqlalchemy.orm import Session

from .models import AppSetting, utcnow


def get_setting(db: Session, key: str, default=None):
    row = db.get(AppSetting, key)
    if not row or not row.value:
        return default
    try:
        return json.loads(row.value)
    except json.JSONDecodeError:
        return default


def set_setting(db: Session, key: str, value) -> None:
    row = db.get(AppSetting, key)
    if not row:
        row = AppSetting(key=key)
        db.add(row)
    row.value = json.dumps(value)
    row.updated_at = utcnow().isoformat()
