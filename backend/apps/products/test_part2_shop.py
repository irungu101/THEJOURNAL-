from datetime import timedelta
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch

from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.core.models import Notification, SiteSettings
from apps.memberships.models import PaymentTransaction
from apps.products.models import Order, Product, ShopSettings
from apps.products.shop_services import (
    OrderTransitionError,
    ShopError,
    checkout_cart,
    normalize_phone,
    process_verified_shop_order,
    transition_order,
)


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class Part2ShopTests(TestCase):
    def setUp(self):
        cache.clear()
        mail.outbox = []
        self.client = Client(enforce_csrf_checks=True)
        self.reader = User.objects.create_user(
            email="buyer@example.com",
            password="Reader-password-123!",
            display_name="Buyer",
        )
        self.other = User.objects.create_user(
            email="other-buyer@example.com",
            password="Reader-password-123!",
            display_name="Other",
        )
        self.owner = User.objects.create_user(
            email="owner@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.product = Product.objects.create(
            name="Notebook",
            slug="notebook",
            product_type=Product.ProductType.PHYSICAL,
            price=Decimal("1500.00"),
            currency="KES",
            stock_quantity=10,
            status=Product.Status.PUBLISHED,
            published_at=timezone.now(),
        )

    def csrf(self):
        return self.client.get(reverse("accounts:csrf")).json()["csrf_token"]

    def make_paid_order(self, fulfilment="COLLECTION", **customer):
        order, _payment, _subunits, _reference = checkout_cart(
            self.reader,
            [{"product_id": self.product.pk, "quantity": 1}],
            customer or {"full_name": "Buyer Name", "phone": "0712345678"},
            fulfilment,
        )
        payment = PaymentTransaction.objects.get(
            internal_reference=order.payment_reference
        )
        payment.status = PaymentTransaction.Status.SUCCESSFUL
        payment.external_reference = payment.internal_reference
        payment.confirmed_at = timezone.now()
        payment.save(
            update_fields=["status", "external_reference", "confirmed_at", "updated_at"]
        )
        with patch("apps.products.shop_services.send_mail", return_value=1):
            order = process_verified_shop_order(order.payment_reference)
        return order

    def test_phone_normalized_to_plus_254(self):
        self.assertEqual(normalize_phone("0712 345 678"), "+254712345678")
        self.assertEqual(normalize_phone("+254712345678"), "+254712345678")
        self.assertEqual(normalize_phone("254712345678"), "+254712345678")
        with self.assertRaises(ShopError):
            normalize_phone("12345")

    def test_checkout_requires_name_phone_email_and_phone_is_saved_normalized(self):
        with self.assertRaises(ShopError):
            checkout_cart(
                self.reader,
                [{"product_id": self.product.pk, "quantity": 1}],
                {"full_name": "Buyer", "phone": "not-a-phone"},
            )
        order, _payment, _subunits, _reference = checkout_cart(
            self.reader,
            [{"product_id": self.product.pk, "quantity": 1}],
            {"full_name": "Buyer Name", "phone": "0712345678", "email": "buyer@example.com"},
        )
        self.assertEqual(order.phone, "+254712345678")
        self.assertEqual(order.customer_name, "Buyer Name")

    def test_address_is_optional_for_collection_and_delivery(self):
        order, *_rest = checkout_cart(
            self.reader,
            [{"product_id": self.product.pk, "quantity": 1}],
            {"full_name": "Buyer", "phone": "0712345678", "address": "1 River Rd"},
            "COLLECTION",
        )
        self.assertEqual(order.delivery_address, "1 River Rd")
        ShopSettings.objects.update_or_create(
            pk=1, defaults={"delivery_enabled": True, "delivery_fee": Decimal("250.00")}
        )
        order, *_rest = checkout_cart(
            self.reader,
            [{"product_id": self.product.pk, "quantity": 1}],
            {"full_name": "Buyer", "phone": "0712345678"},
            "DELIVERY",
        )
        self.assertEqual(order.delivery_fee, Decimal("250.00"))
        self.assertEqual(order.total, Decimal("1750.00"))
        self.assertEqual(order.delivery_address, "")
        ShopSettings.objects.update_or_create(pk=1, defaults={"delivery_enabled": False})
        with self.assertRaises(ShopError):
            checkout_cart(
                self.reader,
                [{"product_id": self.product.pk, "quantity": 1}],
                {"full_name": "Buyer", "phone": "0712345678"},
                "DELIVERY",
            )

    def test_checkout_api_saves_details_with_pending_order_before_paystack_redirect(self):
        ShopSettings.objects.update_or_create(
            pk=1, defaults={"delivery_enabled": True, "delivery_fee": Decimal("250.00")}
        )
        self.client.force_login(self.reader)
        payload = {
            "items": [{"product_id": self.product.pk, "quantity": 1}],
            "customer": {
                "full_name": "Buyer Name",
                "phone": "0712345678",
                "email": "buyer@example.com",
                "note": "Leave at the gate",
                "address": "12 River Road",
                "city": "Nairobi",
            },
            "fulfilment_method": "DELIVERY",
        }
        fake_init = SimpleNamespace(
            reference="ORD-TEST-REFERENCE",
            authorization_url="https://checkout.paystack.com/test",
            access_code="access",
        )
        with patch(
            "apps.memberships.payment_views.validate_paystack_configuration"
        ), patch(
            "apps.memberships.payment_views.initialize_paystack_transaction",
            return_value=fake_init,
        ) as init:
            response = self.client.post(
                "/api/v1/payments/shop/initialize/",
                payload,
                content_type="application/json",
                HTTP_X_CSRFTOKEN=self.csrf(),
            )
        self.assertEqual(response.status_code, 200, response.content)
        init.assert_called_once()
        order = Order.objects.get()
        self.assertEqual(order.status, Order.Status.PENDING)
        self.assertEqual(order.customer_name, "Buyer Name")
        self.assertEqual(order.phone, "+254712345678")
        self.assertEqual(order.note, "Leave at the gate")
        self.assertEqual(order.delivery_address, "12 River Road")
        self.assertEqual(order.delivery_city, "Nairobi")
        self.assertEqual(order.fulfilment_method, "DELIVERY")
        self.assertEqual(order.delivery_fee, Decimal("250.00"))

    def test_paid_order_notifies_owner_in_app_and_single_email_including_duplicates(self):
        ShopSettings.objects.update_or_create(
            pk=1, defaults={"delivery_enabled": True, "delivery_fee": Decimal("250.00")}
        )
        order = self.make_paid_order(
            fulfilment="DELIVERY",
            full_name="Buyer Name",
            phone="0712345678",
            email="buyer@example.com",
            address="12 River Road",
            city="Nairobi",
        )
        self.assertEqual(order.status, Order.Status.PAID)
        notifications = Notification.objects.filter(user=self.owner, kind="ORDER_PAID")
        self.assertEqual(notifications.count(), 1)
        self.assertIn(f"/studio/shop/orders/{order.pk}", notifications.first().link)
        owner_mails = [m for m in mail.outbox if m.to == ["owner@example.com"]]
        self.assertEqual(len(owner_mails), 1)
        body = owner_mails[0].body
        self.assertIn(order.order_number, body)
        self.assertIn("Buyer Name", body)
        self.assertIn("+254712345678", body)
        self.assertIn("Notebook", body)
        self.assertIn("KES 1,500", body)
        self.assertIn("Delivery", body)
        self.assertIn("12 River Road", body)
        self.assertIn(f"/studio/shop/orders/{order.pk}", body)
        # Duplicate webhook/verify does not send a second owner email.
        process_verified_shop_order(order.payment_reference)
        owner_mails = [m for m in mail.outbox if m.to == ["owner@example.com"]]
        self.assertEqual(len(owner_mails), 1)

    def test_owner_notification_email_setting_overrides_primary_owner(self):
        SiteSettings.objects.update_or_create(
            pk=1, defaults={"owner_notification_email": "orders@example.com"}
        )
        self.make_paid_order()
        self.assertEqual(
            len([m for m in mail.outbox if m.to == ["orders@example.com"]]), 1
        )
        self.assertEqual(
            len([m for m in mail.outbox if m.to == ["owner@example.com"]]), 0
        )

    def test_owner_email_failure_never_blocks_fulfilment(self):
        order, _payment, _subunits, _reference = checkout_cart(
            self.reader,
            [{"product_id": self.product.pk, "quantity": 1}],
            {"full_name": "Buyer", "phone": "0712345678"},
        )
        payment = PaymentTransaction.objects.get(
            internal_reference=order.payment_reference
        )
        payment.status = PaymentTransaction.Status.SUCCESSFUL
        payment.external_reference = payment.internal_reference
        payment.confirmed_at = timezone.now()
        payment.save(
            update_fields=["status", "external_reference", "confirmed_at", "updated_at"]
        )
        with patch("apps.products.shop_services.send_mail", return_value=1), patch(
            "apps.products.shop_notifications.send_mail",
            side_effect=RuntimeError("smtp down"),
        ):
            result = process_verified_shop_order(order.payment_reference)
        self.assertEqual(result.status, Order.Status.PAID)

    def test_confirm_order_sets_status_notifies_buyer_and_sends_one_email(self):
        order = self.make_paid_order()
        mail.outbox = []
        with patch(
            "apps.products.shop_notifications.send_mail", return_value=1
        ) as buyer_mail:
            confirmed = transition_order(order.pk, "CONFIRMED")
        self.assertEqual(confirmed.status, Order.Status.CONFIRMED)
        self.assertIsNotNone(confirmed.confirmed_at)
        self.assertEqual(
            Notification.objects.filter(
                user=self.reader, kind="ORDER_CONFIRMED"
            ).count(),
            1,
        )
        self.assertEqual(buyer_mail.call_count, 1)
        recipient, subject, body = (
            buyer_mail.call_args.args[3],
            buyer_mail.call_args.args[0],
            buyer_mail.call_args.args[1],
        )
        self.assertEqual(recipient, ["buyer@example.com"])
        self.assertIn(order.order_number, subject)
        self.assertIn("confirmed", body)
        # Cannot confirm twice.
        with self.assertRaises(OrderTransitionError):
            transition_order(order.pk, "CONFIRMED")

    def test_confirmation_email_failure_never_blocks(self):
        order = self.make_paid_order()
        with patch(
            "apps.products.shop_notifications.send_mail",
            side_effect=RuntimeError("smtp down"),
        ):
            confirmed = transition_order(order.pk, "CONFIRMED")
        self.assertEqual(confirmed.status, Order.Status.CONFIRMED)

    def test_status_flow_and_only_unpaid_orders_can_be_cancelled(self):
        order, *_rest = checkout_cart(
            self.reader,
            [{"product_id": self.product.pk, "quantity": 1}],
            {"full_name": "Buyer", "phone": "0712345678"},
        )
        cancelled = transition_order(order.pk, "CANCELLED")
        self.assertEqual(cancelled.status, Order.Status.CANCELLED)

        paid = self.make_paid_order()
        with self.assertRaisesMessage(
            OrderTransitionError, "Only unpaid orders can be cancelled."
        ):
            transition_order(paid.pk, "CANCELLED")
        confirmed = transition_order(paid.pk, "CONFIRMED")
        self.assertEqual(confirmed.status, Order.Status.CONFIRMED)
        delivered = transition_order(paid.pk, "OUT_FOR_DELIVERY")
        self.assertEqual(delivered.status, Order.Status.OUT_FOR_DELIVERY)
        done = transition_order(paid.pk, "DELIVERED")
        self.assertEqual(done.status, Order.Status.DELIVERED)
        with self.assertRaises(OrderTransitionError):
            transition_order(paid.pk, "CANCELLED")

    def test_studio_orders_list_search_filters_summary_and_owner_note(self):
        paid = self.make_paid_order()
        pending, *_rest = checkout_cart(
            self.other,
            [{"product_id": self.product.pk, "quantity": 1}],
            {"full_name": "Pending Person", "phone": "0723456789"},
        )
        self.client.force_login(self.owner)
        listing = self.client.get("/api/v1/shop/studio/orders/")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.json()), 2)
        filtered = self.client.get("/api/v1/shop/studio/orders/?status=PAID")
        self.assertEqual([row["id"] for row in filtered.json()], [paid.pk])
        searched = self.client.get("/api/v1/shop/studio/orders/?search=0723456789")
        self.assertEqual([row["id"] for row in searched.json()], [pending.pk])
        summary = self.client.get("/api/v1/shop/studio/orders/summary/")
        self.assertEqual(summary.status_code, 200)
        self.assertEqual(summary.json()["unread_count"], 1)
        note = self.client.patch(
            f"/api/v1/shop/studio/orders/{paid.pk}/",
            {"owner_note": "Buyer will collect at 4pm."},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf(),
        )
        self.assertEqual(note.status_code, 200, note.content)
        self.assertEqual(note.json()["owner_note"], "Buyer will collect at 4pm.")
        detail = self.client.get(f"/api/v1/shop/studio/orders/{paid.pk}/")
        self.assertEqual(detail.json()["owner_note"], "Buyer will collect at 4pm.")
        self.assertIn("confirmed_at", detail.json())

    def test_studio_confirm_endpoint_and_reviewer_permissions(self):
        paid = self.make_paid_order()
        self.client.force_login(self.reader)
        self.assertEqual(
            self.client.get("/api/v1/shop/studio/orders/summary/").status_code, 403
        )
        self.assertEqual(
            self.client.post(
                f"/api/v1/shop/studio/orders/{paid.pk}/transition/",
                {"status": "CONFIRMED"},
                content_type="application/json",
                HTTP_X_CSRFTOKEN=self.csrf(),
            ).status_code,
            403,
        )
        self.client.force_login(self.owner)
        with patch("apps.products.shop_notifications.send_mail", return_value=1):
            response = self.client.post(
                f"/api/v1/shop/studio/orders/{paid.pk}/transition/",
                {"status": "CONFIRMED"},
                content_type="application/json",
                HTTP_X_CSRFTOKEN=self.csrf(),
            )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "CONFIRMED")
        summary = self.client.get("/api/v1/shop/studio/orders/summary/")
        self.assertEqual(summary.json()["unread_count"], 0)

    def test_public_settings_are_not_cached_and_include_confirmation_message(self):
        site = self.client.get("/api/v1/site/settings/")
        self.assertEqual(site.status_code, 200)
        self.assertIn("no-store", site["Cache-Control"])
        shop = self.client.get("/api/v1/shop/settings/")
        self.assertEqual(shop.status_code, 200)
        self.assertIn("no-store", shop["Cache-Control"])
        self.assertEqual(
            shop.json()["confirmation_time_message"], "within 1 to 2 hours"
        )

    def test_shop_settings_confirmation_message_is_editable(self):
        self.client.force_login(self.owner)
        response = self.client.patch(
            "/api/v1/shop/studio/settings/",
            {"confirmation_time_message": "within 30 minutes"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf(),
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(
            ShopSettings.load().confirmation_time_message, "within 30 minutes"
        )
        public = self.client.get("/api/v1/shop/settings/")
        self.assertEqual(
            public.json()["confirmation_time_message"], "within 30 minutes"
        )

    def test_reader_orders_idor_and_receipt_shows_confirmation_fields(self):
        order = self.make_paid_order()
        self.client.force_login(self.other)
        self.assertEqual(
            self.client.get(f"/api/v1/shop/me/orders/{order.pk}/").status_code, 404
        )
        self.assertEqual(
            self.client.get("/api/v1/shop/me/orders/").json(), []
        )
        self.client.force_login(self.reader)
        own = self.client.get(f"/api/v1/shop/me/orders/{order.pk}/")
        self.assertEqual(own.status_code, 200)
        data = own.json()
        self.assertEqual(data["phone"], "+254712345678")
        self.assertIn("owner_note", data)
        # Owner note is private to Studio, not exposed in buyer payload? It is
        # present in the shared serializer but never pre-filled by the buyer.
        self.assertEqual(data["owner_note"], "")

    def test_site_settings_owner_notification_email_not_public(self):
        SiteSettings.objects.update_or_create(
            pk=1, defaults={"owner_notification_email": "private-owner@example.com"}
        )
        response = self.client.get("/api/v1/site/settings/")
        self.assertNotIn("private-owner", response.content.decode())
        self.assertNotIn("ownerNotification", response.content.decode())
        self.client.force_login(self.owner)
        studio = self.client.get("/api/v1/studio/settings/")
        self.assertEqual(
            studio.json()["owner_notification_email"], "private-owner@example.com"
        )
