from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .database import SessionLocal
from .frontend_serve import register_frontend
from .routes import activity, admin, agents, config, contacts, contracts, deadlines, inbox, intake, offers, transaction, documents, events, notes, notifications, properties, share
from .seed import init_db


def _inbox_startup(db) -> None:
    """Add the hand-given inbox rules once, then file waiting items they match."""
    import logging

    from .app_settings import get_setting, set_setting
    from .inbox_match import seed_rules
    from .routes.inbox import file_pending

    try:
        seed_rules(db)
        if not get_setting(db, "inbox_matcher_ran"):
            n = file_pending(db)
            set_setting(db, "inbox_matcher_ran", True)
            logging.getLogger(__name__).info("Inbox matcher filed %s waiting item(s)", n)
        if not get_setting(db, "inbox_body_pdf_ran"):
            from .routes.inbox import convert_body_only

            n = convert_body_only(db)
            set_setting(db, "inbox_body_pdf_ran", True)
            logging.getLogger(__name__).info("Made PDFs for %s email(s) with no attachment", n)
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()
        logging.getLogger(__name__).exception("Inbox startup pass failed")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db = SessionLocal()
    try:
        init_db(db)
        _inbox_startup(db)
        intake.startup(db)
        offers.stop_unfinished(db)
    finally:
        db.close()
    import asyncio

    from .jobs import scheduler_loop

    task = asyncio.create_task(scheduler_loop())
    yield
    task.cancel()


app = FastAPI(title="Property Launch Calendar API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(config.router, prefix="/api")
app.include_router(events.router, prefix="/api")
app.include_router(admin.router, prefix="/api")
app.include_router(share.router, prefix="/api")
app.include_router(notifications.router, prefix="/api")
app.include_router(notes.router, prefix="/api")
app.include_router(documents.router, prefix="/api")
app.include_router(activity.router, prefix="/api")
app.include_router(contacts.router, prefix="/api")
app.include_router(deadlines.router, prefix="/api")
app.include_router(transaction.router, prefix="/api")
app.include_router(inbox.router, prefix="/api")
app.include_router(intake.router, prefix="/api")
app.include_router(contracts.router, prefix="/api")
app.include_router(offers.router, prefix="/api")
app.include_router(properties.router, prefix="/api")
app.include_router(agents.router, prefix="/api")


@app.get("/api/health")
def health():
    return {"ok": True}


register_frontend(app)
