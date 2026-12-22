import json
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from unittest import skipUnless
from unittest.mock import patch
from urllib.error import URLError

from django.db import close_old_connections, connection
from django.test import Client, TestCase, TransactionTestCase, override_settings
from django.urls import reverse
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
    PaystackProviderError,
    PaystackResponseError,
    PaystackTransportError,
    PaystackVerification,
    verify_paystack_transaction,
)
from .payment_views import MembershipPaymentVerifyView


PAYSTACK_TEST_SETTINGS = {
    "PAYSTACK_PUBLIC_KEY": "pk_test_public",
    "PAYSTACK_SECRET_KEY": "sk_test_secret",
    "PAYSTACK_BASE_URL": "https://api.paystack.co",
}


class FakePaystackResponse:
    def __init__(self, body, status_code=200):
        self.body = json.dumps(body).encode("utf-8")
        self.status_code = status_code

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_value, traceback):
        return False

    def getcode(self):
        return self.status_code

    def read(self, size=-1):
        return self.body[:size]


@override_settings(**PAYSTACK_TEST_SETTINGS)
class PaystackVerificationAdapterTests(TestCase):
    def test_verification_uses_authenticated_https_get_with_timeout(self):
        captured = []
        response = FakePaystackResponse(
            {
                "status": True,
                "data": {
                    "status": "success",
                    "reference": "MEM-reference",
                    "amount": 1525,
                    "currency": "USD",
                    "customer": {"email": "reader@example.com"},
                },
            }
        )

        def fake_open(request, timeout):
            captured.append((request, timeout))
            return response

        with patch("apps.memberships.paystack._open_request", side_effect=fake_open):
            verified = verify_paystack_transaction("MEM-reference")

        request, timeout = captured[0]
        self.assertEqual(
            request.full_url,
            "https://api.paystack.co/transaction/verify/MEM-reference",
        )
        self.assertEqual(request.get_method(), "GET")
        self.assertEqual(request.get_header("Authorization"), "Bearer sk_test_secret")
        self.assertEqual(timeout, 10)
        self.assertEqual(verified.status, "success")
        self.assertEqual(verified.amount, 1525)
        self.assertEqual(verified.currency, "USD")
        self.assertEqual(verified.customer_email, "reader@example.com")

    def test_malformed_verification_response_is_rejected(self):
        malformed = FakePaystackResponse(
            {
                "status": True,
                "data": {
                    "status": "success",
                    "reference": "MEM-reference",
                    "amount": "1525",
                    "currency": "USD",
                },
            }
        )
        with patch(
            "apps.memberships.paystack._open_request",
            return_value=malformed,
        ):
            with self.assertRaises(PaystackResponseError):
                verify_paystack_transaction("MEM-reference")

    def test_provider_and_transport_errors_are_sanitized(self):
        rejected = FakePaystackResponse({"status": False, "message": "private provider detail"})
        with patch(
            "apps.memberships.paystack._open_request",
            return_value=rejected,
        ):
            with self.assertRaises(PaystackProviderError):
                verify_paystack_transaction("MEM-reference")

        with patch(
            "apps.memberships.paystack._open_request",
            side_effect=URLError("private network detail"),
        ):
            with self.assertRaises(PaystackTransportError) as error:
                verify_paystack_transaction("MEM-reference")
        self.assertNotIn("private network detail", str(error.exception))


@override_settings(**PAYSTACK_TEST_SETTINGS)
class MembershipPaymentVerificationTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.reader = User.objects.create_user(
            email="reader@example.com",
            password="Reader-password-123!",
            display_name="Reader",
        )
        self.other_reader = User.objects.create_user(
            email="other@example.com",
            password="Reader-password-123!",
            display_name="Other Reader",
        )
        self.creator = User.objects.create_user(
            email="creator@example.com",
            password="Creator-password-123!",
            display_name="Creator",
            role=User.Role.CREATOR,
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly",
            slug="monthly",
            price=Decimal("15.25"),
            currency="USD",
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
            is_active=True,
        )
        self.endpoint = reverse("payments:payment-verify")

    def create_payment(
        self,
        *,
        reader=None,
        transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
        status=PaymentTransaction.Status.PENDING,
        reference="MEM-verification-1",
        plan=None,
    ):
        return PaymentTransaction.objects.create(
            reader=reader or self.reader,
            amount=Decimal("15.25"),
            currency="USD",
            transaction_type=transaction_type,
            status=status,
            internal_reference=reference,
            external_reference=reference,
            related_membership_plan=plan or self.plan,
        )

    def verification_for(self, payment, **overrides):
        values = {
            "status": "success",
            "reference": payment.external_reference,
            "amount": 1525,
            "currency": "USD",
            "customer_email": payment.reader.email,
        }
        values.update(overrides)
        return PaystackVerification(**values)

    def post_verify(self, reference, user=None, extra=None):
        if user is not None:
            self.client.force_login(user)
        csrf = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        payload = {"reference": reference}
        if extra:
            payload.update(extra)
        return self.client.post(
            self.endpoint,
            json.dumps(payload),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf,
        )

    def test_unauthenticated_verification_is_denied(self):
        payment = self.create_payment()
        with patch("apps.memberships.payment_views.verify_paystack_transaction") as verify:
            response = self.post_verify(payment.internal_reference)

        self.assertEqual(response.status_code, 403)
        verify.assert_not_called()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)

    def test_reader_cannot_verify_another_readers_transaction(self):
        payment = self.create_payment(reader=self.other_reader)
        with patch("apps.memberships.payment_views.verify_paystack_transaction") as verify:
            response = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(response.status_code, 404)
        verify.assert_not_called()
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)

    def test_non_reader_account_cannot_verify_a_payment(self):
        payment = self.create_payment()
        with patch("apps.memberships.payment_views.verify_paystack_transaction") as verify:
            response = self.post_verify(payment.internal_reference, user=self.creator)

        self.assertEqual(response.status_code, 403)
        verify.assert_not_called()
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)

    def test_unknown_reference_is_not_disclosed(self):
        with patch("apps.memberships.payment_views.verify_paystack_transaction") as verify:
            response = self.post_verify("MEM-unknown", user=self.reader)

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {"detail": "Payment transaction was not found."})
        verify.assert_not_called()

    def test_realistic_kes_payload_with_other_email_activates_for_the_right_reader(self):
        plan = MembershipPlan.objects.create(
            name="KES Pass",
            slug="kes-pass-test",
            price=Decimal("500.00"),
            currency="KES",
            duration_days=30,
            is_active=True,
        )
        payment = self.create_payment(plan=plan, reference="MEM-kes-500")
        payment.amount = Decimal("500.00")
        payment.currency = "KES"
        payment.save(update_fields=("amount", "currency"))
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification_for(
                payment,
                amount=50000,
                currency="KES",
                customer_email="another-payer@example.com",
            ),
        ):
            response = self.post_verify(payment.internal_reference, user=self.reader)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "successful")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(Membership.objects.get().reader, self.reader)

    def test_pending_provider_status_does_not_activate_membership(self):
        payment = self.create_payment()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification_for(payment, status="pending"),
        ):
            response = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.json()["status"], "pending")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)
        self.assertEqual(Membership.objects.count(), 0)
        self.assertEqual(Entitlement.objects.count(), 0)


@override_settings(**PAYSTACK_TEST_SETTINGS)
class ArticlePurchasePaymentVerificationTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.reader = User.objects.create_user(
            email="article-reader@example.com",
            password="Reader-password-123!",
            display_name="Article Reader",
        )
        self.other_reader = User.objects.create_user(
            email="other-article-reader@example.com",
            password="Reader-password-123!",
            display_name="Other Article Reader",
        )
        self.creator = User.objects.create_user(
            email="article-creator@example.com",
            password="Creator-password-123!",
            display_name="Article Creator",
            role=User.Role.CREATOR,
        )
        self.category = Category.objects.create(
            name="Verification category",
            slug="verification-category",
        )
        self.article = Article.objects.create(
            title="Premium article",
            slug="premium-article",
            content=[{"type": "paragraph", "text": "Protected article content."}],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            price=Decimal("3.50"),
            currency="USD",
        )
        self.endpoint = reverse("payments:article-purchase-verify")

    def create_payment(
        self,
        *,
        reader=None,
        status=PaymentTransaction.Status.PENDING,
        reference="ART-verification-1",
        external_reference=None,
    ):
        reader = reader or self.reader
        purchase = ArticlePurchase.objects.create(
            reader=reader,
            article=self.article,
            amount=Decimal("3.50"),
            currency="USD",
            status=ArticlePurchase.Status.PENDING,
            transaction_reference=reference,
        )
        payment = PaymentTransaction.objects.create(
            reader=reader,
            amount=Decimal("3.50"),
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=status,
            internal_reference=reference,
            external_reference=external_reference or reference,
            related_purchase=purchase,
            related_article=self.article,
        )
        return payment, purchase

    def verification_for(self, payment, **overrides):
        values = {
            "status": "success",
            "reference": payment.external_reference,
            "amount": 350,
            "currency": "USD",
            "customer_email": payment.reader.email,
        }
        values.update(overrides)
        return PaystackVerification(**values)

    def post_verify(self, reference, user=None, extra=None):
        if user is not None:
            self.client.force_login(user)
        csrf = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        payload = {"reference": reference}
        if extra:
            payload.update(extra)
        return self.client.post(
            self.endpoint,
            json.dumps(payload),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf,
        )

    def test_valid_provider_response_confirms_payment_and_grants_article_access(self):
        payment, purchase = self.create_payment()
        self.client.force_login(self.reader)
        locked_response = self.client.get(
            reverse("articles:article-detail", kwargs={"slug": self.article.slug})
        )
        self.assertEqual(locked_response.status_code, 200)
        self.assertFalse(locked_response.json()["has_full_content_access"])
        self.assertNotIn(
            "Protected article content.",
            str(locked_response.json()["content"]),
        )

        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification_for(payment),
        ) as verify:
            response = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "successful")
        self.assertEqual(response.json()["purchase"]["article_slug"], self.article.slug)
        verify.assert_called_once_with(payment.external_reference)
        payment.refresh_from_db()
        purchase.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(purchase.status, ArticlePurchase.Status.SUCCESSFUL)
        self.assertIsNotNone(purchase.purchased_at)
        self.assertTrue(self.article.has_full_content_access(self.reader))
        entitlement = Entitlement.objects.get(source_purchase=purchase)
        self.assertEqual(entitlement.status, Entitlement.Status.ACTIVE)
        readable_response = self.client.get(
            reverse("articles:article-detail", kwargs={"slug": self.article.slug})
        )
        self.assertEqual(readable_response.status_code, 200)
        self.assertTrue(readable_response.json()["has_full_content_access"])
        self.assertEqual(
            readable_response.json()["content"][0]["text"],
            "Protected article content.",
        )

    def test_pending_provider_status_does_not_grant_article_access(self):
        payment, purchase = self.create_payment()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification_for(payment, status="pending"),
        ):
            response = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.json()["status"], "pending")
        payment.refresh_from_db()
        purchase.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)
        self.assertEqual(purchase.status, ArticlePurchase.Status.PENDING)
        self.assertFalse(self.article.has_full_content_access(self.reader))
        self.assertFalse(Entitlement.objects.exists())

    def test_article_payment_with_other_paystack_email_still_grants_access(self):
        payment, purchase = self.create_payment()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification_for(
                payment, customer_email="another-article-payer@example.com"
            ),
        ):
            response = self.post_verify(payment.internal_reference, user=self.reader)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "successful")
        payment.refresh_from_db()
        purchase.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(purchase.status, purchase.Status.SUCCESSFUL)

    def test_provider_reference_amount_and_currency_mismatches_grant_no_access(self):
        mismatch_values = (
            {"reference": "ART-other-reference"},
            {"amount": 349},
            {"currency": "EUR"},
        )
        for index, mismatch in enumerate(mismatch_values):
            with self.subTest(mismatch=mismatch):
                payment, purchase = self.create_payment(
                    reference=f"ART-mismatch-{index}",
                )
                with patch(
                    "apps.memberships.payment_views.verify_paystack_transaction",
                    return_value=self.verification_for(payment, **mismatch),
                ):
                    response = self.post_verify(
                        payment.internal_reference,
                        user=self.reader,
                    )

                self.assertEqual(response.status_code, 502)
                self.assertEqual(response.json()["status"], "verification_mismatch")
                payment.refresh_from_db()
                purchase.refresh_from_db()
                self.assertEqual(payment.status, PaymentTransaction.Status.MISMATCH)
                self.assertEqual(purchase.status, ArticlePurchase.Status.PENDING)
                self.assertFalse(self.article.has_full_content_access(self.reader))

        self.assertFalse(Entitlement.objects.exists())

    def test_provider_failure_marks_purchase_failed_without_granting_access(self):
        payment, purchase = self.create_payment()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification_for(payment, status="failed"),
        ):
            response = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(response.status_code, 402)
        self.assertEqual(response.json()["status"], "failed")
        payment.refresh_from_db()
        purchase.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.FAILED)
        self.assertEqual(purchase.status, ArticlePurchase.Status.FAILED)
        self.assertFalse(self.article.has_full_content_access(self.reader))
        self.assertFalse(Entitlement.objects.exists())

    def test_reader_cannot_verify_another_readers_article_purchase(self):
        payment, purchase = self.create_payment(reader=self.other_reader)
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
        ) as verify:
            response = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(response.status_code, 404)
        verify.assert_not_called()
        payment.refresh_from_db()
        purchase.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)
        self.assertEqual(purchase.status, ArticlePurchase.Status.PENDING)

    def test_repeated_successful_verification_is_idempotent(self):
        payment, purchase = self.create_payment()
        provider_result = self.verification_for(payment)
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=provider_result,
        ) as verify:
            first = self.post_verify(payment.internal_reference, user=self.reader)
            second = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        verify.assert_called_once_with(payment.external_reference)
        self.assertEqual(ArticlePurchase.objects.filter(reader=self.reader).count(), 1)
        self.assertEqual(Entitlement.objects.filter(reader=self.reader).count(), 1)
        self.assertEqual(
            ArticlePurchase.objects.get(pk=purchase.pk).status,
            ArticlePurchase.Status.SUCCESSFUL,
        )


@override_settings(**PAYSTACK_TEST_SETTINGS)
class MembershipPaymentVerificationAdditionalTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.reader = User.objects.create_user(
            email="reader@example.com",
            password="Reader-password-123!",
            display_name="Reader",
        )
        self.other_reader = User.objects.create_user(
            email="other@example.com",
            password="Reader-password-123!",
            display_name="Other Reader",
        )
        self.creator = User.objects.create_user(
            email="creator@example.com",
            password="Creator-password-123!",
            display_name="Creator",
            role=User.Role.CREATOR,
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly",
            slug="monthly",
            price=Decimal("15.25"),
            currency="USD",
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
            is_active=True,
        )
        self.endpoint = reverse("payments:payment-verify")

    def create_payment(
        self,
        *,
        reader=None,
        transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
        status=PaymentTransaction.Status.PENDING,
        reference="MEM-verification-1",
        plan=None,
    ):
        return PaymentTransaction.objects.create(
            reader=reader or self.reader,
            amount=Decimal("15.25"),
            currency="USD",
            transaction_type=transaction_type,
            status=status,
            internal_reference=reference,
            external_reference=reference,
            related_membership_plan=plan or self.plan,
        )

    def verification_for(self, payment, **overrides):
        values = {
            "status": "success",
            "reference": payment.external_reference,
            "amount": 1525,
            "currency": "USD",
            "customer_email": payment.reader.email,
        }
        values.update(overrides)
        return PaystackVerification(**values)

    def post_verify(self, reference, user=None, extra=None):
        if user is not None:
            self.client.force_login(user)
        csrf = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        payload = {"reference": reference}
        if extra:
            payload.update(extra)
        return self.client.post(
            self.endpoint,
            json.dumps(payload),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf,
        )

    def test_failed_or_abandoned_provider_status_never_activates(self):
        for provider_status in ("failed", "abandoned"):
            with self.subTest(provider_status=provider_status):
                payment = self.create_payment(reference=f"MEM-{provider_status}")
                with patch(
                    "apps.memberships.payment_views.verify_paystack_transaction",
                    return_value=self.verification_for(
                        payment,
                        status=provider_status,
                    ),
                ):
                    response = self.post_verify(
                        payment.internal_reference,
                        user=self.reader,
                    )

                self.assertEqual(response.status_code, 402)
                payment.refresh_from_db()
                self.assertEqual(payment.status, PaymentTransaction.Status.FAILED)
                self.assertEqual(Membership.objects.count(), 0)
                self.assertEqual(Entitlement.objects.count(), 0)

    def test_matching_success_activates_correct_membership_and_entitlement(self):
        payment = self.create_payment()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification_for(payment),
        ):
            response = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "successful")
        payment.refresh_from_db()
        membership = Membership.objects.get()
        entitlement = Entitlement.objects.get()
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertIsNotNone(payment.confirmed_at)
        self.assertEqual(payment.related_membership, membership)
        self.assertEqual(membership.reader, self.reader)
        self.assertEqual(membership.plan, self.plan)
        self.assertEqual(membership.status, Membership.Status.ACTIVE)
        self.assertEqual(entitlement.reader, self.reader)
        self.assertEqual(entitlement.source_membership, membership)
        self.assertEqual(entitlement.status, Entitlement.Status.ACTIVE)
        self.assertEqual(
            membership.period_end - membership.period_start,
            timedelta(days=30),
        )

    def test_amount_currency_and_reference_mismatches_are_rejected(self):
        mismatches = (
            {"amount": 1524},
            {"currency": "NGN"},
            {"reference": "MEM-someone-elses-reference"},
        )
        for index, overrides in enumerate(mismatches):
            with self.subTest(overrides=overrides):
                payment = self.create_payment(reference=f"MEM-mismatch-{index}")
                with patch(
                    "apps.memberships.payment_views.verify_paystack_transaction",
                    return_value=self.verification_for(payment, **overrides),
                ):
                    response = self.post_verify(
                        payment.internal_reference,
                        user=self.reader,
                    )

                self.assertEqual(response.status_code, 502)
                payment.refresh_from_db()
                self.assertEqual(payment.status, PaymentTransaction.Status.MISMATCH)
                self.assertEqual(Membership.objects.count(), 0)
                self.assertEqual(Entitlement.objects.count(), 0)

    def test_provider_or_network_failure_leaves_payment_pending(self):
        failures = (
            (PaystackConfigurationError(), 503),
            (PaystackTransportError(), 502),
            (PaystackProviderError(), 502),
            (PaystackResponseError(), 502),
        )
        for index, (failure, expected_status) in enumerate(failures):
            with self.subTest(failure=type(failure).__name__):
                payment = self.create_payment(reference=f"MEM-provider-{index}")
                with patch(
                    "apps.memberships.payment_views.verify_paystack_transaction",
                    side_effect=failure,
                ):
                    response = self.post_verify(
                        payment.internal_reference,
                        user=self.reader,
                    )

                self.assertEqual(response.status_code, expected_status)
                payment.refresh_from_db()
                self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)
                self.assertIsNone(payment.confirmed_at)

    def test_unrecognized_provider_status_is_unavailable_not_failed(self):
        payment = self.create_payment()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification_for(payment, status="reversed"),
        ):
            response = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["status"], "verification_unavailable")
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)

    def test_repeated_verification_is_idempotent_and_does_not_extend_period(self):
        payment = self.create_payment()
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification_for(payment),
        ) as verify:
            first = self.post_verify(payment.internal_reference, user=self.reader)
            membership = Membership.objects.get()
            period_end = membership.period_end
            second = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(verify.call_count, 1)
        self.assertEqual(Membership.objects.count(), 1)
        self.assertEqual(Entitlement.objects.count(), 1)
        membership.refresh_from_db()
        self.assertEqual(membership.period_end, period_end)

    def test_activation_failure_rolls_back_and_can_be_reverified_safely(self):
        payment = self.create_payment()
        with (
            patch(
                "apps.memberships.payment_views.verify_paystack_transaction",
                return_value=self.verification_for(payment),
            ) as verify,
            patch(
                "apps.memberships.services.activate_membership_from_transaction",
                side_effect=ValueError("private activation detail"),
            ),
        ):
            failed_activation = self.post_verify(
                payment.internal_reference,
                user=self.reader,
            )

        self.assertEqual(failed_activation.status_code, 503)
        self.assertNotIn("private activation detail", failed_activation.content.decode())
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)
        self.assertIsNone(payment.confirmed_at)
        self.assertEqual(Membership.objects.count(), 0)

        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=self.verification_for(payment),
        ) as verify_again:
            retried = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(retried.status_code, 200)
        verify_again.assert_called_once_with(payment.external_reference)
        self.assertEqual(verify.call_count, 1)
        self.assertEqual(Membership.objects.count(), 1)

    def test_refunded_transaction_cannot_reactivate_membership(self):
        payment = self.create_payment(status=PaymentTransaction.Status.REFUNDED)
        with patch("apps.memberships.payment_views.verify_paystack_transaction") as verify:
            response = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(response.status_code, 409)
        verify.assert_not_called()
        self.assertEqual(Membership.objects.count(), 0)
        self.assertEqual(Entitlement.objects.count(), 0)

    def test_non_membership_transaction_cannot_activate_membership(self):
        payment = self.create_payment(
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
        )
        with patch("apps.memberships.payment_views.verify_paystack_transaction") as verify:
            response = self.post_verify(payment.internal_reference, user=self.reader)

        self.assertEqual(response.status_code, 400)
        verify.assert_not_called()
        self.assertEqual(Membership.objects.count(), 0)
        self.assertEqual(Entitlement.objects.count(), 0)

    def test_verification_request_rejects_untrusted_fields(self):
        payment = self.create_payment()
        with patch("apps.memberships.payment_views.verify_paystack_transaction") as verify:
            response = self.post_verify(
                payment.internal_reference,
                user=self.reader,
                extra={
                    "amount": "0.01",
                    "currency": "NGN",
                    "reader_id": self.other_reader.pk,
                    "plan_id": 999,
                    "status": "SUCCESSFUL",
                },
            )

        self.assertEqual(response.status_code, 400)
        verify.assert_not_called()
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)


@skipUnless(
    connection.features.has_select_for_update,
    "Concurrent activation requires database row-lock support.",
)
@override_settings(**PAYSTACK_TEST_SETTINGS)
class ConcurrentMembershipVerificationTests(TransactionTestCase):
    def setUp(self):
        self.reader = User.objects.create_user(
            email="concurrent-reader@example.com",
            password="Reader-password-123!",
            display_name="Concurrent Reader",
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly",
            slug="concurrent-monthly",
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
            internal_reference="MEM-concurrent",
            external_reference="MEM-concurrent",
            related_membership_plan=self.plan,
        )

    def test_concurrent_verification_creates_one_membership_and_entitlement(self):
        barrier = threading.Barrier(2)
        verification = PaystackVerification(
            status="success",
            reference=self.payment.external_reference,
            amount=1525,
            currency="USD",
            customer_email=self.reader.email,
        )
        factory = APIRequestFactory()

        def verified_call(reference):
            barrier.wait(timeout=10)
            return verification

        def request_verification():
            close_old_connections()
            try:
                request = factory.post(
                    "/api/v1/payments/verify/",
                    {"reference": self.payment.internal_reference},
                    format="json",
                )
                force_authenticate(request, user=self.reader)
                response = MembershipPaymentVerifyView.as_view()(request)
                return response.status_code
            finally:
                close_old_connections()

        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            side_effect=verified_call,
        ):
            with ThreadPoolExecutor(max_workers=2) as executor:
                results = list(executor.map(lambda _: request_verification(), range(2)))

        self.assertEqual(results, [200, 200])
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)
        self.assertEqual(Entitlement.objects.filter(reader=self.reader).count(), 1)
