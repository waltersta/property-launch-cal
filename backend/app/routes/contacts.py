from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..activity import actor_name, log_activity
from ..auth import assert_property_admin, require_admin
from ..database import get_db
from ..models import Contact, ListingContact, PropertyConfig, utcnow
from ..property import _admin_may_access_property, require_listing_access, resolve_property
from ..schemas import ContactIn, ContactOut, ListingContactIn, ListingContactOut, ListingContactUpdate
from fastapi import Header

router = APIRouter(tags=["contacts"])


def contact_to_out(c: Contact) -> ContactOut:
    return ContactOut(
        id=c.id, name=c.name or "", company=c.company or "", role=c.role or "",
        phone=c.phone or "", email=c.email or "", notes=c.notes or "",
    )


def _visible_contacts(db: Session, ctx):
    q = db.query(Contact)
    if not ctx.is_super_admin:
        q = q.filter(Contact.agent_id == ctx.agent_id)
    return q


def _contact_for_admin(db: Session, contact_id: str, ctx) -> Contact:
    c = _visible_contacts(db, ctx).filter(Contact.id == contact_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Contact not found")
    return c


def _clean(body: ContactIn) -> dict:
    data = {k: (v or "").strip() for k, v in body.model_dump().items()}
    if not data["name"] and not data["company"]:
        raise HTTPException(status_code=400, detail="Name or company required")
    return data


@router.get("/contacts", response_model=list[ContactOut])
def list_contacts(db: Session = Depends(get_db), ctx=Depends(require_admin)):
    rows = _visible_contacts(db, ctx).order_by(Contact.company, Contact.name).all()
    return [contact_to_out(c) for c in rows]


def _find_saved(db: Session, ctx, body) -> Contact | None:
    """A saved contact with the same email, or the same name and company."""
    data = _clean(body)
    q = db.query(Contact)
    if not ctx.is_super_admin:
        q = q.filter(Contact.agent_id == ctx.agent_id)
    email = (data.get("email") or "").lower()
    if email:
        hit = q.filter(func.lower(Contact.email) == email).first()
        if hit:
            return hit
    name, company = data.get("name") or "", data.get("company") or ""
    if name:
        return q.filter(func.lower(Contact.name) == name.lower(), func.lower(Contact.company) == company.lower()).first()
    return None


@router.post("/contacts", response_model=ContactOut)
def create_contact(body: ContactIn, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    c = Contact(agent_id=ctx.agent_id, **_clean(body))
    db.add(c)
    db.commit()
    db.refresh(c)
    return contact_to_out(c)


@router.put("/contacts/{contact_id}", response_model=ContactOut)
def update_contact(contact_id: str, body: ContactIn, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    c = _contact_for_admin(db, contact_id, ctx)
    for k, v in _clean(body).items():
        setattr(c, k, v)
    c.updated_at = utcnow().isoformat()
    db.commit()
    db.refresh(c)
    return contact_to_out(c)


@router.delete("/contacts/{contact_id}")
def delete_contact(contact_id: str, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    c = _contact_for_admin(db, contact_id, ctx)
    db.query(ListingContact).filter(ListingContact.contact_id == c.id).delete()
    db.delete(c)
    db.commit()
    return {"ok": True}


def listing_contact_out(db: Session, lc: ListingContact) -> ListingContactOut | None:
    c = db.get(Contact, lc.contact_id)
    if not c:
        return None
    return ListingContactOut(
        id=lc.id, role=lc.role or c.role or "", client_visible=bool(lc.client_visible),
        order=lc.order or 0, contact=contact_to_out(c),
    )


@router.get("/listing-contacts", response_model=list[ListingContactOut])
def list_listing_contacts(
    cfg=Depends(require_listing_access),
    x_admin_token: str | None = Header(default=None, alias="X-Admin-Token"),
    db: Session = Depends(get_db),
):
    q = db.query(ListingContact).filter(ListingContact.property_id == cfg.id)
    if not _admin_may_access_property(db, x_admin_token, cfg):
        q = q.filter(ListingContact.client_visible.is_(True))
    out = [listing_contact_out(db, lc) for lc in q.order_by(ListingContact.order, ListingContact.created_at).all()]
    return [o for o in out if o]


@router.post("/listing-contacts", response_model=ListingContactOut)
def add_listing_contact(
    body: ListingContactIn,
    property: str | None = Query(None),
    db: Session = Depends(get_db),
    ctx=Depends(require_admin),
):
    cfg = resolve_property(db, property)
    assert_property_admin(cfg, ctx)
    if body.contact_id:
        c = _contact_for_admin(db, body.contact_id, ctx)
    elif body.contact:
        c = _find_saved(db, ctx, body.contact)
        if c:
            # Same person already saved: fill blanks, keep what is there.
            for k, v in _clean(body.contact).items():
                if v and not getattr(c, k):
                    setattr(c, k, v)
        else:
            c = Contact(agent_id=ctx.agent_id, **_clean(body.contact))
            db.add(c)
            db.flush()
    else:
        raise HTTPException(status_code=400, detail="contact_id or contact required")
    existing = (
        db.query(ListingContact)
        .filter(ListingContact.property_id == cfg.id, ListingContact.contact_id == c.id)
        .first()
    )
    if existing:
        db.commit()
        return listing_contact_out(db, existing)
    count = db.query(ListingContact).filter(ListingContact.property_id == cfg.id).count()
    lc = ListingContact(
        property_id=cfg.id, contact_id=c.id, role=(body.role or c.role or "").strip(),
        client_visible=body.client_visible, order=count + 1,
    )
    db.add(lc)
    who = " · ".join(filter(None, [c.name, c.company]))
    log_activity(db, cfg.id, actor_name(db, ctx), "contact", f"Added contact {who}" + (f" as {lc.role}" if lc.role else ""))
    db.commit()
    db.refresh(lc)
    return listing_contact_out(db, lc)


def _lc_for_admin(db: Session, lc_id: str, ctx) -> ListingContact:
    lc = db.get(ListingContact, lc_id)
    if not lc:
        raise HTTPException(status_code=404, detail="Listing contact not found")
    cfg = db.get(PropertyConfig, lc.property_id)
    if not cfg:
        raise HTTPException(status_code=404, detail="Property not found")
    assert_property_admin(cfg, ctx)
    return lc


@router.put("/listing-contacts/{lc_id}", response_model=ListingContactOut)
def update_listing_contact(lc_id: str, body: ListingContactUpdate, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    lc = _lc_for_admin(db, lc_id, ctx)
    for k, v in body.model_dump(exclude_unset=True).items():
        if v is not None:
            setattr(lc, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    db.refresh(lc)
    return listing_contact_out(db, lc)


@router.delete("/listing-contacts/{lc_id}")
def remove_listing_contact(lc_id: str, db: Session = Depends(get_db), ctx=Depends(require_admin)):
    lc = _lc_for_admin(db, lc_id, ctx)
    c = db.get(Contact, lc.contact_id)
    log_activity(db, lc.property_id, actor_name(db, ctx), "contact", f"Removed contact {c.name or c.company if c else ''}")
    db.delete(lc)
    db.commit()
    return {"ok": True}
