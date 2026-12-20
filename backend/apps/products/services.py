from datetime import timedelta
from decimal import Decimal

from django.contrib.contenttypes.models import ContentType
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.memberships.models import Entitlement, PaymentTransaction
from apps.memberships.paystack import PaystackError, amount_to_paystack_subunits
from apps.memberships.services import (
    VerifiedPaymentConfirmation,
    confirm_payment_transaction,
    generate_internal_reference,
)

from .models import Product, ProductOrder

RESERVATION_MINUTES = 30


class ProductCheckoutError(ValueError):
    pass


class ProductNotFound(ProductCheckoutError):
    pass


class ProductUnavailable(ProductCheckoutError):
    pass


class ProductOutOfStock(ProductCheckoutError):
    pass


class ProductAlreadyPending(ProductCheckoutError):
    def __init__(self, reference):
        super().__init__("A product order is already pending.")
        self.reference = reference


class ProductPaymentStateError(ValueError):
    pass


class ProductPaymentVerificationError(ValueError):
    pass


def active_quantity(order):
    if order.status == ProductOrder.Status.SUCCESSFUL:
        return order.quantity
    return 0


def reserved_quantity(product, at=None):
    at = at or timezone.now()
    total = product.orders.filter(
        status=ProductOrder.Status.PENDING,
        reservation_expires_at__gt=at,
    ).aggregate(total=Sum("quantity"))["total"]
    return total or 0


def available_stock(product):
    if product.stock_quantity is None:
        return None
    return max(0, product.stock_quantity - reserved_quantity(product))


def sync_product_entitlement(order, payment=None):
    if order.status != ProductOrder.Status.SUCCESSFUL:
        Entitlement.objects.filter(
            reader=order.reader,
            source_transaction__related_product_order=order,
        ).update(status=Entitlement.Status.REVOKED, updated_at=timezone.now())
        return None
    content_type = ContentType.objects.get_for_model(Product)
    existing = Entitlement.objects.filter(
        reader=order.reader,
        kind=Entitlement.Kind.PRODUCT,
        content_type=content_type,
        object_id=order.product_id,
        status=Entitlement.Status.ACTIVE,
    ).first()
    if existing:
        return existing
    return Entitlement.objects.create(
        reader=order.reader,
        kind=Entitlement.Kind.PRODUCT,
        status=Entitlement.Status.ACTIVE,
        source_transaction=payment,
        content_type=content_type,
        object_id=order.product_id,
        starts_at=order.purchased_at or timezone.now(),
    )


@transaction.atomic
def checkout_product(reader, product_id, quantity=1, delivery=None):
    delivery = delivery or {}
    try:
        product = Product.objects.select_for_update().get(pk=product_id)
    except Product.DoesNotExist:
        raise ProductNotFound from None
    now = timezone.now()
    if (
        product.status != Product.Status.PUBLISHED
        or product.published_at is None
        or product.published_at > now
        or product.availability != Product.Availability.AVAILABLE
    ):
        raise ProductUnavailable
    if product.product_type not in (
        Product.ProductType.PHYSICAL,
        Product.ProductType.DIGITAL,
    ):
        raise ProductUnavailable
    if quantity < 1 or quantity > 25:
        raise ProductCheckoutError("Choose a quantity between 1 and 25.")
    if product.product_type == Product.ProductType.DIGITAL and quantity != 1:
        raise ProductCheckoutError("Digital products are limited to one copy per order.")
    if product.product_type == Product.ProductType.DIGITAL:
        if not product.digital_delivery_url:
            raise ProductUnavailable
    else:
        required = ("recipient_name", "phone", "address_line_1", "city", "country")
        if any(not str(delivery.get(field, "")).strip() for field in required):
            raise ProductCheckoutError(
                "Enter the recipient name, phone, street address, city and country."
            )
        if product.stock_quantity is None or product.stock_quantity < (
            quantity + reserved_quantity(product, now)
        ):
            raise ProductOutOfStock

    pending = product.orders.filter(
        reader=reader,
        status=ProductOrder.Status.PENDING,
        reservation_expires_at__gt=now,
    ).first()
    if pending:
        raise ProductAlreadyPending(pending.transaction_reference)

    currency = product.currency.strip().upper()
    amount = (product.price * quantity).quantize(Decimal("0.01"))
    reference = generate_internal_reference(prefix="PRD")
    order_values = {
        "reader": reader,
        "product": product,
        "product_name": product.name,
        "product_type": product.product_type,
        "quantity": quantity,
        "unit_price": product.price,
        "amount": amount,
        "currency": currency,
    }
    if product.product_type == Product.ProductType.PHYSICAL:
        for field in (
            "recipient_name",
            "phone",
            "address_line_1",
            "address_line_2",
            "city",
            "region",
            "postal_code",
            "country",
        ):
            order_values[field] = str(delivery.get(field, "")).strip()[:255]

    if amount == 0:
        order = ProductOrder.objects.create(
            transaction_reference=generate_internal_reference(prefix="PRDFREE"),
            status=ProductOrder.Status.SUCCESSFUL,
            purchased_at=now,
            reservation_expires_at=None,
            **order_values,
        )
        if product.product_type == Product.ProductType.PHYSICAL:
            product.stock_quantity -= quantity
            product.save(update_fields=("stock_quantity", "updated_at"))
        sync_product_entitlement(order)
        return order, None, None, None

    try:
        amount_subunits = amount_to_paystack_subunits(amount, currency)
    except PaystackError:
        raise ProductCheckoutError("This product price or currency is not supported.") from None

    order = ProductOrder.objects.create(
        transaction_reference=reference,
        status=ProductOrder.Status.PENDING,
        reservation_expires_at=now + timedelta(minutes=RESERVATION_MINUTES),
        **order_values,
    )
    payment = PaymentTransaction.objects.create(
        reader=reader,
        amount=amount,
        currency=currency,
        transaction_type=PaymentTransaction.TransactionType.PRODUCT_PURCHASE,
        status=PaymentTransaction.Status.PENDING,
        internal_reference=reference,
        related_product_order=order,
        metadata={
            "transaction_type": "product_purchase",
            "product_id": product.pk,
            "product_order_id": order.pk,
        },
    )
    return order, payment, amount_subunits, reference


@transaction.atomic
def fail_pending_product_order(payment_id):
    payment = PaymentTransaction.objects.select_for_update().get(pk=payment_id)
    if payment.related_shop_order_id is not None:
        from .shop_services import fail_pending_shop_order

        return fail_pending_shop_order(payment)
    if payment.transaction_type != PaymentTransaction.TransactionType.PRODUCT_PURCHASE:
        raise ProductPaymentStateError
    if payment.status == PaymentTransaction.Status.PENDING:
        payment.status = PaymentTransaction.Status.FAILED
        payment.save(update_fields=("status", "updated_at"))
        order = payment.related_product_order
        if order and order.status == ProductOrder.Status.PENDING:
            order.status = ProductOrder.Status.FAILED
            order.reservation_expires_at = None
            order.save(update_fields=("status", "reservation_expires_at", "updated_at"))
    return payment


@transaction.atomic
def activate_product_order_from_transaction(payment):
    payment = PaymentTransaction.objects.select_for_update().get(pk=payment.pk)
    if payment.status != PaymentTransaction.Status.SUCCESSFUL:
        raise ProductPaymentStateError
    if payment.transaction_type != PaymentTransaction.TransactionType.PRODUCT_PURCHASE:
        raise ProductPaymentStateError
    if not payment.related_product_order_id:
        raise ProductPaymentStateError
    order = ProductOrder.objects.select_for_update().get(pk=payment.related_product_order_id)
    if order.reader_id != payment.reader_id:
        raise ProductPaymentStateError
    if order.status == ProductOrder.Status.SUCCESSFUL:
        sync_product_entitlement(order, payment)
        return order
    if order.status != ProductOrder.Status.PENDING:
        raise ProductPaymentStateError
    product = Product.objects.select_for_update().get(pk=order.product_id)
    if product.product_type == Product.ProductType.PHYSICAL:
        if product.stock_quantity is None or product.stock_quantity < order.quantity:
            raise ProductOutOfStock
        product.stock_quantity -= order.quantity
        product.save(update_fields=("stock_quantity", "updated_at"))
    order.status = ProductOrder.Status.SUCCESSFUL
    order.purchased_at = payment.confirmed_at or timezone.now()
    order.reservation_expires_at = None
    order.save(update_fields=("status", "purchased_at", "reservation_expires_at", "updated_at"))
    sync_product_entitlement(order, payment)
    return order


@transaction.atomic
def process_verified_product_order(reference, provider_verification=None, *, reader_id=None):
    payment = (
        PaymentTransaction.objects.select_for_update()
        .filter(internal_reference=reference)
        .first()
    )
    if payment is None or (reader_id is not None and payment.reader_id != reader_id):
        raise PaymentTransaction.DoesNotExist
    if payment.related_shop_order_id is not None:
        from .shop_services import process_verified_shop_order

        return process_verified_shop_order(
            reference, provider_verification, reader_id=reader_id
        )
    if (
        payment.transaction_type != PaymentTransaction.TransactionType.PRODUCT_PURCHASE
        or payment.related_product_order_id is None
    ):
        raise ProductPaymentStateError
    if payment.status in (
        PaymentTransaction.Status.FAILED,
        PaymentTransaction.Status.REFUNDED,
    ):
        raise ProductPaymentStateError
    if not payment.external_reference or payment.external_reference != payment.internal_reference:
        raise ProductPaymentVerificationError

    if provider_verification is not None:
        if provider_verification.status != "success":
            raise ProductPaymentVerificationError
        try:
            expected_amount = amount_to_paystack_subunits(payment.amount, payment.currency)
        except PaystackError:
            raise ProductPaymentVerificationError from None
        expected_email = payment.reader.email.strip().casefold()
        if (
            provider_verification.reference != payment.external_reference
            or provider_verification.amount != expected_amount
            or provider_verification.currency != payment.currency.strip().upper()
            or (
                provider_verification.customer_email is not None
                and provider_verification.customer_email.strip().casefold()
                != expected_email
            )
        ):
            raise ProductPaymentVerificationError
    elif payment.status != PaymentTransaction.Status.SUCCESSFUL:
        raise ProductPaymentVerificationError

    if payment.status == PaymentTransaction.Status.PENDING:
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
                product_order_id=payment.related_product_order_id,
                provider_fees=fees,
            )
        )
    return activate_product_order_from_transaction(payment)
