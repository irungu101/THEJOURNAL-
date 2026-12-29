"""Shop cart checkout, stock reservations and order fulfilment."""
from __future__ import annotations

import logging
import re
import secrets
from datetime import timedelta
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import F, Sum
from django.utils import timezone

from apps.core.codes import format_short_code, generate_short_code
from apps.core.email import run_email_safely
from apps.memberships.models import PaymentTransaction
from apps.memberships.paystack import PaystackError, amount_to_paystack_subunits
from apps.memberships.services import (
    VerifiedPaymentConfirmation,
    confirm_payment_transaction,
    generate_internal_reference,
)

from .models import (
    DeliveryArea,
    Order,
    OrderItem,
    OrderSequence,
    PickupPoint,
    Product,
    ProductVariant,
    ShopSettings,
)

RESERVATION_MINUTES = 15
NAIROBI = ZoneInfo("Africa/Nairobi")
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
PHONE_RE = re.compile(r"^(?:\+?254|0)(7|1)\d{8}$")

logger = logging.getLogger(__name__)


class ShopError(ValueError):
    pass


class ShopPaymentStateError(ValueError):
    pass


class ShopPaymentVerificationError(ValueError):
    pass


class OrderTransitionError(ValueError):
    pass


class OrderCollectionError(ValueError):
    pass


def effective_price(product: Product, at=None) -> Decimal:
    at = at or timezone.now()
    sale = product.sale_price
    if sale is not None:
        starts_ok = product.sale_start_at is None or product.sale_start_at <= at
        ends_ok = product.sale_end_at is None or product.sale_end_at > at
        if starts_ok and ends_ok:
            return sale
    return product.price


def unit_price_for(product: Product, variant: ProductVariant | None, at=None) -> Decimal:
    if variant is not None and variant.price_override is not None:
        return variant.price_override
    return effective_price(product, at)


def reserved_quantity_for(*, product, variant=None, at=None, exclude_order_id=None) -> int:
    at = at or timezone.now()
    queryset = OrderItem.objects.filter(
        product=product,
        variant=variant,
        order__status=Order.Status.PENDING,
        order__reservation_expires_at__gt=at,
    )
    if exclude_order_id is not None:
        queryset = queryset.exclude(order_id=exclude_order_id)
    return queryset.aggregate(total=Sum("quantity"))["total"] or 0


def with_reserved_quantities(queryset, at=None):
    """Annotate product querysets with pending reserved units in one query."""
    from django.db.models import IntegerField, OuterRef, Subquery, Value
    from django.db.models.functions import Coalesce

    at = at or timezone.now()
    reserved = (
        OrderItem.objects.filter(
            product=OuterRef("pk"),
            variant__isnull=True,
            order__status=Order.Status.PENDING,
            order__reservation_expires_at__gt=at,
        )
        .values("product")
        .annotate(total=Sum("quantity"))
        .values("total")
    )
    return queryset.annotate(
        reserved_quantity_cached=Coalesce(
            Subquery(reserved, output_field=IntegerField()), Value(0)
        )
    )


def stock_available(*, product, variant=None, at=None, exclude_order_id=None) -> int:
    if variant is not None and variant.stock_quantity is not None:
        base = variant.stock_quantity
    elif product.stock_quantity is not None:
        base = product.stock_quantity
    else:
        base = 0
    reserved = reserved_quantity_for(
        product=product,
        variant=variant,
        at=at,
        exclude_order_id=exclude_order_id,
    )
    return max(0, base - reserved)


def is_product_on_sale(product: Product, at=None) -> bool:
    return effective_price(product, at) < product.price


def generate_collection_code() -> str:
    for _attempt in range(50):
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(24))
        if not Order.objects.filter(collection_code=code).exists():
            return code
    raise ShopError("Could not create a collection code. Please try again.")


@transaction.atomic
def next_order_number(now=None) -> str:
    now = now or timezone.now()
    year = now.astimezone(NAIROBI).year
    sequence = (
        OrderSequence.objects.select_for_update().filter(year=year).first()
    )
    if sequence is None:
        sequence = OrderSequence.objects.create(year=year, last_value=0)
    sequence.last_value += 1
    sequence.save(update_fields=("last_value",))
    return f"JNL-{year}-{sequence.last_value:04d}"


def normalize_phone(value: str) -> str:
    cleaned = re.sub(r"[\s\-()]", "", str(value or "").strip())
    if not PHONE_RE.fullmatch(cleaned):
        raise ShopError("Enter a valid Kenyan phone number, for example 0712 345 678.")
    return f"+254{cleaned[-9:]}"


def _whole_shillings(value: Decimal) -> Decimal:
    if value != value.to_integral_value():
        raise ShopError("Shop prices must be whole Kenyan shillings.")
    return value.quantize(Decimal("1"))


@transaction.atomic
def checkout_cart(reader, raw_items, customer, fulfilment_method=Order.FulfilmentMethod.COLLECTION):
    """Validate cart server-side, reserve stock for 15 minutes and create the order."""
    if not isinstance(raw_items, list) or not raw_items:
        raise ShopError("Your cart is empty.")
    if len(raw_items) > 50:
        raise ShopError("Too many items in one order.")
    method = str(fulfilment_method or Order.FulfilmentMethod.COLLECTION).upper()
    if method not in Order.FulfilmentMethod.values:
        raise ShopError("Choose collection or delivery.")
    wanted: dict[tuple[int, int | None], int] = {}
    for entry in raw_items:
        if not isinstance(entry, dict):
            raise ShopError("Cart item is invalid.")
        try:
            product_id = int(entry.get("product_id") or entry.get("productId"))
            variant_id = entry.get("variant_id", entry.get("variantId"))
            variant_id = int(variant_id) if variant_id not in (None, "") else None
            quantity = int(entry.get("quantity", 1))
        except (TypeError, ValueError):
            raise ShopError("Cart item is invalid.") from None
        if quantity < 1 or quantity > 20:
            raise ShopError("Choose between 1 and 20 of each item.")
        key = (product_id, variant_id)
        wanted[key] = wanted.get(key, 0) + quantity
        if wanted[key] > 20:
            raise ShopError("Choose between 1 and 20 of each item.")

    product_ids = sorted({key[0] for key in wanted})
    products = {
        product.pk: product
        for product in Product.objects.select_for_update().filter(pk__in=product_ids)
    }
    variant_ids = sorted({key[1] for key in wanted if key[1] is not None})
    variants = {
        variant.pk: variant
        for variant in ProductVariant.objects.select_for_update().filter(pk__in=variant_ids)
    }
    now = timezone.now()
    order_values = []
    subtotal = Decimal("0")

    for (product_id, variant_id), quantity in wanted.items():
        product = products.get(product_id)
        if product is None:
            raise ShopError("An item in your cart is no longer available.")
        if (
            product.status != Product.Status.PUBLISHED
            or product.published_at is None
            or product.published_at > now
            or product.availability != Product.Availability.AVAILABLE
        ):
            raise ShopError(f"“{product.name}” is not available right now.")
        if method == Order.FulfilmentMethod.COLLECTION and not product.pickup_enabled:
            raise ShopError(
                f"“{product.name}” cannot be collected. Remove it from your cart or choose delivery."
            )
        if method == Order.FulfilmentMethod.DELIVERY and not product.delivery_enabled:
            raise ShopError(
                f"“{product.name}” is pickup only. Remove it from your cart or choose pickup."
            )
        variant = None
        if variant_id is not None:
            variant = variants.get(variant_id)
            if variant is None or variant.product_id != product.pk or not variant.is_active:
                raise ShopError(f"Choose an available option for “{product.name}”.")
        elif product.variants.filter(is_active=True).exists():
            raise ShopError(f"Choose an option for “{product.name}”.")
        unit_price = _whole_shillings(unit_price_for(product, variant, now))
        available = stock_available(product=product, variant=variant, at=now)
        if available < quantity:
            label = f"{product.name} ({variant.value})" if variant else product.name
            raise ShopError(f"Only {available} left of “{label}”.")
        line_total = unit_price * quantity
        subtotal += line_total
        order_values.append(
            {
                "product": product,
                "variant": variant,
                "product_name": product.name,
                "variant_name": f"{variant.name}: {variant.value}" if variant else "",
                "sku": (variant.sku if variant and variant.sku else product.sku),
                "unit_price": unit_price,
                "quantity": quantity,
                "line_total": line_total,
                "image_url": product.cover_image_url,
            }
        )

    settings_obj = ShopSettings.load()
    customer = customer if isinstance(customer, dict) else {}
    name = str(customer.get("full_name") or customer.get("fullName") or "").strip()
    if not name:
        raise ShopError("Enter the name for this order.")
    phone = normalize_phone(customer.get("phone", ""))
    email = str(customer.get("email") or reader.email or "").strip()
    if "@" not in email or len(email) > 254:
        raise ShopError("Enter a valid email address for your receipt.")
    note = str(customer.get("note", ""))[:1000]

    minimum_order = settings_obj.minimum_order
    if minimum_order is not None and subtotal < minimum_order:
        shortfall = minimum_order - subtotal
        raise ShopError(
            f"The minimum order is KES {int(minimum_order):,}. "
            f"Add KES {int(shortfall):,} more to check out."
        )
    delivery_fee = Decimal("0")
    pickup_point_name = ""
    pickup_point_address = ""
    pickup_point_hours = ""
    pickup_point_phone = ""
    delivery_area_name = ""
    delivery_area_estimated_time = ""
    delivery_area_fee = None
    # Address, town and region are optional in both modes; keep them if given.
    address = str(customer.get("address") or customer.get("address_line") or "").strip()
    city = str(customer.get("city", "")).strip()
    region = str(customer.get("region", "")).strip()
    if method == Order.FulfilmentMethod.COLLECTION:
        raw_point_id = customer.get("pickup_point_id") or customer.get("pickupPointId")
        active_points = list(PickupPoint.objects.filter(is_active=True))
        if active_points:
            try:
                point_id = int(raw_point_id) if raw_point_id not in (None, "") else None
            except (TypeError, ValueError):
                point_id = None
            chosen_point = next((point for point in active_points if point.pk == point_id), None)
            if chosen_point is None:
                raise ShopError("Choose a pickup point.")
            for value in order_values:
                product = value["product"]
                linked = list(product.pickup_points.values_list("pk", flat=True))
                if linked and chosen_point.pk not in linked:
                    raise ShopError(
                        f"\u201c{product.name}\u201d is not available for pickup at {chosen_point.name}."
                    )
            pickup_point_name = chosen_point.name[:150]
            pickup_point_address = chosen_point.address
            pickup_point_hours = (chosen_point.hours or "")[:200]
            pickup_point_phone = (chosen_point.phone or "")[:40]
        elif raw_point_id not in (None, ""):
            raise ShopError("Choose a valid pickup point.")
        else:
            legacy_address = (settings_obj.collection_address or "").strip()
            if legacy_address:
                pickup_point_name = "Pickup point"
                pickup_point_address = legacy_address
                pickup_point_hours = (settings_obj.collection_hours or "")[:200]
    if method == Order.FulfilmentMethod.DELIVERY:
        if not settings_obj.delivery_enabled:
            raise ShopError("Delivery is not available. Choose collection instead.")
        raw_area_id = customer.get("delivery_area_id") or customer.get("deliveryAreaId")
        active_areas = list(DeliveryArea.objects.filter(is_active=True))
        if active_areas:
            try:
                area_id = int(raw_area_id) if raw_area_id not in (None, "") else None
            except (TypeError, ValueError):
                area_id = None
            chosen_area = next((area for area in active_areas if area.pk == area_id), None)
            if chosen_area is None:
                raise ShopError("Choose a delivery area.")
            delivery_fee = _whole_shillings(chosen_area.fee or Decimal("0"))
            delivery_area_name = chosen_area.name[:150]
            delivery_area_estimated_time = (chosen_area.estimated_time or "")[:120]
            delivery_area_fee = delivery_fee
        else:
            if raw_area_id not in (None, ""):
                raise ShopError("Choose a valid delivery area.")
            delivery_fee = _whole_shillings(settings_obj.delivery_fee or Decimal("0"))
        threshold = settings_obj.free_delivery_threshold
        if threshold is not None and subtotal >= threshold:
            delivery_fee = Decimal("0")
            delivery_area_fee = delivery_fee

    total = subtotal + delivery_fee
    if total <= 0:
        raise ShopError("This order total is not valid for payment.")
    try:
        amount_subunits = amount_to_paystack_subunits(total, "KES")
    except PaystackError:
        raise ShopError("This order total is not supported by the payment provider.") from None

    reference = generate_internal_reference(prefix="ORD")
    order = Order.objects.create(
        order_number=next_order_number(now),
        reader=reader,
        status=Order.Status.PENDING,
        fulfilment_method=method,
        customer_name=name[:150],
        phone=phone[:40],
        email=email,
        note=note,
        delivery_address=address[:255],
        delivery_city=city[:120],
        delivery_region=region[:120],
        pickup_point_name=pickup_point_name,
        pickup_point_address=pickup_point_address,
        pickup_point_hours=pickup_point_hours,
        pickup_point_phone=pickup_point_phone,
        delivery_area_name=delivery_area_name,
        delivery_area_estimated_time=delivery_area_estimated_time,
        delivery_area_fee=delivery_area_fee,
        subtotal=subtotal,
        delivery_fee=delivery_fee,
        total=total,
        currency="KES",
        payment_reference=reference,
        collection_code=generate_collection_code(),
        short_code=generate_short_code(Order),
        reservation_expires_at=now + timedelta(minutes=RESERVATION_MINUTES),
    )
    OrderItem.objects.bulk_create(
        [OrderItem(order=order, **values) for values in order_values]
    )
    payment = PaymentTransaction.objects.create(
        reader=reader,
        amount=total,
        currency="KES",
        transaction_type=PaymentTransaction.TransactionType.PRODUCT_PURCHASE,
        status=PaymentTransaction.Status.PENDING,
        internal_reference=reference,
        related_shop_order=order,
        metadata={
            "transaction_type": "shop_order",
            "order_id": order.pk,
            "order_number": order.order_number,
        },
    )
    return order, payment, amount_subunits, reference


@transaction.atomic
def fail_pending_shop_order(payment):
    payment = PaymentTransaction.objects.select_for_update().get(pk=payment.pk)
    if payment.status in (
        PaymentTransaction.Status.PENDING,
        PaymentTransaction.Status.MISMATCH,
    ):
        payment.status = PaymentTransaction.Status.FAILED
        payment.save(update_fields=("status", "updated_at"))
    order = Order.objects.select_for_update().filter(pk=payment.related_shop_order_id).first()
    if order is not None and order.status == Order.Status.PENDING:
        order.status = Order.Status.CANCELLED
        order.status_note = "Payment was not completed."
        order.reservation_expires_at = None
        order.save(
            update_fields=("status", "status_note", "reservation_expires_at", "updated_at")
        )
    return payment


def _decrement_stock(item: OrderItem) -> bool:
    if item.variant_id:
        variant = ProductVariant.objects.select_for_update().get(pk=item.variant_id)
        if variant.stock_quantity is not None:
            updated = ProductVariant.objects.filter(
                pk=variant.pk, stock_quantity__gte=item.quantity
            ).update(
                stock_quantity=F("stock_quantity") - item.quantity,
                product=F("product"),
            )
            return updated == 1
    product = Product.objects.select_for_update().get(pk=item.product_id)
    if product.stock_quantity is None:
        return True
    updated = Product.objects.filter(
        pk=product.pk, stock_quantity__gte=item.quantity
    ).update(stock_quantity=F("stock_quantity") - item.quantity)
    return updated == 1


@transaction.atomic
def activate_shop_order_from_transaction(payment):
    payment = PaymentTransaction.objects.select_for_update().get(pk=payment.pk)
    if payment.status != PaymentTransaction.Status.SUCCESSFUL:
        raise ShopPaymentStateError
    if not payment.related_shop_order_id:
        raise ShopPaymentStateError
    order = (
        Order.objects.select_for_update()
        .prefetch_related("items")
        .get(pk=payment.related_shop_order_id)
    )
    if order.reader_id != payment.reader_id:
        raise ShopPaymentStateError
    already_fulfilled = (
        Order.Status.PAID,
        Order.Status.CONFIRMED,
        Order.Status.READY,
        Order.Status.OUT_FOR_DELIVERY,
        Order.Status.COLLECTED,
        Order.Status.DELIVERED,
        Order.Status.NEEDS_ATTENTION,
    )
    if order.status in already_fulfilled:
        return order, False
    if order.status != Order.Status.PENDING:
        raise ShopPaymentStateError

    shortage = False
    items = list(order.items.order_by("product_id", "pk"))
    for item in sorted(items, key=lambda row: (row.product_id, row.variant_id or 0)):
        try:
            if not _decrement_stock(item):
                shortage = True
                break
        except Product.DoesNotExist:
            shortage = True
            break

    order.reservation_expires_at = None
    if shortage:
        order.status = Order.Status.NEEDS_ATTENTION
        order.status_note = "Paid, but stock was not enough. Contact the customer directly to resolve."
        order.save(
            update_fields=("status", "status_note", "reservation_expires_at", "updated_at")
        )
        return order, True
    order.status = Order.Status.PAID
    order.paid_at = payment.confirmed_at or timezone.now()
    order.payment_reference = payment.internal_reference
    order.save(
        update_fields=(
            "status",
            "paid_at",
            "payment_reference",
            "reservation_expires_at",
            "updated_at",
        )
    )
    return order, True


def send_order_receipt(order: Order) -> bool:
    """Send one plain-text receipt. Failures never block fulfilment."""
    try:
        if not order.email:
            return False
        settings_obj = ShopSettings.load()
        lines = [
            f"Thank you for your order from The Journal.",
            "",
            f"Order number: {order.order_number}",
            f"Collection code: {format_short_code(order.short_code) if order.short_code else order.collection_code}",
            "",
        ]
        for item in order.items.all():
            label = item.product_name + (f" ({item.variant_name})" if item.variant_name else "")
            lines.append(f"{item.quantity} x {label}: KES {int(item.line_total):,}")
        lines.append("")
        lines.append(f"Subtotal: KES {int(order.subtotal):,}")
        if order.delivery_fee:
            lines.append(f"Delivery: KES {int(order.delivery_fee):,}")
        lines.append(f"Total: KES {int(order.total):,}")
        lines.append("")
        lines.append(f"You will receive a confirmation from us {settings_obj.confirmation_time_message}.")
        if order.fulfilment_method == Order.FulfilmentMethod.COLLECTION:
            lines.append("")
            lines.append("Collection details:")
            if order.pickup_point_name:
                lines.append(f"Pickup point: {order.pickup_point_name}")
            address_text = order.pickup_point_address or settings_obj.collection_address
            if address_text:
                lines.append(address_text)
            hours_text = order.pickup_point_hours or settings_obj.collection_hours
            if hours_text:
                lines.append(hours_text)
            if order.pickup_point_phone:
                lines.append(f"Phone: {order.pickup_point_phone}")
            if settings_obj.instructions:
                lines.append(settings_obj.instructions)
        else:
            lines.append("")
            if order.delivery_area_name:
                lines.append(f"Delivery area: {order.delivery_area_name}")
            if order.delivery_area_estimated_time:
                lines.append(f"Estimated delivery: {order.delivery_area_estimated_time}")
            lines.append("Delivery to: " + (", ".join(
                part for part in (order.delivery_address, order.delivery_city, order.delivery_region) if part
            ) or "address to be arranged"))
        return run_email_safely(
            lambda: send_mail(
                f"Your order {order.order_number} — The Journal",
                "\n".join(lines),
                settings.DEFAULT_FROM_EMAIL,
                [order.email],
                fail_silently=False,
            ),
            context=f"order receipt {order.order_number}",
        )
    except Exception:
        logger.warning("Order receipt email failed for order %s", order.order_number)
        return False


@transaction.atomic
def process_verified_shop_order(reference, provider_verification=None, *, reader_id=None):
    payment = (
        PaymentTransaction.objects.select_for_update()
        .filter(internal_reference=reference)
        .first()
    )
    if payment is None or (reader_id is not None and payment.reader_id != reader_id):
        raise PaymentTransaction.DoesNotExist
    if (
        payment.transaction_type != PaymentTransaction.TransactionType.PRODUCT_PURCHASE
        or payment.related_shop_order_id is None
    ):
        raise ShopPaymentStateError
    if payment.status in (
        PaymentTransaction.Status.FAILED,
        PaymentTransaction.Status.REFUNDED,
    ):
        raise ShopPaymentStateError
    if not payment.external_reference or payment.external_reference != payment.internal_reference:
        raise ShopPaymentVerificationError

    if provider_verification is not None:
        if provider_verification.status != "success":
            raise ShopPaymentVerificationError
        try:
            expected_amount = amount_to_paystack_subunits(payment.amount, payment.currency)
        except PaystackError:
            raise ShopPaymentVerificationError from None
        if (
            provider_verification.reference != payment.external_reference
            or provider_verification.amount != expected_amount
            or provider_verification.currency != payment.currency.strip().upper()
        ):
            raise ShopPaymentVerificationError
    elif payment.status != PaymentTransaction.Status.SUCCESSFUL:
        raise ShopPaymentVerificationError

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
                shop_order_id=payment.related_shop_order_id,
                provider_fees=fees,
            )
        )
    order, should_send_receipt = activate_shop_order_from_transaction(payment)
    if should_send_receipt:
        send_order_receipt(order)
        from .shop_notifications import notify_owner_new_order

        notify_owner_new_order(order)
    return order


ALLOWED_TRANSITIONS = {
    Order.Status.PENDING: {Order.Status.CANCELLED},
    Order.Status.PAID: {
        Order.Status.CONFIRMED,
        Order.Status.READY,
        Order.Status.OUT_FOR_DELIVERY,
        Order.Status.COLLECTED,
        Order.Status.DELIVERED,
    },
    Order.Status.CONFIRMED: {
        Order.Status.READY,
        Order.Status.OUT_FOR_DELIVERY,
        Order.Status.COLLECTED,
        Order.Status.DELIVERED,
    },
    Order.Status.READY: {
        Order.Status.COLLECTED,
        Order.Status.DELIVERED,
    },
    Order.Status.OUT_FOR_DELIVERY: {
        Order.Status.DELIVERED,
        Order.Status.COLLECTED,
    },
    Order.Status.NEEDS_ATTENTION: set(),
    Order.Status.COLLECTED: set(),
    Order.Status.DELIVERED: set(),
    Order.Status.CANCELLED: set(),
}


@transaction.atomic
def transition_order(order_id, next_status, note=""):
    order = Order.objects.select_for_update().get(pk=order_id)
    next_status = str(next_status or "").upper()
    if next_status not in Order.Status.values:
        raise OrderTransitionError("Choose a valid order status.")
    if next_status == Order.Status.CANCELLED and order.status != Order.Status.PENDING:
        raise OrderTransitionError("Only unpaid orders can be cancelled.")
    if next_status not in ALLOWED_TRANSITIONS.get(order.status, set()):
        raise OrderTransitionError(
            f"An order that is {order.get_status_display().lower()} cannot change to {Order.Status(next_status).label.lower()}."
        )
    now = timezone.now()
    order.status = next_status
    update_fields = ["status", "updated_at"]
    if note:
        order.status_note = str(note)[:500]
        update_fields.append("status_note")
    if next_status == Order.Status.CONFIRMED:
        order.confirmed_at = now
        update_fields.append("confirmed_at")
        if order.reader_id:
            from apps.core.notifications import notify_user_id

            notify_user_id(
                order.reader_id,
                "ORDER_CONFIRMED",
                f"Your order {order.order_number} is confirmed.",
                "/account?tab=orders",
            )
        from .shop_notifications import send_order_confirmation

        send_order_confirmation(order)
    elif next_status == Order.Status.READY:
        order.ready_at = now
        update_fields.append("ready_at")
        if order.reader_id:
            from apps.core.notifications import notify_user_id

            message = (
                f"Your order {order.order_number} is out for delivery."
                if order.fulfilment_method == Order.FulfilmentMethod.DELIVERY
                else f"Your order {order.order_number} is ready for pickup."
            )
            notify_user_id(
                order.reader_id,
                "ORDER_READY",
                message,
                "/account?tab=orders",
            )
        from .shop_notifications import send_order_ready

        try:
            send_order_ready(order)
        except Exception:
            logger.warning("Order ready email failed for %s", order.order_number)
    elif next_status == Order.Status.OUT_FOR_DELIVERY:
        if order.reader_id:
            from apps.core.notifications import notify_user_id

            notify_user_id(
                order.reader_id,
                "ORDER_READY",
                f"Your order {order.order_number} is out for delivery.",
                "/account?tab=orders",
            )
    elif next_status in (Order.Status.COLLECTED, Order.Status.DELIVERED):
        order.completed_at = now
        update_fields.append("completed_at")
    order.save(update_fields=update_fields)
    return order


@transaction.atomic
def collect_order_by_code(raw_code):
    """Find an order by collection code or order number and mark it collected."""
    code = re.sub(r"\s+", "", str(raw_code or "")).upper()
    if not code:
        raise OrderCollectionError("Enter the collection code or order number.")
    order = (
        Order.objects.select_for_update()
        .filter(collection_code=code)
        .first()
    )
    if order is None:
        order = Order.objects.select_for_update().filter(short_code=code).first()
    if order is None:
        order = (
            Order.objects.select_for_update()
            .filter(order_number__iexact=code)
            .first()
        )
    if order is None:
        raise OrderCollectionError("No order matches that collection code or order number.")
    if order.status == Order.Status.COLLECTED or order.status == Order.Status.DELIVERED:
        when = order.completed_at or order.updated_at
        raise OrderCollectionError(
            f"This order was already collected at {when.astimezone(NAIROBI).strftime('%d %b %Y, %H:%M')}."
        )
    if order.status not in (
        Order.Status.PAID,
        Order.Status.CONFIRMED,
        Order.Status.READY,
    ):
        raise OrderCollectionError(
            f"Order {order.order_number} is {order.get_status_display().lower()} and cannot be handed over."
        )
    order.status = Order.Status.COLLECTED
    order.completed_at = timezone.now()
    order.save(update_fields=("status", "completed_at", "updated_at"))
    return order


def low_stock_products(threshold=None):
    settings_obj = ShopSettings.load()
    if threshold is None:
        threshold = settings_obj.low_stock_threshold
    products = Product.objects.filter(
        status=Product.Status.PUBLISHED,
        product_type=Product.ProductType.PHYSICAL,
        stock_quantity__isnull=False,
        stock_quantity__lte=threshold,
    ).order_by("stock_quantity", "name")
    return products


def sanitize_cart_items(raw_items):
    """Normalise a saved cart for storage. Invalid entries are dropped."""
    if not isinstance(raw_items, list):
        return []
    cleaned = []
    seen = set()
    for entry in raw_items[:50]:
        if not isinstance(entry, dict):
            continue
        try:
            product_id = int(entry.get("productId", entry.get("product_id")))
            variant_id = entry.get("variantId", entry.get("variant_id"))
            variant_id = int(variant_id) if variant_id not in (None, "") else None
            quantity = int(entry.get("quantity", 1))
        except (TypeError, ValueError):
            continue
        if product_id < 1:
            continue
        quantity = max(1, min(20, quantity))
        key = (product_id, variant_id)
        if key in seen:
            continue
        seen.add(key)
        name = str(entry.get("name", ""))[:255]
        variant_name = str(entry.get("variantName", entry.get("variant_name", "")))[:180]
        slug = str(entry.get("slug", ""))[:255]
        image_url = str(entry.get("imageUrl", entry.get("image_url", "")))[:500]
        price = entry.get("price", 0)
        try:
            price = float(Decimal(str(price)))
        except (InvalidOperation, TypeError, ValueError):
            price = 0.0
        if not name:
            continue
        stock = entry.get("stock", entry.get("stock_quantity"))
        try:
            stock = int(stock) if stock is not None else None
        except (TypeError, ValueError):
            stock = None
        cleaned.append(
            {
                "productId": product_id,
                "variantId": variant_id,
                "slug": slug,
                "name": name,
                "variantName": variant_name,
                "price": max(0.0, price),
                "imageUrl": image_url,
                "quantity": quantity,
                "stock": stock,
            }
        )
    return cleaned


@transaction.atomic
def save_reader_cart(reader, raw_items):
    from .models import SavedCart

    items = sanitize_cart_items(raw_items)
    cart, _created = SavedCart.objects.get_or_create(reader=reader)
    cart.items = items
    cart.save(update_fields=("items", "updated_at"))
    return cart


def load_reader_cart(reader):
    from .models import SavedCart

    cart = SavedCart.objects.filter(reader=reader).first()
    return sanitize_cart_items(cart.items) if cart else []


def find_order_by_code(raw_code):
    """Return an order for the collect screen without changing it."""
    code = re.sub(r"\s+", "", str(raw_code or "")).upper()
    if not code:
        raise OrderCollectionError("Enter the collection code or order number.")
    order = Order.objects.prefetch_related("items").filter(collection_code=code).first()
    if order is None:
        order = Order.objects.prefetch_related("items").filter(short_code=code).first()
    if order is None:
        order = Order.objects.prefetch_related("items").filter(order_number__iexact=code).first()
    if order is None:
        raise OrderCollectionError("No order matches that collection code or order number.")
    return order
