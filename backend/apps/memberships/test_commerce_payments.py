import hashlib
import hmac
import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category
from apps.events.models import Event, EventSettlement, EventTicketOrder, IssuedTicket, TicketType
from apps.products.models import Product, ProductOrder
from .models import Entitlement, PaymentTransaction
from .paystack import PaystackVerification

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


def signature(raw_body, secret="sk_test_secret"):
    return hmac.new(
        secret.encode("utf-8"),
        raw_body,
        hashlib.sha512,
    ).hexdigest()


@override_settings(**PAYSTACK_TEST_SETTINGS)
class CommercePaymentTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.reader = User.objects.create_user(
            email="commerce-reader@example.com",
            password="Reader-password-123!",
            display_name="Commerce Reader",
        )
        self.other = User.objects.create_user(
            email="other-commerce@example.com",
            password="Reader-password-123!",
            display_name="Other Reader",
        )
        self.owner = User.objects.create_user(
            email="commerce-owner@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        now = timezone.now()
        self.physical = Product.objects.create(
            name="Printed book",
            slug="printed-book",
            product_type=Product.ProductType.PHYSICAL,
            price=Decimal("1250.00"),
            currency="KES",
            stock_quantity=5,
            status=Product.Status.PUBLISHED,
            published_at=now,
        )
        self.digital = Product.objects.create(
            name="Free workbook",
            slug="free-workbook",
            product_type=Product.ProductType.DIGITAL,
            price=Decimal("0.00"),
            currency="KES",
            digital_delivery_url="https://example.com/downloads/workbook.pdf",
            status=Product.Status.PUBLISHED,
            published_at=now,
        )
        self.event = Event.objects.create(
            title="External lecture",
            slug="external-lecture",
            delivery_mode=Event.DeliveryMode.ONLINE,
            start_at=now + timedelta(days=5),
            end_at=now + timedelta(days=5, hours=2),
            organizer_type=Event.OrganizerType.EXTERNAL,
            organizer_name="Guest Collective",
            organizer_email="guest@example.com",
            organizer_phone="+254700000000",
            status=Event.Status.PUBLISHED,
            published_at=now,
        )
        self.ticket = TicketType.objects.create(
            event=self.event,
            name="Standard",
            price=Decimal("500.00"),
            currency="KES",
            quantity_available=2,
            sales_start_at=now - timedelta(days=1),
            sales_end_at=now + timedelta(days=4),
        )
        self.product_endpoint = reverse("payments:product-purchase-initialize")
        self.product_verify_endpoint = reverse("payments:product-purchase-verify")
        self.event_endpoint = reverse("payments:event-ticket-initialize")
        self.event_verify_endpoint = reverse("payments:event-ticket-verify")
        self.article = Article.objects.create(
            title="Paid feature",
            slug="paid-feature",
            content=[{"id": "preview", "text": "Preview"}],
            author=self.owner,
            category=Category.objects.create(name="Essays", slug="essays"),
            status=Article.Status.PUBLISHED,
            published_at=now,
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            preview_boundary="preview",
            price=Decimal("300.00"),
            currency="KES",
        )

    def csrf(self):
        return self.client.get(reverse("accounts:csrf")).json()["csrf_token"]

    def post(self, url, data, user=None):
        if user is not None:
            self.client.force_login(user)
        if isinstance(data, dict) and "/initialize/" in url:
            data = dict(data)
            data.setdefault("terms_accepted", True)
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

    def init_payload(self):
        return {
            "email": self.reader.email,
            "amount": "10000",
            "currency": "KES",
            "reference": "placeholder",
        }

    def fake_initialize(self, captured):
        def fake_open(request, timeout):
            payload = json.loads(request.data)
            captured.append((request, payload))
            return FakeResponse(
                {
                    "status": True,
                    "data": {
                        "authorization_url": "https://checkout.paystack.com/session",
                        "access_code": "access",
                        "reference": payload["reference"],
                    },
                }
            )
        return fake_open

    def verification(self, payment, *, amount=None, currency=None, status="success", fees=30):
        return PaystackVerification(
            status=status,
            reference=payment.external_reference,
            amount=amount
            if amount is not None
            else int(payment.amount * 100),
            currency=currency or payment.currency,
            customer_email=payment.reader.email,
            fees=fees,
        )

    def pending_product_payment(self, quantity=2):
        captured = []
        with patch("apps.memberships.paystack._open_request", side_effect=self.fake_initialize(captured)):
            response = self.post(
                self.product_endpoint,
                {
                    "product_id": self.physical.pk,
                    "quantity": quantity,
                    "recipient_name": "Reader One",
                    "phone": "+254700000001",
                    "address_line_1": "1 Book Street",
                    "city": "Nairobi",
                    "country": "Kenya",
                },
                user=self.reader,
            )
        self.assertEqual(response.status_code, 200, response.content)
        payment = PaymentTransaction.objects.order_by("-pk").first()
        return payment, captured, response

    def test_physical_product_checkout_uses_server_price_reserves_stock_and_fulfils_once(self):
        payment, captured, response = self.pending_product_payment(quantity=2)
        order = ProductOrder.objects.get(pk=payment.related_product_order_id)
        self.assertEqual(order.status, ProductOrder.Status.PENDING)
        self.assertEqual(order.amount, Decimal("2500.00"))
        self.assertEqual(order.unit_price, Decimal("1250.00"))
        self.assertEqual(order.currency, "KES")
        self.assertEqual(order.quantity, 2)
        self.assertEqual(order.recipient_name, "Reader One")
        product = Product.objects.get(pk=self.physical.pk)
        self.assertEqual(product.stock_quantity, 5)
        self.assertEqual(response.json()["reference"], payment.internal_reference)
        request, payload = captured[0]
        self.assertEqual(payload["amount"], "250000")
        self.assertEqual(payload["currency"], "KES")
        self.assertEqual(payload["email"], self.reader.email)
        self.assertEqual(payload["reference"], payment.internal_reference)
        self.assertEqual(payload["callback_url"], "http://localhost:5173/membership/payment/return")
        self.assertEqual(request.get_header("Authorization"), "Bearer sk_test_secret")

        self.client.force_login(self.reader)
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(payment, fees=5000),
        ):
            first = self.post(self.product_verify_endpoint, {"reference": payment.internal_reference}, user=self.reader)
            second = self.post(self.product_verify_endpoint, {"reference": payment.internal_reference}, user=self.reader)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(first.json()["order"]["amount"], "2500.00")
        order.refresh_from_db()
        payment.refresh_from_db()
        product.refresh_from_db()
        self.assertEqual(order.status, ProductOrder.Status.SUCCESSFUL)
        self.assertEqual(product.stock_quantity, 3)
        self.assertEqual(payment.provider_fees, Decimal("50.00"))
        self.assertEqual(ProductOrder.objects.filter(pk=order.pk).count(), 1)
        self.assertEqual(
            Entitlement.objects.filter(
                reader=self.reader, kind=Entitlement.Kind.PRODUCT, status=Entitlement.Status.ACTIVE
            ).count(),
            1,
        )

    def test_product_rejects_overselling_price_tampering_and_cross_user_access(self):
        payment, _, _ = self.pending_product_payment(quantity=2)
        response = self.post(
            self.product_endpoint,
            {
                "product_id": self.physical.pk,
                "quantity": 4,
                "recipient_name": "Reader One",
                "phone": "1",
                "address_line_1": "Street",
                "city": "Nairobi",
                "country": "Kenya",
            },
            user=self.reader,
        )
        self.assertEqual(response.status_code, 409)

        tampered = self.post(
            self.product_endpoint,
            {"product_id": self.physical.pk, "quantity": 1, "amount": "1.00", "currency": "USD"},
            user=self.other,
        )
        self.assertEqual(tampered.status_code, 400)
        self.assertIn("amount", tampered.json())

        with patch("apps.memberships.payment_views.verify_paystack_transaction") as verify:
            cross = self.post(self.product_verify_endpoint, {"reference": payment.internal_reference}, user=self.other)
        self.assertEqual(cross.status_code, 404)
        verify.assert_not_called()

        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(payment, amount=100),
        ):
            mismatch = self.post(
                self.product_verify_endpoint,
                {"reference": payment.internal_reference},
                user=self.reader,
            )
        self.assertEqual(mismatch.status_code, 502)
        order = ProductOrder.objects.get(pk=payment.related_product_order_id)
        self.assertEqual(order.status, ProductOrder.Status.PENDING)
        self.assertEqual(Entitlement.objects.filter(kind=Entitlement.Kind.PRODUCT).count(), 0)

        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(payment, currency="USD"),
        ):
            currency_mismatch = self.post(
                self.product_verify_endpoint,
                {"reference": payment.internal_reference},
                user=self.reader,
            )
        self.assertEqual(currency_mismatch.status_code, 502)
        self.assertEqual(currency_mismatch.json()["status"], "verification_mismatch")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.MISMATCH)
        self.assertEqual(payment.verify_reason_code, "currency_mismatch")
        self.assertGreaterEqual(payment.verify_attempts, 2)
        order.refresh_from_db()
        self.assertEqual(order.status, ProductOrder.Status.PENDING)
        self.assertEqual(Entitlement.objects.filter(kind=Entitlement.Kind.PRODUCT).count(), 0)

    def test_failed_and_expired_product_payments_release_reservations(self):
        payment, _, _ = self.pending_product_payment(quantity=2)
        order = ProductOrder.objects.get(pk=payment.related_product_order_id)
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(payment, status="abandoned"),
        ):
            failed = self.post(
                self.product_verify_endpoint,
                {"reference": payment.internal_reference},
                user=self.reader,
            )
        self.assertEqual(failed.status_code, 402)
        order.refresh_from_db()
        self.assertEqual(order.status, ProductOrder.Status.FAILED)

        payment2, _, _ = self.pending_product_payment(quantity=5)
        order2 = ProductOrder.objects.get(pk=payment2.related_product_order_id)
        order2.reservation_expires_at = timezone.now() - timedelta(minutes=1)
        order2.save(update_fields=("reservation_expires_at", "updated_at"))
        captured = []
        with patch("apps.memberships.paystack._open_request", side_effect=self.fake_initialize(captured)):
            retry = self.post(
                self.product_endpoint,
                {
                    "product_id": self.physical.pk,
                    "quantity": 5,
                    "recipient_name": "Reader One",
                    "phone": "1",
                    "address_line_1": "Street",
                    "city": "Nairobi",
                    "country": "Kenya",
                },
                user=self.reader,
            )
        self.assertEqual(retry.status_code, 200, retry.content)

    def test_free_digital_product_grants_access_and_reader_order_visibility(self):
        with override_settings(
            PAYSTACK_PUBLIC_KEY="",
            PAYSTACK_SECRET_KEY="",
        ):
            response = self.post(
                self.product_endpoint,
                {"product_id": self.digital.pk, "quantity": 1},
                user=self.reader,
            )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(response.json()["free"])
        order = ProductOrder.objects.get(product=self.digital)
        self.assertEqual(order.status, ProductOrder.Status.SUCCESSFUL)
        self.assertEqual(order.amount, Decimal("0.00"))
        self.assertEqual(Entitlement.objects.filter(kind=Entitlement.Kind.PRODUCT).count(), 1)

        self.client.force_login(self.reader)
        own = self.client.get(reverse("products:reader-product-orders"))
        self.assertEqual(own.status_code, 200)
        self.assertNotIn("digital_delivery_url", own.json()["results"][0])
        self.client.force_login(self.other)
        other = self.client.get(reverse("products:reader-product-orders"))
        self.assertEqual(other.json()["count"], 0)

    def test_unpublished_and_out_of_stock_products_cannot_be_bought(self):
        self.physical.status = Product.Status.DRAFT
        self.physical.save()
        response = self.post(
            self.product_endpoint,
            {
                "product_id": self.physical.pk,
                "quantity": 1,
                "recipient_name": "Reader",
                "phone": "1",
                "address_line_1": "Street",
                "city": "Nairobi",
                "country": "Kenya",
            },
            user=self.reader,
        )
        self.assertEqual(response.status_code, 409)

        self.physical.status = Product.Status.PUBLISHED
        self.physical.published_at = timezone.now()
        self.physical.stock_quantity = 0
        self.physical.save()
        sold_out = self.post(
            self.product_endpoint,
            {
                "product_id": self.physical.pk,
                "quantity": 1,
                "recipient_name": "Reader",
                "phone": "1",
                "address_line_1": "Street",
                "city": "Nairobi",
                "country": "Kenya",
            },
            user=self.reader,
        )
        self.assertEqual(sold_out.status_code, 409)

    def test_paid_event_ticket_checkout_prevents_overselling_and_issues_once(self):
        captured = []
        with patch("apps.memberships.paystack._open_request", side_effect=self.fake_initialize(captured)):
            response = self.post(
                self.event_endpoint,
                {
                    "ticket_type_id": self.ticket.pk,
                    "quantity": 2,
                    "holder_name": "Ticket Holder",
                    "holder_email": "holder@example.com",
                },
                user=self.reader,
            )
        self.assertEqual(response.status_code, 200, response.content)
        payment = PaymentTransaction.objects.get(transaction_type=PaymentTransaction.TransactionType.EVENT_TICKET)
        order = EventTicketOrder.objects.get(pk=payment.related_ticket_order_id)
        self.assertEqual(order.status, EventTicketOrder.Status.PENDING)
        self.assertEqual(captured[0][1]["amount"], "100000")
        self.assertEqual(captured[0][1]["callback_url"], "http://localhost:5173/membership/payment/return")

        sold_out = self.post(
            self.event_endpoint,
            {
                "ticket_type_id": self.ticket.pk,
                "quantity": 1,
                "holder_name": "Another",
                "holder_email": "another@example.com",
            },
            user=self.other,
        )
        self.assertEqual(sold_out.status_code, 409)
        self.assertEqual(IssuedTicket.objects.count(), 0)

        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(payment, fees=1500),
        ):
            first = self.post(self.event_verify_endpoint, {"reference": payment.internal_reference}, user=self.reader)
            second = self.post(self.event_verify_endpoint, {"reference": payment.internal_reference}, user=self.reader)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(first.json()["order"]["tickets"][0]["code"], second.json()["order"]["tickets"][0]["code"])
        order.refresh_from_db()
        payment.refresh_from_db()
        self.assertEqual(order.status, EventTicketOrder.Status.SUCCESSFUL)
        self.assertEqual(IssuedTicket.objects.filter(order=order).count(), 2)
        self.assertEqual(len({t.code for t in IssuedTicket.objects.all()}), 2)
        self.assertEqual(payment.provider_fees, Decimal("15.00"))
        self.assertEqual(Entitlement.objects.filter(kind=Entitlement.Kind.EVENT).count(), 1)

        settlement = EventSettlement.objects.get(event=self.event)
        self.assertEqual(settlement.gross_amount, Decimal("1000.00"))
        self.assertEqual(settlement.provider_fees, Decimal("15.00"))
        self.assertEqual(settlement.net_amount, Decimal("985.00"))
        self.assertEqual(settlement.organiser_amount_owed, Decimal("985.00"))

        settlement_url = reverse("studio:event-settlement", kwargs={"event_id": self.event.pk})
        updated = self.patch(
            settlement_url,
            {
                "commission_percent": "10.00",
                "payout_reference": "MPESA-PAYOUT-1",
                "payout_amount": "800.00",
                "payout_notes": "First partial payout",
            },
            user=self.owner,
        )
        self.assertEqual(updated.status_code, 200, updated.content)
        self.assertEqual(updated.json()["organiser_amount_owed"], "886.50")
        self.assertEqual(updated.json()["payout_reference"], "MPESA-PAYOUT-1")
        self.assertIsNotNone(updated.json()["payout_at"])

        self.client.force_login(self.reader)
        self.assertEqual(self.client.get(settlement_url).status_code, 403)
        self.assertEqual(self.client.get(reverse("studio:financial-summary")).status_code, 403)
        self.client.force_login(self.owner)
        summary = self.client.get(reverse("studio:financial-summary"))
        self.assertEqual(summary.status_code, 200)
        data = summary.json()
        self.assertEqual(data["categories"]["event_tickets"][0]["gross"], "1000.00")
        self.assertEqual(data["categories"]["event_tickets"][0]["fees"], "15.00")
        self.assertEqual(data["organiser_settlements"][0]["payout_reference"], "MPESA-PAYOUT-1")

    def test_free_external_event_ticket_issues_tickets_without_keys_and_recalculates_settlement(self):
        self.ticket.price = Decimal("0.00")
        self.ticket.save()
        with override_settings(PAYSTACK_PUBLIC_KEY="", PAYSTACK_SECRET_KEY=""):
            response = self.post(
                self.event_endpoint,
                {
                    "ticket_type_id": self.ticket.pk,
                    "quantity": 2,
                    "holder_name": "Free Holder",
                    "holder_email": "free@example.com",
                },
                user=self.reader,
            )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(response.json()["free"])
        order = EventTicketOrder.objects.get(reader=self.reader)
        self.assertEqual(order.status, EventTicketOrder.Status.SUCCESSFUL)
        self.assertEqual(order.tickets.count(), 2)
        settlement = EventSettlement.objects.get(event=self.event)
        self.assertEqual(settlement.gross_amount, Decimal("0.00"))
        self.assertEqual(settlement.organiser_amount_owed, Decimal("0.00"))

    def test_closed_ticket_sales_and_cross_user_ticket_access_are_rejected(self):
        self.ticket.sales_end_at = timezone.now() - timedelta(minutes=1)
        self.ticket.save()
        closed = self.post(
            self.event_endpoint,
            {
                "ticket_type_id": self.ticket.pk,
                "quantity": 1,
                "holder_name": "Late",
                "holder_email": "late@example.com",
            },
            user=self.reader,
        )
        self.assertEqual(closed.status_code, 409)

        self.ticket.sales_end_at = timezone.now() + timedelta(days=1)
        self.ticket.save()
        captured = []
        with patch("apps.memberships.paystack._open_request", side_effect=self.fake_initialize(captured)):
            response = self.post(
                self.event_endpoint,
                {
                    "ticket_type_id": self.ticket.pk,
                    "quantity": 1,
                    "holder_name": "Holder",
                    "holder_email": "holder@example.com",
                },
                user=self.reader,
            )
        self.assertEqual(response.status_code, 200, response.content)
        payment = PaymentTransaction.objects.get(transaction_type=PaymentTransaction.TransactionType.EVENT_TICKET)
        with patch("apps.memberships.payment_views.verify_paystack_transaction") as verify:
            cross = self.post(self.event_verify_endpoint, {"reference": payment.internal_reference}, user=self.other)
        self.assertEqual(cross.status_code, 404)
        verify.assert_not_called()

    def test_article_purchase_snapshot_survives_owner_price_change_and_webhook_is_idempotent(self):
        captured = []
        with patch("apps.memberships.paystack._open_request", side_effect=self.fake_initialize(captured)):
            initialize = self.post(
                reverse("payments:article-purchase-initialize"),
                {"article_id": self.article.pk},
                user=self.reader,
            )
        self.assertEqual(initialize.status_code, 200, initialize.content)
        self.assertEqual(len(captured), 1)
        payment = PaymentTransaction.objects.get(transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE)
        self.assertEqual(payment.external_reference, payment.internal_reference)

        verified = self.verification(payment, fees=900)
        body = json.dumps(
            {"event": "charge.success", "data": {"reference": payment.internal_reference}},
            separators=(",", ":"),
        ).encode("utf-8")
        headers = {"HTTP_X_PAYSTACK_SIGNATURE": signature(body)}
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=verified,
        ):
            first = self.client.post(
                reverse("payments:payment-webhook"), body, content_type="application/json", **headers
            )
            second = self.client.post(
                reverse("payments:payment-webhook"), body, content_type="application/json", **headers
            )
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(second.status_code, 200, second.content)
        purchase = self.article.purchases.get()
        self.assertEqual(purchase.amount, Decimal("300.00"))
        payment.refresh_from_db()
        self.assertEqual(payment.provider_fees, Decimal("9.00"))
        self.assertEqual(self.article.purchases.count(), 1)

        self.article.price = Decimal("900.00")
        self.article.save(update_fields=("price", "updated_at"))
        purchase.refresh_from_db()
        self.assertEqual(purchase.amount, Decimal("300.00"))
        self.assertTrue(self.article.has_full_content_access(self.reader))

    def test_product_webhook_activates_once(self):
        payment, _, _ = self.pending_product_payment(quantity=1)
        body = json.dumps(
            {"event": "charge.success", "data": {"reference": payment.internal_reference}},
            separators=(",", ":"),
        ).encode("utf-8")
        headers = {"HTTP_X_PAYSTACK_SIGNATURE": signature(body)}
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(payment, fees=2500),
        ):
            first = self.client.post(
                reverse("payments:payment-webhook"), body, content_type="application/json", **headers
            )
            second = self.client.post(
                reverse("payments:payment-webhook"), body, content_type="application/json", **headers
            )
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(second.status_code, 200, second.content)
        self.assertEqual(ProductOrder.objects.get(pk=payment.related_product_order_id).status, ProductOrder.Status.SUCCESSFUL)
        self.assertEqual(Entitlement.objects.filter(kind=Entitlement.Kind.PRODUCT).count(), 1)
        self.assertEqual(Product.objects.get(pk=self.physical.pk).stock_quantity, 4)
