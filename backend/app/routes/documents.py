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
from ..schemas import DocumentCreate, DocumentOut, DocumentUpdate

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
        status=body.status,
        requested_on=body.requested_on or None,
        received_on=body.received_on or None,
        client_visible=body.client_visible,
        link_url=_clean_link(body.link_url),
        notes=body.notes,
    )
    doc.signers = [s.model_dump() for s in body.signers]
    db.add(doc)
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
    if "signers" in data:
        doc.signers = data.pop("signers") or []
    if "link_url" in data:
        doc.link_url = _clean_link(data.pop("link_url"))
    if "name" in data:
        name = (data.pop("name") or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Document name required")
        doc.name = name
    for key in ("requested_on", "received_on"):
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
