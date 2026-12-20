"""End-to-end journey tests: Studio access, finance totals and IDOR."""
import json
from datetime import datetime, timedelta, timezone as dt_timezone
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.urls import URLPattern, URLResolver, get_resolver
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.core.models import Notification
from apps.events.models import Event, TicketType
from apps.memberships.models import Membership, MembershipPlan, PaymentTransaction
from apps.products.models import Order, Product
from apps.rewards.models import RewardGrant

from .test_journeys_commerce import PAYSTACK_TEST, CommerceBase, FakePaystackResponse


def iter_url_paths(patterns=None, prefix=""):
    for entry in patterns if patterns is not None else get_resolver().url_patterns:
        if isinstance(entry, URLResolver):
            yield from iter_url_paths(entry.url_patterns, prefix + str(entry.pattern))
        elif isinstance(entry, URLPattern):
            yield prefix + str(entry.pattern)


STUDIO_PREFIXES = (
    "api/v1/studio/",
    "api/v1/shop/studio/",
    "api/v1/community/owner/",
    "api/v1/community/settings/",
    "api/v1/community/house-rules/",
    "api/v1/community/moderate/",
)


def materialize(path):
    import re

    path = re.sub(r"<int:[^>]+>", "1", path)
    path = re.sub(r"<slug:[^>]+>", "general", path)
    path = re.sub(r"<str:[^>]+>", "delete", path)
    return "/" + path


@override_settings(**PAYSTACK_TEST)
class StudioAccessJourneyTests(CommerceBase):
    def setUp(self):
        super().setUp()
        self.normal = User.objects.create_user(
            email="normal@example.com", password="Reader-pass-123!", display_name="Normal"
        )

    def test_every_studio_endpoint_rejects_anonymous_and_normal_users(self):
        paths = sorted(
            {
                materialize(path)
                for path in iter_url_paths()
                if path.startswith(STUDIO_PREFIXES) and "<" not in path
            }
        )
        self.assertGreater(len(paths), 25)
        for label, user in (("anonymous", None), ("reader", self.normal)):
            client = Client()
            if user is not None:
                client.force_login(user)
            for path in paths:
                is_theme = path.startswith(
                    ("/api/v1/community/settings/", "/api/v1/community/house-rules/")
                )
                if is_theme:
                    response = client.patch(
                        path, {"name": "Hacked"}, content_type="application/json"
                    )
                else:
                    response = client.get(path)
                allowed = (401, 403) if user is None else (401, 403, 405)
                self.assertIn(
                    response.status_code,
                    allowed,
                    f"{label} {path} returned {response.status_code}",
                )


@override_settings(**PAYSTACK_TEST)
class FinanceJourneyTests(CommerceBase):
    def setUp(self):
        super().setUp()
        self.plan = MembershipPlan.objects.create(
            name="Monthly", slug="finance-monthly", price=Decimal("500.00"),
            currency="KES", duration_days=30, is_active=True,
        )
        self.product = Product.objects.create(
            name="Journal", slug="journal", product_type=Product.ProductType.PHYSICAL,
            price=Decimal("300.00"), currency="KES", stock_quantity=5,
            status=Product.Status.PUBLISHED, published_at=timezone.now(),
        )
        now = timezone.now()
        self.event = Event.objects.create(
            title="Finance event", slug="finance-event", description="Event",
            venue="The Hall", delivery_mode=Event.DeliveryMode.IN_PERSON,
            start_at=now + timedelta(days=4), end_at=now + timedelta(days=4, hours=2),
            timezone="UTC", status=Event.Status.PUBLISHED, published_at=now,
        )
        self.ticket = TicketType.objects.create(
            event=self.event, name="Standard", price=Decimal("400.00"), currency="KES",
            quantity_available=10, is_active=True,
        )

    def run_purchase(self, url, payload):
        response, _ = self.init_payment(url, payload)
        self.assertIn(response.status_code, (200, 201), response.content)
        reference = response.json()["reference"]
        webhook = self.post_webhook(reference)
        self.assertEqual(webhook.status_code, 200, webhook.content)
        self.assertEqual(webhook.json(), {"status": "processed"})
        return reference

    def test_finance_totals_match_real_purchases_and_exclude_complimentary_failed_pending(self):
        self.client.force_login(self.reader)
        self.run_purchase(
            "/api/v1/payments/article/initialize/",
            {"article_id": self.article.id, "terms_accepted": True},
        )
        self.run_purchase(
            "/api/v1/payments/membership/initialize/",
            {"plan_id": self.plan.id, "terms_accepted": True},
        )
        self.run_purchase(
            "/api/v1/payments/shop/initialize/",
            {
                "items": [{"product_id": self.product.id, "quantity": 1}],
                "customer": {"full_name": "Reader One", "phone": "0712345678"},
                "fulfilment_method": "COLLECTION",
                "terms_accepted": True,
            },
        )
        self.run_purchase(
            "/api/v1/payments/event/initialize/",
            {
                "ticket_type_id": self.ticket.id,
                "quantity": 1,
                "holder_name": "Reader One",
                "holder_email": self.reader.email,
                "terms_accepted": True,
            },
        )

        # Complimentary article access for another reader must not count.
        self.client.force_login(self.owner)
        granted = self.client.post(
            f"/api/v1/studio/readers/{self.other.id}/complimentary/article/",
            {"article_id": self.article.id},
            content_type="application/json",
        )
        self.assertEqual(granted.status_code, 201, granted.content)

        # Failed and pending payments must not count.
        now = timezone.now()
        for ref, status, amount, tx_type in (
            ("FIN-FAIL", PaymentTransaction.Status.FAILED, "999.00", PaymentTransaction.TransactionType.ARTICLE_PURCHASE),
            ("FIN-PEND", PaymentTransaction.Status.PENDING, "555.00", PaymentTransaction.TransactionType.PRODUCT_PURCHASE),
            ("FIN-REF", PaymentTransaction.Status.REFUNDED, "444.00", PaymentTransaction.TransactionType.EVENT_TICKET),
        ):
            PaymentTransaction.objects.create(
                reader=self.reader, amount=Decimal(amount), currency="KES",
                transaction_type=tx_type, status=status,
                internal_reference=ref, external_reference=ref if status != PaymentTransaction.Status.PENDING else None,
            )

        data = self.client.get("/api/v1/studio/finance/?range=30d").json()
        totals = {row["source"]: row["amount"] for row in data["sources"]}
        self.assertEqual(totals["articles"], "200.00")
        self.assertEqual(totals["memberships"], "500.00")
        self.assertEqual(totals["shop"], "300.00")
        self.assertEqual(totals["events"], "400.00")
        self.assertEqual(data["range_total"], "1400.00")
        self.assertEqual(data["cards"]["pending"], "555.00")

        listing = self.client.get("/api/v1/studio/finance/transactions/?range=30d").json()
        self.assertEqual(listing["count"], 4)
        self.assertEqual(
            {row["reference"] for row in listing["results"]},
            set(
                PaymentTransaction.objects.filter(status="SUCCESSFUL").values_list(
                    "internal_reference", flat=True
                )
            ),
        )

        # Complimentary access does not create a payment transaction.
        self.assertEqual(
            PaymentTransaction.objects.filter(related_purchase__is_complimentary=True).count(), 0
        )

        # Nairobi day boundary: 20:30 UTC is 23:30 EAT same day; 21:30 UTC is next day.
        PaymentTransaction.objects.all().delete()
        early = PaymentTransaction.objects.create(
            reader=self.reader, amount=Decimal("111.00"), currency="KES",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="NAI-EARLY", external_reference="NAI-EARLY",
        )
        late = PaymentTransaction.objects.create(
            reader=self.reader, amount=Decimal("222.00"), currency="KES",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="NAI-LATE", external_reference="NAI-LATE",
        )
        PaymentTransaction.objects.filter(pk=early.pk).update(
            created_at=datetime(2026, 6, 15, 20, 30, tzinfo=dt_timezone.utc)
        )
        PaymentTransaction.objects.filter(pk=late.pk).update(
            created_at=datetime(2026, 6, 15, 21, 30, tzinfo=dt_timezone.utc)
        )
        day15 = self.client.get(
            "/api/v1/studio/finance/?range=custom&start=2026-06-15&end=2026-06-15"
        ).json()
        day16 = self.client.get(
            "/api/v1/studio/finance/?range=custom&start=2026-06-16&end=2026-06-16"
        ).json()
        self.assertEqual(day15["range_total"], "111.00")
        self.assertEqual(day16["range_total"], "222.00")


@override_settings(**PAYSTACK_TEST)
class IdorJourneyTests(CommerceBase):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.a = User.objects.create_user(
            email="idor-a@example.com", password="Reader-pass-123!", display_name="Reader A"
        )
        self.b = User.objects.create_user(
            email="idor-b@example.com", password="Reader-pass-123!", display_name="Reader B"
        )
        self.plan = MembershipPlan.objects.create(
            name="Pass", slug="idor-pass", price=Decimal("500"), currency="KES",
            duration_days=30, is_active=True,
        )
        now = timezone.now()
        for user in (self.a, self.b):
            Membership.objects.create(
                reader=user, plan=self.plan, plan_name=self.plan.name,
                price_paid=self.plan.price, status=Membership.Status.ACTIVE,
                period_start=now - timedelta(days=1), period_end=now + timedelta(days=20),
            )
        self.product = Product.objects.create(
            name="IDOR item", slug="idor-item", product_type=Product.ProductType.PHYSICAL,
            price=Decimal("300.00"), currency="KES", stock_quantity=5,
            status=Product.Status.PUBLISHED, published_at=now,
        )
        self.event = Event.objects.create(
            title="IDOR event", slug="idor-event", description="Event", venue="Hall",
            delivery_mode=Event.DeliveryMode.IN_PERSON,
            start_at=now + timedelta(days=3), end_at=now + timedelta(days=3, hours=1),
            timezone="UTC", status=Event.Status.PUBLISHED, published_at=now,
        )
        self.free_ticket = TicketType.objects.create(
            event=self.event, name="Free", price=Decimal("0"), currency="KES",
            quantity_available=5, is_active=True,
        )

    def test_user_a_cannot_read_or_change_user_b_resources(self):
        # B buys a shop order (fulfilled).
        b_client = Client()
        b_client.force_login(self.b)
        init_shop, _ = self.init_payment(
            "/api/v1/payments/shop/initialize/",
            {
                "items": [{"product_id": self.product.id, "quantity": 1}],
                "customer": {"full_name": "Reader B", "phone": "0712345678"},
                "fulfilment_method": "COLLECTION",
                "terms_accepted": True,
            },
            client=b_client,
        )
        self.assertEqual(init_shop.status_code, 200, init_shop.content)
        shop_ref = init_shop.json()["reference"]
        self.assertEqual(self.post_webhook(shop_ref).status_code, 200)
        shop_order = Order.objects.get(payment_reference=shop_ref)

        # B gets a free ticket order.
        ticket_response = b_client.post(
            "/api/v1/payments/event/initialize/",
            {
                "ticket_type_id": self.free_ticket.id,
                "quantity": 1,
                "holder_name": "Reader B",
                "holder_email": self.b.email,
                "terms_accepted": True,
            },
            content_type="application/json",
        )
        self.assertEqual(ticket_response.status_code, 200, ticket_response.content)
        ticket_order_id = ticket_response.json()["order"]["id"]

        # B gets a notification from the owner marking the order ready.
        self.client.force_login(self.owner)
        self.assertEqual(
            self.client.post(
                f"/api/v1/shop/studio/orders/{shop_order.pk}/transition/",
                {"status": "READY"},
                content_type="application/json",
            ).status_code,
            200,
        )
        notification = Notification.objects.get(user=self.b, kind="ORDER_READY")

        # B gets a reward grant and a private thread.
        self.assertEqual(
            self.client.post(
                "/api/v1/rewards/owner/grants/",
                {"user_id": self.b.id, "kind": "CREDITS", "credits": 2},
                content_type="application/json",
            ).status_code,
            201,
        )
        self.assertEqual(
            b_client.post(
                f"/api/v1/community/channels/direct-{self.b.id}/messages/",
                {"body": "Private for creator"},
                content_type="application/json",
            ).status_code,
            201,
        )

        a_client = Client()
        a_client.force_login(self.a)
        # Orders and receipts.
        self.assertEqual(a_client.get(f"/api/v1/shop/me/orders/{shop_order.pk}/").status_code, 404)
        self.assertEqual(
            a_client.post(
                f"/api/v1/shop/me/orders/{shop_order.pk}/resend-receipt/",
                content_type="application/json",
            ).status_code,
            404,
        )
        # Tickets.
        self.assertEqual(
            a_client.get(f"/api/v1/events/me/tickets/{ticket_order_id}/").status_code, 404
        )
        self.assertEqual(
            a_client.post(
                f"/api/v1/events/me/tickets/{ticket_order_id}/resend/",
                content_type="application/json",
            ).status_code,
            404,
        )
        # Notifications.
        self.assertEqual(
            a_client.post(
                f"/api/v1/notifications/{notification.pk}/read/",
                content_type="application/json",
            ).status_code,
            404,
        )
        mine_notifications = a_client.get("/api/v1/notifications/").json()
        self.assertNotIn(notification.pk, [row["id"] for row in mine_notifications["results"]])
        # Rewards: A sees only their own (empty) history.
        rewards = a_client.get("/api/v1/rewards/me/").json()
        self.assertEqual(rewards["credit_balance"], 0)
        self.assertEqual(rewards["history"], [])
        self.assertEqual(RewardGrant.objects.filter(user=self.b).count(), 1)
        # Payment references of B cannot be verified by A.
        for url in ("/api/v1/payments/verify/", "/api/v1/payments/shop/verify/"):
            response = a_client.post(
                url, {"reference": shop_ref}, content_type="application/json"
            )
            self.assertEqual(response.status_code, 404, url)
        # Private thread.
        self.assertEqual(
            a_client.get(f"/api/v1/community/channels/direct-{self.b.id}/messages/").status_code,
            403,
        )
        self.assertEqual(
            a_client.post(
                f"/api/v1/community/channels/direct-{self.b.id}/messages/",
                {"body": "Snooping"},
                content_type="application/json",
            ).status_code,
            403,
        )
        # B still has their own access.
        self.assertEqual(b_client.get(f"/api/v1/shop/me/orders/{shop_order.pk}/").status_code, 200)
        self.assertEqual(
            b_client.get(f"/api/v1/events/me/tickets/{ticket_order_id}/").status_code, 200
        )
