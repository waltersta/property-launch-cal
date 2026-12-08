"""Background jobs: daily reminders and nightly backup.

One loop inside the web process. Each job runs once per local day after its
hour; the last run date is stored so a restart does not send twice.
"""

from __future__ import annotations

import asyncio
import logging
import os
from datetime import datetime
from zoneinfo import ZoneInfo

from .app_settings import get_setting, set_setting
from .database import SessionLocal

logger = logging.getLogger(__name__)

JOBS = {
    # name: (local hour to run after, function path)
    "reminders": int(os.getenv("REMINDER_HOUR", "7")),
    "backup": int(os.getenv("BACKUP_HOUR", "2")),
}


def _now_local() -> datetime:
    try:
        return datetime.now(ZoneInfo("America/Los_Angeles"))
    except Exception:
        return datetime.utcnow()


def run_job(name: str) -> dict:
    db = SessionLocal()
    try:
        if name == "reminders":
            from .reminders import send_reminders

            result = send_reminders(db)
        else:
            from .backup import run_drive_backup

            result = run_drive_backup(db)
        return result
    finally:
        db.close()


def _due_jobs() -> list[str]:
    now = _now_local()
    today = now.date().isoformat()
    due = []
    db = SessionLocal()
    try:
        for name, hour in JOBS.items():
            if now.hour < hour:
                continue
            if get_setting(db, f"job_last_date:{name}") == today:
                continue
            if name == "backup":
                from .backup import drive_configured

                if not drive_configured():
                    continue
            set_setting(db, f"job_last_date:{name}", today)
            due.append(name)
        db.commit()
    finally:
        db.close()
    return due


async def scheduler_loop() -> None:
    if os.getenv("DISABLE_JOBS", "").strip() in ("1", "true", "yes"):
        return
    await asyncio.sleep(30)
    while True:
        try:
            for name in await asyncio.to_thread(_due_jobs):
                result = await asyncio.to_thread(run_job, name)
                logger.info("Job %s finished: %s", name, result)
        except Exception:  # noqa: BLE001
            logger.exception("Scheduler loop error")
        await asyncio.sleep(600)
