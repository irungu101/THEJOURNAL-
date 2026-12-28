"""QR codes, public verification resolution, one-time scanning and PDF receipts."""
from __future__ import annotations

import io
import secrets
from urllib.parse import urlsplit
from xml.sax.saxutils import escape as xml_escape
from zoneinfo import ZoneInfo

import segno
from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4, A5
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph

from .brand_png import render_ticket_png
from .models import SiteSettings

NAIROBI = ZoneInfo("Africa/Nairobi")
DEFAULT_SITE_URL = "https://thejournal-77av.onrender.com"
STAFF_CHECK_NOTICE = "Ticket checking is for event staff. Log in as staff to check in."

# Brand palette used by printed cards (matches the frontend theme tokens).
BRAND_PLUM = HexColor("#402044")
BRAND_PURPLE = HexColor("#7650A8")
BRAND_LAVENDER = HexColor("#E9DFF1")
BRAND_IVORY = HexColor("#F8F5F0")
BRAND_INK = HexColor("#242126")
BRAND_MUTED = HexColor("#68626D")
BRAND_WHITE = HexColor("#FFFFFF")


def site_base_url(request=None) -> str:
    base = (getattr(settings, "FRONTEND_URL", "") or "").strip().rstrip("/")
    if base:
        return base
    if request is not None:
        return request.build_absolute_uri("/").rstrip("/")
    return DEFAULT_SITE_URL


def verification_url(code: str, request=None) -> str:
    return f"{site_base_url(request)}/verify/{code}"


def qr_svg(data: str) -> str:
    buffer = io.BytesIO()
    segno.make_qr(data, error="m").save(
        buffer, kind="svg", scale=4, border=2, xmldecl=False
    )
    return buffer.getvalue().decode("utf-8")


def qr_png(data: str, scale: int = 5) -> bytes:
    buffer = io.BytesIO()
    segno.make_qr(data, error="m").save(buffer, kind="png", scale=scale, border=2)
    return buffer.getvalue()


def format_nairobi(value) -> str:
    if value is None:
        return "—"
    return value.astimezone(NAIROBI).strftime("%d %b %Y, %H:%M")


def is_staff_checker(user) -> bool:
    if not getattr(user, "is_authenticated", False):
        return False
    if user.is_superuser or user.is_staff:
        return True
    from apps.accounts.permissions import is_publication_manager

    return is_publication_manager(user)


def is_site_owner(user) -> bool:
    if not getattr(user, "is_authenticated", False):
        return False
    if user.is_superuser:
        return True
    from apps.accounts.permissions import (
        is_platform_owner,
        is_primary_publication_owner,
    )

    return is_platform_owner(user) or is_primary_publication_owner(user)


def ensure_receipt_code(payment) -> str:
    if payment.receipt_code:
        return payment.receipt_code
    from apps.memberships.models import PaymentTransaction

    for _attempt in range(10):
        code = secrets.token_urlsafe(18)
        if not PaymentTransaction.objects.filter(receipt_code=code).exclude(
            pk=payment.pk
        ).exists():
            payment.receipt_code = code
            payment.save(update_fields=["receipt_code", "updated_at"])
            return code
    raise RuntimeError("Could not create a receipt code.")


def extract_verification_code(raw_code) -> str:
    """Turn a scanned QR payload (often a /verify/<code> URL) into the code."""
    text = str(raw_code or "").strip()
    if not text:
        return ""
    if text.lower().startswith(("http://", "https://")):
        parsed = urlsplit(text)
        parts = [part for part in parsed.path.split("/") if part]
        if len(parts) >= 2 and parts[-2] == "verify":
            return parts[-1]
        if parts:
            return parts[-1]
    return text


def resolve_public_code(raw_code: str, request=None):
    """Return public-safe verification details or None. Never personal data."""
    from apps.events.models import IssuedTicket
    from apps.memberships.models import PaymentTransaction
    from apps.products.models import Order

    code = extract_verification_code(raw_code)
    if not code:
        return None

    ticket = (
        IssuedTicket.objects.select_related("event")
        .filter(code__iexact=code)
        .first()
    )
    if ticket is not None:
        used = ticket.checked_in_at is not None
        when = format_nairobi(ticket.checked_in_at) if used else ""
        message = (
            f"Already used at {when}"
            if used
            else f"Valid ticket for {ticket.event.title}"
        )
        return {
            "kind": "ticket",
            "valid": True,
            "used": used,
            "status": "used" if used else "valid",
            "message": message,
            "used_at": ticket.checked_in_at.isoformat() if used else None,
            "used_at_label": when,
        }

    order = (
        Order.objects.prefetch_related("items")
        .filter(collection_code__iexact=code)
        .first()
    )
    if order is not None:
        used = order.status in (Order.Status.COLLECTED, Order.Status.DELIVERED)
        when = format_nairobi(order.completed_at or order.updated_at) if used else ""
        message = "Already used at " + when if used else "Valid collection code"
        return {
            "kind": "order",
            "valid": True,
            "used": used,
            "status": "used" if used else "valid",
            "message": message,
            "used_at": (order.completed_at or order.updated_at).isoformat()
            if used
            else None,
            "used_at_label": when,
        }

    payment = (
        PaymentTransaction.objects.filter(receipt_code=code)
        .filter(status=PaymentTransaction.Status.SUCCESSFUL)
        .first()
    )
    if payment is not None:
        paid_at = payment.confirmed_at or payment.created_at
        amount = f"{payment.currency} {payment.amount:.0f}" if payment.currency == "KES" else f"{payment.currency} {payment.amount}"
        return {
            "kind": "receipt",
            "valid": True,
            "used": False,
            "status": "valid",
            "message": f"Valid receipt: {amount}, paid on {format_nairobi(paid_at)}",
        }
    return None


def _ticket_details(ticket):
    used = ticket.checked_in_at is not None
    return {
        "kind": "ticket",
        "valid": True,
        "used": used,
        "status": "used" if used else "valid",
        "message": "Already used"
        if used
        else f"Valid ticket for {ticket.event.title}",
        "used_at": ticket.checked_in_at.isoformat() if used else None,
        "used_at_label": format_nairobi(ticket.checked_in_at) if used else "",
        "checked_in_by": (
            ticket.checked_in_by.display_name
            or ticket.checked_in_by.username
            or ticket.checked_in_by.email
            if ticket.checked_in_by_id
            else ""
        ),
        "title": ticket.event.title,
        "event": ticket.event.title,
        "ticket_type": ticket.ticket_type.name,
        "holder_name": ticket.holder_name,
        "code": ticket.code,
        "ticket_id": ticket.pk,
    }


def _order_details(order):
    used = order.status in (order.Status.COLLECTED, order.Status.DELIVERED)
    when = order.completed_at or order.updated_at
    return {
        "kind": "order",
        "valid": True,
        "used": used,
        "status": "used" if used else "valid",
        "message": "Already used" if used else "Valid collection code",
        "used_at": when.isoformat() if used else None,
        "used_at_label": format_nairobi(when) if used else "",
        "checked_in_by": (
            order.collected_by.display_name
            or order.collected_by.username
            or order.collected_by.email
            if order.collected_by_id
            else ""
        ),
        "order_number": order.order_number,
        "order_status": order.get_status_display(),
        "fulfilment_method": order.fulfilment_method,
        "items": [
            f"{item.quantity} × {item.product_name}"
            + (f" ({item.variant_name})" if item.variant_name else "")
            for item in order.items.all()
        ],
        "code": order.collection_code,
    }


def staff_lookup(raw_code: str):
    """Staff scan lookup: returns private details needed to check in or collect."""
    from apps.events.models import IssuedTicket
    from apps.memberships.models import PaymentTransaction
    from apps.products.models import Order

    code = extract_verification_code(raw_code)
    if not code:
        return None

    ticket = (
        IssuedTicket.objects.select_related(
            "event", "ticket_type", "checked_in_by"
        )
        .filter(code__iexact=code)
        .first()
    )
    if ticket is not None:
        return _ticket_details(ticket)

    order = (
        Order.objects.select_related("collected_by")
        .prefetch_related("items")
        .filter(collection_code__iexact=code)
        .first()
    )
    if order is not None:
        return _order_details(order)

    payment = (
        PaymentTransaction.objects.filter(receipt_code=code)
        .filter(status=PaymentTransaction.Status.SUCCESSFUL)
        .first()
    )
    if payment is not None:
        paid_at = payment.confirmed_at or payment.created_at
        amount = f"{payment.currency} {payment.amount:.0f}"
        return {
            "kind": "receipt",
            "valid": True,
            "used": False,
            "status": "valid",
            "message": f"Valid receipt: {amount}, paid on {format_nairobi(paid_at)}",
        }
    return None


def staff_action(raw_code: str, action: str, staff_user):
    """Atomic one-time check-in or collection. Returns (http_status, payload)."""
    from apps.events.models import IssuedTicket
    from apps.products.models import Order

    code = extract_verification_code(raw_code)
    normalized = code.upper()
    if action not in ("checkin", "collect"):
        return 400, {"detail": "Choose check in or mark collected."}
    if not code:
        return 400, {"detail": "Enter a code."}

    with transaction.atomic():
        ticket = (
            IssuedTicket.objects.select_for_update()
            .select_related("event", "ticket_type", "checked_in_by")
            .filter(code__iexact=normalized)
            .first()
        )
        if ticket is not None:
            if action != "checkin":
                return 400, {"detail": "This code is a ticket. Use check in."}
            if ticket.checked_in_at is not None:
                staff_name = ""
                if ticket.checked_in_by_id:
                    staff_name = (
                        ticket.checked_in_by.display_name
                        or ticket.checked_in_by.username
                        or ticket.checked_in_by.email
                    )
                when = format_nairobi(ticket.checked_in_at)
                return 409, {
                    "detail": f"Already used at {when}"
                    + (f" by {staff_name}" if staff_name else ""),
                    "status": "already_used",
                    "used_at": ticket.checked_in_at.isoformat(),
                    "used_at_label": when,
                    "checked_in_by": staff_name,
                    "kind": "ticket",
                }
            ticket.checked_in_at = timezone.now()
            ticket.checked_in_by = staff_user
            ticket.save(update_fields=("checked_in_at", "checked_in_by"))
            return 200, {
                "detail": f"Checked in {ticket.holder_name} for {ticket.event.title}.",
                "status": "checked_in",
                "kind": "ticket",
                "used_at": ticket.checked_in_at.isoformat(),
                "used_at_label": format_nairobi(ticket.checked_in_at),
                "ticket": {
                    "id": ticket.pk,
                    "code": ticket.code,
                    "holder_name": ticket.holder_name,
                    "event": ticket.event.title,
                    "ticket_type": ticket.ticket_type.name,
                },
            }

        order = (
            Order.objects.select_for_update()
            .select_related("collected_by")
            .prefetch_related("items")
            .filter(collection_code__iexact=normalized)
            .first()
        )
        if order is not None:
            if action != "collect":
                return 400, {"detail": "This code is a shop order. Use mark collected."}
            is_delivery = order.fulfilment_method == Order.FulfilmentMethod.DELIVERY
            if order.status in (Order.Status.COLLECTED, Order.Status.DELIVERED):
                staff_name = ""
                if order.collected_by_id:
                    staff_name = (
                        order.collected_by.display_name
                        or order.collected_by.username
                        or order.collected_by.email
                    )
                when = format_nairobi(order.completed_at or order.updated_at)
                return 409, {
                    "detail": f"Already completed at {when}"
                    + (f" by {staff_name}" if staff_name else ""),
                    "status": "already_used",
                    "used_at": (order.completed_at or order.updated_at).isoformat(),
                    "used_at_label": when,
                    "checked_in_by": staff_name,
                    "kind": "order",
                }
            allowed = [
                Order.Status.PAID,
                Order.Status.CONFIRMED,
                Order.Status.READY,
            ]
            if is_delivery:
                allowed.append(Order.Status.OUT_FOR_DELIVERY)
            if order.status not in allowed:
                return 400, {
                    "detail": f"Order {order.order_number} is {order.get_status_display().lower()} and cannot be handed over."
                }
            order.status = (
                Order.Status.DELIVERED if is_delivery else Order.Status.COLLECTED
            )
            order.completed_at = timezone.now()
            order.collected_by = staff_user
            order.save(
                update_fields=(
                    "status",
                    "completed_at",
                    "collected_by",
                    "updated_at",
                )
            )
            label = "delivered" if is_delivery else "collected"
            return 200, {
                "detail": f"Order {order.order_number} marked {label}.",
                "status": "delivered" if is_delivery else "collected",
                "kind": "order",
                "used_at": order.completed_at.isoformat(),
                "used_at_label": format_nairobi(order.completed_at),
                "order": {
                    "id": order.pk,
                    "order_number": order.order_number,
                    "items": [
                        f"{item.quantity} × {item.product_name}"
                        for item in order.items.all()
                    ],
                },
            }
    return 404, {"detail": "Not found"}


def pdf_escape(value) -> str:
    """Remove control characters and escape XML markup for reportlab Paragraphs."""
    text = str("" if value is None else value)
    cleaned = "".join(
        char for char in text if char in "\n\t" or ord(char) >= 32
    )
    return xml_escape(cleaned)


def _draw_text(
    pdf,
    text,
    x,
    y_top,
    width,
    *,
    font="Helvetica",
    size=11,
    color=BRAND_INK,
    leading=None,
    bold=False,
):
    style = ParagraphStyle(
        "pdf",
        fontName=("Times-Bold" if bold else font),
        fontSize=size,
        leading=leading or size * 1.35,
        textColor=color,
    )
    paragraph = Paragraph(pdf_escape(text), style)
    _w, height = paragraph.wrap(width, 2000)
    paragraph.drawOn(pdf, x, y_top - height)
    return height


def _draw_wordmark(pdf, x, y_top, site_name):
    pdf.setFillColor(BRAND_PLUM)
    pdf.roundRect(x, y_top - 34, 34, 34, 8, stroke=0, fill=1)
    pdf.setFillColor(BRAND_IVORY)
    pdf.setFont("Times-Bold", 22)
    pdf.drawCentredString(x + 17, y_top - 25, "T")
    _draw_text(
        pdf,
        site_name,
        x + 46,
        y_top,
        260,
        font="Times-Bold",
        size=18,
        color=BRAND_PLUM,
        bold=True,
    )


def _brand_card_background(pdf, width, height):
    pdf.setFillColor(BRAND_IVORY)
    pdf.rect(0, 0, width, height, stroke=0, fill=1)
    pdf.setStrokeColor(BRAND_PLUM)
    pdf.setLineWidth(1.5)
    pdf.roundRect(14, 14, width - 28, height - 28, 14, stroke=1, fill=0)


def _draw_qr_tile(pdf, data, x, y, size):
    pdf.setFillColor(BRAND_WHITE)
    pdf.roundRect(x - 6, y - 6, size + 12, size + 12, 10, stroke=0, fill=1)
    pdf.drawImage(
        ImageReader(io.BytesIO(qr_png(data, scale=5))),
        x,
        y,
        width=size,
        height=size,
    )


def _brand_sheet(site_name: str, title: str, rows, qr_data: str | None = None):
    """Build a branded A4 receipt sheet as PDF bytes."""
    buffer = io.BytesIO()
    width, height = A4
    pdf = canvas.Canvas(buffer, pagesize=A4)
    pdf.setTitle(title)
    _brand_card_background(pdf, width, height)
    margin = 48
    content_width = width - margin * 2
    _draw_wordmark(pdf, margin, height - 44, site_name)
    pdf.setFillColor(BRAND_LAVENDER)
    pdf.roundRect(margin, height - 118, content_width, 30, 8, stroke=0, fill=1)
    pdf.setFillColor(BRAND_PLUM)
    pdf.setFont("Helvetica-Bold", 12)
    pdf.drawString(margin + 12, height - 108, title.upper())
    y = height - 150
    for label, value in rows:
        pdf.setFillColor(BRAND_MUTED)
        pdf.setFont("Helvetica-Bold", 8)
        pdf.drawString(margin, y, str(label).upper())
        y -= 16
        y -= _draw_text(
            pdf,
            value,
            margin,
            y,
            content_width,
            size=11,
            color=BRAND_INK,
        )
        y -= 10
        if y < 190:
            pdf.showPage()
            _brand_card_background(pdf, width, height)
            y = height - 80
    if qr_data:
        qr_size = 120
        qr_x = margin
        qr_y = 74
        _draw_qr_tile(pdf, qr_data, qr_x, qr_y, qr_size)
        _draw_text(
            pdf,
            "Scan to check this code",
            qr_x + qr_size + 24,
            qr_y + qr_size - 12,
            220,
            size=11,
            color=BRAND_PLUM,
            bold=True,
        )
        _draw_text(
            pdf,
            qr_data,
            qr_x + qr_size + 24,
            qr_y + qr_size - 44,
            250,
            size=8,
            color=BRAND_MUTED,
        )
    pdf.setFillColor(BRAND_MUTED)
    pdf.setFont("Helvetica", 8)
    pdf.drawString(margin, 36, f"Generated by {site_name}" + " · " + "The Journal")
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()


def _payment_item_label(payment) -> str:
    if payment.related_purchase_id:
        try:
            return f"Article: {payment.related_purchase.article.title}"
        except Exception:
            return "Article purchase"
    if payment.related_membership_id and payment.related_membership.plan_id:
        return f"Membership pass: {payment.related_membership.plan.name}"
    if payment.related_membership_plan_id:
        return f"Membership pass: {payment.related_membership_plan.name}"
    if payment.related_shop_order_id:
        return f"Shop order {payment.related_shop_order.order_number}"
    if payment.related_product_order_id:
        return f"Shop order #{payment.related_product_order_id}"
    if payment.related_ticket_order_id:
        order = payment.related_ticket_order
        return f"Ticket: {order.quantity} × {order.ticket_type_name} for {order.event_title}"
    if payment.related_article_id:
        return f"Article: {payment.related_article.title}"
    return payment.get_transaction_type_display()


def _find_payment_for_receipt(reference: str):
    from apps.events.models import EventTicketOrder
    from apps.memberships.models import PaymentTransaction
    from apps.products.models import Order

    payment = (
        PaymentTransaction.objects.select_related(
            "reader",
            "related_purchase__article",
            "related_membership__plan",
            "related_membership_plan",
            "related_shop_order",
            "related_product_order",
            "related_ticket_order__event",
            "related_article",
        )
        .filter(Q(internal_reference=reference) | Q(external_reference=reference))
        .first()
    )
    if payment is not None:
        return payment
    order = (
        Order.objects.filter(Q(payment_reference=reference) | Q(order_number=reference))
        .first()
    )
    if order is not None:
        payment = order.payment_transactions.first()
        if payment is not None:
            return payment
        return order
    ticket_order = (
        EventTicketOrder.objects.filter(transaction_reference=reference)
        .select_related("event")
        .first()
    )
    if ticket_order is not None:
        payment = ticket_order.payment_transactions.first()
        if payment is not None:
            return payment
        return ticket_order
    return None


def receipt_owned_by(owner_obj, user) -> bool:
    if is_site_owner(user):
        return True
    reader_id = None
    if hasattr(owner_obj, "reader_id"):
        reader_id = owner_obj.reader_id
    elif hasattr(owner_obj, "reader"):
        reader_id = owner_obj.reader.pk
    return reader_id is not None and reader_id == user.pk


def build_receipt_pdf(reference: str, user, request=None):
    """Return (pdf_bytes, filename) or None when not found or not owned."""
    from apps.events.models import EventTicketOrder
    from apps.memberships.models import PaymentTransaction
    from apps.products.models import Order

    found = _find_payment_for_receipt(reference)
    if found is None:
        if not receipt_owned_by(found, user):
            return None
        return None
    if not receipt_owned_by(found, user):
        return None
    site_name = SiteSettings.load().site_name or "The Journal"

    if isinstance(found, PaymentTransaction):
        receipt_code = ensure_receipt_code(found)
        buyer = (
            found.reader.display_name.strip() or found.reader.email
            if found.reader_id
            else "Reader"
        )
        paid_at = found.confirmed_at or found.created_at
        rows = [
            ("Receipt number", found.internal_reference),
            ("Buyer", buyer),
            ("Item", _payment_item_label(found)),
            ("Amount", f"{found.currency} {found.amount:.0f}"),
            ("Date and time (Nairobi)", format_nairobi(paid_at)),
            ("Payment status", found.get_status_display()),
        ]
        qr_data = verification_url(receipt_code, request)
        pdf = _brand_sheet(site_name, "Payment receipt", rows, qr_data=qr_data)
        return pdf, f"receipt-{found.internal_reference}.pdf"

    if isinstance(found, Order):
        items = list(found.items.all())
        item_text = "\n".join(
            f"{item.quantity} × {item.product_name}"
            + (f" ({item.variant_name})" if item.variant_name else "")
            + f" — {found.currency} {item.line_total:.0f}"
            for item in items
        ) or f"Shop order {found.order_number}"
        rows = [
            ("Receipt number", found.payment_reference or found.order_number),
            ("Buyer", found.customer_name),
            ("Items", item_text),
            ("Amount", f"{found.currency} {found.total:.0f}"),
            (
                "Date and time (Nairobi)",
                format_nairobi(found.paid_at or found.created_at),
            ),
            ("Payment status", found.get_status_display()),
        ]
        payment = found.payment_transactions.first()
        verify_code = (
            ensure_receipt_code(payment) if payment else found.collection_code
        )
        qr_data = verification_url(verify_code, request)
        pdf = _brand_sheet(site_name, "Payment receipt", rows, qr_data=qr_data)
        return pdf, f"receipt-{found.payment_reference or found.order_number}.pdf"

    if isinstance(found, EventTicketOrder):
        rows = [
            ("Receipt number", found.transaction_reference),
            ("Buyer", found.holder_name),
            (
                "Items",
                f"{found.quantity} × {found.ticket_type_name} for {found.event_title}",
            ),
            ("Amount", f"{found.currency} {found.amount:.0f}"),
            (
                "Date and time (Nairobi)",
                format_nairobi(found.purchased_at or found.created_at),
            ),
            ("Payment status", found.get_status_display()),
        ]
        payment = found.payment_transactions.first()
        first_ticket = found.tickets.order_by("ticket_index").first()
        verify_code = (
            ensure_receipt_code(payment)
            if payment
            else (first_ticket.code if first_ticket else None)
        )
        qr_data = (
            verification_url(verify_code, request) if verify_code else None
        )
        pdf = _brand_sheet(site_name, "Payment receipt", rows, qr_data=qr_data)
        return pdf, f"receipt-{found.transaction_reference}.pdf"
    return None


def _venue_label(event) -> str:
    if event.delivery_mode == event.DeliveryMode.ONLINE:
        return event.location or "Online event"
    return (
        ", ".join(part for part in (event.venue, event.location) if part)
        or "Venue to be announced"
    )


def build_ticket_pdf(ticket_order, request=None) -> bytes:
    """A5 branded ticket card, one ticket per page."""
    buffer = io.BytesIO()
    site_name = SiteSettings.load().site_name or "The Journal"
    event = ticket_order.event
    venue = _venue_label(event)
    width, height = A5
    pdf = canvas.Canvas(buffer, pagesize=A5)
    tickets = list(ticket_order.tickets.order_by("ticket_index"))
    if not tickets:
        tickets = [None]
    when_label = format_nairobi(event.start_at)
    for ticket in tickets:
        _brand_card_background(pdf, width, height)
        margin = 26
        content_width = width - margin * 2
        pdf.setFillColor(BRAND_PLUM)
        pdf.roundRect(14, height - 82, width - 28, 68, 12, stroke=0, fill=1)
        _draw_wordmark(pdf, margin, height - 30, site_name)
        # Redraw wordmark text in ivory on the plum header.
        pdf.setFillColor(BRAND_IVORY)
        pdf.setFont("Times-Bold", 18)
        pdf.drawString(margin + 46, height - 56, site_name)
        pdf.setFillColor(BRAND_LAVENDER)
        pdf.setFont("Helvetica-Bold", 8)
        pdf.drawString(width - margin - 62, height - 54, "ADMIT ONE")
        y = height - 108
        y -= _draw_text(
            pdf,
            ticket_order.event_title,
            margin,
            y,
            content_width,
            font="Times-Bold",
            size=20,
            color=BRAND_PLUM,
            bold=True,
        )
        y -= 8
        y -= _draw_text(pdf, when_label, margin, y, content_width, size=10.5, color=BRAND_INK)
        y -= 2
        y -= _draw_text(pdf, venue, margin, y, content_width, size=10, color=BRAND_MUTED)
        y -= 12
        pdf.setFillColor(BRAND_MUTED)
        pdf.setFont("Helvetica-Bold", 7.5)
        pdf.drawString(margin, y, "ATTENDEE")
        pdf.drawString(margin + content_width * 0.58, y, "TICKET")
        y -= 14
        _draw_text(pdf, ticket_order.holder_name, margin, y, content_width * 0.54, size=11, color=BRAND_INK)
        type_label = f"{ticket_order.ticket_type_name}"
        if ticket is not None:
            type_label += f" · No. {ticket.ticket_index + 1}"
        _draw_text(pdf, type_label, margin + content_width * 0.58, y, content_width * 0.42, size=11, color=BRAND_INK)
        y -= 30
        qr_size = 180
        qr_x = (width - qr_size) / 2
        # Keep the QR tile within the remaining card height.
        qr_y = max(80, y - qr_size - 6)
        if ticket is not None:
            url = verification_url(ticket.code, request)
            _draw_qr_tile(pdf, url, qr_x, qr_y, qr_size)
            code_y = qr_y - 14
            pdf.setFillColor(BRAND_PLUM)
            pdf.setFont("Courier-Bold", 12)
            pdf.drawCentredString(width / 2, code_y, ticket.code)
            pdf.setFillColor(BRAND_LAVENDER)
            pdf.roundRect(60, 38, width - 120, 24, 8, stroke=0, fill=1)
            pdf.setFillColor(BRAND_PLUM)
            pdf.setFont("Helvetica-Bold", 9)
            pdf.drawCentredString(width / 2, 46, "ADMIT ONE")
        else:
            _draw_text(
                pdf,
                "Tickets appear here once payment is confirmed.",
                margin,
                y - 20,
                content_width,
                size=10,
                color=BRAND_MUTED,
            )
        pdf.showPage()
    pdf.save()
    return buffer.getvalue()


def build_ticket_png(ticket_order, request=None, ticket=None) -> bytes:
    """Branded ticket card as PNG for a single issued ticket."""
    site_name = SiteSettings.load().site_name or "The Journal"
    event = ticket_order.event
    if ticket is None:
        ticket = ticket_order.tickets.order_by("ticket_index").first()
    code = ticket.code if ticket is not None else ticket_order.transaction_reference
    number = str(ticket.ticket_index + 1) if ticket is not None else "1"
    return render_ticket_png(
        site_name=site_name,
        event_title=ticket_order.event_title,
        when_label=format_nairobi(event.start_at),
        venue=_venue_label(event),
        attendee=ticket_order.holder_name or (ticket.holder_name if ticket else ""),
        ticket_type=ticket_order.ticket_type_name,
        ticket_number=number,
        code=code,
        qr_data=verification_url(code, request),
    )


def build_packing_slip_pdf(order) -> bytes:
    """Owner packing slip with escaped user text."""
    site_name = SiteSettings.load().site_name or "The Journal"
    items = list(order.items.all())
    item_text = "\n".join(
        f"{item.quantity} × {item.product_name}"
        + (f" ({item.variant_name})" if item.variant_name else "")
        + f" — {order.currency} {item.line_total:.0f}"
        for item in items
    ) or "No items"
    rows = [
        ("Order", order.order_number),
        ("Placed (Nairobi)", format_nairobi(order.created_at)),
        ("Buyer", order.customer_name),
        ("Phone", order.phone),
        ("Method", "Pick up" if order.fulfilment_method == "COLLECTION" else "Delivery"),
        ("Items", item_text),
        ("Total", f"{order.currency} {order.total:.0f}"),
    ]
    if order.fulfilment_method == "COLLECTION":
        rows.append(("Pickup point", order.pickup_point_name))
        if order.pickup_point_address:
            rows.append(("Address", order.pickup_point_address))
        if order.pickup_point_hours:
            rows.append(("Hours", order.pickup_point_hours))
    else:
        rows.append(("Delivery area", order.delivery_area_name))
        address = ", ".join(
            part
            for part in (
                order.delivery_address,
                order.delivery_city,
                order.delivery_region,
            )
            if part
        )
        if address:
            rows.append(("Address", address))
    if order.note:
        rows.append(("Buyer note", order.note))
    if order.owner_note:
        rows.append(("Owner note", order.owner_note))
    return _brand_sheet(site_name, "Packing slip", rows)


def build_order_pass_pdf(order, request=None) -> bytes:
    """A5 branded pickup or delivery pass for a shop order."""
    buffer = io.BytesIO()
    site_name = SiteSettings.load().site_name or "The Journal"
    width, height = A5
    pdf = canvas.Canvas(buffer, pagesize=A5)
    _brand_card_background(pdf, width, height)
    margin = 26
    content_width = width - margin * 2
    is_delivery = order.fulfilment_method == order.FulfilmentMethod.DELIVERY
    pass_title = "DELIVERY PASS" if is_delivery else "PICKUP PASS"
    pdf.setFillColor(BRAND_PLUM)
    pdf.roundRect(14, height - 82, width - 28, 68, 12, stroke=0, fill=1)
    pdf.setFillColor(BRAND_IVORY)
    pdf.setFont("Times-Bold", 18)
    pdf.drawString(margin, height - 56, site_name)
    pdf.setFillColor(BRAND_LAVENDER)
    pdf.setFont("Helvetica-Bold", 8)
    pdf.drawString(width - margin - 72, height - 54, pass_title)
    y = height - 108
    y -= _draw_text(
        pdf, pass_title.title(), margin, y, content_width, font="Times-Bold", size=20, color=BRAND_PLUM, bold=True
    )
    y -= 4
    y -= _draw_text(pdf, f"Order {order.order_number}", margin, y, content_width, size=11, color=BRAND_INK)
    y -= 4
    item_count = sum(item.quantity for item in order.items.all())
    y -= _draw_text(
        pdf,
        f"{item_count} item{'s' if item_count != 1 else ''} · {order.customer_name}",
        margin,
        y,
        content_width,
        size=10,
        color=BRAND_MUTED,
    )
    y -= 10
    if is_delivery:
        detail = order.delivery_area_name or "Delivery area"
        if order.delivery_area_estimated_time:
            detail += f" · {order.delivery_area_estimated_time}"
        address = ", ".join(
            part
            for part in (
                order.delivery_address,
                order.delivery_city,
                order.delivery_region,
            )
            if part
        )
        y -= _draw_text(pdf, detail, margin, y, content_width, size=10.5, color=BRAND_INK)
        if address:
            y -= 2
            _draw_text(pdf, address, margin, y, content_width, size=10, color=BRAND_MUTED)
    else:
        y -= _draw_text(
            pdf,
            order.pickup_point_name or "Pickup point",
            margin,
            y,
            content_width,
            size=10.5,
            color=BRAND_INK,
        )
        lines = [
            order.pickup_point_address,
            order.pickup_point_hours,
            order.pickup_point_phone,
        ]
        for line in lines:
            if line:
                y -= 2
                y -= _draw_text(pdf, line, margin, y, content_width, size=9.5, color=BRAND_MUTED)
    qr_size = 170
    qr_x = (width - qr_size) / 2
    qr_y = 112
    _draw_qr_tile(pdf, verification_url(order.collection_code, request), qr_x, qr_y, qr_size)
    pdf.setFillColor(BRAND_PLUM)
    pdf.setFont("Courier-Bold", 11)
    pdf.drawCentredString(width / 2, qr_y - 16, order.collection_code)
    pdf.setFillColor(BRAND_LAVENDER)
    pdf.roundRect(60, 38, width - 120, 24, 8, stroke=0, fill=1)
    pdf.setFillColor(BRAND_PLUM)
    pdf.setFont("Helvetica-Bold", 9)
    pdf.drawCentredString(width / 2, 46, pass_title)
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()
