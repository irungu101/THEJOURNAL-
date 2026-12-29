"""Shared verification outcomes for the public verify page and Studio scanning."""
from __future__ import annotations

import json
import logging
import secrets
from datetime import timedelta
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils import timezone

from .codes import (
    extract_verification_code,
    find_record,
    format_short_code,
    generate_short_code,
)

NAIROBI = ZoneInfo("Africa/Nairobi")
logger = logging.getLogger("thejournal.verification")


def format_when(value) -> str:
    if value is None:
        return "—"
    return value.astimezone(NAIROBI).strftime("%d %b %Y, %H:%M")


def _display_name(user) -> str:
    if not user:
        return ""
    return (user.display_name or user.username or user.email or "").strip()


def log_lookup(reason: str, kind: str | None, *, audience: str, action: str = "") -> None:
    """One structured line per lookup. No codes, names, emails or phone numbers."""
    logger.info(
        json.dumps(
            {
                "event": "code_lookup",
                "reason": reason,
                "kind": kind or "unknown",
                "audience": audience,
                "action": action or "lookup",
            }
        )
    )


def ensure_short_code(obj, model=None) -> str:
    """Assign a short code to a ticket, order or payment if it has none."""
    if getattr(obj, "short_code", None):
        return obj.short_code
    target = model or type(obj)
    for _attempt in range(10):
        code = generate_short_code(target)
        obj.short_code = code
        try:
            obj.save(update_fields=["short_code"])
            return code
        except Exception:
            obj.short_code = None
    raise RuntimeError("Could not create a short code.")


def ensure_receipt_code(payment) -> str:
    """Ensure a payment has both a receipt token and a short code."""
    from apps.memberships.models import PaymentTransaction

    changed = []
    if not payment.receipt_code:
        for _attempt in range(10):
            code = secrets.token_urlsafe(18)
            if not PaymentTransaction.objects.filter(receipt_code=code).exclude(
                pk=payment.pk
            ).exists():
                payment.receipt_code = code
                changed.append("receipt_code")
                break
        else:
            raise RuntimeError("Could not create a receipt code.")
    if not getattr(payment, "short_code", None):
        payment.short_code = generate_short_code(PaymentTransaction)
        changed.append("short_code")
    if changed:
        if hasattr(payment, "updated_at"):
            changed.append("updated_at")
        payment.save(update_fields=changed)
    return payment.receipt_code


def _outcome(http_status, reason, kind, message, /, **extra):
    extra.pop("kind", None)
    extra.pop("reason", None)
    payload = {
        "kind": kind,
        "reason": reason,
        "valid": http_status == 200 and reason == "valid",
        "status": reason,
        "message": message,
        "detail": message,
    }
    payload.update(extra)
    return http_status, payload


def _ticket_code(ticket) -> str:
    if ticket.short_code:
        return ticket.short_code
    return ticket.code


def _ticket_outcome(ticket, *, audience: str, now=None, enforce_window=True):
    from apps.events.models import Event, EventTicketOrder

    now = now or timezone.now()
    event = ticket.event
    order = ticket.order
    staff = audience == "staff"
    code = _ticket_code(ticket)
    base = {
        "kind": "ticket",
        "ticket_id": ticket.pk,
        "code": code,
        "short_code": ticket.short_code or "",
        "short_code_display": format_short_code(ticket.short_code)
        if ticket.short_code
        else ticket.code,
        "event": event.title,
        "title": event.title,
    }
    if staff:
        base.update(
            {
                "holder_name": ticket.holder_name,
                "ticket_type": ticket.ticket_type.name,
            }
        )

    if event.status == Event.Status.ARCHIVED:
        return _outcome(
            410, "event_cancelled", "ticket", "This event was cancelled.", **base
        )
    if order is not None and order.status in (
        EventTicketOrder.Status.CANCELLED,
        EventTicketOrder.Status.REFUNDED,
        EventTicketOrder.Status.FAILED,
    ):
        return _outcome(
            410,
            "ticket_cancelled",
            "ticket",
            "This ticket was cancelled or revoked.",
            **base,
        )
    if order is not None and order.status == EventTicketOrder.Status.PENDING:
        return _outcome(
            409,
            "unpaid",
            "ticket",
            "This ticket order is not paid yet. Check the order status in your account.",
            order_status=order.get_status_display(),
            **base,
        )
    if ticket.checked_in_at is not None:
        when = format_when(ticket.checked_in_at)
        who = _display_name(ticket.checked_in_by)
        if staff and who:
            message = f"Already used at {when} by {who}"
        else:
            message = f"Already used at {when}"
        return _outcome(
            409,
            "already_used",
            "ticket",
            message,
            used=True,
            used_at=ticket.checked_in_at.isoformat(),
            used_at_label=when,
            checked_in_by=who if staff else "",
            **base,
        )

    if enforce_window:
        start = event.start_at
        end = event.effective_end_at or event.end_at or start
        opens = start - timedelta(hours=12)
        closes = end + timedelta(hours=2)
        day_label = start.astimezone(NAIROBI).strftime("%a %d %b %Y")
        if now < opens:
            opens_label = format_when(opens)
            return _outcome(
                409,
                "too_early",
                "ticket",
                f"This ticket is for {event.title} on {day_label}. "
                f"Check-in opens {opens_label}.",
                check_in_opens_at=opens.isoformat(),
                **base,
            )
        if now > closes:
            closes_label = format_when(closes)
            return _outcome(
                409,
                "window_closed",
                "ticket",
                f"This ticket is for {event.title} on {day_label}. "
                f"Check-in closed at {closes_label}.",
                check_in_closed_at=closes.isoformat(),
                **base,
            )

    message = f"Valid ticket for {event.title}"
    return _outcome(200, "valid", "ticket", message, used=False, **base)


def _order_outcome(order, *, audience: str):
    from apps.products.models import Order

    staff = audience == "staff"
    code = order.short_code or order.collection_code
    is_delivery = order.fulfilment_method == Order.FulfilmentMethod.DELIVERY
    base = {
        "kind": "order",
        "code": code,
        "short_code": order.short_code or "",
        "short_code_display": format_short_code(order.short_code)
        if order.short_code
        else order.collection_code,
        "order_number": order.order_number,
        "order_status": order.get_status_display(),
        "fulfilment_method": order.fulfilment_method,
    }
    if staff:
        base["items"] = [
            f"{item.quantity} × {item.product_name}"
            + (f" ({item.variant_name})" if item.variant_name else "")
            for item in order.items.all()
        ]

    if order.status == Order.Status.PENDING:
        return _outcome(
            409,
            "unpaid",
            "order",
            "This order is not paid yet. The pass works after payment is confirmed.",
            **base,
        )
    if order.status == Order.Status.CANCELLED:
        return _outcome(
            410, "order_cancelled", "order", "This order was cancelled.", **base
        )
    if order.status == Order.Status.NEEDS_ATTENTION:
        return _outcome(
            409,
            "needs_attention",
            "order",
            "This order needs attention. Please speak to the shop owner.",
            **base,
        )
    if order.status in (Order.Status.COLLECTED, Order.Status.DELIVERED):
        when_value = order.completed_at or order.updated_at
        when = format_when(when_value)
        who = _display_name(order.collected_by)
        if staff:
            message = f"Already completed at {when}" + (f" by {who}" if who else "")
        else:
            message = f"Already used at {when}"
        return _outcome(
            409,
            "already_used",
            "order",
            message,
            used=True,
            used_at=when_value.isoformat(),
            used_at_label=when,
            checked_in_by=who if staff else "",
            **base,
        )
    allowed = (
        Order.Status.PAID,
        Order.Status.CONFIRMED,
        Order.Status.READY,
        Order.Status.OUT_FOR_DELIVERY,
    )
    if order.status not in allowed:
        return _outcome(
            409,
            "not_ready",
            "order",
            f"This order is {order.get_status_display().lower()} and cannot be used yet.",
            **base,
        )
    message = "Valid delivery pass" if is_delivery else "Valid collection code"
    return _outcome(200, "valid", "order", message, used=False, **base)


def _receipt_outcome(payment, *, audience: str):
    from apps.memberships.models import PaymentTransaction

    code = payment.short_code or payment.receipt_code or payment.internal_reference
    base = {
        "kind": "receipt",
        "code": code,
        "short_code": getattr(payment, "short_code", "") or "",
        "short_code_display": format_short_code(payment.short_code)
        if getattr(payment, "short_code", None)
        else code,
    }
    paid_at = payment.confirmed_at or payment.created_at
    amount = (
        f"{payment.currency} {payment.amount:.0f}"
        if payment.currency == "KES"
        else f"{payment.currency} {payment.amount}"
    )
    if payment.status == PaymentTransaction.Status.SUCCESSFUL:
        return _outcome(
            200,
            "valid",
            "receipt",
            f"Valid receipt: {amount}, paid on {format_when(paid_at)}",
            used=False,
            **base,
        )
    if payment.status == PaymentTransaction.Status.PENDING:
        return _outcome(
            409,
            "awaiting_confirmation",
            "receipt",
            "This payment is still awaiting confirmation.",
            **base,
        )
    if payment.status == PaymentTransaction.Status.MISMATCH:
        return _outcome(
            409,
            "held_for_review",
            "receipt",
            "This payment is held for review. The owner will check it.",
            **base,
        )
    if payment.status == PaymentTransaction.Status.FAILED:
        return _outcome(
            410, "payment_failed", "receipt", "This payment did not succeed.", **base
        )
    return _outcome(
        409,
        "payment_not_valid",
        "receipt",
        f"This receipt is {payment.get_status_display().lower()} and is not valid.",
        **base,
    )


def repair_codes():
    """Backfill missing short codes for tickets, orders and successful payments."""
    from django.db.models import Q

    from apps.events.models import IssuedTicket
    from apps.memberships.models import PaymentTransaction
    from apps.products.models import Order

    repaired = {"tickets": 0, "orders": 0, "receipts": 0}
    missing = Q(short_code__isnull=True) | Q(short_code="")
    for ticket in IssuedTicket.objects.filter(missing):
        ensure_short_code(ticket, IssuedTicket)
        repaired["tickets"] += 1
    for order in Order.objects.filter(missing):
        ensure_short_code(order, Order)
        repaired["orders"] += 1
    for payment in PaymentTransaction.objects.filter(
        status=PaymentTransaction.Status.SUCCESSFUL
    ).filter(missing):
        ensure_receipt_code(payment)
        repaired["receipts"] += 1
    return repaired


def resolve_code(raw_code, *, audience="public", now=None, enforce_window=True):
    """The single resolver behind /verify, Studio lookup and Studio scan."""
    kind, record, _token, normalised = find_record(raw_code)
    if kind is None:
        message = (
            f'No code matches "{normalised}". Check the code and try again.'
            if normalised
            else "Enter a booking, pass or receipt code."
        )
        status, payload = _outcome(404, "not_found", None, message, entered=normalised)
    elif kind == "payment_reference":
        status, payload = _outcome(
            400,
            "payment_reference",
            "payment_reference",
            "That is a payment reference. Use the code shown on the ticket or pass.",
            entered=normalised,
        )
    elif kind == "ticket":
        status, payload = _ticket_outcome(
            record, audience=audience, now=now, enforce_window=enforce_window
        )
    elif kind == "order":
        status, payload = _order_outcome(record, audience=audience)
    elif kind == "receipt":
        status, payload = _receipt_outcome(record, audience=audience)
    else:
        status, payload = _outcome(404, "not_found", None, "Code not found.")
    log_lookup(payload.get("reason", "unknown"), kind, audience=str(audience))
    return status, payload


def resolve_public_code(raw_code, request=None):
    """Public verification: generic details, no names, emails or phone numbers."""
    status, payload = resolve_code(raw_code, audience="public")
    return status, payload


def staff_lookup(raw_code, event_id=None):
    status, payload = resolve_code(raw_code, audience="staff")
    if status == 200 and event_id is not None and payload.get("kind") == "ticket":
        kind, record, _token, _normalised = find_record(raw_code)
        if record is not None and getattr(record, "event_id", None) != int(event_id):
            return _outcome(
                404,
                "wrong_event",
                "ticket",
                "No ticket matches that code for this event.",
                entered=payload.get("short_code_display", ""),
            )
    return status, payload


def staff_action(raw_code, action, staff_user, event_id=None):
    """Atomic one-time check-in or collection using the shared resolver."""
    from apps.events.models import Event, EventTicketOrder, IssuedTicket
    from apps.products.models import Order

    if action not in ("checkin", "collect"):
        _, payload = _outcome(
            400, "bad_action", None, "Choose check in or mark collected."
        )
        log_lookup("bad_action", None, audience="staff", action=str(action))
        return 400, payload
    kind, record, _token, normalised = find_record(raw_code)
    if kind is None or kind == "payment_reference":
        status, payload = resolve_code(raw_code, audience="staff")
        log_lookup(payload.get("reason", "unknown"), kind, audience="staff", action=action)
        return status, payload

    with transaction.atomic():
        if kind == "ticket":
            ticket = (
                IssuedTicket.objects.select_for_update()
                .select_related("event", "ticket_type", "checked_in_by", "order")
                .filter(pk=record.pk)
                .first()
            )
            if ticket is None:
                return _outcome(404, "not_found", "ticket", "Code not found.")
            status, payload = _ticket_outcome(ticket, audience="staff")
            if status != 200:
                log_lookup(payload.get("reason", "unknown"), "ticket", audience="staff", action=action)
                return status, payload
            if action != "checkin":
                status, payload = _outcome(
                    400,
                    "wrong_action",
                    "ticket",
                    "This code is a ticket. Use check in.",
                    **{k: payload[k] for k in ("code", "short_code_display", "event") if k in payload},
                )
                log_lookup("wrong_action", "ticket", audience="staff", action=action)
                return status, payload
            if event_id is not None and ticket.event_id != int(event_id):
                return _outcome(
                    404,
                    "wrong_event",
                    "ticket",
                    "No ticket matches that code for this event.",
                )
            ticket.checked_in_at = timezone.now()
            ticket.checked_in_by = staff_user
            ticket.save(update_fields=("checked_in_at", "checked_in_by"))
            when = format_when(ticket.checked_in_at)
            payload = {
                "detail": f"Checked in {ticket.holder_name} for {ticket.event.title}.",
                "message": f"Checked in {ticket.holder_name} for {ticket.event.title}.",
                "reason": "checked_in",
                "status": "checked_in",
                "kind": "ticket",
                "code": _ticket_code(ticket),
                "short_code": ticket.short_code or "",
                "short_code_display": format_short_code(ticket.short_code)
                if ticket.short_code
                else ticket.code,
                "used_at": ticket.checked_in_at.isoformat(),
                "used_at_label": when,
                "ticket": {
                    "id": ticket.pk,
                    "code": _ticket_code(ticket),
                    "holder_name": ticket.holder_name,
                    "event": ticket.event.title,
                    "ticket_type": ticket.ticket_type.name,
                },
            }
            log_lookup("checked_in", "ticket", audience="staff", action=action)
            return 200, payload

        if kind == "order":
            order = (
                Order.objects.select_for_update()
                .select_related("collected_by")
                .prefetch_related("items")
                .filter(pk=record.pk)
                .first()
            )
            if order is None:
                return _outcome(404, "not_found", "order", "Code not found.")
            status, payload = _order_outcome(order, audience="staff")
            if status != 200:
                log_lookup(payload.get("reason", "unknown"), "order", audience="staff", action=action)
                return status, payload
            if action != "collect":
                return _outcome(
                    400,
                    "wrong_action",
                    "order",
                    "This code is a shop order. Use mark collected.",
                )
            is_delivery = order.fulfilment_method == Order.FulfilmentMethod.DELIVERY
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
            log_lookup(label, "order", audience="staff", action=action)
            return 200, {
                "detail": f"Order {order.order_number} marked {label}.",
                "message": f"Order {order.order_number} marked {label}.",
                "reason": label,
                "status": label,
                "kind": "order",
                "code": order.short_code or order.collection_code,
                "short_code_display": format_short_code(order.short_code)
                if order.short_code
                else order.collection_code,
                "used_at": order.completed_at.isoformat(),
                "used_at_label": format_when(order.completed_at),
                "order": {
                    "id": order.pk,
                    "order_number": order.order_number,
                    "items": [
                        f"{item.quantity} × {item.product_name}"
                        for item in order.items.all()
                    ],
                },
            }

        from apps.memberships.models import PaymentTransaction

        payment = (
            PaymentTransaction.objects.select_for_update().filter(pk=record.pk).first()
        )
        status, payload = _receipt_outcome(payment, audience="staff") if payment else _outcome(404, "not_found", "receipt", "Code not found.")
        return status, payload
