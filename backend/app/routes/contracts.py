from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..activity import actor_name, log_activity
from ..app_settings import get_setting, set_setting
from ..auth import assert_property_admin, require_admin
from ..contract_parse import MAX_PDF_BYTES, ContractParseError, parse_contract_pdf
from ..database import get_db
from ..deadlines import sync_all
from ..documents import new_stored_name, remove_file, upload_dir
from ..models import Contact, Deadline, Document, ListingContact, utcnow
from ..property import resolve_property

router = APIRouter(prefix="/contracts", tags=["contracts"])

CONTRACT_DOC = "Purchase agreement"


@router.post("/parse")
async def parse_contract(
    property: str | None = Query(None),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    data = await file.read(MAX_PDF_BYTES + 1)
    if len(data) > MAX_PDF_BYTES:
        raise HTTPException(status_code=413, detail="PDF is larger than 20 MB")
    if not data.startswith(b"%PDF"):
        raise HTTPException(status_code=400, detail="Upload the contract as a PDF")

    # Keep the contract with the listing's documents.
    doc = (db.query(Document).filter(Document.property_id == cfg.id, Document.name == CONTRACT_DOC).first())
    if not doc:
        last = db.query(Document.order).filter(Document.property_id == cfg.id).order_by(Document.order.desc()).first()
        doc = Document(property_id=cfg.id, name=CONTRACT_DOC, order=(last[0] if last else 0) + 1, supplied_by="", status="Received")
        doc.signers = []
        db.add(doc)
        db.flush()
    remove_file(doc)
    stored = new_stored_name(file.filename or "contract.pdf")
    (upload_dir() / stored).write_bytes(data)
    doc.file_name = (file.filename or "contract.pdf")[:255]
    doc.file_stored_as, doc.file_size, doc.file_type = stored, len(data), "application/pdf"
    doc.file_uploaded_at = utcnow().isoformat()
    doc.status = "Received"
    log_activity(db, cfg.id, actor_name(db, ctx), "contract", f"Uploaded contract “{doc.file_name}”")
    db.commit()

    import asyncio

    try:
        extract = await asyncio.to_thread(parse_contract_pdf, data)
    except ContractParseError as exc:
        raise HTTPException(status_code=502, detail=f"{exc} The contract file was saved to Documents.") from exc
    result = extract.model_dump()
    set_setting(db, f"contract_extract:{cfg.id}", result)
    log_activity(db, cfg.id, "Claude", "contract", f"Read contract: {len(extract.deadlines)} deadlines, {len(extract.parties)} parties found")
    db.commit()
    return {"document_id": doc.id, "extract": result}


@router.get("/last")
def last_extract(property: str | None = Query(None), db: Session = Depends(get_db), ctx=Depends(require_admin)):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    return {"extract": get_setting(db, f"contract_extract:{cfg.id}")}


class ApplyDeadline(BaseModel):
    name: str
    days: int | None = None
    date: str | None = None


class ApplyParty(BaseModel):
    role: str = ""
    name: str = ""
    company: str = ""
    phone: str = ""
    email: str = ""


class ApplyIn(BaseModel):
    acceptance_date: str | None = None
    purchase_price: str | None = None
    initial_deposit: str | None = None
    deadlines: list[ApplyDeadline] = []
    parties: list[ApplyParty] = []


@router.post("/apply")
def apply_contract(body: ApplyIn, property: str | None = Query(None), db: Session = Depends(get_db), ctx=Depends(require_admin)):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    done = apply_to_property(db, cfg, body, ctx)
    log_activity(db, cfg.id, actor_name(db, ctx), "contract", "Applied contract: " + (", ".join(done) or "nothing selected"))
    cfg.updated_at = utcnow().isoformat()
    db.commit()
    return {"ok": True, "applied": done}


def apply_to_property(db: Session, cfg, body: ApplyIn, ctx) -> list[str]:
    """Save the ticked contract lines on a listing. Does not commit. Returns what was saved."""
    done = []
    if body.acceptance_date:
        cfg.acceptance_date = body.acceptance_date
        done.append(f"acceptance {body.acceptance_date}")
    if body.purchase_price:
        cfg.purchase_price = body.purchase_price
        done.append(f"price {body.purchase_price}")
    if body.initial_deposit:
        cfg.initial_deposit = body.initial_deposit
        done.append(f"deposit {body.initial_deposit}")

    existing = {d.name.strip().lower(): d for d in db.query(Deadline).filter(Deadline.property_id == cfg.id)}
    last = max((d.order for d in existing.values()), default=0)
    n_deadlines = 0
    for item in body.deadlines:
        name = item.name.strip()
        if not name or (item.days is None and not item.date):
            continue
        dl = existing.get(name.lower())
        if not dl:
            last += 1
            dl = Deadline(property_id=cfg.id, name=name, order=last)
            db.add(dl)
            db.flush()
        if item.days is not None:
            dl.basis, dl.days, dl.fixed_date = "days", item.days, None
        else:
            dl.basis, dl.fixed_date = "date", item.date
        dl.updated_at = utcnow().isoformat()
        n_deadlines += 1
    db.flush()
    sync_all(db, cfg)

    n_parties = 0
    have = {lc.contact_id for lc in db.query(ListingContact).filter(ListingContact.property_id == cfg.id)}
    for p in body.parties:
        if not (p.name.strip() or p.company.strip()):
            continue
        q = db.query(Contact)
        if not ctx.is_super_admin:
            q = q.filter(Contact.agent_id == ctx.agent_id)
        match = None
        if p.email.strip():
            match = q.filter(Contact.email == p.email.strip()).first()
        if not match:
            match = q.filter(Contact.name == p.name.strip(), Contact.company == p.company.strip()).first()
        if not match:
            match = Contact(agent_id=ctx.agent_id, name=p.name.strip(), company=p.company.strip(), role=p.role.strip(),
                            phone=p.phone.strip(), email=p.email.strip())
            db.add(match)
            db.flush()
        else:
            match.phone = match.phone or p.phone.strip()
            match.email = match.email or p.email.strip()
        if match.id not in have:
            db.add(ListingContact(property_id=cfg.id, contact_id=match.id, role=p.role.strip(), order=len(have) + 1))
            have.add(match.id)
            n_parties += 1

    if n_deadlines:
        done.append(f"{n_deadlines} deadlines")
    if n_parties:
        done.append(f"{n_parties} contacts")
    return done
