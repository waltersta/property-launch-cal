"""Offers on a listing: Claude reads each offer PDF, the agent compares them in one table.

An offer comes from an upload, from the listing's email inbox, or from an email to new@ whose
address matches the listing. Claude's reading is a draft: the agent checks each term against the PDF.
"""

import json
import logging
import shutil
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..activity import actor_name, log_activity
from ..auth import assert_property_admin, require_admin
from ..app_settings import set_setting
from ..contract_parse import MAX_PDF_BYTES, OFFER_FIELDS, ContractParseError, parse_contract_pdf, parse_offer_pdf
from ..database import SessionLocal, get_db
from ..documents import new_stored_name, upload_dir
from ..models import Document, InboxItem, Offer, PropertyConfig, utcnow
from ..property import resolve_property

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/offers", tags=["offers"])

KEYS = [k for k, _, _ in OFFER_FIELDS]
MAX_UPLOADS = 20


def _today() -> str:
    try:
        return datetime.now(ZoneInfo("America/Los_Angeles")).date().isoformat()
    except Exception:  # noqa: BLE001
        return utcnow().date().isoformat()


def _loads(text: str, default):
    try:
        return json.loads(text or "")
    except ValueError:
        return default


def offer_out(o: Offer) -> dict:
    terms = _loads(o.terms_json, {})
    return {
        "id": o.id, "status": o.status, "error": o.error, "edited": bool(o.edited), "notes": o.notes or "",
        "received_on": o.received_on, "accepted_on": o.accepted_on, "source": o.source, "file_name": o.file_name,
        "terms": {k: str(terms.get(k) or "") for k in KEYS}, "warnings": _loads(o.warnings_json, []),
        "created_at": o.created_at, "updated_at": o.updated_at,
    }


def _get(db: Session, ctx, offer_id: str) -> tuple[Offer, PropertyConfig]:
    o = db.get(Offer, offer_id)
    cfg = db.get(PropertyConfig, o.property_id) if o else None
    if not o or not cfg:
        raise HTTPException(status_code=404, detail="Offer not found")
    assert_property_admin(cfg, ctx)
    return o, cfg


def read_offer(offer_id: str) -> None:
    """Read the PDF with Claude. Runs in the background."""
    db = SessionLocal()
    try:
        o = db.get(Offer, offer_id)
        if not o:
            return
        path = upload_dir() / o.file_stored_as if o.file_stored_as else None
        if not path or not path.is_file():
            o.status, o.error = "failed", "The PDF is missing"
        else:
            try:
                result = parse_offer_pdf(path.read_bytes())
                o.terms_json = json.dumps(result["terms"])
                o.warnings_json = json.dumps(result["warnings"])
                o.status, o.error, o.edited = "ready", "", False
                buyer = result["terms"].get("buyers") or o.file_name
                log_activity(db, o.property_id, "Claude", "offer", f"Read offer from {buyer}")
            except ContractParseError as exc:
                o.status, o.error = "failed", str(exc)
            except Exception:  # noqa: BLE001
                logger.exception("Could not read offer %s", offer_id)
                o.status, o.error = "failed", "Could not read the PDF. Try again later"
        o.updated_at = utcnow().isoformat()
        db.commit()
    finally:
        db.close()


def stop_unfinished(db: Session) -> None:
    """At startup: a read that was running when the server stopped will not finish."""
    for o in db.query(Offer).filter(Offer.status == "reading"):
        o.status, o.error = "failed", "Reading stopped when the server restarted. Read it again"
    db.commit()


def offer_from_inbox_item(db: Session, cfg: PropertyConfig, item: InboxItem, actor: str) -> Offer:
    """Copy an emailed PDF to a new offer and take it out of the inbox. Does not commit."""
    src = upload_dir() / item.file_stored_as if item.file_stored_as else None
    if not src or not src.is_file():
        raise HTTPException(status_code=404, detail="The emailed file is missing")
    name = item.file_name or "offer.pdf"
    if not ((item.file_type or "").lower() == "application/pdf" or name.lower().endswith(".pdf")):
        raise HTTPException(status_code=400, detail="An offer must be a PDF")
    stored = new_stored_name(name)
    shutil.copyfile(src, upload_dir() / stored)
    o = Offer(property_id=cfg.id, source="email", file_name=name[:255], file_stored_as=stored,
              file_size=src.stat().st_size, received_on=(item.received_at or "")[:10] or _today())
    db.add(o)
    item.property_id = cfg.id
    item.filed, item.filed_document_id, item.auto_filed = True, None, False
    log_activity(db, cfg.id, actor, "offer", f"Added emailed “{name}” as an offer")
    db.flush()
    return o


@router.get("")
def list_offers(property: str | None = Query(None), db: Session = Depends(get_db), ctx=Depends(require_admin)):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    rows = db.query(Offer).filter(Offer.property_id == cfg.id).order_by(Offer.created_at).all()
    return {"fields": [{"key": k, "label": label} for k, label, _ in OFFER_FIELDS], "offers": [offer_out(o) for o in rows]}


@router.post("")
async def upload_offers(
    background: BackgroundTasks,
    property: str | None = Query(None),
    files: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    if len(files) > MAX_UPLOADS:
        raise HTTPException(status_code=400, detail=f"Upload at most {MAX_UPLOADS} offers at a time")
    blobs = []
    for f in files:
        data = await f.read(MAX_PDF_BYTES + 1)
        name = f.filename or "offer.pdf"
        if len(data) > MAX_PDF_BYTES:
            raise HTTPException(status_code=413, detail=f"“{name}” is larger than 20 MB")
        if not data.startswith(b"%PDF"):
            raise HTTPException(status_code=400, detail=f"“{name}” is not a PDF")
        blobs.append((name, data))
    made = []
    for name, data in blobs:
        stored = new_stored_name(name)
        (upload_dir() / stored).write_bytes(data)
        o = Offer(property_id=cfg.id, source="upload", file_name=name[:255], file_stored_as=stored,
                  file_size=len(data), received_on=_today())
        db.add(o)
        made.append(o)
    log_activity(db, cfg.id, actor_name(db, ctx), "offer",
                 f"Uploaded {len(made)} offer{'s' if len(made) != 1 else ''}: " + ", ".join(f"“{n}”" for n, _ in blobs))
    cfg.updated_at = utcnow().isoformat()
    db.commit()
    for o in made:
        background.add_task(read_offer, o.id)
    return {"offers": [offer_out(o) for o in made]}


class OfferUpdate(BaseModel):
    terms: dict[str, str] | None = None
    notes: str | None = None
    received_on: str | None = None


@router.put("/{offer_id}")
def update_offer(offer_id: str, body: OfferUpdate, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    o, cfg = _get(db, ctx, offer_id)
    changed = []
    if body.terms is not None:
        before = _loads(o.terms_json, {})
        after = {k: str(before.get(k) or "") for k in KEYS}
        labels = {k: label for k, label, _ in OFFER_FIELDS}
        for k, v in body.terms.items():
            if k in after and v.strip()[:500] != after[k]:
                after[k] = v.strip()[:500]
                changed.append(labels[k])
        if changed:
            o.terms_json = json.dumps(after)
            o.edited = True
    if body.notes is not None and body.notes.strip() != (o.notes or ""):
        o.notes = body.notes.strip()
        changed.append("notes")
    if body.received_on is not None and (body.received_on or None) != o.received_on:
        o.received_on = body.received_on or None
        changed.append("received date")
    if changed:
        o.updated_at = cfg.updated_at = utcnow().isoformat()
        who = offer_out(o)["terms"]["buyers"] or o.file_name
        log_activity(db, cfg.id, actor_name(db, ctx), "offer", f"Changed offer from {who}: " + ", ".join(changed))
        db.commit()
    return offer_out(o)


@router.post("/{offer_id}/read")
def read_again(offer_id: str, background: BackgroundTasks, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    o, _ = _get(db, ctx, offer_id)
    if o.status == "reading":
        raise HTTPException(status_code=400, detail="This offer is already being read")
    o.status, o.error, o.updated_at = "reading", "", utcnow().isoformat()
    db.commit()
    background.add_task(read_offer, o.id)
    return offer_out(o)


CONTRACT_DOC = "Purchase agreement"  # same name as the contract reader uses


def _file_contract(db: Session, cfg: PropertyConfig, data: bytes, file_name: str, today: str, now: str) -> Document:
    """Put the accepted contract on the Purchase agreement document. Keep an earlier file: add a new document."""
    from ..documents import new_stored_name

    for same in db.query(Document).filter(Document.property_id == cfg.id, Document.name.startswith(CONTRACT_DOC)):
        if same.file_name == file_name[:255] and same.file_size == len(data):
            return same  # already filed (accepted again after a failed reading)
    doc = db.query(Document).filter(Document.property_id == cfg.id, Document.name == CONTRACT_DOC).first()
    if doc is None or doc.file_stored_as:
        last = db.query(Document.order).filter(Document.property_id == cfg.id).order_by(Document.order.desc()).first()
        name = CONTRACT_DOC if doc is None else f"{CONTRACT_DOC} ({today})"
        doc = Document(property_id=cfg.id, name=name, order=(last[0] if last else 0) + 1, supplied_by="", status="Received")
        doc.signers = []
        db.add(doc)
    stored = new_stored_name(file_name)
    (upload_dir() / stored).write_bytes(data)
    doc.file_name = file_name[:255]
    doc.file_stored_as, doc.file_size, doc.file_type = stored, len(data), "application/pdf"
    doc.file_uploaded_at = now
    doc.status, doc.received_on = "Received", doc.received_on or today
    db.flush()
    return doc


@router.post("/{offer_id}/accept")
async def accept_offer(
    offer_id: str,
    acceptance_date: str = Form(""),
    contract: UploadFile | None = File(None),
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    """Mark the offer accepted, file the contract, and have Claude read it for Deadlines and Contacts.

    Nothing goes into Deadlines or Contacts here: the agent checks Claude's reading and presses Apply.
    """
    import asyncio

    o, cfg = _get(db, ctx, offer_id)
    if contract is not None and contract.filename:
        data = await contract.read(MAX_PDF_BYTES + 1)
        name = contract.filename
        if len(data) > MAX_PDF_BYTES:
            raise HTTPException(status_code=413, detail="PDF is larger than 20 MB")
        if not data.startswith(b"%PDF"):
            raise HTTPException(status_code=400, detail="Upload the signed contract as a PDF")
    else:
        path = upload_dir() / o.file_stored_as if o.file_stored_as else None
        if not path or not path.is_file():
            raise HTTPException(status_code=404, detail="The offer PDF is missing")
        data, name = path.read_bytes(), o.file_name or "offer.pdf"
    today = _today()
    now = utcnow().isoformat()
    for other in db.query(Offer).filter(Offer.property_id == cfg.id, Offer.accepted_on.isnot(None), Offer.id != o.id):
        other.accepted_on = None
    o.accepted_on = acceptance_date or today
    doc = _file_contract(db, cfg, data, name, today, now)
    who = offer_out(o)["terms"]["buyers"] or o.file_name
    actor = actor_name(db, ctx)
    log_activity(db, cfg.id, actor, "offer", f"Accepted the offer from {who}")
    if doc.file_uploaded_at == now:
        log_activity(db, cfg.id, actor, "contract", f"Filed “{name}” to “{doc.name}”")
    o.updated_at = cfg.updated_at = utcnow().isoformat()
    db.commit()

    try:
        extract = await asyncio.to_thread(parse_contract_pdf, data)
    except ContractParseError as exc:
        raise HTTPException(status_code=502, detail=f"{exc} The offer is marked accepted and the contract is in Documents.") from exc
    result = extract.model_dump()
    if acceptance_date and not result.get("acceptance_date"):
        result["acceptance_date"] = acceptance_date
        result["acceptance_source"] = "Entered when you accepted the offer"
    set_setting(db, f"contract_extract:{cfg.id}", result)
    log_activity(db, cfg.id, "Claude", "contract", f"Read contract: {len(extract.deadlines)} deadlines, {len(extract.parties)} parties found")
    db.commit()
    return {"offer": offer_out(o), "document_id": doc.id, "extract": result}


@router.post("/{offer_id}/unaccept")
def unaccept_offer(offer_id: str, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    """Take the accepted mark off. Deadlines, contacts and the filed contract stay as they are."""
    o, cfg = _get(db, ctx, offer_id)
    if o.accepted_on:
        o.accepted_on = None
        o.updated_at = cfg.updated_at = utcnow().isoformat()
        log_activity(db, cfg.id, actor_name(db, ctx), "offer", f"Took the accepted mark off the offer from {offer_out(o)['terms']['buyers'] or o.file_name}")
        db.commit()
    return offer_out(o)


@router.get("/{offer_id}/file")
def offer_file(offer_id: str, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    o, _ = _get(db, ctx, offer_id)
    path = upload_dir() / o.file_stored_as if o.file_stored_as else None
    if not path or not path.is_file():
        raise HTTPException(status_code=404, detail="No file")
    return FileResponse(path, media_type="application/pdf", filename=o.file_name or path.name,
                        content_disposition_type="inline")


@router.delete("/{offer_id}")
def delete_offer(offer_id: str, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    o, cfg = _get(db, ctx, offer_id)
    who = offer_out(o)["terms"]["buyers"] or o.file_name
    if o.file_stored_as:
        (upload_dir() / o.file_stored_as).unlink(missing_ok=True)
    db.delete(o)
    log_activity(db, cfg.id, actor_name(db, ctx), "offer", f"Deleted offer from {who}")
    cfg.updated_at = utcnow().isoformat()
    db.commit()
    return {"ok": True}
