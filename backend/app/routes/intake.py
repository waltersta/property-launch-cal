"""Start a transaction by email.

Forward a listing agreement or a purchase agreement to new@INBOUND_DOMAIN. Claude reads the PDF and
the app keeps a draft. Nothing is made until an agent checks the draft and presses Create.
"""

import json
import logging
import os
import re

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..activity import actor_name, log_activity
from ..app_settings import get_setting, set_setting
from ..auth import assert_property_admin, assert_super_admin, property_query_for_admin, require_admin
from ..contract_parse import ContractParseError, parse_deal_pdf
from ..database import SessionLocal, get_db
from ..documents import upload_dir
from ..models import Agent, DealIntake, Document, InboxItem, PropertyConfig, utcnow
from ..property import resolve_property
from ..schemas import PropertyCreate
from .contracts import ApplyIn, apply_to_property
from .properties import make_property

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/intakes", tags=["intake"])

NEW_DEAL_LOCAL = "new"  # new@INBOUND_DOMAIN
DOC_NAMES = {"listing_agreement": "Listing agreement", "purchase_agreement": "Purchase agreement"}
OPEN = ("held", "reading", "ready", "failed")


def intake_address() -> str:
    domain = os.getenv("INBOUND_DOMAIN", "").strip().lower()
    return f"{NEW_DEAL_LOCAL}@{domain}" if domain else ""


def is_intake_address(to_list: list[str]) -> bool:
    domain = os.getenv("INBOUND_DOMAIN", "").strip().lower()
    for raw in to_list:
        addr = raw.lower()
        if "<" in addr and ">" in addr:
            addr = addr[addr.find("<") + 1 : addr.find(">")]
        local, _, dom = addr.strip().partition("@")
        if local.split("+", 1)[0] == NEW_DEAL_LOCAL and (not domain or dom == domain):
            return True
    return False


def _email_of(sender: str) -> str:
    s = (sender or "").strip().lower()
    return s[s.find("<") + 1 : s.find(">")] if "<" in s and ">" in s else s


SENDERS_KEY = "intake_senders"  # addresses (or @domains) whose agreements are read at once


def _clean_sender(s: str) -> str:
    s = _email_of(s)
    return s if re.fullmatch(r"(@|[^@\s]+@)[^@\s]+\.[^@\s]+", s) else ""


def get_senders(db: Session) -> list[str]:
    return list(get_setting(db, SENDERS_KEY) or [])


def save_senders(db: Session, senders: list[str]) -> list[str]:
    out = []
    for s in senders:
        c = _clean_sender(s)
        if c and c not in out:
            out.append(c)
    set_setting(db, SENDERS_KEY, out)
    return out


def seed_senders(db: Session) -> None:
    """First start: begin the list with INBOUND_ALLOWED_SENDERS, if that is set."""
    if get_setting(db, SENDERS_KEY) is None:
        save_senders(db, os.getenv("INBOUND_ALLOWED_SENDERS", "").split(","))
        db.commit()


def known_sender(db: Session, sender: str) -> bool:
    """An agent's own email, or an address on the allowed senders list. Others are held until an agent says read it."""
    email = _email_of(sender)
    if not email:
        return False
    if db.query(Agent).filter(Agent.email.ilike(email)).first():
        return True
    return any(email == a or (a.startswith("@") and email.endswith(a)) for a in get_senders(db))


def is_pdf(item: InboxItem) -> bool:
    return bool(item.file_stored_as) and ((item.file_type or "").lower() == "application/pdf"
                                          or (item.file_name or "").lower().endswith(".pdf"))


def add_intakes(db: Session, items: list[InboxItem], sender: str) -> list[DealIntake]:
    """Called by the email webhook for mail to new@. Does not commit."""
    status = "reading" if known_sender(db, sender) else "held"
    out = []
    for item in items:
        if not is_pdf(item):
            continue
        intake = DealIntake(inbox_item_id=item.id, status=status)
        db.add(intake)
        out.append(intake)
    db.flush()
    return out


def read_intake(intake_id: str) -> None:
    """Read the PDF with Claude. Runs in the background."""
    db = SessionLocal()
    try:
        intake = db.get(DealIntake, intake_id)
        if not intake:
            return
        item = db.get(InboxItem, intake.inbox_item_id)
        path = upload_dir() / item.file_stored_as if item and item.file_stored_as else None
        if not path or not path.is_file():
            intake.status, intake.error = "failed", "The PDF is missing"
        else:
            try:
                extract = parse_deal_pdf(path.read_bytes())
                intake.extract_json = json.dumps(extract.model_dump())
                intake.document_type = extract.document_type
                intake.status, intake.error = "ready", ""
            except ContractParseError as exc:
                intake.status, intake.error = "failed", str(exc)
            except Exception:  # noqa: BLE001
                logger.exception("Could not read intake %s", intake_id)
                intake.status, intake.error = "failed", "Could not read the PDF. Try again later"
        intake.updated_at = utcnow().isoformat()
        db.commit()
    finally:
        db.close()


def startup(db: Session) -> None:
    seed_senders(db)
    stop_unfinished(db)


def stop_unfinished(db: Session) -> None:
    """At startup: a read that was running when the server stopped will not finish."""
    for intake in db.query(DealIntake).filter(DealIntake.status == "reading"):
        intake.status, intake.error = "failed", "Reading stopped when the server restarted. Read it again"
    db.commit()


# ---------- matching an address to a listing ----------

STREET_WORDS = {"ave", "avenue", "st", "street", "rd", "road", "dr", "drive", "ln", "lane", "ct", "court", "blvd", "way",
                "pl", "place", "cir", "circle", "hwy", "the", "unit", "apt"}


def _address_key(text: str) -> tuple[str, str]:
    """House number and the first street word: '3410 Winkle Ave, Santa Cruz' -> ('3410', 'winkle')."""
    words = re.findall(r"[a-z0-9]+", (text or "").lower())
    for i, w in enumerate(words):
        if w.isdigit():
            rest = [x for x in words[i + 1 :] if x not in STREET_WORDS and not x.isdigit()]
            return (w, rest[0] if rest else "")
    return ("", "")


def matching_listing(db: Session, ctx, address: str | None) -> PropertyConfig | None:
    num, street = _address_key(address or "")
    if not num or not street:
        return None
    for cfg in property_query_for_admin(db, ctx).order_by(PropertyConfig.id.desc()):
        if _address_key(cfg.property_name) == (num, street):
            return cfg
    return None


def short_name(address: str | None) -> str:
    """'3410 Winkle Ave, Santa Cruz, CA 95065' -> '3410 Winkle Ave'."""
    return (address or "").split(",")[0].strip()[:120]


# ---------- routes ----------

def _visible(db: Session, ctx, intake: DealIntake, item: InboxItem | None) -> bool:
    if ctx.is_super_admin:
        return True
    agent = db.get(Agent, ctx.agent_id) if ctx.agent_id else None
    return bool(agent and agent.email and item and _email_of(item.from_address) == agent.email.strip().lower())


def _get(db: Session, ctx, intake_id: str) -> tuple[DealIntake, InboxItem]:
    intake = db.get(DealIntake, intake_id)
    item = db.get(InboxItem, intake.inbox_item_id) if intake else None
    if not intake or not item or not _visible(db, ctx, intake, item):
        raise HTTPException(status_code=404, detail="Not found")
    return intake, item


def _out(db: Session, ctx, intake: DealIntake, item: InboxItem) -> dict:
    extract = json.loads(intake.extract_json) if intake.extract_json else None
    match = matching_listing(db, ctx, (extract or {}).get("property_address")) if extract else None
    return {
        "id": intake.id, "status": intake.status, "error": intake.error, "document_type": intake.document_type,
        "file_name": item.file_name, "from": item.from_address, "subject": item.subject, "received_at": item.received_at,
        "extract": extract, "suggested_name": short_name((extract or {}).get("property_address")),
        "match": {"slug": match.property_slug, "name": match.property_name} if match else None,
    }


@router.get("")
def list_intakes(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    rows = db.query(DealIntake).filter(DealIntake.status.in_(OPEN)).order_by(DealIntake.created_at.desc()).all()
    out = []
    for intake in rows:
        item = db.get(InboxItem, intake.inbox_item_id)
        if item and _visible(db, ctx, intake, item):
            out.append(_out(db, ctx, intake, item))
    return {"address": intake_address(), "items": out}


class SendersIn(BaseModel):
    senders: list[str]


@router.get("/senders")
def list_senders(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    assert_super_admin(ctx)
    return {"senders": get_senders(db)}


@router.put("/senders")
def update_senders(body: SendersIn, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    assert_super_admin(ctx)
    bad = [s for s in body.senders if s.strip() and not _clean_sender(s)]
    if bad:
        raise HTTPException(status_code=400, detail=f"Not an email address or @domain: {bad[0]}")
    out = save_senders(db, body.senders)
    log_activity(db, None, actor_name(db, ctx), "settings", f"Changed the allowed senders ({len(out)})")
    db.commit()
    return {"senders": out}


@router.post("/{intake_id}/trust")
def trust_sender(intake_id: str, background: BackgroundTasks, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    """Add the sender to the allowed senders, then read this one."""
    assert_super_admin(ctx)
    intake, item = _get(db, ctx, intake_id)
    email = _clean_sender(item.from_address)
    if not email:
        raise HTTPException(status_code=400, detail="This email has no sender address")
    save_senders(db, get_senders(db) + [email])
    log_activity(db, None, actor_name(db, ctx), "settings", f"Added {email} to the allowed senders")
    db.commit()
    return read_again(intake_id, background, db, ctx)


@router.get("/{intake_id}/file")
def intake_file(intake_id: str, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    _, item = _get(db, ctx, intake_id)
    path = upload_dir() / item.file_stored_as if item.file_stored_as else None
    if not path or not path.is_file():
        raise HTTPException(status_code=404, detail="No file")
    return FileResponse(path, media_type="application/pdf", filename=item.file_name or path.name,
                        content_disposition_type="inline")


@router.post("/{intake_id}/read")
def read_again(intake_id: str, background: BackgroundTasks, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    intake, item = _get(db, ctx, intake_id)
    if intake.status not in ("held", "failed", "ready"):
        raise HTTPException(status_code=400, detail="This one is already being read or is done")
    intake.status, intake.error, intake.updated_at = "reading", "", utcnow().isoformat()
    db.commit()
    background.add_task(read_intake, intake.id)
    return _out(db, ctx, intake, item)


@router.post("/{intake_id}/dismiss")
def dismiss(intake_id: str, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    intake, _ = _get(db, ctx, intake_id)
    intake.status, intake.updated_at = "dismissed", utcnow().isoformat()
    db.commit()
    return {"ok": True}


class OfferIn(BaseModel):
    target: str  # slug of the listing the offer is for


@router.post("/{intake_id}/offer")
def add_as_offer(intake_id: str, body: OfferIn, background: BackgroundTasks, db: Session = Depends(get_db),
                 ctx=Depends(require_admin)):
    """An emailed purchase agreement is an offer on one of your listings: add it to that listing's offers."""
    from .offers import offer_from_inbox_item, read_offer

    intake, item = _get(db, ctx, intake_id)
    if intake.status not in OPEN or intake.status == "reading":
        raise HTTPException(status_code=400, detail="This one is being read or is done")
    cfg = resolve_property(db, body.target)
    assert_property_admin(cfg, ctx)
    o = offer_from_inbox_item(db, cfg, item, actor_name(db, ctx))
    intake.status, intake.property_id, intake.updated_at = "created", cfg.id, utcnow().isoformat()
    cfg.updated_at = utcnow().isoformat()
    db.commit()
    background.add_task(read_offer, o.id)
    return {"property_slug": cfg.property_slug, "property_name": cfg.property_name, "offer_id": o.id}


class CreateIn(ApplyIn):
    target: str = ""  # slug of an existing listing; empty = new transaction
    property_name: str = ""
    deal_type: str = "listing"  # listing or purchase
    clients: list[str] = []  # names for the new transaction's client list (sellers or buyers)


@router.post("/{intake_id}/create")
def create(intake_id: str, body: CreateIn, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    from .inbox import _file_item

    intake, item = _get(db, ctx, intake_id)
    if intake.status != "ready":
        raise HTTPException(status_code=400, detail="This one is not ready")
    actor = actor_name(db, ctx)
    if body.target:
        cfg = resolve_property(db, body.target)
        assert_property_admin(cfg, ctx)
        made = False
    else:
        name = body.property_name.strip()
        if not name:
            raise HTTPException(status_code=400, detail="Enter a name for the transaction")
        deal_type = body.deal_type if body.deal_type in ("listing", "purchase") else "listing"
        clients = [{"name": n.strip()[:80], "email": ""} for n in body.clients if n.strip()][:4]
        parties = {"agent": {"name": "", "email": ""}, "clients": clients or [{"name": "Client", "email": ""}]}
        cfg = make_property(db, ctx, PropertyCreate(
            property_name=name,
            tagline="New Listing" if deal_type == "listing" else "New purchase",
            create_property_label="New listing" if deal_type == "listing" else "New purchase",
            listing_parties=parties,
        ), deal_type=deal_type)
        made = True
        log_activity(db, cfg.id, actor, "settings", f"Started this transaction from emailed “{item.file_name}”")

    # File the PDF on the agreement document.
    doc_name = DOC_NAMES.get(intake.document_type, "Agreement")
    doc = db.query(Document).filter(Document.property_id == cfg.id, Document.name == doc_name).first()
    new_name = ""
    if doc is None:
        new_name = doc_name
    elif doc.file_stored_as:  # keep the earlier file: add this one as its own document
        doc, new_name = None, f"{doc_name} ({(item.received_at or utcnow().isoformat())[:10]})"
    item.property_id = cfg.id
    _file_item(db, item, cfg, actor, doc=doc, new_name=new_name)

    done = apply_to_property(db, cfg, body, ctx)
    log_activity(db, cfg.id, actor, "contract", f"Saved from “{item.file_name}”: " + (", ".join(done) or "the file only"))
    intake.status, intake.property_id, intake.updated_at = "created", cfg.id, utcnow().isoformat()
    cfg.updated_at = utcnow().isoformat()
    db.commit()
    if made:
        from ..auth import ensure_passcode_hash

        ensure_passcode_hash(db)
    return {"property_slug": cfg.property_slug, "property_name": cfg.property_name, "created": made}
