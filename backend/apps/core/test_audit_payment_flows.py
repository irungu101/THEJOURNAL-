"""Verification audit: realistic Paystack flows for all four payment types."""
import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.test import Client, override_settings
from django.utils import timezone

from apps.accounts.models import User
from apps.events.models import Event, EventTicketOrder, IssuedTicket, TicketType
from apps.memberships.models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    MembershipPlan,
    PaymentTransaction,
)
from apps.products.models import Order, Product
from apps.products.shop_services import stock_available

from .test_journeys_commerce import PAYSTACK_TEST, CommerceBase, FakePaystackResponse


@override_settings(**PAYSTACK_TEST)
class AuditPaymentFlowTests(CommerceBase):
    def setUp(self):
        super().setUp()
        self.plan = MembershipPlan.objects.create(
            name="Audit Monthly",
            slug="audit-monthly",
            price=Decimal("500.00"),
            currency="KES",
            duration_days=30,
            is_active=True,
        )
        self.product = Product.objects.create(
            name="Audit Tote",
            slug="audit-tote",
            product_type=Product.ProductType.PHYSICAL,
            price=Decimal("800.00"),
            currency="KES",
            stock_quantity=3,
            status=Product.Status.PUBLISHED,
            published_at=timezone.now(),
        )
        now = timezone.now()
        self.event = Event.objects.create(
            title="Audit Event",
            slug="audit-event",
            description="Audit event description",
            venue="The Hall",
            delivery_mode=Event.DeliveryMode.IN_PERSON,
            start_at=now + timedelta(days=5),
            end_at=now + timedelta(days=5, hours=2),
            timezone="UTC",
            status=Event.Status.PUBLISHED,
            published_at=now,
        )
        self.ticket = TicketType.objects.create(
            event=self.event,
            name="Standard",
            price=Decimal("400.00"),
            currency="KES",
            quantity_available=10,
            is_active=True,
        )

    def initialize(self, url, payload, client=None):
        response, captured = self.init_payment(url, payload, client=client)
        self.assertEqual(response.status_code, 200, response.content)
        return response, captured

    def realistic_verification(self, reference, *, email="payer-other@example.com"):
        payment = PaymentTransaction.objects.get(internal_reference=reference)
        return self.verify_reference(
            reference,
            amount=int(payment.amount * 100),
            currency=payment.currency,
            customer_email=email,
        )

    def deliver_webhook(self, reference, verification=None):
        verification = verification or self.realistic_verification(reference)
        response = self.post_webhook(reference, verification)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json(), {"status": "processed"})
        return response

    def verify_return(self, url, reference):
        response = self.client.post(
            url, {"reference": reference}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        return response

    def test_all_four_types_with_other_payer_email_fulfil_once(self):
        self.client.force_login(self.reader)

        # 1. Article purchase.
        article_init, article_payload = self.initialize(
            "/api/v1/payments/article/initialize/", {"article_id": self.article.id}
        )
        self.assertEqual(article_payload["payload"]["amount"], "20000")
        self.assertEqual(article_payload["payload"]["currency"], "KES")
        article_ref = article_init.json()["reference"]
        article_webhook = self.deliver_webhook(article_ref)
        self.assertNotIn("refund", article_webhook.content.decode().lower())
        duplicate_webhook = self.deliver_webhook(article_ref)
        self.assertNotIn("refund", duplicate_webhook.content.decode().lower())
        article_return = self.verify_return(
            "/api/v1/payments/article/verify/", article_ref
        )
        self.assertNotIn("refund", article_return.content.decode().lower())
        self.assertEqual(
            ArticlePurchase.objects.filter(
                reader=self.reader, status=ArticlePurchase.Status.SUCCESSFUL
            ).count(),
            1,
        )
        self.assertEqual(Entitlement.objects.filter(reader=self.reader).count(), 1)
        detail = self.client.get("/api/v1/articles/paid-story/").json()
        self.assertTrue(detail["has_full_content_access"])
        self.assertIn("Secret paid ending.", json.dumps(detail["content"]))

        # 2. Membership pass.
        pass_init, pass_payload = self.initialize(
            "/api/v1/payments/membership/initialize/", {"plan_id": self.plan.id}
        )
        self.assertEqual(pass_payload["payload"]["amount"], "50000")
        self.assertEqual(pass_payload["payload"]["currency"], "KES")
        pass_ref = pass_init.json()["reference"]
        self.assertNotIn("refund", pass_init.content.decode().lower())
        self.deliver_webhook(pass_ref)
        self.deliver_webhook(pass_ref)
        self.verify_return("/api/v1/payments/verify/", pass_ref)
        self.assertEqual(
            Membership.objects.filter(reader=self.reader, status=Membership.Status.ACTIVE).count(),
            1,
        )
        self.assertEqual(
            Membership.objects.filter(reader=self.reader).count(),
            1,
        )
        # Pass opens the other paid article too.
        other_paid = self.article
        other_paid.pk = None
        other_paid.slug = "second-paid-story"
        other_paid.title = "Second paid story"
        other_paid.save()
        detail = self.client.get(f"/api/v1/articles/{other_paid.slug}/").json()
        self.assertTrue(detail["has_full_content_access"])
        self.assertIn("Secret paid ending.", json.dumps(detail["content"]))

        # 3. Shop order.
        shop_init, shop_payload = self.initialize(
            "/api/v1/payments/shop/initialize/",
            {
                "items": [{"product_id": self.product.pk, "quantity": 1, "price": "1.00"}],
                "customer": {"full_name": "Reader One", "phone": "0712345678"},
                "fulfilment_method": "COLLECTION",
            },
        )
        self.assertEqual(shop_payload["payload"]["amount"], "80000")
        self.assertEqual(shop_payload["payload"]["currency"], "KES")
        shop_ref = shop_init.json()["reference"]
        self.assertNotIn("refund", shop_init.content.decode().lower())
        shop_order = Order.objects.get(payment_reference=shop_ref)
        self.deliver_webhook(shop_ref)
        self.deliver_webhook(shop_ref)
        shop_return = self.verify_return("/api/v1/payments/shop/verify/", shop_ref)
        self.assertNotIn("refund", shop_return.content.decode().lower())
        shop_order.refresh_from_db()
        self.assertEqual(shop_order.status, Order.Status.PAID)
        self.assertEqual(Order.objects.filter(reader=self.reader).count(), 1)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 2)
        self.assertEqual(stock_available(product=self.product), 2)

        # 4. Event ticket.
        event_init, event_payload = self.initialize(
            "/api/v1/payments/event/initialize/",
            {
                "ticket_type_id": self.ticket.id,
                "quantity": 1,
                "holder_name": "Reader One",
                "holder_email": "holder-other@example.com",
            },
        )
        self.assertEqual(event_payload["payload"]["amount"], "40000")
        self.assertEqual(event_payload["payload"]["currency"], "KES")
        event_ref = event_init.json()["reference"]
        self.assertNotIn("refund", event_init.content.decode().lower())
        self.deliver_webhook(event_ref)
        self.deliver_webhook(event_ref)
        event_return = self.verify_return("/api/v1/payments/event/verify/", event_ref)
        self.assertNotIn("refund", event_return.content.decode().lower())
        ticket_order = EventTicketOrder.objects.get(transaction_reference=event_ref)
        self.assertEqual(ticket_order.status, EventTicketOrder.Status.SUCCESSFUL)
        self.assertEqual(IssuedTicket.objects.filter(order=ticket_order).count(), 1)
        self.assertEqual(EventTicketOrder.objects.filter(reader=self.reader).count(), 1)

        for reference in (article_ref, pass_ref, shop_ref, event_ref):
            payment = PaymentTransaction.objects.get(internal_reference=reference)
            self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
            self.assertEqual(payment.reader, self.reader)

    def test_wrong_amount_and_currency_are_held_for_shop_and_event(self):
        self.client.force_login(self.reader)
        shop_init, _ = self.initialize(
            "/api/v1/payments/shop/initialize/",
            {
                "items": [{"product_id": self.product.pk, "quantity": 1}],
                "customer": {"full_name": "Reader One", "phone": "0712345678"},
                "fulfilment_method": "COLLECTION",
            },
        )
        shop_ref = shop_init.json()["reference"]
        wrong_amount = self.verify_reference(shop_ref, amount=79999)
        response = self.post_webhook(shop_ref, wrong_amount)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json(), {"status": "ignored"})
        payment = PaymentTransaction.objects.get(internal_reference=shop_ref)
        self.assertEqual(payment.status, PaymentTransaction.Status.MISMATCH)
        self.assertEqual(payment.mismatch_reason["reason"], "amount_mismatch")
        order = Order.objects.get(payment_reference=shop_ref)
        self.assertEqual(order.status, Order.Status.PENDING)
        self.product.refresh_from_db()
        self.assertEqual(stock_available(product=self.product), 2)

        event_init, _ = self.initialize(
            "/api/v1/payments/event/initialize/",
            {
                "ticket_type_id": self.ticket.id,
                "quantity": 1,
                "holder_name": "Reader One",
                "holder_email": self.reader.email,
            },
        )
        event_ref = event_init.json()["reference"]
        wrong_currency = self.verify_reference(event_ref, currency="USD")
        self.post_webhook(event_ref, wrong_currency)
        payment = PaymentTransaction.objects.get(internal_reference=event_ref)
        self.assertEqual(payment.status, PaymentTransaction.Status.MISMATCH)
        self.assertEqual(payment.mismatch_reason["reason"], "currency_mismatch")
        self.assertEqual(IssuedTicket.objects.count(), 0)
        self.assertEqual(
            EventTicketOrder.objects.get(transaction_reference=event_ref).status,
            EventTicketOrder.Status.PENDING,
        )

        # Studio re-check now succeeds for the held shop payment and fulfils once.
        shop_payment = PaymentTransaction.objects.get(internal_reference=shop_ref)
        self.client.force_login(self.owner)
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.realistic_verification(shop_ref),
        ):
            reverify = self.client.post(
                f"/api/v1/studio/payments/{shop_payment.pk}/reverify/",
                content_type="application/json",
            )
        self.assertEqual(reverify.status_code, 200, reverify.content)
        self.assertEqual(reverify.json()["outcome"], "successful")
        order.refresh_from_db()
        self.assertEqual(order.status, Order.Status.PAID)
        self.assertEqual(Order.objects.filter(payment_reference=shop_ref).count(), 1)

    def test_bad_signature_grants_nothing(self):
        self.client.force_login(self.reader)
        shop_init, _ = self.initialize(
            "/api/v1/payments/shop/initialize/",
            {
                "items": [{"product_id": self.product.pk, "quantity": 1}],
                "customer": {"full_name": "Reader One", "phone": "0712345678"},
                "fulfilment_method": "COLLECTION",
            },
        )
        shop_ref = shop_init.json()["reference"]
        response = self.post_webhook(shop_ref, signature="tampered")
        self.assertEqual(response.status_code, 401)
        payment = PaymentTransaction.objects.get(internal_reference=shop_ref)
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)
        self.assertEqual(
            Order.objects.get(payment_reference=shop_ref).status, Order.Status.PENDING
        )

    def test_member_and_expired_member_access_on_article_list_and_detail(self):
        now = timezone.now()
        membership = Membership.objects.create(
            reader=self.reader,
            plan=self.plan,
            plan_name=self.plan.name,
            price_paid=self.plan.price,
            status=Membership.Status.ACTIVE,
            period_start=now - timedelta(days=1),
            period_end=now + timedelta(days=10),
        )
        self.client.force_login(self.reader)
        detail = self.client.get("/api/v1/articles/paid-story/").json()
        self.assertTrue(detail["has_full_content_access"])
        listing = self.client.get("/api/v1/articles/")
        self.assertEqual(listing.status_code, 200)
        self.assertNotIn("Secret paid ending.", listing.content.decode())

        Membership.objects.filter(pk=membership.pk).update(
            period_end=now - timedelta(seconds=1)
        )
        detail = self.client.get("/api/v1/articles/paid-story/").json()
        self.assertFalse(detail["has_full_content_access"])
        self.assertNotIn("Secret paid ending.", json.dumps(detail["content"]))
