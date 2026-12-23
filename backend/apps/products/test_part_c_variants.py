from decimal import Decimal
from unittest.mock import patch

from django.test import Client, TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.core.models import SiteSettings
from apps.memberships.models import PaymentTransaction
from apps.products.models import Order, Product, ProductVariant, ShopSettings
from apps.products.shop_services import (
    ShopError,
    checkout_cart,
    process_verified_shop_order,
)


class ProductOptionsTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="opt-owner@example.com",
            password="Owner-pass-123!",
            username="opt_owner",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="opt-reader@example.com",
            password="Reader-pass-123!",
            username="opt_reader",
            display_name="Reader",
            role=User.Role.READER,
        )
        SiteSettings.load()
        ShopSettings.objects.update_or_create(
            pk=1, defaults={"collection_address": "Kenyatta Avenue", "collection_hours": "9-5"}
        )
        self.product = Product.objects.create(
            name="Shirt",
            slug="opt-shirt",
            price=Decimal("1500"),
            currency="KES",
            stock_quantity=10,
            status=Product.Status.PUBLISHED,
            published_at=timezone.now(),
        )
        self.client = Client()
        self.client.force_login(self.owner)

    def _checkout(self, items, customer=None):
        return checkout_cart(
            self.reader,
            items,
            customer or {"full_name": "Buyer", "phone": "0712345678"},
        )

    def _pay(self, order, payment):
        with patch("apps.products.shop_services.send_mail", return_value=1):
            payment.status = PaymentTransaction.Status.SUCCESSFUL
            payment.external_reference = payment.internal_reference
            payment.confirmed_at = timezone.now()
            payment.save(
                update_fields=["status", "external_reference", "confirmed_at", "updated_at"]
            )
            return process_verified_shop_order(order.payment_reference)

    def test_create_edit_and_delete_options_via_studio_api(self):
        create_response = self.client.post(
            "/api/v1/studio/products/",
            data={
                "name": "Shirt",
                "slug": "studio-shirt",
                "price": "1500.00",
                "currency": "KES",
                "status": "DRAFT",
                "variants": [
                    {"name": "Size", "value": "M", "price_override": "1600.00", "stock_quantity": 4},
                    {"name": "Size", "value": "L", "stock_quantity": 2},
                ],
            },
            content_type="application/json",
        )
        self.assertEqual(create_response.status_code, 201, create_response.content)
        product_id = create_response.json()["id"]
        created = Product.objects.get(pk=product_id)
        self.assertEqual(
            list(created.variants.values_list("value", "price_override", "stock_quantity")),
            [("M", Decimal("1600.00"), 4), ("L", None, 2)],
        )

        edit_response = self.client.patch(
            f"/api/v1/studio/products/{product_id}/",
            data={
                "variants": [
                    {"name": "Size", "value": "S", "price_override": "1400.00", "stock_quantity": 6}
                ]
            },
            content_type="application/json",
        )
        self.assertEqual(edit_response.status_code, 200, edit_response.content)
        created.refresh_from_db()
        self.assertEqual(
            list(created.variants.values_list("value", "price_override", "stock_quantity")),
            [("S", Decimal("1400.00"), 6)],
        )

        delete_response = self.client.patch(
            f"/api/v1/studio/products/{product_id}/",
            data={"variants": []},
            content_type="application/json",
        )
        self.assertEqual(delete_response.status_code, 200, delete_response.content)
        self.assertEqual(created.variants.count(), 0)
        # A product without options keeps working as before.
        order, *_rest = self._checkout([{"product_id": self.product.pk, "quantity": 1}])
        self.assertEqual(order.total, Decimal("1500"))
        self.assertEqual(order.items.get().variant_name, "")

    def test_buying_option_decrements_that_option_stock_and_snapshot_persists(self):
        size_m = ProductVariant.objects.create(
            product=self.product,
            name="Size",
            value="M",
            price_override=Decimal("1600"),
            stock_quantity=5,
        )
        size_l = ProductVariant.objects.create(
            product=self.product, name="Size", value="L", stock_quantity=2
        )

        # Buying without an option is blocked when the product has options.
        with self.assertRaises(ShopError):
            self._checkout([{"product_id": self.product.pk, "quantity": 1}])
        # Stock is checked per option.
        with self.assertRaises(ShopError) as ctx:
            self._checkout([{"product_id": self.product.pk, "variant_id": size_l.pk, "quantity": 3}])
        self.assertIn("Only 2 left", str(ctx.exception))

        order, payment, *_rest = self._checkout(
            [{"product_id": self.product.pk, "variant_id": size_m.pk, "quantity": 2}]
        )
        item = order.items.get()
        self.assertEqual(item.variant_name, "Size: M")
        self.assertEqual(item.unit_price, Decimal("1600"))
        self.assertEqual(item.line_total, Decimal("3200"))
        self.assertEqual(order.total, Decimal("3200"))

        order = self._pay(order, payment)
        self.assertEqual(order.status, Order.Status.PAID)
        size_m.refresh_from_db()
        size_l.refresh_from_db()
        self.product.refresh_from_db()
        self.assertEqual(size_m.stock_quantity, 3)
        self.assertEqual(size_l.stock_quantity, 2)
        self.assertEqual(self.product.stock_quantity, 10)

        # Later edits and deletes do not change the order snapshot.
        size_m.name = "Size"
        size_m.value = "XL"
        size_m.price_override = Decimal("1900")
        size_m.save()
        size_m.delete()
        item.refresh_from_db()
        self.assertEqual(item.variant_name, "Size: M")
        self.assertEqual(item.unit_price, Decimal("1600"))
        self.assertEqual(item.line_total, Decimal("3200"))
        order.refresh_from_db()
        self.assertEqual(order.total, Decimal("3200"))
        self.assertEqual(size_l.stock_quantity, 2)
