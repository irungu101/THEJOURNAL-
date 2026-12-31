import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.core.models import SiteSettings
from apps.events.models import Event, IssuedTicket, TicketType
from apps.products.models import Order, OrderItem, Product, ShopSettings
from apps.memberships.models import PaymentTransaction

PAYSTACK_TEST_SETTINGS = {
    "PAYSTACK_PUBLIC_KEY": "pk_test_public",
    "PAYSTACK_SECRET_KEY": "sk_test_secret",
    "PAYSTACK_BASE_URL": "https://api.paystack.co",
}


class FakeResponse:
    def __init__(self, body):
        self.body = json.dumps(body).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def getcode(self):
        return 200

    def read(self, size=-1):
        return self.body[:size]


@override_settings(**PAYSTACK_TEST_SETTINGS)
class SiteSettingsTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.reader = User.objects.create_user(
            email="settings-reader@example.com",
            password="Reader-password-123!",
            display_name="Reader",
        )
        self.owner = User.objects.create_user(
            email="settings-owner@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        now = timezone.now()
        self.product = Product.objects.create(
            name="Notebook",
            slug="notebook",
            product_type=Product.ProductType.PHYSICAL,
            price=Decimal("900.00"),
            currency="KES",
            stock_quantity=4,
            status=Product.Status.PUBLISHED,
            published_at=now,
        )
        self.digital = Product.objects.create(
            name="Guide",
            slug="guide",
            product_type=Product.ProductType.DIGITAL,
            price=Decimal("0.00"),
            currency="KES",
            digital_delivery_url="https://example.com/guide.pdf",
            status=Product.Status.PUBLISHED,
            published_at=now,
        )
        self.event = Event.objects.create(
            title="Future talk",
            slug="future-talk",
            delivery_mode=Event.DeliveryMode.ONLINE,
            start_at=now + timedelta(days=4),
            end_at=now + timedelta(days=4, hours=2),
            status=Event.Status.PUBLISHED,
            published_at=now,
        )
        self.ticket_type = TicketType.objects.create(
            event=self.event,
            name="Standard",
            price=Decimal("500.00"),
            currency="KES",
            quantity_available=10,
        )
        self.free_ticket = TicketType.objects.create(
            event=self.event,
            name="Free",
            price=Decimal("0.00"),
            currency="KES",
            quantity_available=10,
        )

    def csrf(self):
        return self.client.get(reverse("accounts:csrf")).json()["csrf_token"]

    def post(self, url, data, user=None):
        if user is not None:
            self.client.force_login(user)
        return self.client.post(
            url,
            json.dumps(data),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf(),
        )

    def patch(self, url, data, user=None):
        if user is not None:
            self.client.force_login(user)
        return self.client.patch(
            url,
            json.dumps(data),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf(),
        )

    def test_public_settings_expose_only_safe_flags_and_active_banner(self):
        url = "/api/v1/site/settings/"
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(
            set(data.keys()),
            {
                "siteName",
                "tagline",
                "eventsEnabled",
                "shopEnabled",
                "creatorName",
                "creatorBio",
                "headline",
                "paragraph",
                "featuredSlug",
                "homepageCategories",
                "selectedWork",
                "seoTitle",
                "seoDescription",
                "seoImageUrl",
                "usdRateKes",
                "usdMarkupPercent",
                "usdDisplayEnabled",
                "googleEnabled",
                "turnstileSiteKey",
                "announcement",
            },
        )
        self.assertTrue(data["eventsEnabled"])
        self.assertTrue(data["shopEnabled"])
        self.assertEqual(data["creatorName"], "")
        self.assertEqual(data["creatorBio"], "")
        self.assertFalse(data["announcement"]["active"])

        settings_obj = SiteSettings.load()
        settings_obj.announcement_enabled = True
        settings_obj.announcement_text = "New essay out now"
        settings_obj.announcement_link = "/articles"
        settings_obj.save()
        data = self.client.get(url).json()
        self.assertTrue(data["announcement"]["active"])
        self.assertEqual(data["announcement"]["text"], "New essay out now")

        settings_obj.announcement_end_at = timezone.now() - timedelta(minutes=1)
        settings_obj.save()
        data = self.client.get(url).json()
        self.assertFalse(data["announcement"]["active"])
        self.assertEqual(data["announcement"]["text"], "")

    def test_meet_the_writer_fields_are_public_when_filled(self):
        url = "/api/v1/site/settings/"
        response = self.patch(
            "/api/v1/studio/settings/",
            {"creator_name": "Amina W.", "creator_bio": "Writes about power and culture."},
            user=self.owner,
        )
        self.assertEqual(response.status_code, 200, response.content)
        data = self.client.get(url).json()
        self.assertEqual(data["creatorName"], "Amina W.")
        self.assertEqual(data["creatorBio"], "Writes about power and culture.")
        SiteSettings.load().refresh_from_db()
        self.assertEqual(SiteSettings.load().creator_name, "Amina W.")

    def test_studio_settings_are_owner_only(self):
        url = "/api/v1/studio/settings/"
        self.assertIn(self.client.get(url).status_code, (401, 403))
        self.client.force_login(self.reader)
        self.assertEqual(self.client.get(url).status_code, 403)
        self.client.force_login(self.owner)
        response = self.client.patch(
            url,
            json.dumps({"events_enabled": False, "site_name": "Journal Two"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf(),
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(SiteSettings.load().events_enabled)
        self.assertEqual(SiteSettings.load().site_name, "Journal Two")

    def test_studio_toggle_changes_public_settings_endpoint(self):
        public_url = "/api/v1/site/settings/"
        studio_url = "/api/v1/studio/settings/"
        response = self.patch(studio_url, {"shop_enabled": False, "events_enabled": False}, user=self.owner)
        self.assertEqual(response.status_code, 200, response.content)
        public = self.client.get(public_url)
        self.assertEqual(public.status_code, 200)
        data = public.json()
        self.assertFalse(data["shopEnabled"])
        self.assertFalse(data["eventsEnabled"])
        self.assertIn("no-store", public["Cache-Control"])

        response = self.patch(studio_url, {"shop_enabled": True, "events_enabled": True}, user=self.owner)
        self.assertEqual(response.status_code, 200, response.content)
        data = self.client.get(public_url).json()
        self.assertTrue(data["shopEnabled"])
        self.assertTrue(data["eventsEnabled"])

    def test_events_toggle_blocks_checkout_but_keeps_existing_tickets_and_studio(self):
        SiteSettings.objects.update_or_create(pk=1, defaults={"events_enabled": False})
        url = reverse("payments:event-ticket-initialize")
        response = self.post(
            url,
            {
                "ticket_type_id": self.ticket_type.pk,
                "quantity": 1,
                "holder_name": "Reader",
                "holder_email": "settings-reader@example.com",
                "terms_accepted": True,
            },
            user=self.reader,
        )
        self.assertEqual(response.status_code, 409)
        self.assertIn("Events", response.json()["detail"])

        free_response = self.post(
            url,
            {
                "ticket_type_id": self.free_ticket.pk,
                "quantity": 1,
                "holder_name": "Reader",
                "holder_email": "settings-reader@example.com",
                "terms_accepted": True,
            },
            user=self.reader,
        )
        self.assertEqual(free_response.status_code, 409)

        now = timezone.now()
        from apps.events.models import EventTicketOrder

        order = EventTicketOrder.objects.create(
            reader=self.reader,
            event=self.event,
            ticket_type=self.ticket_type,
            event_title=self.event.title,
            ticket_type_name=self.ticket_type.name,
            quantity=1,
            unit_price=Decimal("500.00"),
            amount=Decimal("500.00"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TKT-EXISTING",
            holder_name="Reader",
            holder_email=self.reader.email,
            purchased_at=now,
        )
        IssuedTicket.objects.create(
            order=order,
            event=self.event,
            ticket_type=self.ticket_type,
            ticket_index=1,
            code="EXISTINGCODE",
            holder_name="Reader",
        )
        self.client.force_login(self.reader)
        tickets = self.client.get("/api/v1/events/me/tickets/")
        self.assertEqual(tickets.status_code, 200)
        self.assertIn("EXISTINGCODE", json.dumps(tickets.json()))

        self.client.force_login(self.owner)
        self.assertEqual(self.client.get("/api/v1/studio/events/").status_code, 200)

        sitemap = self.client.get("/sitemap.xml").content.decode()
        self.assertNotIn("/events<", sitemap)
        self.assertIn("/products", sitemap)

    def test_shop_toggle_blocks_checkout_but_keeps_existing_orders_and_studio(self):
        SiteSettings.objects.update_or_create(pk=1, defaults={"shop_enabled": False})
        product_response = self.post(
            reverse("payments:product-purchase-initialize"),
            {"product_id": self.product.pk, "quantity": 1, "terms_accepted": True},
            user=self.reader,
        )
        self.assertEqual(product_response.status_code, 409)
        shop_response = self.post(
            reverse("payments:shop-checkout-initialize"),
            {
                "items": [{"product_id": self.product.pk, "quantity": 1}],
                "customer": {"name": "Reader", "phone": "0712345678"},
                "fulfilment_method": "COLLECTION",
                "terms_accepted": True,
            },
            user=self.reader,
        )
        self.assertEqual(shop_response.status_code, 409)

        now = timezone.now()
        order = Order.objects.create(
            order_number="JNL-2026-0001",
            reader=self.reader,
            status=Order.Status.PAID,
            customer_name="Reader",
            phone="0712345678",
            email=self.reader.email,
            subtotal=Decimal("900.00"),
            total=Decimal("900.00"),
            currency="KES",
            payment_reference="ORD-EXISTING",
            collection_code="ABCD1234",
        )
        OrderItem.objects.create(
            order=order,
            product=self.product,
            product_name=self.product.name,
            unit_price=Decimal("900.00"),
            quantity=1,
            line_total=Decimal("900.00"),
        )
        self.client.force_login(self.reader)
        orders = self.client.get("/api/v1/shop/me/orders/")
        self.assertEqual(orders.status_code, 200)
        self.assertIn("JNL-2026-0001", json.dumps(orders.json()))
        receipt = self.client.get(f"/api/v1/shop/me/orders/{order.pk}/")
        self.assertEqual(receipt.status_code, 200)

        self.client.force_login(self.owner)
        self.assertEqual(self.client.get("/api/v1/studio/products/").status_code, 200)

        sitemap = self.client.get("/sitemap.xml").content.decode()
        self.assertNotIn("/products<", sitemap)
        self.assertNotIn("/products/notebook", sitemap)

    def test_robots_blocks_private_and_checkout_paths(self):
        body = self.client.get("/robots.txt").content.decode()
        for path in ("/cart", "/checkout", "/account", "/studio", "/community", "/api/"):
            self.assertIn(f"Disallow: {path}", body)

    def test_refund_endpoints_are_gone(self):
        self.client.force_login(self.owner)
        for url in (
            "/api/v1/studio/finance/refunds/",
            "/api/v1/payments/refund/request/",
            "/api/v1/payments/studio/refunds/1/approve/",
            "/api/v1/payments/studio/refunds/1/reject/",
        ):
            response = self.post(url, {"payment_id": 1, "amount": "10.00"})
            self.assertEqual(response.status_code, 404, url)

    def test_checkout_does_not_require_a_terms_flag(self):
        cases = [
            (reverse("payments:article-purchase-initialize"), {"article_id": 1}),
            (reverse("payments:membership-initialize"), {"plan_id": 1}),
            (
                reverse("payments:product-purchase-initialize"),
                {"product_id": self.product.pk, "quantity": 1},
            ),
            (
                reverse("payments:event-ticket-initialize"),
                {
                    "ticket_type_id": self.ticket_type.pk,
                    "quantity": 1,
                    "holder_name": "Reader",
                    "holder_email": "settings-reader@example.com",
                },
            ),
            (
                reverse("payments:shop-checkout-initialize"),
                {
                    "items": [{"product_id": self.product.pk, "quantity": 1}],
                    "customer": {"name": "Reader", "phone": "0712345678"},
                },
            ),
        ]
        for url, payload in cases:
            response = self.post(
                url, {**payload, "terms_accepted": False}, user=self.reader
            )
            data = response.json() if response.content else {}
            if isinstance(data, dict):
                self.assertNotIn("terms_accepted", data, url)
                self.assertNotIn(
                    "no-refunds",
                    json.dumps(data).lower(),
                    url,
                )

    def test_paid_orders_cannot_be_cancelled_but_pending_ones_can(self):
        from apps.memberships.services import (
            cancel_product_order,
            cancel_event_ticket_order,
        )
        from apps.products.shop_services import transition_order, OrderTransitionError

        now = timezone.now()
        paid_order = Order.objects.create(
            order_number="JNL-2026-0002",
            reader=self.reader,
            status=Order.Status.PAID,
            customer_name="Reader",
            phone="0712345678",
            email=self.reader.email,
            subtotal=Decimal("900.00"),
            total=Decimal("900.00"),
            currency="KES",
            payment_reference="ORD-PAID",
            collection_code="PAIDCODE",
        )
        with self.assertRaises(OrderTransitionError):
            transition_order(paid_order.pk, "CANCELLED")
        paid_order.refresh_from_db()
        self.assertEqual(paid_order.status, Order.Status.PAID)

        attention = Order.objects.create(
            order_number="JNL-2026-0003",
            reader=self.reader,
            status=Order.Status.NEEDS_ATTENTION,
            customer_name="Reader",
            phone="0712345678",
            email=self.reader.email,
            subtotal=Decimal("900.00"),
            total=Decimal("900.00"),
            currency="KES",
            payment_reference="ORD-ATTENTION",
            collection_code="ATTNCODE",
        )
        with self.assertRaises(OrderTransitionError):
            transition_order(attention.pk, "CANCELLED")

        pending = Order.objects.create(
            order_number="JNL-2026-0004",
            reader=self.reader,
            status=Order.Status.PENDING,
            customer_name="Reader",
            phone="0712345678",
            email=self.reader.email,
            subtotal=Decimal("900.00"),
            total=Decimal("900.00"),
            currency="KES",
            payment_reference="ORD-PENDING",
            collection_code="PENDCODE",
        )
        transition_order(pending.pk, "CANCELLED")
        pending.refresh_from_db()
        self.assertEqual(pending.status, Order.Status.CANCELLED)

        self.client.force_login(self.owner)
        response = self.post(
            reverse("shop:studio-order-transition", args=[paid_order.pk]),
            {"status": "CANCELLED"},
        )
        self.assertEqual(response.status_code, 400)

        from apps.products.models import ProductOrder

        product_order = ProductOrder.objects.create(
            reader=self.reader,
            product=self.digital,
            product_name=self.digital.name,
            product_type=self.digital.product_type,
            quantity=1,
            unit_price=Decimal("0.00"),
            amount=Decimal("0.00"),
            currency="KES",
            status=ProductOrder.Status.SUCCESSFUL,
            transaction_reference="PROD-PAID",
        )
        with self.assertRaises(ValueError):
            cancel_product_order(product_order)

        from apps.events.models import EventTicketOrder

        ticket_order = EventTicketOrder.objects.create(
            reader=self.reader,
            event=self.event,
            ticket_type=self.ticket_type,
            event_title=self.event.title,
            ticket_type_name=self.ticket_type.name,
            quantity=1,
            unit_price=Decimal("500.00"),
            amount=Decimal("500.00"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TKT-PAID",
            holder_name="Reader",
            holder_email=self.reader.email,
            purchased_at=now,
        )
        with self.assertRaises(ValueError):
            cancel_event_ticket_order(ticket_order)

    def test_finance_net_equals_revenue_and_has_no_refunds(self):
        now = timezone.now()
        PaymentTransaction.objects.create(
            reader=self.reader,
            amount=Decimal("1500.00"),
            currency="KES",
            transaction_type=PaymentTransaction.TransactionType.PRODUCT_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="FIN-001",
            provider_fees=Decimal("0.00"),
            confirmed_at=now,
            created_at=now,
        )
        self.client.force_login(self.owner)
        response = self.client.get("/api/v1/studio/finance/?range=today")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["range_refunds"], "0.00")
        self.assertEqual(data["range_net"], data["range_total"])
        self.assertEqual(data["cards"]["net_after_refunds"], data["cards"]["all_time"])
        summary = self.client.get("/api/v1/studio/financial-summary/").json()
        self.assertEqual(summary["refunds"], [])

    def test_product_og_tags_served_when_shop_enabled(self):
        import tempfile
        from pathlib import Path

        template = (
            "<html><head><title>The Journal — A space for the in-between</title>"
            '<meta content="Thoughtful writing and good conversation, gathered in one place." name="description" />'
            "</head><body></body></html>"
        )
        with tempfile.TemporaryDirectory() as tmp:
            dist = Path(tmp)
            (dist / "index.html").write_text(template, encoding="utf-8")
            with override_settings(FRONTEND_DIST_DIR=dist):
                response = self.client.get("/products/notebook")
        html_body = response.content.decode()
        self.assertIn("Notebook", html_body)
        self.assertIn("og:title", html_body)
