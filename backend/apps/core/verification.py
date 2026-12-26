"""QR codes, public verification resolution, one-time scanning and PDF receipts."""
from __future__ import annotations

import io
import secrets
from zoneinfo import ZoneInfo

import segno
from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from .models import SiteSettings

NAIROBI = ZoneInfo("Africa/Nairobi")
DEFAULT_SITE_URL = "https://thejournal-77av.onrender.com"
STAFF_CHECK_NOTICE = "Ticket checking is for event staff. Log in as staff to check in."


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


def resolve_public_code(raw_code: str, request=None):
    """Return public-safe verification details or None. Never personal data."""
    from apps.events.models import IssuedTicket
    from apps.memberships.models import PaymentTransaction
    from apps.products.models import Order

    code = str(raw_code or "").strip()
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

    code = str(raw_code or "").strip()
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

    code = str(raw_code or "").strip()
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
                    "detail": f"Already used at {when}"
                    + (f" by {staff_name}" if staff_name else ""),
                    "status": "already_used",
                    "used_at": (order.completed_at or order.updated_at).isoformat(),
                    "used_at_label": when,
                    "checked_in_by": staff_name,
                    "kind": "order",
                }
            if order.status not in (
                Order.Status.PAID,
                Order.Status.CONFIRMED,
                Order.Status.READY,
            ):
                return 400, {
                    "detail": f"Order {order.order_number} is {order.get_status_display().lower()} and cannot be handed over."
                }
            order.status = Order.Status.COLLECTED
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
            return 200, {
                "detail": f"Order {order.order_number} marked collected.",
                "status": "collected",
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


def _pdf_document(title: str, rows, qr_data: str | None = None) -> bytes:
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    site_name = SiteSettings.load().site_name or "The Journal"
    pdf.setFont("Helvetica-Bold", 20)
    pdf.drawString(50, 790, site_name)
    pdf.setFont("Helvetica-Bold", 14)
    pdf.drawString(50, 762, title)
    y = 720
    for label, value in rows:
        pdf.setFont("Helvetica-Bold", 10)
        pdf.drawString(50, y, str(label).upper())
        pdf.setFont("Helvetica", 11)
        text = str(value)
        if len(text) > 80:
            text = text[:77] + "…"
        pdf.drawString(190, y, text)
        y -= 26
    if qr_data:
        pdf.drawImage(
            ImageReader(io.BytesIO(qr_png(qr_data, scale=4))),
            50,
            max(80, y - 190),
            width=150,
            height=150,
        )
        pdf.setFont("Helvetica", 8)
        pdf.drawString(50, max(62, y - 206), qr_data)
    pdf.setFont("Helvetica", 8)
    pdf.drawString(50, 40, "Generated by " + site_name)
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
        return None
    if not receipt_owned_by(found, user):
        return None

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
        pdf = _pdf_document("Payment receipt", rows, qr_data=qr_data)
        return pdf, f"receipt-{found.internal_reference}.pdf"

    if isinstance(found, Order):
        rows = [
            ("Receipt number", found.payment_reference or found.order_number),
            ("Buyer", found.customer_name),
            ("Item", f"Shop order {found.order_number}"),
            ("Amount", f"{found.currency} {found.total:.0f}"),
            (
                "Date and time (Nairobi)",
                format_nairobi(found.paid_at or found.created_at),
            ),
            ("Payment status", found.get_status_display()),
        ]
        qr_data = verification_url(found.collection_code, request)
        pdf = _pdf_document("Payment receipt", rows, qr_data=qr_data)
        return pdf, f"receipt-{found.payment_reference or found.order_number}.pdf"

    if isinstance(found, EventTicketOrder):
        rows = [
            ("Receipt number", found.transaction_reference),
            ("Buyer", found.holder_name),
            (
                "Item",
                f"Ticket: {found.quantity} × {found.ticket_type_name} for {found.event_title}",
            ),
            ("Amount", f"{found.currency} {found.amount:.0f}"),
            (
                "Date and time (Nairobi)",
                format_nairobi(found.purchased_at or found.created_at),
            ),
            ("Payment status", found.get_status_display()),
        ]
        first_ticket = found.tickets.order_by("ticket_index").first()
        qr_data = (
            verification_url(first_ticket.code, request) if first_ticket else None
        )
        pdf = _pdf_document("Payment receipt", rows, qr_data=qr_data)
        return pdf, f"receipt-{found.transaction_reference}.pdf"
    return None


def build_ticket_pdf(ticket_order, request=None) -> bytes:
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    site_name = SiteSettings.load().site_name or "The Journal"
    event = ticket_order.event
    venue = (
        event.location or event.venue
        if event.delivery_mode == event.DeliveryMode.ONLINE
        else ", ".join(part for part in (event.venue, event.location) if part)
    ) or "Venue to be announced"
    tickets = list(ticket_order.tickets.order_by("ticket_index"))
    for index, ticket in enumerate(tickets or [None]):
        if index > 0:
            pdf.showPage()
        pdf.setFont("Helvetica-Bold", 20)
        pdf.drawString(50, 790, site_name)
        pdf.setFont("Helvetica-Bold", 14)
        pdf.drawString(50, 762, "Event ticket")
        rows = [
            ("Event", ticket_order.event_title),
            ("When", format_nairobi(event.start_at)),
            ("Venue", venue),
            ("Attendee", ticket_order.holder_name),
            (
                "Ticket",
                f"{ticket_order.ticket_type_name} · {ticket_order.quantity} ticket(s)",
            ),
            ("Reference", ticket_order.transaction_reference),
        ]
        if ticket is not None:
            rows.extend(
                [
                    ("Ticket number", str(ticket.ticket_index + 1)),
                    ("Ticket code", ticket.code),
                ]
            )
        y = 720
        for label, value in rows:
            pdf.setFont("Helvetica-Bold", 10)
            pdf.drawString(50, y, str(label).upper())
            pdf.setFont("Helvetica", 11)
            pdf.drawString(190, y, str(value)[:80])
            y -= 26
        if ticket is not None:
            url = verification_url(ticket.code, request)
            pdf.drawImage(
                ImageReader(io.BytesIO(qr_png(url, scale=4))),
                50,
                max(90, y - 190),
                width=150,
                height=150,
            )
            pdf.setFont("Helvetica", 8)
            pdf.drawString(50, max(70, y - 206), url)
        pdf.setFont("Helvetica", 8)
        pdf.drawString(50, 40, "Show this QR code at the entrance.")
        pdf.showPage()
    if not tickets:
        pdf.showPage()
    pdf.save()
    return buffer.getvalue()
