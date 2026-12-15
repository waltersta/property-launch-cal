from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Header, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..auth import assert_property_admin, require_admin
from ..database import get_db
from ..documents import (
    MAX_FILE_BYTES,
    add_starter_documents,
    new_stored_name,
    remove_file,
    stored_path,
    upload_dir,
)
from ..models import Document, PropertyConfig, utcnow
from ..property import _admin_may_access_property, require_listing_access, resolve_property
from ..schemas import DocumentCreate, DocumentOut, DocumentRequestIn, DocumentUpdate

from ..activity import actor_name, describe_changes, log_activity

router = APIRouter(prefix="/documents", tags=["documents"])


def _is_listing_admin(db: Session, cfg: PropertyConfig, token: str | None) -> bool:
    """Hidden documents go only to an admin of this listing, not to any admin."""
    return _admin_may_access_property(db, token, cfg)


def document_to_out(doc: Document) -> DocumentOut:
    return DocumentOut(
        id=doc.id,
        order=doc.order,
        name=doc.name,
        supplied_by=doc.supplied_by or "",
        supplier_email=doc.supplier_email or "",
        status=doc.status or "Needed",
        requested_on=doc.requested_on,
        received_on=doc.received_on,
        signers=doc.signers,
        client_visible=bool(doc.client_visible),
        link_url=doc.link_url or "",
        notes=doc.notes or "",
        file_name=doc.file_name or "",
        file_size=doc.file_size or 0,
        file_type=doc.file_type or "",
        file_uploaded_at=doc.file_uploaded_at or "",
        updated_at=doc.updated_at or "",
        is_invoice=bool(doc.is_invoice),
        paid=bool(doc.paid),
        paid_on=doc.paid_on,
        payer=doc.payer or "",
        paid_method=doc.paid_method or "",
    )


def _clean_link(url: str | None) -> str:
    url = (url or "").strip()
    if url and not url.lower().startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="Link must start with http:// or https://")
    return url


def _doc_for_admin(db: Session, doc_id: str, ctx) -> Document:
    doc = db.get(Document, doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    cfg = db.get(PropertyConfig, doc.property_id)
    if not cfg:
        raise HTTPException(status_code=404, detail="Property not found")
    assert_property_admin(cfg, ctx)
    return doc


def _local_today(db: Session, property_id: int) -> str:
    cfg = db.get(PropertyConfig, property_id)
    try:
        tz = ZoneInfo((cfg.timezone if cfg else "") or "America/Los_Angeles")
    except Exception:  # unknown zone or no tz database on the host
        return utcnow().date().isoformat()
    return datetime.now(tz).date().isoformat()


def _touch(cfg_id: int, db: Session) -> None:
    cfg = db.get(PropertyConfig, cfg_id)
    if cfg:
        cfg.updated_at = utcnow().isoformat()


@router.get("", response_model=list[DocumentOut])
def list_documents(
    cfg=Depends(require_listing_access),
    x_admin_token: str | None = Header(default=None, alias="X-Admin-Token"),
    db: Session = Depends(get_db),
):
    is_admin = _is_listing_admin(db, cfg, x_admin_token)
    q = db.query(Document).filter(Document.property_id == cfg.id)
    if not is_admin:
        q = q.filter(Document.client_visible.is_(True))
    return [document_to_out(d) for d in q.order_by(Document.order, Document.created_at).all()]


@router.post("", response_model=DocumentOut)
def create_document(
    body: DocumentCreate,
    property: str | None = Query(None),
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Document name required")
    last = (
        db.query(Document.order)
        .filter(Document.property_id == cfg.id)
        .order_by(Document.order.desc())
        .first()
    )
    doc = Document(
        property_id=cfg.id,
        order=body.order if body.order is not None else (last[0] if last else 0) + 1,
        name=name,
        supplied_by=body.supplied_by.strip(),
        supplier_email=body.supplier_email.strip(),
        status=body.status,
        requested_on=body.requested_on or None,
        received_on=body.received_on or None,
        client_visible=body.client_visible,
        link_url=_clean_link(body.link_url),
        notes=body.notes,
        is_invoice=body.is_invoice,
        paid=body.paid,
        paid_on=(body.paid_on or None) if body.paid else None,
        payer=body.payer.strip()[:64],
        paid_method=body.paid_method.strip()[:64] if body.paid else "",
    )
    doc.signers = [s.model_dump() for s in body.signers]
    db.add(doc)
    log_activity(db, cfg.id, actor_name(db, ctx), "document", f"Added document “{doc.name}”")
    _touch(cfg.id, db)
    db.commit()
    db.refresh(doc)
    return document_to_out(doc)


@router.post("/starter")
def add_starter(
    property: str | None = Query(None),
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    added = add_starter_documents(db, cfg.id)
    if added:
        log_activity(db, cfg.id, actor_name(db, ctx), "document", f"Added starter list ({added} documents)")
    _touch(cfg.id, db)
    db.commit()
    return {"added": added}


@router.put("/{doc_id}", response_model=DocumentOut)
def update_document(
    doc_id: str,
    body: DocumentUpdate,
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    doc = _doc_for_admin(db, doc_id, ctx)
    data = body.model_dump(exclude_unset=True)
    actor = actor_name(db, ctx)
    fields = ("name", "supplied_by", "status", "requested_on", "received_on", "client_visible", "link_url", "notes", "is_invoice", "paid", "paid_on", "paid_method", "payer")
    change = describe_changes({k: getattr(doc, k) for k in fields}, data, fields)
    if "signers" in data:
        old = {s["role"]: s["signed"] for s in doc.signers}
        for s in data["signers"] or []:
            if s.get("signed") and not old.get(s["role"]):
                change = "; ".join(filter(None, [change, f"{s['role']} signed"]))
            elif not s.get("signed") and old.get(s["role"]):
                change = "; ".join(filter(None, [change, f"{s['role']} marked not signed"]))
    if change:
        log_activity(db, doc.property_id, actor, "document", f"Changed “{doc.name}”: {change}")
    if "signers" in data:
        doc.signers = data.pop("signers") or []
    if "link_url" in data:
        doc.link_url = _clean_link(data.pop("link_url"))
    if "name" in data:
        name = (data.pop("name") or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Document name required")
        doc.name = name
    if "payer" in data:
        doc.payer = (data.pop("payer") or "").strip()[:64]
    if data.get("paid") is False:
        data["paid_on"] = None
        data["paid_method"] = ""
    if "paid_method" in data:
        doc.paid_method = (data.pop("paid_method") or "").strip()[:64]
    for key in ("requested_on", "received_on", "paid_on"):
        if key in data:
            setattr(doc, key, data.pop(key) or None)
    for key, value in data.items():
        if value is not None:
            setattr(doc, key, value)
    doc.updated_at = utcnow().isoformat()
    _touch(doc.property_id, db)
    db.commit()
    db.refresh(doc)
    return document_to_out(doc)


@router.delete("/{doc_id}")
def delete_document(
    doc_id: str,
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    doc = _doc_for_admin(db, doc_id, ctx)
    log_activity(db, doc.property_id, actor_name(db, ctx), "document", f"Deleted document “{doc.name}”")
    remove_file(doc)
    _touch(doc.property_id, db)
    db.delete(doc)
    db.commit()
    return {"ok": True}


@router.post("/{doc_id}/file", response_model=DocumentOut)
async def upload_document_file(
    doc_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    doc = _doc_for_admin(db, doc_id, ctx)
    stored_as = new_stored_name(file.filename or "")
    dest = upload_dir() / stored_as
    size = 0
    try:
        with dest.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_FILE_BYTES:
                    raise HTTPException(status_code=413, detail="File is larger than 25 MB")
                out.write(chunk)
    except HTTPException:
        dest.unlink(missing_ok=True)
        raise
    if size == 0:
        dest.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="File is empty")
    remove_file(doc)
    doc.file_name = (file.filename or "document")[:255]
    doc.file_stored_as = stored_as
    doc.file_size = size
    doc.file_type = (file.content_type or "application/octet-stream")[:128]
    doc.file_uploaded_at = utcnow().isoformat()
    log_activity(db, doc.property_id, actor_name(db, ctx), "document", f"Attached file “{doc.file_name}” to “{doc.name}”")
    if doc.status in ("Needed", "Requested"):
        doc.status = "Received"
        doc.received_on = doc.received_on or _local_today(db, doc.property_id)
    doc.updated_at = utcnow().isoformat()
    _touch(doc.property_id, db)
    db.commit()
    db.refresh(doc)
    return document_to_out(doc)


@router.delete("/{doc_id}/file", response_model=DocumentOut)
def delete_document_file(
    doc_id: str,
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    doc = _doc_for_admin(db, doc_id, ctx)
    log_activity(db, doc.property_id, actor_name(db, ctx), "document", f"Removed file from “{doc.name}”")
    remove_file(doc)
    doc.updated_at = utcnow().isoformat()
    db.commit()
    db.refresh(doc)
    return document_to_out(doc)


@router.get("/{doc_id}/file")
def download_document_file(
    doc_id: str,
    cfg=Depends(require_listing_access),
    x_admin_token: str | None = Header(default=None, alias="X-Admin-Token"),
    db: Session = Depends(get_db),
):
    is_admin = _is_listing_admin(db, cfg, x_admin_token)
    doc = db.get(Document, doc_id)
    if not doc or doc.property_id != cfg.id or (not is_admin and not doc.client_visible):
        raise HTTPException(status_code=404, detail="Document not found")
    path = stored_path(doc)
    if not path or not path.is_file():
        raise HTTPException(status_code=404, detail="No file for this document")
    return FileResponse(
        path,
        media_type=doc.file_type or "application/octet-stream",
        filename=doc.file_name or path.name,
        content_disposition_type="inline",
    )


@router.get("/starter-lists")
def get_starter_lists(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    from ..documents import starter_list

    return {"listing": starter_list(db, "listing"), "purchase": starter_list(db, "purchase")}


@router.put("/starter-lists/{deal_type}")
def put_starter_list(deal_type: str, items: list[dict], db: Session = Depends(get_db), ctx=Depends(require_admin)):
    from ..auth import assert_super_admin
    from ..documents import save_starter_list

    assert_super_admin(ctx)
    if deal_type not in ("listing", "purchase"):
        raise HTTPException(status_code=400, detail="Deal type must be listing or purchase")
    saved = save_starter_list(db, deal_type, items)
    db.commit()
    return saved


@router.post("/starter-lists/{deal_type}/items")
def add_starter_item(deal_type: str, item: dict, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    """Add one document to a starter list, unless a document with that name is already on it."""
    from ..auth import assert_super_admin
    from ..documents import save_starter_list, starter_list

    assert_super_admin(ctx)
    if deal_type not in ("listing", "purchase"):
        raise HTTPException(status_code=400, detail="Deal type must be listing or purchase")
    name = str(item.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Name required")
    items = starter_list(db, deal_type)
    if any(x["name"].lower() == name.lower() for x in items):
        return {"added": False, "items": items}
    saved = save_starter_list(db, deal_type, items + [{**item, "name": name}])
    log_activity(db, None, actor_name(db, ctx), "settings", f"Added “{name}” to the {deal_type} starter list")
    db.commit()
    return {"added": True, "items": saved}


def _split_addresses(value: str) -> list[str]:
    import re

    out = [a.strip() for a in re.split(r"[,;\s]+", value or "") if a.strip()]
    bad = [a for a in out if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", a)]
    if bad:
        raise HTTPException(status_code=400, detail=f"Not an email address: {bad[0]}")
    return out


@router.post("/{doc_id}/request", response_model=DocumentOut)
def request_document(
    doc_id: str,
    body: DocumentRequestIn,
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    """Email the supplier, copy the agent, and mark the document Requested."""
    from ..notify import agent_email, send_email

    doc = _doc_for_admin(db, doc_id, ctx)
    cfg = db.get(PropertyConfig, doc.property_id)
    to = _split_addresses(body.to)
    cc = _split_addresses(body.cc)
    me = agent_email(cfg) if cfg else ""
    ok, error = send_email(
        to, body.subject.strip() or f"Request: {doc.name}", body.body,
        cc=cc, bcc=[me] if me else None, reply_to=me or None,
    )
    if not ok:
        raise HTTPException(status_code=502, detail=error)
    if not doc.supplier_email and len(to) == 1:
        doc.supplier_email = to[0]
    if doc.status in ("Needed", "Requested"):
        doc.status = "Requested"
    doc.requested_on = _local_today(db, doc.property_id)
    doc.updated_at = utcnow().isoformat()
    log_activity(db, doc.property_id, actor_name(db, ctx), "document", f"Emailed request for “{doc.name}” to {', '.join(to)}")
    _touch(doc.property_id, db)
    db.commit()
    db.refresh(doc)
    return document_to_out(doc)
