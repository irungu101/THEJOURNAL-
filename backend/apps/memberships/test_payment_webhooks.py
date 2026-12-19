import hashlib
import hmac
import json
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection
from django.test import (
    Client,
    RequestFactory,
    TestCase,
    TransactionTestCase,
    override_settings,
)
from django.urls import reverse
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.test import APIRequestFactory, force_authenticate

from apps.accounts.models import User
from apps.articles.models import Article, Category
from .models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    MembershipPlan,
    PaymentTransaction,
)
from .paystack import (
    PaystackConfigurationError,
    PaystackTransportError,
    PaystackVerification,
    verify_paystack_webhook_signature,
)
from .payment_views import MembershipPaymentVerifyView, paystack_webhook


WEBHOOK_SETTINGS = {
    "PAYSTACK_PUBLIC_KEY": "pk_test_public",
    "PAYSTACK_SECRET_KEY": "sk_test_secret",
    "PAYSTACK_BASE_URL": "https://api.paystack.co",
}


def paystack_signature(raw_body, secret="sk_test_secret"):
    return hmac.new(
        secret.encode("utf-8"),
        raw_body,
        hashlib.sha512,
    ).hexdigest()


@override_settings(**WEBHOOK_SETTINGS)
class PaystackWebhookSignatureTests(TestCase):
    def test_valid_hmac_sha512_signature_is_accepted(self):
        body = b'{"event":"charge.success","data":{"reference":"MEM-1"}}'
        self.assertTrue(
            verify_paystack_webhook_signature(
                body,
                signature=paystack_signature(body),
            )
        )

    def test_signature_rejects_wrong_secret_and_modified_body(self):
        body = b'{"event":"charge.success"}'
        self.assertFalse(
            verify_paystack_webhook_signature(
                body,
                signature=paystack_signature(body, secret="sk_test_wrong"),
            )
        )
        self.assertFalse(
            verify_paystack_webhook_signature(
                body + b" ",
                signature=paystack_signature(body),
            )
        )

    def test_malformed_signatures_are_rejected(self):
        body = b'{"event":"charge.success"}'
        malformed = (
            None,
            "",
            "a" * 127,
            "A" * 128,
            "z" * 128,
            "t=1700000000,v1=whk_test:" + "a" * 128,
        )
        for signature in malformed:
            with self.subTest(signature=str(signature)[:32]):
                self.assertFalse(
                    verify_paystack_webhook_signature(
                        body,
                        signature=signature,
                    )
                )

    def test_missing_secret_key_raises_configuration_error(self):
        body = b'{"event":"charge.success"}'
        with override_settings(PAYSTACK_SECRET_KEY=""):
            with self.assertRaises(PaystackConfigurationError):
                verify_paystack_webhook_signature(
                    body,
                    signature=paystack_signature(body),
                )


@override_settings(**WEBHOOK_SETTINGS)
class PaystackWebhookEndpointTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.endpoint = reverse("payments:payment-webhook")
        self.reader = User.objects.create_user(
            email="webhook-reader@example.com",
            password="Reader-password-123!",
            display_name="Webhook Reader",
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly",
            slug="webhook-monthly",
            price=Decimal("15.25"),
            currency="USD",
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
            is_active=True,
        )
        self.payment = self.create_payment()

    def create_payment(
        self,
        *,
        reference="MEM-webhook",
        reader=None,
        transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
        status=PaymentTransaction.Status.PENDING,
    ):
        return PaymentTransaction.objects.create(
            reader=reader or self.reader,
            amount=Decimal("15.25"),
            currency="USD",
            transaction_type=transaction_type,
            status=status,
            internal_reference=reference,
            external_reference=reference,
            related_membership_plan=self.plan,
        )

    def event_body(self, *, event="charge.success", reference=None):
        return json.dumps(
            {
                "event": event,
                "data": {
                    "reference": reference or self.payment.internal_reference,
                    "amount": 1525,
                    "currency": "USD",
                    "customer": {"email": self.reader.email},
                },
            },
            separators=(",", ":"),
        ).encode("utf-8")

    def verification(self, payment=None, **overrides):
        payment = payment or self.payment
        fields = {
            "status": "success",
            "reference": payment.external_reference,
            "amount": int(payment.amount * 100),
            "currency": "USD",
            "customer_email": payment.reader.email,
        }
        fields.update(overrides)
        return PaystackVerification(**fields)

    def post_signed(self, body, *, signature=None):
        headers = {}
        if signature is not None:
            headers["HTTP_X_PAYSTACK_SIGNATURE"] = signature
        return self.client.post(
            self.endpoint,
            body,
            content_type="application/json",
            **headers,
        )

    def post_current(self, body):
        return self.post_signed(
            body,
            signature=paystack_signature(body),
        )

    def test_valid_signed_webhook_needs_no_reader_session_or_csrf_and_activates(self):
        body = self.event_body()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(),
        ) as verify:
            response = self.post_current(body)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "processed"})
        verify.assert_called_once_with(self.payment.internal_reference)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)
        self.assertEqual(Entitlement.objects.filter(reader=self.reader).count(), 1)

    def test_missing_signature_is_rejected_without_processing(self):
        body = self.event_body()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
        ) as verify:
            response = self.client.post(
                self.endpoint,
                body,
                content_type="application/json",
            )

        self.assertEqual(response.status_code, 401)
        verify.assert_not_called()
        self.assertEqual(self.payment.status, PaymentTransaction.Status.PENDING)

    def test_invalid_signature_is_rejected_before_json_or_provider_processing(self):
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
        ) as verify:
            response = self.post_signed(
                b"{malformed",
                signature=paystack_signature(b"{malformed", secret="sk_test_wrong"),
            )

        self.assertEqual(response.status_code, 401)
        verify.assert_not_called()
        self.assertEqual(self.payment.status, PaymentTransaction.Status.PENDING)

    def test_missing_secret_key_returns_safe_error(self):
        body = self.event_body()
        with (
            override_settings(PAYSTACK_SECRET_KEY=""),
            patch(
                "apps.memberships.payment_views.verify_paystack_transaction",
            ) as verify,
        ):
            response = self.post_current(body)

        self.assertEqual(response.status_code, 503)
        verify.assert_not_called()
        self.assertEqual(self.payment.status, PaymentTransaction.Status.PENDING)

    def test_valid_signature_does_not_allow_modified_raw_body(self):
        body = self.event_body()
        signature = paystack_signature(body)
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
        ) as verify:
            response = self.post_signed(
                body + b" ",
                signature=signature,
            )

        self.assertEqual(response.status_code, 401)
        verify.assert_not_called()

    def test_malformed_json_and_event_structure_are_rejected_after_signature(self):
        malformed_json = b"{not-json}"
        malformed_event = json.dumps(
            {"event": "charge.success", "data": []},
            separators=(",", ":"),
        ).encode("utf-8")
        malformed_event_name = json.dumps(
            {"event": 3, "data": {}},
            separators=(",", ":"),
        ).encode("utf-8")

        for body in (malformed_json, malformed_event, malformed_event_name):
            with self.subTest(body=body):
                response = self.post_current(body)
                self.assertEqual(response.status_code, 400)
        self.assertEqual(self.payment.status, PaymentTransaction.Status.PENDING)

    def test_unsupported_event_is_acknowledged_without_verification(self):
        body = self.event_body(event="refund.processed")
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
        ) as verify:
            response = self.post_current(body)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ignored"})
        verify.assert_not_called()
        self.assertEqual(self.payment.status, PaymentTransaction.Status.PENDING)

    def test_unknown_reference_is_acknowledged_without_creating_records(self):
        body = self.event_body(reference="MEM-unknown")
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
        ) as verify:
            response = self.post_current(body)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ignored"})
        verify.assert_not_called()
        self.assertEqual(PaymentTransaction.objects.count(), 1)
        self.assertEqual(Membership.objects.count(), 0)

    def test_refunded_or_unsupported_payment_is_never_activated(self):
        self.payment.status = PaymentTransaction.Status.REFUNDED
        self.payment.save(update_fields=("status", "updated_at"))
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
        ) as verify:
            refunded = self.post_current(self.event_body())

        self.assertEqual(refunded.status_code, 200)
        self.assertEqual(refunded.json(), {"status": "ignored"})
        verify.assert_not_called()
        self.assertEqual(Membership.objects.count(), 0)

        self.payment.status = PaymentTransaction.Status.PENDING
        self.payment.save(update_fields=("status", "updated_at"))
        self.payment.transaction_type = PaymentTransaction.TransactionType.OTHER
        self.payment.save(update_fields=("transaction_type", "updated_at"))
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
        ) as verify:
            unsupported = self.post_current(self.event_body())

        self.assertEqual(unsupported.status_code, 200)
        verify.assert_not_called()
        self.assertEqual(Membership.objects.count(), 0)

    def test_verified_provider_mismatch_is_never_activated(self):
        body = self.event_body()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(reference="MEM-mismatch"),
        ):
            response = self.post_current(body)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ignored"})
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.status, PaymentTransaction.Status.MISMATCH)
        self.assertEqual(Membership.objects.count(), 0)
        self.assertEqual(Entitlement.objects.count(), 0)

    def test_provider_outage_or_unconfirmed_charge_is_retryable(self):
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            side_effect=PaystackTransportError("private provider details"),
        ):
            response = self.post_current(self.event_body())

        self.assertEqual(response.status_code, 503)
        self.assertNotIn("private provider details", response.content.decode())
        self.assertEqual(self.payment.status, PaymentTransaction.Status.PENDING)

        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(status="pending"),
        ):
            pending = self.post_current(self.event_body())

        self.assertEqual(pending.status_code, 503)
        self.assertEqual(self.payment.status, PaymentTransaction.Status.PENDING)
        self.assertEqual(Membership.objects.count(), 0)

    def test_repeated_webhook_delivery_does_not_duplicate_membership_or_entitlement(self):
        body = self.event_body()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(),
        ) as verify:
            first = self.post_current(body)
            second = self.post_current(body)

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(verify.call_count, 2)
        self.assertEqual(Membership.objects.count(), 1)
        self.assertEqual(Entitlement.objects.count(), 1)

    def test_webhook_and_browser_verification_work_in_either_order(self):
        for index, webhook_first in enumerate((True, False)):
            with self.subTest(webhook_first=webhook_first):
                reader = User.objects.create_user(
                    email=f"order-{index}@example.com",
                    password="Reader-password-123!",
                    display_name="Order Reader",
                )
                payment = self.create_payment(
                    reference=f"MEM-order-{index}",
                    reader=reader,
                )
                body = self.event_body(reference=payment.internal_reference)
                provider_result = self.verification(payment)

                with patch(
                    "apps.memberships.payment_views.verify_paystack_transaction",
                    return_value=provider_result,
                ):
                    if webhook_first:
                        webhook_response = self.post_current(body)
                        self.client.force_login(reader)
                        csrf = self.client.get(reverse("accounts:csrf")).json()[
                            "csrf_token"
                        ]
                        browser_response = self.client.post(
                            reverse("payments:payment-verify"),
                            json.dumps({"reference": payment.internal_reference}),
                            content_type="application/json",
                            HTTP_X_CSRFTOKEN=csrf,
                        )
                    else:
                        self.client.force_login(reader)
                        csrf = self.client.get(reverse("accounts:csrf")).json()[
                            "csrf_token"
                        ]
                        browser_response = self.client.post(
                            reverse("payments:payment-verify"),
                            json.dumps({"reference": payment.internal_reference}),
                            content_type="application/json",
                            HTTP_X_CSRFTOKEN=csrf,
                        )
                        webhook_response = self.post_current(body)

                self.assertEqual(webhook_response.status_code, 200)
                self.assertEqual(browser_response.status_code, 200)
                self.assertEqual(Membership.objects.filter(reader=reader).count(), 1)
                self.assertEqual(Entitlement.objects.filter(reader=reader).count(), 1)
                self.client.logout()

    def test_activation_failure_keeps_payment_retryable(self):
        body = self.event_body()
        with (
            patch(
                "apps.memberships.payment_views.verify_paystack_transaction",
                return_value=self.verification(),
            ),
            patch(
                "apps.memberships.services.activate_membership_from_transaction",
                side_effect=ValueError("private activation detail"),
            ),
        ):
            response = self.post_current(body)

        self.assertEqual(response.status_code, 503)
        self.assertNotIn("private activation detail", response.content.decode())
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.status, PaymentTransaction.Status.PENDING)
        self.assertIsNone(self.payment.confirmed_at)
        self.assertEqual(Membership.objects.count(), 0)

        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(),
        ):
            retried = self.post_current(body)

        self.assertEqual(retried.status_code, 200)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(Membership.objects.count(), 1)
        self.assertEqual(Entitlement.objects.count(), 1)

    def create_article_payment(self, reference="ART-webhook"):
        creator = User.objects.create_user(
            email=f"{reference.lower()}-creator@example.com",
            password="Creator-password-123!",
            display_name="Article Creator",
            role=User.Role.CREATOR,
        )
        category = Category.objects.create(
            name=f"Category {reference}",
            slug=f"category-{reference.lower()}",
        )
        article = Article.objects.create(
            title="Webhook purchase article",
            slug=f"article-{reference.lower()}",
            content=[{"type": "paragraph", "text": "Protected content."}],
            author=creator,
            category=category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            price=Decimal("3.50"),
            currency="USD",
        )
        purchase = ArticlePurchase.objects.create(
            reader=self.reader,
            article=article,
            amount=Decimal("3.50"),
            currency="USD",
            status=ArticlePurchase.Status.PENDING,
            transaction_reference=reference,
        )
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount=Decimal("3.50"),
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.PENDING,
            internal_reference=reference,
            external_reference=reference,
            related_purchase=purchase,
            related_article=article,
        )
        return article, purchase, payment

    def test_signed_webhook_activates_article_purchase_idempotently(self):
        article, purchase, payment = self.create_article_payment()
        body = self.event_body(reference=payment.internal_reference)
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(payment),
        ) as verify:
            first = self.post_current(body)
            second = self.post_current(body)

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(first.json(), {"status": "processed"})
        self.assertEqual(verify.call_count, 2)
        payment.refresh_from_db()
        purchase.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(purchase.status, ArticlePurchase.Status.SUCCESSFUL)
        self.assertTrue(article.has_full_content_access(self.reader))
        self.assertEqual(ArticlePurchase.objects.filter(reader=self.reader).count(), 1)
        self.assertEqual(Entitlement.objects.filter(reader=self.reader).count(), 1)

    def test_article_webhook_provider_mismatch_does_not_activate_purchase(self):
        article, purchase, payment = self.create_article_payment(
            reference="ART-webhook-mismatch",
        )
        body = self.event_body(reference=payment.internal_reference)
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification(payment, amount=349),
        ):
            response = self.post_current(body)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ignored"})
        payment.refresh_from_db()
        purchase.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.MISMATCH)
        self.assertEqual(purchase.status, ArticlePurchase.Status.PENDING)
        self.assertFalse(article.has_full_content_access(self.reader))
        self.assertFalse(Entitlement.objects.exists())


@override_settings(**WEBHOOK_SETTINGS)
class ReaderPaymentStatusApiTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.reader = User.objects.create_user(
            email="status-reader@example.com",
            password="Reader-password-123!",
            display_name="Status Reader",
        )
        self.other_reader = User.objects.create_user(
            email="other-status-reader@example.com",
            password="Reader-password-123!",
            display_name="Other Reader",
        )
        self.plan = MembershipPlan.objects.create(
            name="Annual",
            slug="status-annual",
            price=Decimal("50.00"),
            currency="USD",
            billing_interval=MembershipPlan.BillingInterval.ANNUAL,
            is_active=True,
        )

    def create_membership_and_transaction(self, reader, reference):
        start = timezone.now()
        membership = Membership.objects.create(
            reader=reader,
            plan=self.plan,
            status=Membership.Status.ACTIVE,
            start_date=start,
            period_start=start,
            period_end=start + timedelta(days=365),
        )
        transaction = PaymentTransaction.objects.create(
            reader=reader,
            amount=Decimal("50.00"),
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference=reference,
            external_reference=reference,
            related_membership=membership,
            related_membership_plan=self.plan,
            confirmed_at=start,
        )
        return membership, transaction

    def test_reader_can_view_only_own_membership_and_safe_payment_status(self):
        membership, transaction = self.create_membership_and_transaction(
            self.reader,
            "MEM-reader-status",
        )
        self.create_membership_and_transaction(
            self.other_reader,
            "MEM-other-status",
        )
        self.client.force_login(self.reader)

        memberships = self.client.get(
            reverse("memberships:reader-memberships"),
        ).json()
        transactions = self.client.get(
            reverse("memberships:reader-transactions"),
        ).json()

        self.assertEqual(memberships["count"], 1)
        membership_data = memberships["results"][0]
        self.assertEqual(membership_data["id"], membership.pk)
        self.assertEqual(membership_data["plan"]["billing_interval"], "ANNUAL")
        self.assertEqual(
            parse_datetime(membership_data["period_start"]),
            membership.period_start,
        )
        self.assertEqual(
            parse_datetime(membership_data["period_end"]),
            membership.period_end,
        )

        self.assertEqual(transactions["count"], 1)
        transaction_data = transactions["results"][0]
        self.assertEqual(transaction_data["id"], transaction.pk)
        self.assertEqual(transaction_data["status"], PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(transaction_data["internal_reference"], transaction.internal_reference)
        self.assertEqual(transaction_data["related_membership_id"], membership.pk)
        self.assertEqual(
            transaction_data["related_membership_plan"]["billing_interval"],
            MembershipPlan.BillingInterval.ANNUAL,
        )
        self.assertNotIn("metadata", transaction_data)
        self.assertNotIn("external_reference", transaction_data)

    def test_reader_payment_status_endpoints_are_read_only(self):
        self.create_membership_and_transaction(self.reader, "MEM-read-only")
        self.client.force_login(self.reader)
        response = self.client.post(
            reverse("memberships:reader-transactions"),
            data={},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 405)


@skipUnless(
    connection.features.has_select_for_update,
    "Concurrent webhook/browser processing requires database row-lock support.",
)
@override_settings(**WEBHOOK_SETTINGS)
class ConcurrentWebhookAndBrowserProcessingTests(TransactionTestCase):
    def setUp(self):
        self.reader = User.objects.create_user(
            email="concurrent-webhook@example.com",
            password="Reader-password-123!",
            display_name="Concurrent Webhook Reader",
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly",
            slug="concurrent-webhook-monthly",
            price=Decimal("15.25"),
            currency="USD",
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
            is_active=True,
        )
        self.payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount=Decimal("15.25"),
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            status=PaymentTransaction.Status.PENDING,
            internal_reference="MEM-concurrent-webhook",
            external_reference="MEM-concurrent-webhook",
            related_membership_plan=self.plan,
        )

    def test_webhook_and_browser_race_creates_one_membership_and_entitlement(self):
        body = json.dumps(
            {
                "event": "charge.success",
                "data": {"reference": self.payment.internal_reference},
            },
            separators=(",", ":"),
        ).encode("utf-8")
        signature = paystack_signature(body)
        verification = PaystackVerification(
            status="success",
            reference=self.payment.external_reference,
            amount=1525,
            currency="USD",
            customer_email=self.reader.email,
        )
        barrier = threading.Barrier(2)
        api_factory = APIRequestFactory()
        django_factory = RequestFactory()

        def verify_simultaneously(_reference):
            barrier.wait(timeout=10)
            return verification

        def run_browser_verification():
            close_old_connections()
            try:
                request = api_factory.post(
                    "/api/v1/payments/verify/",
                    {"reference": self.payment.internal_reference},
                    format="json",
                )
                force_authenticate(request, user=self.reader)
                response = MembershipPaymentVerifyView.as_view()(request)
                return response.status_code
            finally:
                close_old_connections()

        def run_webhook():
            close_old_connections()
            try:
                request = django_factory.post(
                    "/api/v1/payments/webhook/",
                    body,
                    content_type="application/json",
                    HTTP_X_PAYSTACK_SIGNATURE=signature,
                )
                response = paystack_webhook(request)
                return response.status_code
            finally:
                close_old_connections()

        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            side_effect=verify_simultaneously,
        ):
            with ThreadPoolExecutor(max_workers=2) as executor:
                browser = executor.submit(run_browser_verification)
                webhook = executor.submit(run_webhook)
                statuses = (browser.result(), webhook.result())

        self.assertEqual(statuses, (200, 200))
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)
        self.assertEqual(Entitlement.objects.filter(reader=self.reader).count(), 1)
