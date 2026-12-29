"""Best-effort shop notifications (owner alerts and buyer confirmations)."""
from __future__ import annotations

import logging

from django.conf import settings
from django.core.mail import send_mail

from apps.core.email import run_email_safely
from apps.core.models import SiteSettings
from apps.core.notifications import notify

from apps.core.codes import format_short_code

from .models import Order, ShopSettings

logger = logging.getLogger(__name__)


def _owner_recipient():
    """Primary owner account, falling back to the first active manager."""
    from apps.accounts.models import PublicationManager

    manager = (
        PublicationManager.objects.select_related("user")
        .filter(is_active=True, is_primary_owner=True)
        .first()
    )
    if manager is None:
        manager = (
            PublicationManager.objects.select_related("user")
            .filter(is_active=True)
            .order_by("created_at", "pk")
            .first()
        )
    return manager.user if manager else None


def owner_notification_email() -> str:
    configured = (SiteSettings.load().owner_notification_email or "").strip()
    if configured:
        return configured
    owner = _owner_recipient()
    return (owner.email or "").strip() if owner else ""


def _order_lines(order: Order) -> list[str]:
    lines = [f"Order {order.order_number}", ""]
    for item in order.items.all():
        label = item.product_name + (
            f" ({item.variant_name})" if item.variant_name else ""
        )
        lines.append(f"{item.quantity} x {label}: KES {int(item.line_total):,}")
    lines.append("")
    lines.append(f"Subtotal: KES {int(order.subtotal):,}")
    if order.delivery_fee:
        lines.append(f"Delivery: KES {int(order.delivery_fee):,}")
    lines.append(f"Total: KES {int(order.total):,}")
    return lines


def notify_owner_new_order(order: Order) -> bool:
    """In-app bell notification + ONE email to the owner. Never raises."""
    try:
        staff = _owner_recipient()
        if staff is not None:
            total = f"KES {int(order.total):,}"
            notify(
                staff,
                "ORDER_PAID",
                (
                    f"New paid order {order.order_number} from "
                    f"{order.customer_name} ({order.phone}) — {total}, "
                    f"{order.get_fulfilment_method_display().lower()}."
                ),
                f"/studio/shop/orders/{order.pk}",
            )
    except Exception:
        logger.warning("Owner in-app notification failed for %s", order.order_number)
    try:
        recipient = owner_notification_email()
        if not recipient:
            return False
        lines = [
            "A new paid shop order has arrived.",
            "",
            f"Buyer: {order.customer_name}",
            f"Phone: {order.phone}",
            f"Fulfilment: {order.get_fulfilment_method_display()}",
        ]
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
            lines.append(f"Address: {address}")
        lines.append("")
        lines.extend(_order_lines(order))
        base = (getattr(settings, "FRONTEND_URL", "") or "").rstrip("/")
        lines.extend(
            [
                "",
                f"Open in Studio: {base}/studio/shop/orders/{order.pk}",
            ]
        )
        return run_email_safely(
            lambda: send_mail(
                f"New paid order {order.order_number} — The Journal",
                "\n".join(lines),
                settings.DEFAULT_FROM_EMAIL,
                [recipient],
                fail_silently=False,
            ),
            context=f"owner order email {order.order_number}",
        )
    except Exception:
        logger.warning("Owner order email failed for %s", order.order_number)
        return False


def send_order_confirmation(order: Order) -> bool:
    """ONE transactional confirmation email to the buyer. Never raises."""
    try:
        if not order.email:
            return False
        settings_obj = ShopSettings.load()
        lines = [
            f"Hi {order.customer_name},",
            "",
            (
                f"We have confirmed your order {order.order_number}. "
                f"You will receive a confirmation from us "
                f"{settings_obj.confirmation_time_message}."
            ),
            "",
        ]
        lines.extend(_order_lines(order))
        lines.extend(
            [
                "",
                f"Collection code: {format_short_code(order.short_code) if order.short_code else order.collection_code}",
                "",
                "Pickup point: "
                + (
                    f"{order.pickup_point_name}, {order.pickup_point_address} ({order.pickup_point_hours})"
                    if order.pickup_point_name
                    else settings_obj.collection_address or "See your order page."
                )
                if order.fulfilment_method == Order.FulfilmentMethod.COLLECTION
                else "Delivery area: " + (order.delivery_area_name or "To be arranged"),
                f"We will be ready {settings_obj.confirmation_time_message}.",
                "",
                "Thank you for supporting The Journal.",
            ]
        )
        return run_email_safely(
            lambda: send_mail(
                f"Your order {order.order_number} is confirmed — The Journal",
                "\n".join(lines),
                settings.DEFAULT_FROM_EMAIL,
                [order.email],
                fail_silently=False,
            ),
            context=f"order confirmation {order.order_number}",
        )
    except Exception:
        logger.warning("Order confirmation email failed for %s", order.order_number)
        return False


def send_order_ready(order: Order) -> bool:
    """ONE transactional email when an order is ready or out for delivery. Never raises."""
    try:
        if not order.email:
            return False
        settings_obj = ShopSettings.load()
        if order.fulfilment_method == Order.FulfilmentMethod.DELIVERY:
            heading = f"Your order {order.order_number} is out for delivery."
        else:
            place = order.pickup_point_name or "your pickup point"
            heading = f"Your order {order.order_number} is ready for pickup at {place}."
        lines = [f"Hi {order.customer_name},", "", heading, ""]
        if order.fulfilment_method == Order.FulfilmentMethod.COLLECTION:
            if order.pickup_point_address:
                lines.append(f"Address: {order.pickup_point_address}")
            if order.pickup_point_hours:
                lines.append(f"Hours: {order.pickup_point_hours}")
            lines.append(f"Collection code: {format_short_code(order.short_code) if order.short_code else order.collection_code}")
        else:
            if order.delivery_area_name:
                lines.append(f"Delivery area: {order.delivery_area_name}")
            address = ", ".join(
                part for part in (order.delivery_address, order.delivery_city, order.delivery_region) if part
            )
            if address:
                lines.append(f"Address: {address}")
        lines.extend(["", f"Confirmation time: {settings_obj.confirmation_time_message}", "", "Thank you for supporting The Journal."])
        return run_email_safely(
            lambda: send_mail(
                f"Your order {order.order_number} is ready — The Journal",
                "\n".join(lines),
                settings.DEFAULT_FROM_EMAIL,
                [order.email],
                fail_silently=False,
            ),
            context=f"order ready {order.order_number}",
        )
    except Exception:
        logger.warning("Order ready email failed for %s", order.order_number)
        return False
