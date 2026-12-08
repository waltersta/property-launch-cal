"""Document checklist helpers: starter list, file storage."""

from __future__ import annotations

import os
import uuid
from pathlib import Path

from sqlalchemy.orm import Session

from .database import DATABASE_URL, LEGACY_DB_PATH
from .db_migrate import sqlite_target
from .models import Document

DOCUMENT_STATUSES = ("Needed", "Requested", "Received", "Not applicable")
MAX_FILE_BYTES = 25 * 1024 * 1024

# Signers are only a starting point; edit per listing.
STARTER_DOCUMENTS: list[dict] = [
    {"name": "Preliminary title report", "supplied_by": "Title company", "signers": []},
    {
        "name": "Transfer Disclosure Statement (TDS)",
        "supplied_by": "Seller",
        "signers": ["Seller", "Listing agent", "Buyer’s agent", "Buyer"],
    },
    {"name": "Seller Property Questionnaire (SPQ)", "supplied_by": "Seller", "signers": ["Seller", "Buyer"]},
    {"name": "Natural hazard disclosure (NHD)", "supplied_by": "NHD company", "signers": ["Seller", "Buyer"]},
    {"name": "Seller disclosures", "supplied_by": "Seller", "signers": ["Seller", "Buyer"]},
    {"name": "Pest report", "supplied_by": "Pest inspector", "signers": []},
    {"name": "Well report", "supplied_by": "Well inspector", "signers": []},
    {"name": "Roof report", "supplied_by": "Roof inspector", "signers": []},
]


def upload_dir() -> Path:
    override = os.getenv("UPLOAD_DIR")
    if override:
        base = Path(override)
    else:
        db_path = sqlite_target(DATABASE_URL)
        base = (db_path.parent if db_path else LEGACY_DB_PATH.parent) / "uploads"
    base.mkdir(parents=True, exist_ok=True)
    return base


def stored_path(doc: Document) -> Path | None:
    if not doc.file_stored_as:
        return None
    return upload_dir() / doc.file_stored_as


def new_stored_name(original: str) -> str:
    ext = Path(original or "").suffix.lower()[:12]
    if not ext.replace(".", "").isalnum():
        ext = ""
    return f"{uuid.uuid4().hex}{ext}"


def remove_file(doc: Document) -> None:
    path = stored_path(doc)
    if path and path.is_file():
        path.unlink()
    doc.file_name = ""
    doc.file_stored_as = ""
    doc.file_size = 0
    doc.file_type = ""
    doc.file_uploaded_at = ""


def add_starter_documents(db: Session, property_id: int) -> int:
    """Add starter documents the listing does not have yet (matched by name)."""
    existing = db.query(Document).filter(Document.property_id == property_id).all()
    have = {d.name.strip().lower() for d in existing}
    order = max((d.order for d in existing), default=0)
    added = 0
    for item in STARTER_DOCUMENTS:
        if item["name"].lower() in have:
            continue
        order += 1
        doc = Document(
            property_id=property_id,
            order=order,
            name=item["name"],
            supplied_by=item["supplied_by"],
            status="Needed",
        )
        doc.signers = [{"role": r, "signed": False} for r in item["signers"]]
        db.add(doc)
        added += 1
    return added
