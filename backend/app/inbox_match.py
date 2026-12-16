"""Match emailed file names to documents, and learn from each filing.

Learned rules are stored in app_settings key "inbox_rules":
  {"rules": [{"keywords": ["termite"], "document": "Pest report", "count": 1}],
   "ignore": ["email-letterhead@2x.png"]}
Rules use document names, so they carry over to the next transaction.
"""

from __future__ import annotations

import re

from sqlalchemy.orm import Session

from .app_settings import get_setting, set_setting
from .models import Document, PropertyConfig

RULES_KEY = "inbox_rules"

# Words that say nothing about which document a file is.
GENERIC = {
    "report", "reports", "the", "and", "for", "with", "from", "doc", "docs", "document", "documents",
    "file", "files", "scan", "scanned", "copy", "final", "draft", "signed", "sign", "executed", "page",
    "pages", "pdf", "png", "jpg", "jpeg", "heic", "doc", "docx", "type", "new", "updated", "revised",
    "version", "seller", "sellers", "buyer", "buyers", "property", "home", "house", "inspection", "inspections",
    "fwd", "re", "attachment", "image", "img", "from", "inc", "llc", "email",
    # address words
    "ave", "avenue", "st", "street", "rd", "road", "dr", "drive", "ln", "lane", "ct", "court", "blvd",
    "way", "pl", "place", "cir", "circle", "hwy", "unit", "apt", "santa", "cruz", "ca", "california",
}

# Built-in: a word in the file name points to a word in the document name.
ALIASES = {
    "termite": "pest", "termites": "pest", "wdo": "pest", "wood": "pest", "pest": "pest",
    "prelim": "preliminary", "prelims": "preliminary", "preliminary": "preliminary", "title": "preliminary", "ptr": "preliminary",
    "tds": "tds", "spq": "spq", "nhd": "nhd", "hazard": "nhd",
    "roof": "roof", "roofing": "roof", "well": "well", "realist": "realist",
}

# A file with one of these words is a bill, not the report itself: suggest only, never file on its own
# (unless a learned rule that has the word says where it goes).
INVOICE_WORDS = {"invoice", "invoices", "inv", "receipt", "receipts", "bill", "billing"}


def looks_like_invoice(text: str) -> bool:
    return bool(set(_words(text)) & INVOICE_WORDS)


MONTHS = {"jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec"}


def _words(text: str) -> list[str]:
    text = re.sub(r"([a-z])([A-Z])", r"\1 \2", text or "")  # PropertyDetails -> Property Details
    return [w for w in re.split(r"[^a-z0-9]+", text.lower()) if w]


def listing_words(cfg: PropertyConfig | None) -> set[str]:
    if not cfg:
        return set()
    return set(_words(cfg.property_name or "")) | set(_words((cfg.property_slug or "").replace("-", " ")))


def keywords(file_name: str, cfg: PropertyConfig | None = None) -> list[str]:
    """Meaningful words in a file name: no extension, numbers, dates, address or generic words."""
    base = re.sub(r"\.[A-Za-z0-9]{1,5}$", "", file_name or "")
    skip = GENERIC | MONTHS | listing_words(cfg)
    out: list[str] = []
    for w in _words(base):
        if len(w) < 3 or w.isdigit() or any(c.isdigit() for c in w) or w in skip:
            continue
        if w not in out:
            out.append(w)
    return out


def clean_title(file_name: str, cfg: PropertyConfig | None = None) -> str:
    """A document name from a file name: no extension, numbers, dates or address."""
    base = re.sub(r"\.[A-Za-z0-9]{1,5}$", "", file_name or "")
    street = {"ave", "avenue", "st", "street", "rd", "road", "dr", "drive", "ln", "lane", "ct", "court", "blvd",
              "way", "pl", "place", "cir", "circle", "hwy", "santa", "cruz", "ca", "california", "on", "for", "pdf",
              "from", "fwd", "fw", "re", "inc", "llc"}
    skip = street | MONTHS | listing_words(cfg)
    words = [w for w in _words(base) if not any(c.isdigit() for c in w) and w not in skip and len(w) > 1]
    kind = next((w for w in words if w in INVOICE_WORDS), "")
    if kind:  # "INV-123 Daddario Roofing" -> "Daddario roofing invoice"
        kind = "receipt" if kind.startswith("receipt") else "bill" if kind.startswith("bill") else "invoice"
        words = [w for w in words if w not in INVOICE_WORDS] + [kind]
    title = " ".join(words)
    return (title[:1].upper() + title[1:])[:120] if title else (file_name or "Invoice")


def _doc_words(name: str) -> set[str]:
    """Distinctive words of a document name, with aliases applied."""
    words = {ALIASES.get(w, w) for w in _words(name) if len(w) >= 3 and w not in GENERIC}
    return words or set(_words(name))


def _acronym(name: str) -> str:
    m = re.search(r"\(([A-Za-z]{2,6})\)", name or "")
    return m.group(1).lower() if m else ""


def _norm(name: str) -> str:
    return " ".join(_words(name))


def load_rules(db: Session) -> dict:
    data = get_setting(db, RULES_KEY) or {}
    return {"rules": list(data.get("rules") or []), "ignore": list(data.get("ignore") or [])}


def save_rules(db: Session, data: dict) -> None:
    set_setting(db, RULES_KEY, data)


def seed_rules(db: Session) -> None:
    """Rules Walter gave by hand (Dec 2026). Added once."""
    if get_setting(db, RULES_KEY) is not None:
        return
    save_rules(db, {"rules": [
        {"keywords": ["termite"], "document": "Pest report", "count": 1},
        {"keywords": ["realist"], "document": "Realist Report", "count": 1},
    ], "ignore": []})


def learn(db: Session, file_name: str, cfg: PropertyConfig | None, document_name: str) -> None:
    kws = keywords(file_name, cfg)
    if not kws or not document_name.strip():
        return
    data = load_rules(db)
    key = sorted(kws)
    rules = [r for r in data["rules"] if sorted(r.get("keywords") or []) != key or _norm(r["document"]) == _norm(document_name)]
    for r in rules:
        if sorted(r.get("keywords") or []) == key:
            r["count"] = int(r.get("count") or 0) + 1
            r["document"] = document_name.strip()
            break
    else:
        rules.append({"keywords": key, "document": document_name.strip(), "count": 1})
    data["rules"] = rules
    save_rules(db, data)


def ignore_name(file_name: str) -> str:
    return re.sub(r"\d+", "", (file_name or "").lower()).strip()


def learn_ignore(db: Session, file_name: str) -> None:
    data = load_rules(db)
    name = ignore_name(file_name)
    if name and name not in data["ignore"]:
        data["ignore"].append(name)
        save_rules(db, data)


def is_ignored(db: Session, file_name: str, content_type: str) -> bool:
    if not (content_type or "").lower().startswith("image/"):
        return False
    return ignore_name(file_name) in load_rules(db)["ignore"]


def match(db: Session, cfg: PropertyConfig, file_name: str, documents: list[Document] | None = None) -> dict | None:
    """Best document for a file name.

    Returns {"document_id": id or None, "document_name": name, "confident": bool, "reason": str} or None.
    document_id is None when the best match is a starter-list name the listing does not have yet.
    """
    from .documents import starter_list

    kws = set(keywords(file_name, cfg))
    if not kws:
        return None
    if documents is None:
        documents = db.query(Document).filter(Document.property_id == cfg.id).all()
    by_norm = {_norm(d.name): d for d in documents}
    invoice = bool(kws & INVOICE_WORDS)

    def result(name: str, confident: bool, reason: str) -> dict:
        doc = by_norm.get(_norm(name))
        if doc is None:
            hits = [d for d in documents if _doc_words(name) <= _doc_words(d.name)]
            doc = hits[0] if len(hits) == 1 else None
        return {
            "document_id": doc.id if doc else None,
            "document_name": doc.name if doc else name,
            "confident": confident,
            "reason": reason,
            "invoice": invoice,
        }

    # 1. Rules learned from earlier filings: the most specific rule wins.
    learned = [r for r in load_rules(db)["rules"] if r.get("keywords") and set(r["keywords"]) <= kws
               and (not invoice or set(r["keywords"]) & INVOICE_WORDS)]
    if learned:
        learned.sort(key=lambda r: (len(r["keywords"]), r.get("count") or 0), reverse=True)
        top = learned[0]
        rivals = [r for r in learned if len(r["keywords"]) == len(top["keywords"]) and _norm(r["document"]) != _norm(top["document"])]
        return result(top["document"], not rivals, "learned")

    # 2. An invoice: an invoice document with the same words, or a new one named after the file.
    if invoice:
        others = kws - INVOICE_WORDS
        best = None
        for d in documents:
            if looks_like_invoice(d.name) and others and others & _doc_words(d.name):
                score = len(others & _doc_words(d.name))
                if not best or score > best[0]:
                    best = (score, d.name)
        return result(best[1] if best else clean_title(file_name, cfg), False, "invoice")

    # 3. Words of the document names, plus built-in aliases.
    names = [d.name for d in documents]
    have = {_norm(n) for n in names}
    names += [i["name"] for i in starter_list(db, cfg.deal_type or "listing") if _norm(i["name"]) not in have]
    file_words = kws | {ALIASES[w] for w in kws if w in ALIASES}
    scored = []
    for name in names:
        words = _doc_words(name)
        hit = words & file_words
        if _acronym(name) in file_words:
            scored.append((1.0, len(words), name))
        elif hit:
            scored.append((len(hit) / len(words), len(hit), name))
    if not scored:
        return None
    scored.sort(reverse=True)
    best = scored[0]
    clear = best[0] == 1.0 and (len(scored) == 1 or scored[1][:2] < best[:2])
    return result(best[2], clear, "name")
