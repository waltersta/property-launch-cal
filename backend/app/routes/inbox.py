"""Email-in: Resend posts received mail here; attachments land in the listing inbox.

Render environment:
  INBOUND_DOMAIN         e.g. docs.example.com  (listing address = <slug>@INBOUND_DOMAIN)
  RESEND_API_KEY         to fetch attachments
  RESEND_WEBHOOK_SECRET  whsec_... from the Resend webhook page
  INBOUND_ALLOWED_SENDERS  optional: comma list of addresses or @domains
"""

import base64
import hashlib
import hmac
import json
import logging
import os
import time
import urllib.request

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..activity import actor_name, log_activity
from ..auth import assert_property_admin, assert_super_admin, require_admin
from ..database import SessionLocal, get_db
from ..documents import MAX_FILE_BYTES, new_stored_name, remove_file, upload_dir
from .. import email_pdf, inbox_match
from ..models import Document, InboxItem, PropertyConfig, utcnow
from ..property import resolve_property

logger = logging.getLogger(__name__)
router = APIRouter(tags=["inbox"])

RESEND_API = "https://api.resend.com"


def inbound_domain() -> str:
    return os.getenv("INBOUND_DOMAIN", "").strip().lower()


def inbound_address(slug: str) -> str:
    domain = inbound_domain()
    return f"{slug}@{domain}" if domain and slug else ""


def verify_svix(secret: str, headers, body: bytes, tolerance: int = 300) -> bool:
    try:
        msg_id = headers["svix-id"]
        ts = headers["svix-timestamp"]
        sigs = headers["svix-signature"]
        if abs(time.time() - int(ts)) > tolerance:
            return False
        key = base64.b64decode(secret.split("_", 1)[1] if secret.startswith("whsec_") else secret)
    except (KeyError, ValueError):
        return False
    expected = base64.b64encode(hmac.new(key, f"{msg_id}.{ts}.".encode() + body, hashlib.sha256).digest()).decode()
    return any(hmac.compare_digest(expected, s.split(",", 1)[1]) for s in sigs.split() if s.startswith("v1,"))


def _resend_get(path: str) -> dict:
    req = urllib.request.Request(f"{RESEND_API}{path}", headers={
        "Authorization": f"Bearer {os.environ['RESEND_API_KEY']}",
        "User-Agent": "property-launch-cal",
    })
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read())


def _download(url: str, dest) -> int:
    size = 0
    req = urllib.request.Request(url, headers={"User-Agent": "property-launch-cal"})
    with urllib.request.urlopen(req, timeout=120) as resp, dest.open("wb") as out:
        while chunk := resp.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_FILE_BYTES:
                raise ValueError("Attachment larger than 25 MB")
            out.write(chunk)
    return size


def _sender_allowed(sender: str) -> bool:
    allowed = [a.strip().lower() for a in os.getenv("INBOUND_ALLOWED_SENDERS", "").split(",") if a.strip()]
    if not allowed:
        return True
    s = sender.lower()
    addr = s[s.find("<") + 1 : s.find(">")] if "<" in s and ">" in s else s
    return any(addr == a or (a.startswith("@") and addr.endswith(a)) for a in allowed)


def _for_our_domain(to_list: list[str]) -> bool:
    domain = inbound_domain()
    if not domain:
        return True
    for raw in to_list:
        addr = raw.lower()
        if "<" in addr and ">" in addr:
            addr = addr[addr.find("<") + 1 : addr.find(">")]
        if addr.strip().endswith("@" + domain):
            return True
    return False


def _property_for(db: Session, to_list: list[str]) -> tuple[PropertyConfig | None, str]:
    domain = inbound_domain()
    for raw in to_list:
        addr = raw.lower()
        if "<" in addr and ">" in addr:
            addr = addr[addr.find("<") + 1 : addr.find(">")]
        local, _, dom = addr.strip().partition("@")
        if domain and dom != domain:
            continue
        local = local.split("+", 1)[0]
        cfg = db.query(PropertyConfig).filter(PropertyConfig.property_slug == local).first()
        if cfg:
            return cfg, addr
    first = to_list[0] if to_list else ""
    return None, first


def process_received(data: dict) -> None:
    db = SessionLocal()
    try:
        email_id = data.get("email_id") or ""
        if not email_id or db.query(InboxItem).filter(InboxItem.email_id == email_id).first():
            return
        sender = data.get("from") or ""
        if not _sender_allowed(sender):
            logger.info("Inbound email from %s ignored (not an allowed sender)", sender)
            return
        recipients = list(data.get("to") or []) + list(data.get("received_for") or [])
        if not _for_our_domain(recipients):
            # Resend sends every received email to every webhook in the account.
            logger.info("Inbound email %s is not for %s; ignored", email_id, inbound_domain())
            return
        cfg, to_addr = _property_for(db, recipients)
        subject = data.get("subject") or ""
        body_text = ""
        try:
            body_text = email_pdf.body_text(_resend_get(f"/emails/receiving/{email_id}"))[:20000]
        except Exception:  # noqa: BLE001
            logger.exception("Could not fetch inbound email body")
        attachments = []
        try:
            attachments = _resend_get(f"/emails/receiving/{email_id}/attachments?limit=100").get("data") or []
        except Exception:  # noqa: BLE001
            logger.exception("Could not list inbound attachments")
        attachments = [a for a in attachments if (a.get("content_disposition") or "attachment") != "inline" or not a.get("content_id")]
        base = dict(property_id=cfg.id if cfg else None, email_id=email_id, to_address=to_addr,
                    from_address=sender[:255], subject=subject, body_text=body_text)
        attachments = [a for a in attachments
                       if not inbox_match.is_ignored(db, a.get("filename") or "", a.get("content_type") or "")]
        new_items = []
        if not attachments:
            item = InboxItem(**base)
            body_to_pdf(item)  # the body may be the useful part (an invoice in the email text)
            db.add(item)
            if item.file_stored_as:
                new_items.append(item)
        for att in attachments:
            stored = new_stored_name(att.get("filename") or "")
            dest = upload_dir() / stored
            try:
                size = _download(att["download_url"], dest)
            except Exception:  # noqa: BLE001
                dest.unlink(missing_ok=True)
                logger.exception("Could not download attachment %s", att.get("filename"))
                continue
            item = InboxItem(**base, attachment_id=att.get("id") or "", file_name=(att.get("filename") or "attachment")[:255],
                             file_stored_as=stored, file_size=size, file_type=(att.get("content_type") or "")[:128])
            db.add(item)
            new_items.append(item)
        to_new = cfg is None and _is_intake(recipients)
        if to_new:
            db.flush()
            from .intake import add_intakes

            intakes = add_intakes(db, new_items, sender)
        if cfg:
            n = max(1, len(attachments))
            log_activity(db, cfg.id, sender or "Email", "inbox", f"Email received: “{subject}” ({n} item{'s' if n != 1 else ''})")
            db.flush()
            for item in new_items:
                auto_file(db, item, cfg)
        db.commit()
        if to_new:
            from .intake import read_intake

            for intake in intakes:
                if intake.status == "reading":
                    read_intake(intake.id)
    finally:
        db.close()


def _is_intake(recipients: list[str]) -> bool:
    from .intake import is_intake_address

    return is_intake_address(recipients)


@router.post("/inbound/resend")
async def resend_webhook(request: Request, background: BackgroundTasks):
    secret = os.getenv("RESEND_WEBHOOK_SECRET", "").strip()
    if not secret or not os.getenv("RESEND_API_KEY", "").strip():
        raise HTTPException(status_code=503, detail="Email-in is not set up")
    body = await request.body()
    if not verify_svix(secret, request.headers, body):
        raise HTTPException(status_code=401, detail="Bad signature")
    payload = json.loads(body or b"{}")
    if payload.get("type") == "email.received":
        background.add_task(process_received, payload.get("data") or {})
    return {"ok": True}


def body_to_pdf(item: InboxItem) -> bool:
    """Give an email with no attachment a PDF of its body, so it can be filed."""
    if item.file_stored_as or not (item.body_text or "").strip():
        return False
    stored = new_stored_name("email.pdf")
    dest = upload_dir() / stored
    try:
        size = email_pdf.write_email_pdf(dest, subject=item.subject or "", sender=item.from_address or "",
                                         received_at=item.received_at or utcnow().isoformat(), body=item.body_text)
    except Exception:  # noqa: BLE001
        dest.unlink(missing_ok=True)
        logger.exception("Could not make a PDF of the email body")
        return False
    item.file_name = email_pdf.pdf_file_name(item.subject or "", item.body_text)[:255]
    item.file_stored_as, item.file_size, item.file_type = stored, size, "application/pdf"
    return True


def convert_body_only(db: Session) -> int:
    """Once: make PDFs for emails already in the inbox that had no attachment."""
    n = 0
    for item in db.query(InboxItem).filter(InboxItem.filed.is_(False), InboxItem.file_stored_as == "").all():
        if not (item.body_text or "").strip() and item.email_id and os.getenv("RESEND_API_KEY", "").strip():
            try:  # stored before HTML bodies were read: fetch it again
                item.body_text = email_pdf.body_text(_resend_get(f"/emails/receiving/{item.email_id}"))[:20000]
            except Exception:  # noqa: BLE001
                logger.exception("Could not fetch email %s again", item.email_id)
        if body_to_pdf(item):
            n += 1
    return n


def item_out(i: InboxItem, suggestion: dict | None = None, document_name: str = "") -> dict:
    return {
        "id": i.id, "from": i.from_address, "to": i.to_address, "subject": i.subject,
        "body_text": i.body_text, "received_at": i.received_at, "file_name": i.file_name,
        "file_size": i.file_size, "file_type": i.file_type, "filed": bool(i.filed),
        "auto_filed": bool(i.auto_filed), "filed_document_id": i.filed_document_id,
        "filed_document_name": document_name, "suggestion": suggestion,
    }


def _file_item(db: Session, item: InboxItem, cfg: PropertyConfig, actor: str, *, doc: Document | None = None,
               new_name: str = "", replace: bool = False, auto: bool = False) -> Document:
    """Put an inbox file on a document (an existing one, or a new one named new_name)."""
    from ..routes.documents import _local_today

    created = False
    if doc is not None:
        if doc.file_stored_as and not replace:
            raise HTTPException(status_code=409, detail=f"“{doc.name}” already has a file")
    elif new_name.strip():
        last = db.query(Document.order).filter(Document.property_id == cfg.id).order_by(Document.order.desc()).first()
        doc = Document(property_id=cfg.id, name=new_name.strip(), order=(last[0] if last else 0) + 1,
                       supplied_by="", status="Needed")
        doc.signers = []
        db.add(doc)
        db.flush()
        created = True
    else:
        raise HTTPException(status_code=400, detail="Choose a document")
    item.undo_json = json.dumps({
        "created": created, "status": doc.status, "received_on": doc.received_on,
        "supplier_email": doc.supplier_email, "had_file": bool(doc.file_stored_as),
    })
    remove_file(doc)
    doc.file_name, doc.file_stored_as = item.file_name, item.file_stored_as
    doc.file_size, doc.file_type = item.file_size, item.file_type or "application/octet-stream"
    doc.file_uploaded_at = utcnow().isoformat()
    if doc.status in ("Needed", "Requested"):
        doc.status = "Received"
        doc.received_on = doc.received_on or _local_today(db, cfg.id)
    if not doc.supplier_email and item.from_address:
        a = item.from_address
        doc.supplier_email = (a[a.find("<") + 1 : a.find(">")] if "<" in a else a)[:255]
    if inbox_match.looks_like_invoice(doc.name) or (created and inbox_match.looks_like_invoice(item.file_name)):
        doc.is_invoice = True
    item.filed, item.filed_document_id, item.auto_filed = True, doc.id, auto
    how = "Filed automatically" if auto else "Filed"
    log_activity(db, cfg.id, actor, "inbox", f"{how} emailed “{item.file_name}” to “{doc.name}”")
    cfg.updated_at = utcnow().isoformat()
    return doc


def auto_file(db: Session, item: InboxItem, cfg: PropertyConfig) -> bool:
    """File an item on its own when the match is clear and the document has no file yet."""
    if item.filed or not item.file_stored_as or item.property_id != cfg.id:
        return False
    m = inbox_match.match(db, cfg, item.file_name)
    if not m or not m["confident"]:
        return False
    if m["document_id"]:
        doc = db.get(Document, m["document_id"])
        if not doc or doc.file_stored_as:
            return False
        _file_item(db, item, cfg, "Inbox", doc=doc, auto=True)
    elif m["reason"] == "learned":
        _file_item(db, item, cfg, "Inbox", new_name=m["document_name"], auto=True)
    else:
        return False
    return True


def file_pending(db: Session) -> int:
    """Run the matcher over unfiled items (used once after the matcher is added)."""
    n = 0
    for item in db.query(InboxItem).filter(InboxItem.filed.is_(False), InboxItem.property_id.isnot(None)).all():
        cfg = db.get(PropertyConfig, item.property_id)
        if cfg and auto_file(db, item, cfg):
            db.flush()
            n += 1
    return n


def _item_for_admin(db: Session, item_id: str, ctx) -> InboxItem:
    item = db.get(InboxItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Inbox item not found")
    if item.property_id is None:
        assert_super_admin(ctx)
    else:
        cfg = db.get(PropertyConfig, item.property_id)
        if not cfg:
            raise HTTPException(status_code=404, detail="Property not found")
        assert_property_admin(cfg, ctx)
    return item


@router.get("/inbox")
def list_inbox(property: str | None = Query(None), db: Session = Depends(get_db), ctx=Depends(require_admin)):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    rows = (db.query(InboxItem).filter(InboxItem.property_id == cfg.id, InboxItem.filed.is_(False))
            .order_by(InboxItem.received_at.desc()).all())
    docs = db.query(Document).filter(Document.property_id == cfg.id).all()
    names = {d.id: d.name for d in docs}
    items = [item_out(i, inbox_match.match(db, cfg, i.file_name, docs) if i.file_name else None) for i in rows]
    auto = (db.query(InboxItem).filter(InboxItem.property_id == cfg.id, InboxItem.auto_filed.is_(True))
            .order_by(InboxItem.received_at.desc()).all())
    return {"address": inbound_address(cfg.property_slug), "items": items,
            "auto_filed": [item_out(i, document_name=names.get(i.filed_document_id, "")) for i in auto]}


@router.get("/inbox/unmatched")
def list_unmatched(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    assert_super_admin(ctx)
    from ..models import DealIntake

    intake_items = {i for (i,) in db.query(DealIntake.inbox_item_id)}  # shown in New transactions by email
    rows = (db.query(InboxItem).filter(InboxItem.property_id.is_(None), InboxItem.filed.is_(False))
            .order_by(InboxItem.received_at.desc()).all())
    return [item_out(i) for i in rows if i.id not in intake_items]


@router.get("/inbox/{item_id}/file")
def inbox_file(item_id: str, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    item = _item_for_admin(db, item_id, ctx)
    path = upload_dir() / item.file_stored_as if item.file_stored_as else None
    if not path or not path.is_file():
        raise HTTPException(status_code=404, detail="No file")
    return FileResponse(path, media_type=item.file_type or "application/octet-stream",
                        filename=item.file_name or path.name, content_disposition_type="inline")


class FileIn(BaseModel):
    document_id: str | None = None
    new_document_name: str | None = None
    property: str | None = None  # for unmatched items
    replace: bool = False


@router.post("/inbox/{item_id}/file")
def file_inbox_item(item_id: str, body: FileIn, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    item = _item_for_admin(db, item_id, ctx)
    if not item.file_stored_as:
        raise HTTPException(status_code=400, detail="This email has no attachment")
    if item.property_id is None:
        if not body.property:
            raise HTTPException(status_code=400, detail="Choose a listing")
        cfg = resolve_property(db, body.property)
        assert_property_admin(cfg, ctx)
        item.property_id = cfg.id
    cfg = db.get(PropertyConfig, item.property_id)
    if item.filed:
        raise HTTPException(status_code=409, detail="Already filed")
    doc = None
    if body.document_id:
        doc = db.get(Document, body.document_id)
        if not doc or doc.property_id != item.property_id:
            raise HTTPException(status_code=404, detail="Document not found")
    doc = _file_item(db, item, cfg, actor_name(db, ctx), doc=doc, new_name=body.new_document_name or "", replace=body.replace)
    inbox_match.learn(db, item.file_name, cfg, doc.name)
    db.commit()
    return {"ok": True, "document_id": doc.id}


@router.post("/inbox/{item_id}/offer")
def inbox_item_to_offer(item_id: str, background: BackgroundTasks, body: FileIn | None = None,
                        db: Session = Depends(get_db), ctx=Depends(require_admin)):
    """Take an emailed PDF out of the inbox and add it to the listing's offers."""
    from .offers import offer_from_inbox_item, offer_out, read_offer

    item = _item_for_admin(db, item_id, ctx)
    if item.filed:
        raise HTTPException(status_code=409, detail="Already filed")
    if item.property_id is None:
        if not (body and body.property):
            raise HTTPException(status_code=400, detail="Choose a listing")
        cfg = resolve_property(db, body.property)
        assert_property_admin(cfg, ctx)
    else:
        cfg = db.get(PropertyConfig, item.property_id)
    o = offer_from_inbox_item(db, cfg, item, actor_name(db, ctx))
    cfg.updated_at = utcnow().isoformat()
    db.commit()
    background.add_task(read_offer, o.id)
    return offer_out(o)


@router.post("/inbox/{item_id}/undo")
def undo_auto_file(item_id: str, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    """Take an auto-filed file off its document and put it back in the inbox."""
    item = _item_for_admin(db, item_id, ctx)
    if not item.filed:
        raise HTTPException(status_code=400, detail="Not filed")
    cfg = db.get(PropertyConfig, item.property_id)
    doc = db.get(Document, item.filed_document_id) if item.filed_document_id else None
    try:
        before = json.loads(item.undo_json or "{}")
    except ValueError:
        before = {}
    name = doc.name if doc else ""
    if doc and doc.file_stored_as == item.file_stored_as:
        if before.get("created"):
            db.delete(doc)
        else:
            doc.file_name = doc.file_stored_as = doc.file_type = doc.file_uploaded_at = ""
            doc.file_size = 0
            if "status" in before:
                doc.status = before["status"]
                doc.received_on = before.get("received_on")
                doc.supplier_email = before.get("supplier_email") or ""
    item.filed, item.filed_document_id, item.auto_filed, item.undo_json = False, None, False, ""
    if cfg:
        log_activity(db, cfg.id, actor_name(db, ctx), "inbox", f"Undid filing of “{item.file_name}” to “{name}”")
    db.commit()
    return {"ok": True}


@router.post("/inbox/{item_id}/ok")
def confirm_auto_file(item_id: str, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    """Confirm an auto-filed item; it leaves the inbox list."""
    item = _item_for_admin(db, item_id, ctx)
    item.auto_filed = False
    db.commit()
    return {"ok": True}


@router.delete("/inbox/{item_id}")
def delete_inbox_item(item_id: str, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    item = _item_for_admin(db, item_id, ctx)
    if item.file_name and not item.filed and (item.file_type or "").lower().startswith("image/"):
        inbox_match.learn_ignore(db, item.file_name)
    if item.file_stored_as and not item.filed:
        (upload_dir() / item.file_stored_as).unlink(missing_ok=True)
    db.delete(item)
    db.commit()
    return {"ok": True}
