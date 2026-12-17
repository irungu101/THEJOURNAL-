import hashlib
import hmac
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.task41_postgres_settings")

import django  # noqa: E402

django.setup()

from django.core.management import call_command  # noqa: E402
from django.db import close_old_connections, connection, transaction  # noqa: E402
from django.test import RequestFactory, override_settings  # noqa: E402
from django.utils import timezone  # noqa: E402

from apps.accounts.models import User  # noqa: E402
from apps.events.models import (  # noqa: E402
    Event,
    EventSettlement,
    EventTicketOrder,
    IssuedTicket,
    TicketType,
)
from apps.events.services import (  # noqa: E402
    TicketSoldOut,
    checkout_ticket,
    process_verified_event_ticket_order,
)
from apps.memberships.models import Entitlement, PaymentTransaction  # noqa: E402
from apps.memberships.paystack import PaystackVerification  # noqa: E402
from apps.memberships.payment_views import paystack_webhook  # noqa: E402
from apps.products.models import Product, ProductOrder  # noqa: E402
from apps.products.services import (  # noqa: E402
    ProductOutOfStock,
    checkout_product,
    process_verified_product_order,
)

WEBHOOK_SETTINGS = {
    "PAYSTACK_PUBLIC_KEY": "pk_test_task41",
    "PAYSTACK_SECRET_KEY": "sk_test_task41",
    "PAYSTACK_BASE_URL": "https://api.paystack.co",
}


def signature(raw_body):
    return hmac.new(
        b"sk_test_task41", raw_body, hashlib.sha512
    ).hexdigest()


def assert_isolated_database():
    settings = connection.settings_dict
    if (
        settings["NAME"] != "creator_task41"
        or settings["HOST"] != "127.0.0.1"
        or str(settings["PORT"]) != "55432"
    ):
        raise RuntimeError("Refusing to run outside the isolated Task 41 database.")
    with connection.cursor() as cursor:
        cursor.execute("select current_database(), version()")
        name, version = cursor.fetchone()
    print(f"DATABASE={name}")
    print(f"VERSION={version}")


def create_users():
    owner = User.objects.create_user(
        email="task41-owner@example.test",
        password="Task41-owner-password-123!",
        display_name="Task 41 Owner",
        role=User.Role.CREATOR,
    )
    readers = [
        User.objects.create_user(
            email=f"task41-reader-{index}@example.test",
            password="Task41-reader-password-123!",
            display_name=f"Task 41 Reader {index}",
        )
        for index in range(1, 5)
    ]
    return owner, readers


def test_row_lock(product):
    locked = threading.Event()
    release = threading.Event()

    def holder():
        close_old_connections()
        try:
            with transaction.atomic():
                Product.objects.select_for_update().get(pk=product.pk)
                locked.set()
                release.wait(timeout=10)
        finally:
            close_old_connections()

    def waiter():
        close_old_connections()
        try:
            locked.wait(timeout=10)
            started = time.monotonic()
            with transaction.atomic():
                Product.objects.select_for_update().get(pk=product.pk)
            return time.monotonic() - started
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as executor:
        holder_future = executor.submit(holder)
        waiter_future = executor.submit(waiter)
        if not locked.wait(timeout=10):
            raise AssertionError("Row lock was not acquired.")
        time.sleep(0.5)
        release.set()
        elapsed = waiter_future.result(timeout=10)
        holder_future.result(timeout=10)
    if elapsed < 0.3:
        raise AssertionError(f"Expected row lock wait, got {elapsed:.3f}s")
    print(f"ROW_LOCK_WAIT_SECONDS={elapsed:.3f}")


def test_concurrent_product_checkout(readers):
    product = Product.objects.create(
        name="Task 41 limited print",
        slug="task41-limited-print",
        product_type=Product.ProductType.PHYSICAL,
        price=Decimal("1250.00"),
        currency="KES",
        stock_quantity=1,
        status=Product.Status.PUBLISHED,
        published_at=timezone.now(),
    )
    barrier = threading.Barrier(2)

    def attempt(reader):
        close_old_connections()
        try:
            barrier.wait(timeout=10)
            order, payment, _, _ = checkout_product(
                reader,
                product.pk,
                1,
                {
                    "recipient_name": "Task 41 Reader",
                    "phone": "+254700000001",
                    "address_line_1": "1 Test Street",
                    "city": "Nairobi",
                    "country": "Kenya",
                },
            )
            return ("ok", order.pk)
        except ProductOutOfStock:
            return ("out_of_stock", None)
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(attempt, readers[:2]))
    successes = [result for result in results if result[0] == "ok"]
    failures = [result for result in results if result[0] == "out_of_stock"]
    if len(successes) != 1 or len(failures) != 1:
        raise AssertionError(f"Unexpected concurrent product results: {results}")
    if ProductOrder.objects.filter(product=product).count() != 1:
        raise AssertionError("Expected exactly one pending product order.")
    product.refresh_from_db()
    if product.stock_quantity != 1:
        raise AssertionError("Stock must not decrement before verified payment.")
    print("CONCURRENT_PRODUCT_CHECKOUT=PASS")


def test_concurrent_ticket_checkout(readers):
    now = timezone.now()
    event = Event.objects.create(
        title="Task 41 limited event",
        slug="task41-limited-event",
        delivery_mode=Event.DeliveryMode.ONLINE,
        start_at=now + timedelta(days=5),
        end_at=now + timedelta(days=5, hours=2),
        organizer_type=Event.OrganizerType.EXTERNAL,
        organizer_name="Task 41 Organiser",
        organizer_email="organiser@example.test",
        status=Event.Status.PUBLISHED,
        published_at=now,
    )
    ticket = TicketType.objects.create(
        event=event,
        name="Limited",
        price=Decimal("500.00"),
        currency="KES",
        quantity_available=1,
        sales_start_at=now - timedelta(days=1),
        sales_end_at=now + timedelta(days=4),
    )
    barrier = threading.Barrier(2)

    def attempt(reader):
        close_old_connections()
        try:
            barrier.wait(timeout=10)
            order, payment, _, _ = checkout_ticket(
                reader,
                ticket.pk,
                1,
                "Task 41 Holder",
                reader.email,
            )
            return ("ok", order.pk)
        except TicketSoldOut:
            return ("sold_out", None)
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(attempt, readers[2:4]))
    successes = [result for result in results if result[0] == "ok"]
    failures = [result for result in results if result[0] == "sold_out"]
    if len(successes) != 1 or len(failures) != 1:
        raise AssertionError(f"Unexpected concurrent ticket results: {results}")
    if EventTicketOrder.objects.filter(ticket_type=ticket).count() != 1:
        raise AssertionError("Expected exactly one pending ticket order.")
    print("CONCURRENT_TICKET_CHECKOUT=PASS")


def test_duplicate_product_webhook(readers):
    product = Product.objects.create(
        name="Task 41 webhook product",
        slug="task41-webhook-product",
        product_type=Product.ProductType.DIGITAL,
        price=Decimal("100.00"),
        currency="KES",
        digital_delivery_url="https://example.test/download/task41",
        status=Product.Status.PUBLISHED,
        published_at=timezone.now(),
    )
    reader = readers[0]
    order, payment, _, _ = checkout_product(reader, product.pk, 1)
    payment.external_reference = payment.internal_reference
    payment.save(update_fields=("external_reference", "updated_at"))
    body = json.dumps(
        {"event": "charge.success", "data": {"reference": payment.internal_reference}},
        separators=(",", ":"),
    ).encode("utf-8")
    header = signature(body)
    verification = PaystackVerification(
        status="success",
        reference=payment.external_reference,
        amount=10000,
        currency="KES",
        customer_email=reader.email,
        fees=150,
    )
    barrier = threading.Barrier(2)
    factory = RequestFactory()

    def verify_simultaneously(_reference):
        barrier.wait(timeout=10)
        return verification

    def deliver():
        close_old_connections()
        try:
            request = factory.post(
                "/api/v1/payments/webhook/",
                body,
                content_type="application/json",
                HTTP_X_PAYSTACK_SIGNATURE=header,
            )
            response = paystack_webhook(request)
            return (response.status_code, response.content.decode())
        finally:
            close_old_connections()

    with override_settings(**WEBHOOK_SETTINGS), patch(
        "apps.memberships.payment_views.verify_paystack_transaction",
        side_effect=verify_simultaneously,
    ):
        with ThreadPoolExecutor(max_workers=2) as executor:
            statuses = list(executor.map(lambda _: deliver(), range(2)))
    if [item[0] for item in statuses] != [200, 200]:
        raise AssertionError(f"Unexpected webhook statuses: {statuses}")
    order.refresh_from_db()
    payment.refresh_from_db()
    if order.status != ProductOrder.Status.SUCCESSFUL:
        raise AssertionError("Product order was not activated.")
    if payment.provider_fees != Decimal("1.50"):
        raise AssertionError("Provider fees were not stored once.")
    if Entitlement.objects.filter(
        reader=reader,
        kind=Entitlement.Kind.PRODUCT,
        object_id=product.pk,
        status=Entitlement.Status.ACTIVE,
    ).count() != 1:
        raise AssertionError("Expected exactly one product entitlement.")
    print("DUPLICATE_PRODUCT_WEBHOOK=PASS")


def test_duplicate_ticket_webhook(readers):
    now = timezone.now()
    event = Event.objects.create(
        title="Task 41 webhook event",
        slug="task41-webhook-event",
        delivery_mode=Event.DeliveryMode.ONLINE,
        start_at=now + timedelta(days=6),
        end_at=now + timedelta(days=6, hours=2),
        organizer_type=Event.OrganizerType.EXTERNAL,
        organizer_name="Task 41 Organiser",
        organizer_email="organiser@example.test",
        status=Event.Status.PUBLISHED,
        published_at=now,
    )
    ticket = TicketType.objects.create(
        event=event,
        name="Webhook",
        price=Decimal("500.00"),
        currency="KES",
        quantity_available=5,
        sales_start_at=now - timedelta(days=1),
        sales_end_at=now + timedelta(days=4),
    )
    reader = readers[1]
    order, payment, _, _ = checkout_ticket(
        reader, ticket.pk, 2, "Task 41 Holder", reader.email
    )
    payment.external_reference = payment.internal_reference
    payment.save(update_fields=("external_reference", "updated_at"))
    body = json.dumps(
        {"event": "charge.success", "data": {"reference": payment.internal_reference}},
        separators=(",", ":"),
    ).encode("utf-8")
    header = signature(body)
    verification = PaystackVerification(
        status="success",
        reference=payment.external_reference,
        amount=100000,
        currency="KES",
        customer_email=reader.email,
        fees=1500,
    )
    barrier = threading.Barrier(2)
    factory = RequestFactory()

    def verify_simultaneously(_reference):
        barrier.wait(timeout=10)
        return verification

    def deliver():
        close_old_connections()
        try:
            request = factory.post(
                "/api/v1/payments/webhook/",
                body,
                content_type="application/json",
                HTTP_X_PAYSTACK_SIGNATURE=header,
            )
            response = paystack_webhook(request)
            return (response.status_code, response.content.decode())
        finally:
            close_old_connections()

    with override_settings(**WEBHOOK_SETTINGS), patch(
        "apps.memberships.payment_views.verify_paystack_transaction",
        side_effect=verify_simultaneously,
    ):
        with ThreadPoolExecutor(max_workers=2) as executor:
            statuses = list(executor.map(lambda _: deliver(), range(2)))
    if [item[0] for item in statuses] != [200, 200]:
        raise AssertionError(f"Unexpected ticket webhook statuses: {statuses}")
    order.refresh_from_db()
    payment.refresh_from_db()
    settlement = EventSettlement.objects.get(event=event)
    if order.status != EventTicketOrder.Status.SUCCESSFUL:
        raise AssertionError("Ticket order was not activated.")
    if IssuedTicket.objects.filter(order=order).count() != 2:
        raise AssertionError("Expected exactly two issued tickets.")
    if Entitlement.objects.filter(
        reader=reader,
        kind=Entitlement.Kind.EVENT,
        object_id=event.pk,
        status=Entitlement.Status.ACTIVE,
    ).count() != 1:
        raise AssertionError("Expected exactly one event entitlement.")
    if settlement.gross_amount != Decimal("1000.00"):
        raise AssertionError("Settlement gross was not calculated once.")
    if settlement.provider_fees != Decimal("15.00"):
        raise AssertionError("Settlement provider fees were not calculated once.")
    print("DUPLICATE_TICKET_WEBHOOK=PASS")


def main():
    assert_isolated_database()
    call_command("flush", interactive=False, verbosity=0)
    owner, readers = create_users()
    product = Product.objects.create(
        name="Task 41 lock product",
        slug="task41-lock-product",
        product_type=Product.ProductType.PHYSICAL,
        price=Decimal("100.00"),
        currency="KES",
        stock_quantity=2,
        status=Product.Status.PUBLISHED,
        published_at=timezone.now(),
    )
    test_row_lock(product)
    test_concurrent_product_checkout(readers)
    test_concurrent_ticket_checkout(readers)
    test_duplicate_product_webhook(readers)
    test_duplicate_ticket_webhook(readers)
    print("ALL_POSTGRES_VERIFICATIONS=PASS")


if __name__ == "__main__":
    main()
