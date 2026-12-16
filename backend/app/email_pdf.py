"""Turn an emailed message with no attachment into a PDF, so it can be filed like a document.

A PDF (not the email's HTML) is stored because HTML opened inside the app could run the sender's code.
"""

from __future__ import annotations

import re
from html import unescape
from html.parser import HTMLParser
from pathlib import Path

# Phrases that show the body is a bill.
INVOICE_PHRASES = ("invoice", "amount due", "balance due", "total due", "payment due", "pay now", "receipt")

_ASCII = {
    "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "•": "*",
    " ": " ", "​": "", "•": "*", "−": "-",
}


class _Text(HTMLParser):
    BLOCK = {"p", "div", "br", "tr", "li", "h1", "h2", "h3", "h4", "h5", "h6", "table", "blockquote", "hr"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "head", "title"):
            self.skip += 1
        elif tag in ("td", "th"):
            self.out.append("   ")
        elif tag == "li":
            self.out.append("\n* ")
        elif tag in self.BLOCK:
            self.out.append("\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "head", "title"):
            self.skip = max(0, self.skip - 1)
        elif tag in self.BLOCK:
            self.out.append("\n")

    def handle_data(self, data):
        if not self.skip:
            self.out.append(re.sub(r"\s+", " ", data))


def html_to_text(html: str) -> str:
    p = _Text()
    try:
        p.feed(html or "")
        p.close()
    except Exception:  # noqa: BLE001  - bad HTML: fall back to stripping tags
        return unescape(re.sub(r"<[^>]+>", " ", html or ""))
    lines = [ln.strip() for ln in "".join(p.out).splitlines()]
    text = "\n".join(lines)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def body_text(message: dict) -> str:
    """Plain text of a Resend received email: its text part, else its HTML as text."""
    text = (message.get("text") or "").strip()
    if not text and message.get("html"):
        text = html_to_text(message["html"])
    return text


def looks_like_invoice(text: str) -> bool:
    t = (text or "").lower()
    return any(p in t for p in INVOICE_PHRASES)


def clean_subject(subject: str) -> str:
    s = (subject or "").strip()
    while True:
        new = re.sub(r"^\s*(fwd?|fw|re)\s*:\s*", "", s, flags=re.I)
        if new == s:
            break
        s = new
    return s.strip()


def pdf_file_name(subject: str, body: str) -> str:
    """e.g. "Daddario Roofing invoice.pdf". "invoice" is added when only the body shows it is a bill."""
    name = re.sub(r'[\\/:*?"<>|]+', " ", clean_subject(subject))
    name = re.sub(r"\s+", " ", name).strip()[:100] or "Email"
    if looks_like_invoice(body) and not looks_like_invoice(name):
        name += " invoice"
    return f"{name}.pdf"


def _latin1(text: str) -> str:
    for a, b in _ASCII.items():
        text = text.replace(a, b)
    return text.encode("latin-1", "replace").decode("latin-1")


def write_email_pdf(dest: Path, *, subject: str, sender: str, received_at: str, body: str) -> int:
    from fpdf import FPDF

    pdf = FPDF(format="Letter")
    pdf.set_auto_page_break(auto=True, margin=18)
    pdf.set_margins(18, 18, 18)
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 13)
    pdf.multi_cell(0, 7, _latin1(clean_subject(subject) or "(no subject)"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 9)
    pdf.set_text_color(90, 90, 90)
    pdf.multi_cell(0, 5, _latin1(f"From: {sender}\nReceived: {received_at[:16].replace('T', ' ')} UTC\n"
                                 "Saved from the email body (the email had no attachment)."),
                   new_x="LMARGIN", new_y="NEXT")
    pdf.ln(3)
    pdf.set_text_color(0, 0, 0)
    pdf.set_font("Helvetica", "", 10)
    pdf.multi_cell(0, 5, _latin1(body or "(empty)"), new_x="LMARGIN", new_y="NEXT")
    pdf.output(str(dest))
    return dest.stat().st_size
