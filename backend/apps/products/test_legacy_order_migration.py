from datetime import timedelta
from decimal import Decimal
from importlib import import_module

from django.apps import apps
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import User
from apps.memberships.models import PaymentTransaction
from .models import Order, OrderItem, Product, ProductOrder


class LegacyOrderBackfillTests(TestCase):
    def test_legacy_order_is_copied_once_and_preserved(self):
        migration = import_module(
            "apps.products.migrations.0005_backfill_legacy_product_orders"
        )
        reader = User.objects.create_user(
            email="legacy-buyer@example.test",
            password="Reader-pass-123!",
            display_name="Legacy Buyer",
        )
        product = Product.objects.create(
            name="Legacy Tote",
            slug="legacy-tote",
            product_type=Product.ProductType.PHYSICAL,
            price=Decimal("1200.00"),
            currency="KES",
            stock_quantity=5,
            status=Product.Status.PUBLISHED,
            published_at=timezone.now(),
        )
        created = timezone.now() - timedelta(days=45)
        legacy = ProductOrder.objects.create(
            reader=reader,
            product=product,
            product_name="Legacy Tote",
            product_type=Product.ProductType.PHYSICAL,
            quantity=2,
            unit_price=Decimal("1200.00"),
            amount=Decimal("2400.00"),
            currency="KES",
            status=ProductOrder.Status.SUCCESSFUL,
            transaction_reference="OLD-PRODUCT-REF-1",
            recipient_name="Legacy Buyer",
            phone="0712345678",
            address_line_1="12 River Road",
            city="Nairobi",
            region="Nairobi",
            purchased_at=created,
        )
        ProductOrder.objects.filter(pk=legacy.pk).update(created_at=created)
        payment = PaymentTransaction.objects.create(
            reader=reader,
            amount=Decimal("2400.00"),
            currency="KES",
            transaction_type=PaymentTransaction.TransactionType.PRODUCT_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="OLD-PRODUCT-REF-1",
            external_reference="OLD-PRODUCT-REF-1",
            related_product_order=legacy,
        )

        migration.backfill_legacy_orders(apps, None)
        migration.backfill_legacy_orders(apps, None)

        self.assertTrue(ProductOrder.objects.filter(pk=legacy.pk).exists())
        orders = Order.objects.filter(order_number=f"LEGACY-{legacy.pk:06d}")
        self.assertEqual(orders.count(), 1)
        order = orders.get()
        self.assertEqual(order.reader_id, reader.pk)
        self.assertEqual(order.status, Order.Status.PAID)
        self.assertEqual(order.total, Decimal("2400.00"))
        self.assertEqual(order.fulfilment_method, Order.FulfilmentMethod.DELIVERY)
        self.assertEqual(order.payment_reference, "OLD-PRODUCT-REF-1")
        self.assertEqual(order.created_at.date(), created.date())
        self.assertEqual(order.items.count(), 1)
        item = order.items.get()
        self.assertEqual(item.product_id, product.pk)
        self.assertEqual(item.quantity, 2)
        self.assertEqual(item.line_total, Decimal("2400.00"))
        payment.refresh_from_db()
        self.assertEqual(payment.related_shop_order_id, order.pk)
        reader_client = self.client
        reader_client.force_login(reader)
        response = reader_client.get("/api/v1/shop/me/orders/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row["order_number"] for row in response.json()],
            [f"LEGACY-{legacy.pk:06d}"],
        )
