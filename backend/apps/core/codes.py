"""One shared resolver for ticket, order pass and receipt codes.

Every ticket, order and receipt carries two identifiers:
- a long unguessable token (used in the QR link), and
- a short human code of 10 characters from an unambiguous alphabet.

The resolver accepts a full /verify/<token> URL, the long token, the short
code, an order number, or a payment reference, and normalises spaces, dashes,
lookalike characters, zero-width characters and URL encoding.
"""
from __future__ import annotations

import re
import secrets
from urllib.parse import unquote, urlsplit

SHORT_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"
SHORT_CODE_LENGTH = 10
ZERO_WIDTH = "\u200b\u200c\u200d\u2060\ufeff"
LOOKALIKES = str.maketrans({"O": "0", "I": "1", "L": "1"})
PAYMENT_REFERENCE_RE = re.compile(
    r"^(ART|ORD|TKT|MEM|PRD|GFT|COMP|REWARD|CREDIT)[-_][A-Z0-9]", re.IGNORECASE
)


def format_short_code(code: str) -> str:
    """Display a short code grouped as K7M2P-9XQ4R."""
    value = re.sub(r"[^A-Za-z0-9]", "", str(code or "")).upper()
    if len(value) == SHORT_CODE_LENGTH:
        return f"{value[:5]}-{value[5:]}"
    return value


def generate_short_code(model, field: str = "short_code") -> str:
    """Create a collision-safe 10 character code that no record uses yet."""
    for _attempt in range(50):
        candidate = "".join(
            secrets.choice(SHORT_CODE_ALPHABET) for _ in range(SHORT_CODE_LENGTH)
        )
        if not model.objects.filter(**{field: candidate}).exists():
            return candidate
    raise RuntimeError("Could not create a unique code. Please try again.")


def extract_verification_code(raw_code) -> str:
    """Turn a scanned QR payload (often a /verify/<code> URL) into the code."""
    text = str(raw_code or "")
    for char in ZERO_WIDTH:
        text = text.replace(char, "")
    text = unquote(text).strip()
    if not text:
        return ""
    lowered = text.lower()
    if lowered.startswith(("http://", "https://")) or "://" in lowered:
        parsed = urlsplit(text)
        parts = [unquote(part) for part in parsed.path.split("/") if part]
        if "verify" in [part.lower() for part in parts]:
            index = [part.lower() for part in parts].index("verify")
            if index + 1 < len(parts):
                return parts[index + 1].split("?")[0]
        if parts:
            return parts[-1].split("?")[0]
        return ""
    if lowered.startswith("verify/"):
        return text.split("/", 1)[1].split("?")[0].strip("/")
    return text.split("?", 1)[0].strip("/")


def normalise_code(raw_code) -> str:
    """The value the user meant, after trimming and removing separators."""
    token = extract_verification_code(raw_code)
    compact = re.sub(r"[\s\-_]+", "", token).upper()
    return compact


def _candidate_forms(token: str) -> list[str]:
    base = token.strip()
    upper_keep = base.upper()
    compact = re.sub(r"[\s\-_]+", "", upper_keep)
    mapped = compact.translate(LOOKALIKES)
    mapped_keep = re.sub(r"[\s\-_]+", "", upper_keep.translate(LOOKALIKES))
    forms: list[str] = []
    for form in (base, upper_keep, compact, mapped, mapped_keep):
        if form and form not in forms:
            forms.append(form)
    return forms


def _order_number_forms(forms: list[str]) -> list[str]:
    extra = []
    for form in forms:
        compact = form.replace("-", "").upper()
        match = re.fullmatch(r"JNL(\d{4})(\d+)", compact)
        if match:
            extra.append(f"JNL-{match.group(1)}-{match.group(2).zfill(4)}")
    return [form for form in dict.fromkeys(forms + extra) if form]


def find_record(raw_code):
    """Look up the record behind any visible identifier.

    Returns (kind, object, token, normalised) where kind is one of
    ticket, order, receipt, payment_reference or None.
    """
    from apps.events.models import IssuedTicket
    from apps.memberships.models import PaymentTransaction
    from apps.products.models import Order

    token = extract_verification_code(raw_code)
    if not token:
        return None, None, "", ""
    forms = _candidate_forms(token)
    normalised = normalise_code(raw_code)

    # 1. Short codes and long tokens on issued tickets.
    ticket = None
    for form in forms:
        ticket = (
            IssuedTicket.objects.select_related(
                "event", "ticket_type", "checked_in_by", "order"
            )
            .filter(short_code__iexact=form)
            .first()
        )
        if ticket is None:
            ticket = (
                IssuedTicket.objects.select_related(
                    "event", "ticket_type", "checked_in_by", "order"
                )
                .filter(code__iexact=form)
                .first()
            )
        if ticket is not None:
            break
    if ticket is not None:
        return "ticket", ticket, token, normalised

    # 2. Short codes, collection codes and order numbers on shop orders.
    order = None
    for form in forms:
        order = (
            Order.objects.prefetch_related("items")
            .select_related("collected_by")
            .filter(short_code__iexact=form)
            .first()
        )
        if order is None:
            order = (
                Order.objects.prefetch_related("items")
                .select_related("collected_by")
                .filter(collection_code__iexact=form)
                .first()
            )
        if order is not None:
            break
    if order is None:
        for form in _order_number_forms(forms):
            order = (
                Order.objects.prefetch_related("items")
                .select_related("collected_by")
                .filter(order_number__iexact=form)
                .first()
            )
            if order is not None:
                break
    if order is not None:
        return "order", order, token, normalised

    # 3. Receipt short codes and long receipt tokens (case-sensitive tokens).
    payment = None
    for form in forms:
        payment = (
            PaymentTransaction.objects.filter(short_code__iexact=form)
            .select_related("reader")
            .first()
        )
        if payment is None:
            payment = (
                PaymentTransaction.objects.filter(receipt_code=form)
                .select_related("reader")
                .first()
            )
        if payment is None:
            payment = (
                PaymentTransaction.objects.filter(receipt_code__iexact=form)
                .select_related("reader")
                .first()
            )
        if payment is not None:
            break
    if payment is not None:
        return "receipt", payment, token, normalised

    # 4. Payment references (ART-, ORD-, TKT- style) get a helpful message.
    reference_forms = [form for form in forms if not form.startswith("JNL")]
    for form in reference_forms:
        if (
            PaymentTransaction.objects.filter(internal_reference__iexact=form).exists()
            or PaymentTransaction.objects.filter(external_reference__iexact=form).exists()
            or PAYMENT_REFERENCE_RE.match(token)
        ):
            return "payment_reference", None, token, normalised

    return None, None, token, normalised
