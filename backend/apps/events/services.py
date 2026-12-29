import secrets
from datetime import timedelta
from decimal import Decimal

from django.contrib.contenttypes.models import ContentType
from django.db import transaction
from django.db.models import Q, Sum
from django.db.models import Sum
from django.utils import timezone

from apps.core.codes import format_short_code
from apps.core.email import run_email_safely
from apps.memberships.models import Entitlement, PaymentTransaction
from apps.memberships.paystack import PaystackError, amount_to_paystack_subunits
from apps.memberships.services import (
    VerifiedPaymentConfirmation,
    confirm_payment_transaction,
    generate_internal_reference,
)

from .models import Event, EventSettlement, EventTicketOrder, IssuedTicket, TicketType

RESERVATION_MINUTES = 30


def send_ticket_receipt(order):
    """Best-effort ticket receipt email; never blocks fulfilment."""
    try:
        if not order.holder_email:
            return False
        from django.conf import settings as dj_settings
        from django.core.mail import send_mail

        codes = ", ".join(
            format_short_code(t.short_code) if t.short_code else t.code
            for t in order.tickets.all()
        )
        return run_email_safely(
            lambda: send_mail(
                subject=f"Your tickets for {order.event_title}",
                message=(
                    f"Thank you for your order {order.transaction_reference}.\n"
                    f"Event: {order.event_title}\n"
                    f"Tickets: {order.quantity} x {order.ticket_type_name}\n"
                    f"Codes: {codes}\n"
                    "Show your ticket code at the door."
                ),
                from_email=getattr(
                    dj_settings, "DEFAULT_FROM_EMAIL", "no-reply@thejournal.local"
                ),
                recipient_list=[order.holder_email],
                fail_silently=False,
            ),
            context=f"ticket receipt {order.transaction_reference}",
        )
    except Exception:
        return False


class TicketCheckoutError(ValueError):
    pass


class TicketUnavailable(TicketCheckoutError):
    pass


class TicketSoldOut(TicketCheckoutError):
    pass


class TicketSalesClosed(TicketCheckoutError):
    pass


class TicketPaymentStateError(ValueError):
    pass


class TicketPaymentVerificationError(ValueError):
    pass


def ticket_remaining(ticket_type, at=None):
    at = at or timezone.now()
    sold = (
        ticket_type.ticket_orders.filter(status=EventTicketOrder.Status.SUCCESSFUL)
        .aggregate(total=Sum("quantity"))["total"]
        or 0
    )
    reserved = (
        ticket_type.ticket_orders.filter(
            status=EventTicketOrder.Status.PENDING,
            reservation_expires_at__gt=at,
        ).aggregate(total=Sum("quantity"))["total"]
        or 0
    )
    return max(0, ticket_type.quantity_available - sold - reserved)


def recalculate_settlement(event):
    if event.organizer_type != Event.OrganizerType.EXTERNAL:
        return None
    settlement, _ = EventSettlement.objects.get_or_create(event=event)
    return settlement.recalculate()


def issue_tickets(order):
    from apps.core.verification_resolve import ensure_short_code

    tickets = []
    for index in range(1, order.quantity + 1):
        ticket, _ = IssuedTicket.objects.get_or_create(
            order=order,
            ticket_index=index,
            defaults={
                "event_id": order.event_id,
                "ticket_type_id": order.ticket_type_id,
                "code": secrets.token_hex(16).upper(),
                "holder_name": order.holder_name,
            },
        )
        if not ticket.short_code:
            ensure_short_code(ticket, IssuedTicket)
        tickets.append(ticket)
    return tickets


def sync_event_entitlement(order, payment=None):
    content_type = ContentType.objects.get_for_model(Event)
    existing = Entitlement.objects.filter(
        reader=order.reader,
        kind=Entitlement.Kind.EVENT,
        content_type=content_type,
        object_id=order.event_id,
        source_transaction=payment,
        status=Entitlement.Status.ACTIVE,
    ).first()
    if existing:
        return existing
    return Entitlement.objects.create(
        reader=order.reader,
        kind=Entitlement.Kind.EVENT,
        status=Entitlement.Status.ACTIVE,
        source_transaction=payment,
        content_type=content_type,
        object_id=order.event_id,
        starts_at=order.purchased_at or timezone.now(),
        ends_at=order.event.effective_end_at,
    )


def _validate_sales(event, ticket_type, now):
    if (
        event.status != Event.Status.PUBLISHED
        or event.published_at is None
        or event.published_at > now
        or not ticket_type.is_active
    ):
        raise TicketUnavailable
    if event.has_ended(now):
        raise TicketSalesClosed
    if event.sales_start_at and event.sales_start_at > now:
        raise TicketSalesClosed
    if event.sales_end_at and event.sales_end_at <= now:
        raise TicketSalesClosed
    if event.stop_sales_at_start and event.start_at <= now:
        raise TicketSalesClosed
    if ticket_type.sales_start_at and ticket_type.sales_start_at > now:
        raise TicketSalesClosed
    if ticket_type.sales_end_at and ticket_type.sales_end_at <= now:
        raise TicketSalesClosed


@transaction.atomic
def checkout_ticket(reader, ticket_type_id, quantity, holder_name, holder_email):
    try:
        ticket_type = (
            TicketType.objects.select_for_update()
            .select_related("event")
            .get(pk=ticket_type_id)
        )
    except TicketType.DoesNotExist:
        raise TicketUnavailable from None
    now = timezone.now()
    event = ticket_type.event
    _validate_sales(event, ticket_type, now)
    if quantity < 1 or quantity > 10:
        raise TicketCheckoutError("Choose between 1 and 10 tickets.")
    if ticket_remaining(ticket_type, now) < quantity:
        raise TicketSoldOut
    event_end = event.effective_end_at
    if (
        ticket_type.price > 0
        and event_end is not None
        and event_end <= now + timedelta(minutes=RESERVATION_MINUTES)
    ):
        raise TicketSalesClosed

    pending = event.ticket_orders.filter(
        reader=reader,
        ticket_type=ticket_type,
        status=EventTicketOrder.Status.PENDING,
        reservation_expires_at__gt=now,
    ).first()
    if pending:
        raise TicketCheckoutError("A ticket order is already pending for this ticket type.")

    limit = ticket_type.per_order_limit
    if limit:
        already = (
            event.ticket_orders.filter(reader=reader, ticket_type=ticket_type)
            .filter(
                Q(status=EventTicketOrder.Status.SUCCESSFUL)
                | Q(status=EventTicketOrder.Status.PENDING, reservation_expires_at__gt=now)
            )
            .aggregate(total=Sum("quantity"))["total"]
            or 0
        )
        remaining_allowance = limit - already
        if remaining_allowance <= 0:
            raise TicketCheckoutError(
                f"There is a limit of {limit} ticket{'s' if limit != 1 else ''} per person for this ticket type."
            )
        if quantity > remaining_allowance:
            raise TicketCheckoutError(
                f"You can get {remaining_allowance} more ticket{'s' if remaining_allowance != 1 else ''} for this ticket type."
            )

    currency = ticket_type.currency.strip().upper()
    amount = (ticket_type.price * quantity).quantize(Decimal("0.01"))
    reference = generate_internal_reference(prefix="TKT")
    values = {
        "reader": reader,
        "event": event,
        "ticket_type": ticket_type,
        "event_title": event.title,
        "ticket_type_name": ticket_type.name,
        "quantity": quantity,
        "unit_price": ticket_type.price,
        "amount": amount,
        "currency": currency,
        "holder_name": holder_name.strip()[:150],
        "holder_email": holder_email.strip()[:254],
    }
    if amount == 0:
        order = EventTicketOrder.objects.create(
            transaction_reference=generate_internal_reference(prefix="TKTFREE"),
            status=EventTicketOrder.Status.SUCCESSFUL,
            purchased_at=now,
            reservation_expires_at=None,
            **values,
        )
        issue_tickets(order)
        sync_event_entitlement(order)
        recalculate_settlement(event)
        send_ticket_receipt(order)
        return order, None, None, None

    try:
        amount_subunits = amount_to_paystack_subunits(amount, currency)
    except PaystackError:
        raise TicketCheckoutError("This ticket price or currency is not supported.") from None

    order = EventTicketOrder.objects.create(
        transaction_reference=reference,
        status=EventTicketOrder.Status.PENDING,
        reservation_expires_at=now + timedelta(minutes=RESERVATION_MINUTES),
        **values,
    )
    payment = PaymentTransaction.objects.create(
        reader=reader,
        amount=amount,
        currency=currency,
        transaction_type=PaymentTransaction.TransactionType.EVENT_TICKET,
        status=PaymentTransaction.Status.PENDING,
        internal_reference=reference,
        related_ticket_order=order,
        metadata={
            "transaction_type": "event_ticket",
            "event_id": event.pk,
            "ticket_type_id": ticket_type.pk,
            "ticket_order_id": order.pk,
        },
    )
    return order, payment, amount_subunits, reference


@transaction.atomic
def fail_pending_ticket_order(payment_id):
    payment = PaymentTransaction.objects.select_for_update().get(pk=payment_id)
    if payment.transaction_type != PaymentTransaction.TransactionType.EVENT_TICKET:
        raise TicketPaymentStateError
    if payment.status in (
        PaymentTransaction.Status.PENDING,
        PaymentTransaction.Status.MISMATCH,
    ):
        payment.status = PaymentTransaction.Status.FAILED
        payment.save(update_fields=("status", "updated_at"))
        order = payment.related_ticket_order
        if order and order.status == EventTicketOrder.Status.PENDING:
            order.status = EventTicketOrder.Status.FAILED
            order.reservation_expires_at = None
            order.save(update_fields=("status", "reservation_expires_at", "updated_at"))
    return payment


@transaction.atomic
def activate_ticket_order_from_transaction(payment):
    payment = PaymentTransaction.objects.select_for_update().get(pk=payment.pk)
    if payment.status != PaymentTransaction.Status.SUCCESSFUL:
        raise TicketPaymentStateError
    if payment.transaction_type != PaymentTransaction.TransactionType.EVENT_TICKET:
        raise TicketPaymentStateError
    if not payment.related_ticket_order_id:
        raise TicketPaymentStateError
    order = (
        EventTicketOrder.objects.select_for_update()
        .select_related("event", "ticket_type")
        .get(pk=payment.related_ticket_order_id)
    )
    if order.reader_id != payment.reader_id:
        raise TicketPaymentStateError
    if order.status == EventTicketOrder.Status.SUCCESSFUL:
        issue_tickets(order)
        sync_event_entitlement(order, payment)
        recalculate_settlement(order.event)
        return order
    if order.status != EventTicketOrder.Status.PENDING:
        raise TicketPaymentStateError
    ticket_type = TicketType.objects.select_for_update().get(pk=order.ticket_type_id)
    sold = (
        ticket_type.ticket_orders.filter(status=EventTicketOrder.Status.SUCCESSFUL)
        .aggregate(total=Sum("quantity"))["total"]
        or 0
    )
    if sold + order.quantity > ticket_type.quantity_available:
        raise TicketSoldOut
    order.status = EventTicketOrder.Status.SUCCESSFUL
    order.purchased_at = payment.confirmed_at or timezone.now()
    order.reservation_expires_at = None
    order.save(update_fields=("status", "purchased_at", "reservation_expires_at", "updated_at"))
    issue_tickets(order)
    sync_event_entitlement(order, payment)
    recalculate_settlement(order.event)
    send_ticket_receipt(order)
    return order


@transaction.atomic
def process_verified_event_ticket_order(reference, provider_verification=None, *, reader_id=None):
    payment = (
        PaymentTransaction.objects.select_for_update()
        .filter(internal_reference=reference)
        .first()
    )
    if payment is None or (reader_id is not None and payment.reader_id != reader_id):
        raise PaymentTransaction.DoesNotExist
    if (
        payment.transaction_type != PaymentTransaction.TransactionType.EVENT_TICKET
        or payment.related_ticket_order_id is None
    ):
        raise TicketPaymentStateError
    if payment.status in (
        PaymentTransaction.Status.FAILED,
        PaymentTransaction.Status.REFUNDED,
    ):
        raise TicketPaymentStateError
    if not payment.external_reference or payment.external_reference != payment.internal_reference:
        raise TicketPaymentVerificationError

    if provider_verification is not None:
        if provider_verification.status != "success":
            raise TicketPaymentVerificationError
        try:
            expected_amount = amount_to_paystack_subunits(payment.amount, payment.currency)
        except PaystackError:
            raise TicketPaymentVerificationError from None
        if (
            provider_verification.reference != payment.external_reference
            or provider_verification.amount != expected_amount
            or provider_verification.currency != payment.currency.strip().upper()
        ):
            raise TicketPaymentVerificationError
    elif payment.status != PaymentTransaction.Status.SUCCESSFUL:
        raise TicketPaymentVerificationError

    if payment.status in (
        PaymentTransaction.Status.PENDING,
        PaymentTransaction.Status.MISMATCH,
    ):
        fees = (
            Decimal(provider_verification.fees) / Decimal("100")
            if provider_verification.fees is not None
            else None
        )
        payment = confirm_payment_transaction(
            VerifiedPaymentConfirmation(
                internal_reference=payment.internal_reference,
                reader_id=payment.reader_id,
                amount=payment.amount,
                currency=payment.currency,
                external_reference=provider_verification.reference,
                ticket_order_id=payment.related_ticket_order_id,
                provider_fees=fees,
            )
        )
    return activate_ticket_order_from_transaction(payment)
