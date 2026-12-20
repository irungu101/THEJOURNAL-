import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.memberships.models import PaymentTransaction
from apps.memberships.paystack import PaystackVerification, verify_paystack_webhook_signature
from apps.products.models import (
    Order,
    OrderSequence,
    Product,
    ProductVariant,
    ShopCategory,
    ShopSettings,
)
from apps.products.shop_services import (
    OrderCollectionError,
    OrderTransitionError,
    ShopError,
    ShopPaymentVerificationError,
    checkout_cart,
    collect_order_by_code,
    generate_collection_code,
    next_order_number,
    process_verified_shop_order,
    send_order_receipt,
    stock_available,
    transition_order,
)


class ShopTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True)
        self.reader = User.objects.create_user(
            email="shop-reader@example.com",
            password="Reader-password-123!",
            display_name="Shop Reader",
        )
        self.other = User.objects.create_user(
            email="shop-other@example.com",
            password="Reader-password-123!",
            display_name="Other Reader",
        )
        self.owner = User.objects.create_user(
            email="shop-owner@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        now = timezone.now()
        self.category = ShopCategory.objects.create(name="Books", slug="books")
        self.product = Product.objects.create(
            name="Printed book",
            slug="printed-book",
            product_type=Product.ProductType.PHYSICAL,
            price=Decimal("1250.00"),
            currency="KES",
            stock_quantity=3,
            status=Product.Status.PUBLISHED,
            published_at=now,
            category=self.category,
            sale_price=Decimal("1000.00"),
        )
        self.variant = ProductVariant.objects.create(
            product=self.product, name="Colour", value="Ink", stock_quantity=2
        )
        self.variant_product = Product.objects.create(
            name="Tote bag",
            slug="tote-bag",
            product_type=Product.ProductType.PHYSICAL,
            price=Decimal("800.00"),
            currency="KES",
            stock_quantity=2,
            status=Product.Status.PUBLISHED,
            published_at=now,
        )
        self.variant_only = ProductVariant.objects.create(
            product=self.variant_product, name="Size", value="Large", stock_quantity=2
        )

    def csrf(self):
        return self.client.get(reverse("accounts:csrf")).json()["csrf_token"]

    def cart_payload(self, items=None, customer=None):
        return {
            "items": items or [{"product_id": self.product.pk, "quantity": 1}],
            "customer": customer or {"full_name": "Shop Reader", "phone": "0712345678"},
            "fulfilment_method": "COLLECTION",
        }

    def make_paid_payment(self, order):
        payment = PaymentTransaction.objects.get(internal_reference=order.payment_reference)
        payment.status = PaymentTransaction.Status.SUCCESSFUL
        payment.external_reference = payment.internal_reference
        payment.confirmed_at = timezone.now()
        payment.save(update_fields=["status", "external_reference", "confirmed_at", "updated_at"])
        return payment

    def test_cart_totals_ignore_client_prices(self):
        order, payment, amount_subunits, _reference = checkout_cart(
            self.reader,
            [
                {
                    "product_id": self.variant_product.pk,
                    "variant_id": self.variant_only.pk,
                    "quantity": 1,
                    "price": "1.00",
                    "unit_price": "0.01",
                    "amount": "0.01",
                }
            ],
            {"full_name": "Shop Reader", "phone": "0712345678"},
        )
        self.assertEqual(order.subtotal, Decimal("800.00"))
        self.assertEqual(order.total, Decimal("800.00"))
        self.assertEqual(order.items.first().unit_price, Decimal("800.00"))
        self.assertEqual(payment.amount, Decimal("800.00"))

    def test_reservation_expiry_frees_stock(self):
        order, _payment, _subunits, _reference = checkout_cart(
            self.reader,
            [{"product_id": self.variant_product.pk, "variant_id": self.variant_only.pk, "quantity": 2}],
            {"full_name": "Shop Reader", "phone": "0712345678"},
        )
        self.assertEqual(stock_available(product=self.variant_product, variant=self.variant_only), 0)
        order.reservation_expires_at = timezone.now() - timedelta(minutes=1)
        order.save(update_fields=["reservation_expires_at"])
        self.assertEqual(stock_available(product=self.variant_product, variant=self.variant_only), 2)

    def test_concurrent_buyers_cannot_oversell(self):
        checkout_cart(
            self.reader,
            [{"product_id": self.variant_product.pk, "variant_id": self.variant_only.pk, "quantity": 2}],
            {"full_name": "Shop Reader", "phone": "0712345678"},
        )
        with self.assertRaises(ShopError):
            checkout_cart(
                self.other,
                [{"product_id": self.variant_product.pk, "variant_id": self.variant_only.pk, "quantity": 1}],
                {"full_name": "Other Reader", "phone": "0723456789"},
            )

    def test_duplicate_webhook_fulfils_once(self):
        order, _payment, _subunits, _reference = checkout_cart(
            self.reader,
            [{"product_id": self.variant_product.pk, "variant_id": self.variant_only.pk, "quantity": 1}],
            {"full_name": "Shop Reader", "phone": "0712345678"},
        )
        self.make_paid_payment(order)
        with patch("apps.products.shop_services.send_mail", return_value=1) as mail:
            first = process_verified_shop_order(order.payment_reference)
            second = process_verified_shop_order(order.payment_reference)
        self.assertEqual(first.pk, second.pk)
        self.assertEqual(first.status, Order.Status.PAID)
        self.assertEqual(mail.call_count, 1)
        self.variant_only.refresh_from_db()
        self.assertEqual(self.variant_only.stock_quantity, 1)

    def test_amount_mismatch_is_flagged_not_fulfilled(self):
        order, _payment, _subunits, _reference = checkout_cart(
            self.reader,
            [{"product_id": self.variant_product.pk, "variant_id": self.variant_only.pk, "quantity": 1}],
            {"full_name": "Shop Reader", "phone": "0712345678"},
        )
        self.make_paid_payment(order)
        wrong = PaystackVerification(
            reference=order.payment_reference,
            status="success",
            amount=1,
            currency="KES",
            customer_email=self.reader.email,
            fees=None,
        )
        with self.assertRaises(ShopPaymentVerificationError):
            process_verified_shop_order(order.payment_reference, wrong)
        order.refresh_from_db()
        self.assertEqual(order.status, Order.Status.PENDING)

    def test_bad_webhook_signature_rejected(self):
        response = self.client.post(
            "/api/v1/payments/webhook/",
            data=json.dumps({"event": "charge.success", "data": {"reference": "x"}}),
            content_type="application/json",
            HTTP_X_PAYSTACK_SIGNATURE="bad-signature",
        )
        self.assertIn(response.status_code, (400, 401, 403))
        self.assertNotEqual(response.json().get("status"), "processed")

    def test_unique_order_numbers_and_codes(self):
        first = next_order_number()
        second = next_order_number()
        self.assertNotEqual(first, second)
        self.assertRegex(first, r"^JNL-\d{4}-\d{4}$")
        self.assertEqual(OrderSequence.objects.count(), 1)
        codes = {generate_collection_code() for _ in range(50)}
        self.assertEqual(len(codes), 50)

    def test_snapshots_unchanged_after_price_edits(self):
        order, _payment, _subunits, _reference = checkout_cart(
            self.reader,
            [{"product_id": self.variant_product.pk, "variant_id": self.variant_only.pk, "quantity": 1}],
            {"full_name": "Shop Reader", "phone": "0712345678"},
        )
        self.variant_product.price = Decimal("9999.00")
        self.variant_product.save()
        order.refresh_from_db()
        self.assertEqual(order.total, Decimal("800.00"))
        self.assertEqual(order.items.first().product_name, "Tote bag")
        self.assertEqual(order.items.first().unit_price, Decimal("800.00"))

    def test_valid_status_transitions_only(self):
        order, _payment, _subunits, _reference = checkout_cart(
            self.reader,
            [{"product_id": self.variant_product.pk, "variant_id": self.variant_only.pk, "quantity": 1}],
            {"full_name": "Shop Reader", "phone": "0712345678"},
        )
        self.make_paid_payment(order)
        with patch("apps.products.shop_services.send_mail", return_value=1):
            process_verified_shop_order(order.payment_reference)
        transition_order(order.pk, "READY")
        with self.assertRaises(OrderTransitionError):
            transition_order(order.pk, "CANCELLED")
        transition_order(order.pk, "COLLECTED")
        with self.assertRaises(OrderTransitionError):
            transition_order(order.pk, "READY")

    def test_collect_by_code_success_wrong_and_used(self):
        order, _payment, _subunits, _reference = checkout_cart(
            self.reader,
            [{"product_id": self.variant_product.pk, "variant_id": self.variant_only.pk, "quantity": 1}],
            {"full_name": "Shop Reader", "phone": "0712345678"},
        )
        with self.assertRaises(OrderCollectionError):
            collect_order_by_code(order.collection_code)
        self.make_paid_payment(order)
        with patch("apps.products.shop_services.send_mail", return_value=1):
            process_verified_shop_order(order.payment_reference)
        with self.assertRaises(OrderCollectionError):
            collect_order_by_code("WRONGCODE")
        collected = collect_order_by_code(order.collection_code)
        self.assertEqual(collected.status, Order.Status.COLLECTED)
        with self.assertRaises(OrderCollectionError) as already:
            collect_order_by_code(order.collection_code)
        self.assertIn("already collected", str(already.exception))

    def test_receipt_email_failure_never_blocks(self):
        order, _payment, _subunits, _reference = checkout_cart(
            self.reader,
            [{"product_id": self.variant_product.pk, "variant_id": self.variant_only.pk, "quantity": 1}],
            {"full_name": "Shop Reader", "phone": "0712345678"},
        )
        self.make_paid_payment(order)
        with patch("apps.products.shop_services.send_mail", side_effect=RuntimeError("boom")):
            result = process_verified_shop_order(order.payment_reference)
        self.assertEqual(result.status, Order.Status.PAID)
        with patch("apps.products.shop_services.send_mail", side_effect=RuntimeError("boom")):
            self.assertFalse(send_order_receipt(order))

    def test_idor_on_reader_orders_and_resend_rate_limit(self):
        order, _payment, _subunits, _reference = checkout_cart(
            self.reader,
            [{"product_id": self.variant_product.pk, "variant_id": self.variant_only.pk, "quantity": 1}],
            {"full_name": "Shop Reader", "phone": "0712345678"},
        )
        self.make_paid_payment(order)
        with patch("apps.products.shop_services.send_mail", return_value=1):
            process_verified_shop_order(order.payment_reference)
        self.client.force_login(self.other)
        self.assertEqual(
            self.client.get(f"/api/v1/shop/me/orders/{order.pk}/").status_code, 404
        )
        self.client.force_login(self.reader)
        own = self.client.get(f"/api/v1/shop/me/orders/{order.pk}/")
        self.assertEqual(own.status_code, 200)
        self.assertEqual(own.json()["order_number"], order.order_number)
        resend_url = f"/api/v1/shop/me/orders/{order.pk}/resend-receipt/"
        with patch("apps.products.shop_services.send_mail", return_value=1):
            first = self.client.post(
                resend_url, content_type="application/json", HTTP_X_CSRFTOKEN=self.csrf()
            )
            second = self.client.post(
                resend_url, content_type="application/json", HTTP_X_CSRFTOKEN=self.csrf()
            )
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 429)

    def test_owner_only_studio_shop_endpoints(self):
        order, _payment, _subunits, _reference = checkout_cart(
            self.reader,
            [{"product_id": self.variant_product.pk, "variant_id": self.variant_only.pk, "quantity": 1}],
            {"full_name": "Shop Reader", "phone": "0712345678"},
        )
        urls = [
            "/api/v1/shop/studio/settings/",
            "/api/v1/shop/studio/orders/",
            "/api/v1/shop/studio/categories/",
            "/api/v1/shop/studio/low-stock/",
        ]
        self.client.force_login(self.reader)
        for url in urls:
            self.assertEqual(self.client.get(url).status_code, 403, url)
        self.client.force_login(self.owner)
        for url in urls:
            self.assertEqual(self.client.get(url).status_code, 200, url)
        collect = self.client.post(
            "/api/v1/shop/studio/collect/",
            json.dumps({"code": "WRONG"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf(),
        )
        self.assertEqual(collect.status_code, 400)

    def test_archive_not_delete_and_product_validation(self):
        self.client.force_login(self.owner)
        response = self.client.patch(
            f"/api/v1/studio/products/{self.product.pk}/",
            json.dumps({"status": "ARCHIVED"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf(),
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.product.refresh_from_db()
        self.assertEqual(self.product.status, Product.Status.ARCHIVED)
        self.assertTrue(Product.objects.filter(pk=self.product.pk).exists())
        # Ordered product cannot be hard-deleted through the API.
        delete = self.client.delete(
            f"/api/v1/studio/products/{self.product.pk}/",
            HTTP_X_CSRFTOKEN=self.csrf(),
        )
        self.assertEqual(delete.status_code, 405)
        invalid = self.client.post(
            "/api/v1/studio/products/",
            json.dumps({"name": "Bad", "price": "-5"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf(),
        )
        self.assertEqual(invalid.status_code, 400)

    def test_public_shop_settings_and_product_variants_exposed(self):
        ShopSettings.objects.update_or_create(
            pk=1,
            defaults={
                "collection_address": "12 River Road",
                "collection_hours": "Mon-Fri 9-5",
                "delivery_enabled": True,
                "delivery_fee": Decimal("250.00"),
            },
        )
        public = self.client.get("/api/v1/shop/settings/")
        self.assertEqual(public.status_code, 200)
        self.assertEqual(public.json()["collection_address"], "12 River Road")
        self.assertTrue(public.json()["delivery_enabled"])
        detail = self.client.get("/api/v1/shop/products/tote-bag/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["variants"][0]["value"], "Large")
        sale = self.client.get("/api/v1/shop/products/printed-book/")
        self.assertEqual(sale.json()["sale_price"], "1000.00")
        self.assertEqual(sale.json()["category_slug"], "books")
