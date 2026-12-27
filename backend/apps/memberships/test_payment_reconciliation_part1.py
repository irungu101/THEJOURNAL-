import hashlib
import hmac
import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category
from apps.events.models import Event, IssuedTicket, TicketType
from apps.products.models import Order as ShopOrder, Product, ProductOrder
from .models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    MembershipPlan,
    PaymentTransaction,
)
from .paystack import (
    PaystackInitialization,
    PaystackProviderError,
    PaystackTransportError,
    PaystackVerification,
    verify_paystack_transaction,
)

PAYSTACK_TEST_SETTINGS = {
    "PAYSTACK_PUBLIC_KEY": "pk_test_public",
    "PAYSTACK_SECRET_KEY": "sk_test_secret",
    "PAYSTACK_BASE_URL": "https://api.paystack.co",
}

STUCK_REFERENCE = "ART-20261225193232-8f71aea886e6660b"


class FakePaystackResponse:
    def __init__(self, body, status_code=200):
        self.body = json.dumps(body).encode("utf-8")
        self.status_code = status_code

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def getcode(self):
        return self.status_code

    def read(self, size=-1):
        return self.body[:size]


def webhook_signature(raw_body, secret="sk_test_secret"):
    return hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha512).hexdigest()


@override_settings(**PAYSTACK_TEST_SETTINGS)
class RealisticPaystackPayloadTests(TestCase):
    def test_verify_parses_realistic_kes_article_payload(self):
        captured = []
        response = FakePaystackResponse(
            {
                "status": True,
                "message": "Verification successful",
                "data": {
                    "id": 456789,
                    "domain": "live",
                    "status": "success",
                    "reference": STUCK_REFERENCE,
                    "amount": 1000,
                    "message": "Successful",
                    "currency": "KES",
                    "fees": 25,
                    "customer": {"email": "different-payer@example.com"},
                },
            }
        )

        def fake_open(request, timeout):
            captured.append(request)
            return response

        with patch("apps.memberships.paystack._open_request", side_effect=fake_open):
            verified = verify_paystack_transaction(STUCK_REFERENCE)

        request = captured[0]
        self.assertEqual(
            request.full_url,
            f"https://api.paystack.co/transaction/verify/{STUCK_REFERENCE}",
        )
        self.assertEqual(request.get_header("Authorization"), "Bearer sk_test_secret")
        self.assertEqual(verified.status, "success")
        self.assertEqual(verified.reference, STUCK_REFERENCE)
        self.assertEqual(verified.amount, 1000)
        self.assertEqual(verified.currency, "KES")
        self.assertEqual(verified.customer_email, "different-payer@example.com")
        self.assertEqual(verified.fees, 25)


@override_settings(**PAYSTACK_TEST_SETTINGS)
class PaymentFlowFulfilmentTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True)
        self.reader = User.objects.create_user(
            email="part1-reader@example.com",
            password="Reader-password-123!",
            display_name="Part One Reader",
            username="part1_reader",
        )
        self.owner = User.objects.create_user(
            email="part1-owner@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        now = timezone.now()
        self.category = Category.objects.create(name="Part1", slug="part1-category")
        self.article = Article.objects.create(
            title="Stuck article",
            slug="stuck-article",
            content=[{"id": "preview", "text": "Preview"}],
            author=self.owner,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=now,
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            preview_boundary="preview",
            price=Decimal("10.00"),
            currency="KES",
        )
        self.plan = MembershipPlan.objects.create(
            name="KES Monthly",
            slug="part1-kes-monthly",
            price=Decimal("50.00"),
            currency="KES",
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
            duration_days=30,
            is_active=True,
        )
        self.product = Product.objects.create(
            name="Notebook",
            slug="part1-notebook",
            product_type=Product.ProductType.PHYSICAL,
            price=Decimal("100.00"),
            currency="KES",
            stock_quantity=10,
            status=Product.Status.PUBLISHED,
            published_at=now,
        )
        self.event = Event.objects.create(
            title="Part 1 Lecture",
            slug="part1-lecture",
            delivery_mode=Event.DeliveryMode.ONLINE,
            start_at=now + timedelta(days=3),
            end_at=now + timedelta(days=3, hours=2),
            status=Event.Status.PUBLISHED,
            published_at=now,
        )
        self.ticket_type = TicketType.objects.create(
            event=self.event,
            name="Standard",
            price=Decimal("50.00"),
            currency="KES",
            quantity_available=10,
            sales_start_at=now - timedelta(days=1),
            sales_end_at=now + timedelta(days=2),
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

    def verification(self, reference, amount, currency="KES", **overrides):
        values = {
            "status": "success",
            "reference": reference,
            "amount": amount,
            "currency": currency,
            "customer_email": "different-payer@example.com",
            "fees": 25,
        }
        values.update(overrides)
        return PaystackVerification(**values)

    def signed_webhook(self, reference):
        body = json.dumps(
            {
                "event": "charge.success",
                "data": {
                    "reference": reference,
                    "amount": 1000,
                    "currency": "KES",
                    "customer": {"email": "different-payer@example.com"},
                },
            },
            separators=(",", ":"),
        ).encode("utf-8")
        return self.client.post(
            reverse("payments:payment-webhook"),
            body,
            content_type="application/json",
            HTTP_X_PAYSTACK_SIGNATURE=webhook_signature(body),
        )

    def initialize_article(
        self,
        reference=STUCK_REFERENCE,
        article=None,
        user=None,
    ):
        article = article or self.article
        initialization = PaystackInitialization(
            authorization_url="https://checkout.paystack.com/part1",
            reference=reference,
            access_code="acc_part1",
        )
        with (
            patch(
                "apps.memberships.services.generate_internal_reference",
                return_value=reference,
            ),
            patch(
                "apps.memberships.payment_views.initialize_paystack_transaction",
                return_value=initialization,
            ),
        ):
            response = self.post(
                reverse("payments:article-purchase-initialize"),
                {"article_id": article.pk},
                user=user or self.reader,
            )
        self.assertEqual(response.status_code, 200, response.content)
        return response

    def make_article(self, slug):
        return Article.objects.create(
            title=f"Article {slug}",
            slug=slug,
            content=[{"id": "preview", "text": "Preview"}],
            author=self.owner,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now(),
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            preview_boundary="preview",
            price=Decimal("10.00"),
            currency="KES",
        )

    def test_article_verify_through_return_endpoint_grants_access_once(self):
        self.initialize_article()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(STUCK_REFERENCE, 1000),
        ):
            first = self.post(
                reverse("payments:payment-verify"),
                {"reference": STUCK_REFERENCE},
                user=self.reader,
            )
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(first.json()["status"], "successful")
        self.assertEqual(first.json()["transaction_type"], "ARTICLE_PURCHASE")
        payment = PaymentTransaction.objects.get(internal_reference=STUCK_REFERENCE)
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(payment.verify_reason_code, "success")
        self.assertGreaterEqual(payment.verify_attempts, 1)
        self.assertTrue(self.article.has_full_content_access(self.reader))
        self.assertEqual(ArticlePurchase.objects.filter(reader=self.reader).count(), 1)
        self.assertEqual(Entitlement.objects.filter(reader=self.reader).count(), 1)

        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction"
        ) as verify:
            second = self.post(
                reverse("payments:payment-verify"),
                {"reference": STUCK_REFERENCE},
                user=self.reader,
            )
        self.assertEqual(second.status_code, 200, second.content)
        verify.assert_not_called()
        self.assertEqual(ArticlePurchase.objects.filter(reader=self.reader).count(), 1)
        self.assertEqual(Entitlement.objects.filter(reader=self.reader).count(), 1)

    def test_article_direct_verify_endpoint_also_grants_access(self):
        self.initialize_article()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(STUCK_REFERENCE, 1000),
        ):
            response = self.post(
                reverse("payments:article-purchase-verify"),
                {"reference": STUCK_REFERENCE},
                user=self.reader,
            )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(self.article.has_full_content_access(self.reader))

    def test_webhook_and_return_page_grant_once_in_either_order(self):
        for index, webhook_first in enumerate((True, False)):
            with self.subTest(webhook_first=webhook_first):
                reference = f"ART-20261225193232-{index:016x}"
                self.initialize_article(reference)
                verification = self.verification(reference, 1000)
                with patch(
                    "apps.memberships.payment_views.verify_paystack_transaction",
                    return_value=verification,
                ):
                    if webhook_first:
                        hook = self.signed_webhook(reference)
                        self.assertEqual(hook.status_code, 200)
                        self.assertEqual(hook.json(), {"status": "processed"})
                        verify_response = self.post(
                            reverse("payments:payment-verify"),
                            {"reference": reference},
                            user=self.reader,
                        )
                    else:
                        verify_response = self.post(
                            reverse("payments:payment-verify"),
                            {"reference": reference},
                            user=self.reader,
                        )
                        hook = self.signed_webhook(reference)
                        self.assertEqual(hook.status_code, 200)
                self.assertEqual(hook.status_code, 200)
                self.assertEqual(verify_response.status_code, 200, verify_response.content)
                self.assertEqual(
                    ArticlePurchase.objects.filter(
                        reader=self.reader, transaction_reference=reference
                    ).count(),
                    1,
                )
                self.assertEqual(
                    PaymentTransaction.objects.get(
                        internal_reference=reference
                    ).status,
                    PaymentTransaction.Status.SUCCESSFUL,
                )
                self.assertEqual(
                    Entitlement.objects.filter(reader=self.reader).count(),
                    1,
                )
                self.assertEqual(
                    ArticlePurchase.objects.filter(
                        reader=self.reader,
                        article=self.article,
                        status=ArticlePurchase.Status.SUCCESSFUL,
                    ).count(),
                    1,
                )
                self.client.logout()

    def test_membership_flow_grants_once(self):
        reference = "MEM-20261225193232-aaaaaaaaaaaaaaaa"
        initialization = PaystackInitialization(
            authorization_url="https://checkout.paystack.com/mem",
            reference=reference,
            access_code="acc_mem",
        )
        with (
            patch(
                "apps.memberships.payment_views.generate_internal_reference",
                return_value=reference,
            ),
            patch(
                "apps.memberships.payment_views.initialize_paystack_transaction",
                return_value=initialization,
            ),
        ):
            init = self.post(
                reverse("payments:membership-initialize"),
                {"plan_id": self.plan.pk},
                user=self.reader,
            )
        self.assertEqual(init.status_code, 200, init.content)
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(reference, 5000),
        ):
            first = self.post(
                reverse("payments:payment-verify"),
                {"reference": reference},
                user=self.reader,
            )
            second = self.post(
                reverse("payments:payment-verify"),
                {"reference": reference},
                user=self.reader,
            )
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(second.status_code, 200, second.content)
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)
        self.assertEqual(Entitlement.objects.filter(reader=self.reader).count(), 1)
        payment = PaymentTransaction.objects.get(internal_reference=reference)
        self.assertEqual(payment.verify_reason_code, "success")

    def test_shop_order_flow_marks_order_paid(self):
        reference = "ORD-20261225193232-bbbbbbbbbbbbbbbb"
        initialization = PaystackInitialization(
            authorization_url="https://checkout.paystack.com/shop",
            reference=reference,
            access_code="acc_shop",
        )
        with (
            patch(
                "apps.memberships.payment_views.initialize_paystack_transaction",
                return_value=initialization,
            ),
            patch(
                "apps.products.shop_services.generate_internal_reference",
                return_value=reference,
            ),
        ):
            init = self.post(
                reverse("payments:shop-checkout-initialize"),
                {
                    "items": [{"product_id": self.product.pk, "quantity": 1}],
                    "customer": {"full_name": "Part One Reader", "phone": "0712345678"},
                    "fulfilment_method": "COLLECTION",
                },
                user=self.reader,
            )
        if init.status_code != 200:
            # The reference is created inside shop_services under its own helper.
            self.assertEqual(init.status_code, 200, init.content)
        payment = PaymentTransaction.objects.filter(
            reader=self.reader, related_shop_order__isnull=False
        ).latest("pk")
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(
                payment.external_reference, int(payment.amount * 100)
            ),
        ):
            response = self.post(
                reverse("payments:payment-verify"),
                {"reference": payment.internal_reference},
                user=self.reader,
            )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "successful")
        order = ShopOrder.objects.get(pk=payment.related_shop_order_id)
        self.assertIn(order.status, (ShopOrder.Status.PAID, ShopOrder.Status.READY))
        self.assertIsNotNone(order.collection_code)

    def test_product_order_flow_grants_entitlement(self):
        initialization = PaystackInitialization(
            authorization_url="https://checkout.paystack.com/product",
            reference="PRD-20261225193232-cccccccccccccccc",
            access_code="acc_prd",
        )
        with (
            patch(
                "apps.products.services.generate_internal_reference",
                return_value=initialization.reference,
            ),
            patch(
                "apps.memberships.payment_views.initialize_paystack_transaction",
                return_value=initialization,
            ),
        ):
            init = self.post(
                reverse("payments:product-purchase-initialize"),
                {
                    "product_id": self.product.pk,
                    "quantity": 1,
                    "recipient_name": "Part One Reader",
                    "phone": "0712345678",
                    "address_line_1": "1 Test Street",
                    "city": "Nairobi",
                    "country": "Kenya",
                },
                user=self.reader,
            )
        self.assertEqual(init.status_code, 200, init.content)
        payment = PaymentTransaction.objects.filter(
            reader=self.reader, related_product_order__isnull=False
        ).latest("pk")
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(
                payment.external_reference, int(payment.amount * 100)
            ),
        ):
            response = self.post(
                reverse("payments:payment-verify"),
                {"reference": payment.internal_reference},
                user=self.reader,
            )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "successful")
        order = ProductOrder.objects.get(pk=payment.related_product_order_id)
        self.assertEqual(order.status, ProductOrder.Status.SUCCESSFUL)

    def test_event_ticket_flow_issues_tickets(self):
        initialization = PaystackInitialization(
            authorization_url="https://checkout.paystack.com/ticket",
            reference="TKT-20261225193232-dddddddddddddddd",
            access_code="acc_tkt",
        )
        with (
            patch(
                "apps.events.services.generate_internal_reference",
                return_value=initialization.reference,
            ),
            patch(
                "apps.memberships.payment_views.initialize_paystack_transaction",
                return_value=initialization,
            ),
        ):
            init = self.post(
                reverse("payments:event-ticket-initialize"),
                {
                    "ticket_type_id": self.ticket_type.pk,
                    "quantity": 1,
                    "holder_name": "Part One Reader",
                    "holder_email": "holder@example.com",
                },
                user=self.reader,
            )
        self.assertEqual(init.status_code, 200, init.content)
        payment = PaymentTransaction.objects.filter(
            reader=self.reader, related_ticket_order__isnull=False
        ).latest("pk")
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(
                payment.external_reference, int(payment.amount * 100)
            ),
        ):
            response = self.post(
                reverse("payments:payment-verify"),
                {"reference": payment.internal_reference},
                user=self.reader,
            )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "successful")
        self.assertEqual(IssuedTicket.objects.filter(order=payment.related_ticket_order).count(), 1)

    def test_wrong_amount_currency_and_signature_are_held_with_reason(self):
        self.initialize_article()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(STUCK_REFERENCE, 999),
        ):
            response = self.post(
                reverse("payments:payment-verify"),
                {"reference": STUCK_REFERENCE},
                user=self.reader,
            )
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["status"], "verification_mismatch")
        payment = PaymentTransaction.objects.get(internal_reference=STUCK_REFERENCE)
        self.assertEqual(payment.status, PaymentTransaction.Status.MISMATCH)
        self.assertEqual(payment.verify_reason_code, "amount_mismatch")
        self.assertFalse(self.article.has_full_content_access(self.reader))

        reference = "ART-20261225193232-eeeeeeeeeeeeeeee"
        second_article = self.make_article("stuck-article-2")
        self.initialize_article(reference, article=second_article)
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(reference, 1000, currency="USD"),
        ):
            currency_response = self.post(
                reverse("payments:payment-verify"),
                {"reference": reference},
                user=self.reader,
            )
        self.assertEqual(currency_response.status_code, 502)
        payment = PaymentTransaction.objects.get(internal_reference=reference)
        self.assertEqual(payment.status, PaymentTransaction.Status.MISMATCH)
        self.assertEqual(payment.verify_reason_code, "currency_mismatch")

        # Unknown reference is logged with a reason code and not leaked.
        missing = self.post(
            reverse("payments:payment-verify"),
            {"reference": "ART-20261225193232-0000000000000000"},
            user=self.reader,
        )
        self.assertEqual(missing.status_code, 404)

        # Bad webhook signature changes nothing.
        body = json.dumps(
            {"event": "charge.success", "data": {"reference": reference}},
            separators=(",", ":"),
        ).encode("utf-8")
        bad = self.client.post(
            reverse("payments:payment-webhook"),
            body,
            content_type="application/json",
            HTTP_X_PAYSTACK_SIGNATURE=webhook_signature(body, secret="wrong"),
        )
        self.assertEqual(bad.status_code, 401)

    def test_paystack_errors_store_reason_codes(self):
        self.initialize_article()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            side_effect=PaystackTransportError(),
        ):
            response = self.post(
                reverse("payments:payment-verify"),
                {"reference": STUCK_REFERENCE},
                user=self.reader,
            )
        self.assertEqual(response.status_code, 502)
        payment = PaymentTransaction.objects.get(internal_reference=STUCK_REFERENCE)
        self.assertEqual(payment.verify_reason_code, "paystack_unreachable")
        self.assertEqual(payment.verify_attempts, 1)
        self.assertIsNotNone(payment.last_verify_at)

        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            side_effect=PaystackProviderError(),
        ):
            response = self.post(
                reverse("payments:payment-verify"),
                {"reference": STUCK_REFERENCE},
                user=self.reader,
            )
        payment.refresh_from_db()
        self.assertEqual(payment.verify_reason_code, "verify_http_error")
        self.assertEqual(payment.verify_attempts, 2)

    def test_lazy_reconciliation_on_reader_open_fixes_pending_payment(self):
        self.initialize_article()
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification(STUCK_REFERENCE, 1000),
        ) as verify:
            self.client.force_login(self.reader)
            response = self.client.get(reverse("memberships:reader-transactions"))
            second = self.client.get(reverse("memberships:reader-transactions"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(second.status_code, 200)
        verify.assert_called_once()
        payment = PaymentTransaction.objects.get(internal_reference=STUCK_REFERENCE)
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertTrue(self.article.has_full_content_access(self.reader))

    def test_lazy_reconciliation_is_capped_at_three(self):
        for index in range(5):
            reference = f"ART-20261225193232-{index:016x}"
            article = self.make_article(f"lazy-article-{index}")
            self.initialize_article(reference, article=article)
        cache.clear()
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification(STUCK_REFERENCE, 1000, status="pending"),
        ) as verify:
            self.client.force_login(self.reader)
            self.client.get(reverse("memberships:reader-transactions"))
        self.assertEqual(verify.call_count, 3)

    def test_reconcile_all_pending_summary_and_owner_only(self):
        self.initialize_article()
        reference = "ART-20261225193232-ffffffffffffffff"
        second_article = self.make_article("reconcile-article-2")
        self.initialize_article(reference, article=second_article)
        url = reverse("studio:payment-reconcile-all")

        reader_response = self.post(url, {}, user=self.reader)
        self.assertEqual(reader_response.status_code, 403)

        def side_effect(ref):
            if ref == STUCK_REFERENCE:
                return self.verification(ref, 1000)
            return self.verification(ref, 1000, status="pending")

        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            side_effect=side_effect,
        ):
            response = self.post(url, {}, user=self.owner)
        self.assertEqual(response.status_code, 200, response.content)
        data = response.json()
        self.assertEqual(data["checked"], 2)
        self.assertEqual(data["completed"], 1)
        self.assertEqual(data["still_pending"], 1)
        self.assertIn("2 checked, 1 completed, 1 still pending", data["summary"])
        self.assertIn("verify_not_success", data["summary"])
        self.assertEqual(
            PaymentTransaction.objects.get(internal_reference=STUCK_REFERENCE).status,
            PaymentTransaction.Status.SUCCESSFUL,
        )

        self.client.force_login(self.owner)
        listing = self.client.get(reverse("studio:payment-list"))
        self.assertEqual(listing.status_code, 200)
        rows = {row["internal_reference"]: row for row in listing.json()["results"]}
        self.assertEqual(rows[reference]["verify_reason_code"], "verify_not_success")
        self.assertIn("verify_message", rows[reference])

    def test_recheck_and_manual_resolve_work_on_stuck_reference(self):
        self.initialize_article()
        PaymentTransaction.objects.filter(internal_reference=STUCK_REFERENCE).update(
            status=PaymentTransaction.Status.MISMATCH,
            mismatch_reason={"reason": "amount_mismatch"},
            verify_reason_code="amount_mismatch",
        )
        reverify_url = reverse(
            "studio:payment-reverify",
            kwargs={
                "pk": PaymentTransaction.objects.get(
                    internal_reference=STUCK_REFERENCE
                ).pk
            },
        )
        with patch(
            "apps.memberships.studio_views.verify_paystack_transaction",
            return_value=self.verification(STUCK_REFERENCE, 1000),
        ):
            recheck = self.post(reverify_url, {}, user=self.owner)
        self.assertEqual(recheck.status_code, 200, recheck.content)
        self.assertEqual(recheck.json()["outcome"], "successful")
        self.assertTrue(self.article.has_full_content_access(self.reader))
        self.assertEqual(Entitlement.objects.filter(reader=self.reader).count(), 1)

        # A second stuck copy resolved manually also works once.
        manual_ref = "ART-20261225193232-1111111111111111"
        third_article = self.make_article("manual-article-3")
        self.initialize_article(manual_ref, article=third_article)
        manual_payment = PaymentTransaction.objects.get(internal_reference=manual_ref)
        manual_payment.status = PaymentTransaction.Status.MISMATCH
        manual_payment.save(update_fields=["status", "updated_at"])
        resolve = self.post(
            reverse("studio:payment-resolve", kwargs={"pk": manual_payment.pk}),
            {"reason": "Confirmed in Paystack dashboard"},
            user=self.owner,
        )
        self.assertEqual(resolve.status_code, 200, resolve.content)
        self.assertEqual(resolve.json()["outcome"], "successful")
        self.assertEqual(
            ArticlePurchase.objects.filter(
                reader=self.reader, transaction_reference=manual_ref
            ).count(),
            1,
        )
