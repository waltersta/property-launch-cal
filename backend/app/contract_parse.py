"""Read a purchase contract PDF with Claude and return its dates and parties.

Needs ANTHROPIC_API_KEY in Render. Nothing is saved from the reply until
the agent reviews it and presses Apply.
"""

from __future__ import annotations

import base64
import os

from pydantic import BaseModel, Field

MODEL = os.getenv("CONTRACT_MODEL", "claude-opus-5-5")
MAX_PDF_BYTES = 20 * 1024 * 1024  # base64 adds a third; the API takes 32 MB per request


class ContractDeadline(BaseModel):
    name: str = Field(description="Short name, e.g. 'Buyer's investigation contingency removal', 'Loan contingency removal', 'Close of escrow'")
    days_after_acceptance: int | None = Field(description="Calendar days after acceptance, if the contract states a day count")
    date: str | None = Field(description="Fixed date as YYYY-MM-DD, if the contract states a calendar date instead of a day count")
    is_form_default: bool = Field(description="True if no number was filled in and this is the form's printed default")
    source_text: str = Field(description="Short quote or paragraph reference from the contract that supports this")


class ContractParty(BaseModel):
    role: str = Field(description="e.g. Buyer, Seller, Buyer's agent, Listing agent, Escrow company, Title company, Lender")
    name: str
    company: str = ""
    phone: str = ""
    email: str = ""
    license_number: str = ""


class ContractExtract(BaseModel):
    form_name: str | None = Field(description="Name and revision date of the form, if printed")
    property_address: str | None
    offer_date: str | None = Field(description="Date the offer was written or signed by buyer, YYYY-MM-DD")
    acceptance_date: str | None = Field(description="Date of acceptance (final signature / delivery of acceptance), YYYY-MM-DD. Null if not shown")
    acceptance_source: str = Field(description="Where the acceptance date came from, or why it is missing")
    purchase_price: str | None = Field(description="As written, e.g. $1,250,000")
    initial_deposit: str | None = Field(description="Amount as written")
    deadlines: list[ContractDeadline]
    parties: list[ContractParty]
    warnings: list[str] = Field(description="Anything unclear: illegible fields, counter offers that change terms, conflicting numbers, missing pages")


SYSTEM = (
    "You read California residential real estate purchase contracts and counter offers for a listing agent. "
    "Extract only what the document shows. Do not guess. Dates must be YYYY-MM-DD. "
    "For every contract deadline (deposit, disclosures delivery, each contingency removal, loan, appraisal, "
    "investigation, review of documents, final verification, close of escrow, and any other timed item), "
    "give the number of calendar days after acceptance when the contract states a number of days, or the fixed "
    "date when it states a date. If a field is blank and the printed form supplies a default, report the default "
    "and set is_form_default to true. If a counter offer or addendum changes a term, use the changed term and say "
    "so in source_text. Put anything uncertain in warnings."
)


class ContractParseError(RuntimeError):
    pass


def parse_contract_pdf(pdf_bytes: bytes) -> ContractExtract:
    import anthropic

    if not os.getenv("ANTHROPIC_API_KEY", "").strip():
        raise ContractParseError("Contract reading is not set up (ANTHROPIC_API_KEY missing in Render)")
    if len(pdf_bytes) > MAX_PDF_BYTES:
        raise ContractParseError("PDF is larger than 20 MB")
    client = anthropic.Anthropic(timeout=300.0)
    try:
        response = client.messages.parse(
            model=MODEL,
            max_tokens=16000,
            system=SYSTEM,
            output_config={"effort": "high"},
            messages=[{
                "role": "user",
                "content": [
                    {
                        "type": "document",
                        "source": {
                            "type": "base64",
                            "media_type": "application/pdf",
                            "data": base64.standard_b64encode(pdf_bytes).decode("ascii"),
                        },
                    },
                    {"type": "text", "text": "Extract the dates, amounts and parties from this contract."},
                ],
            }],
            output_format=ContractExtract,
        )
    except anthropic.AuthenticationError as exc:
        raise ContractParseError("The Anthropic API key was rejected") from exc
    except anthropic.RateLimitError as exc:
        raise ContractParseError("Anthropic rate limit reached. Try again in a minute") from exc
    except anthropic.BadRequestError as exc:
        raise ContractParseError(f"Anthropic could not read this file: {exc.message}") from exc
    except anthropic.APIStatusError as exc:
        raise ContractParseError(f"Anthropic error ({exc.status_code}). Try again later") from exc
    except anthropic.APIConnectionError as exc:
        raise ContractParseError("Could not reach Anthropic. Try again later") from exc
    if response.stop_reason == "refusal":
        raise ContractParseError("Claude declined to read this document")
    if response.stop_reason == "max_tokens" or response.parsed_output is None:
        raise ContractParseError("The reply was cut off. Try again, or upload fewer pages")
    return response.parsed_output
