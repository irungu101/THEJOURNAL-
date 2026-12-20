import json
from datetime import timedelta
from decimal import Decimal
from urllib.error import URLError
from unittest.mock import patch

from django.conf import settings
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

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
    PaystackRequestError,
    amount_to_paystack_subunits,
)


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
class MembershipPaymentInitializationTests(TestCase):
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
            description="Monthly reader membership",
            price=Decimal("15.25"),
            currency="USD",
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
            is_active=True,
        )
        self.endpoint = reverse("payments:membership-initialize")

    def post_initialize(self, data=None, user=None):
        if user is not None:
            self.client.force_login(user)
        csrf = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        payload = dict(data or {"plan_id": self.plan.pk})
        payload.setdefault("terms_accepted", True)
        return self.client.post(
            self.endpoint,
            json.dumps(payload),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf,
        )

    def success_response(self, request, timeout):
        request_data = json.loads(request.data)
        return FakePaystackResponse(
            {
                "status": True,
                "message": "Authorization URL created",
                "data": {
                    "authorization_url": "https://checkout.paystack.com/session",
                    "access_code": "provider-access-code",
                    "reference": request_data["reference"],
                },
            }
        )

    def test_missing_configuration_returns_safe_error_without_request_or_transaction(self):
        missing_configurations = (
            {"PAYSTACK_PUBLIC_KEY": ""},
            {"PAYSTACK_SECRET_KEY": ""},
            {"PAYSTACK_PUBLIC_KEY": "pk_test_public", "PAYSTACK_SECRET_KEY": "sk_live_secret"},
        )
        for configuration in missing_configurations:
            with self.subTest(configuration=tuple(configuration)):
                with override_settings(**configuration):
                    with patch("apps.memberships.paystack._open_request") as open_request:
                        response = self.post_initialize(user=self.reader)

                self.assertEqual(response.status_code, 503)
                self.assertEqual(
                    response.json(),
                    {"detail": "Payments are temporarily unavailable."},
                )
                open_request.assert_not_called()
        self.assertEqual(PaymentTransaction.objects.count(), 0)

    def test_unauthenticated_request_is_denied(self):
        with patch("apps.memberships.paystack._open_request") as open_request:
            response = self.post_initialize()

        self.assertEqual(response.status_code, 403)
        open_request.assert_not_called()
        self.assertEqual(PaymentTransaction.objects.count(), 0)

    def test_non_reader_account_cannot_initialize_payment(self):
        with patch("apps.memberships.paystack._open_request") as open_request:
            response = self.post_initialize(user=self.creator)

        self.assertEqual(response.status_code, 403)
        open_request.assert_not_called()
        self.assertEqual(PaymentTransaction.objects.count(), 0)

    def test_reader_can_initialize_membership_payment_with_server_data(self):
        captured = []

        def fake_open(request, timeout):
            captured.append((request, timeout, json.loads(request.data)))
            return self.success_response(request, timeout)

        with patch("apps.memberships.paystack._open_request", side_effect=fake_open):
            response = self.post_initialize(user=self.reader)

        self.assertEqual(response.status_code, 200)
        response_data = response.json()
        self.assertEqual(
            set(response_data),
            {"authorization_url", "reference", "access_code"},
        )
        self.assertEqual(
            response_data["authorization_url"],
            "https://checkout.paystack.com/session",
        )
        self.assertEqual(response_data["access_code"], "provider-access-code")

        payment = PaymentTransaction.objects.get()
        request, timeout, request_data = captured[0]
        self.assertEqual(request.full_url, "https://api.paystack.co/transaction/initialize")
        self.assertEqual(timeout, 10)
        self.assertEqual(request.get_header("Authorization"), "Bearer sk_test_secret")
        self.assertEqual(request_data["email"], self.reader.email)
        self.assertEqual(request_data["amount"], "1525")
        self.assertEqual(request_data["currency"], "USD")
        self.assertEqual(request_data["reference"], payment.internal_reference)
        self.assertEqual(
            request_data["callback_url"],
            settings.PAYSTACK_CALLBACK_URL,
        )
        self.assertEqual(response_data["reference"], payment.internal_reference)
        self.assertEqual(
            json.loads(request_data["metadata"]),
            {
                "internal_reference": payment.internal_reference,
                "membership_plan_id": self.plan.pk,
                "membership_plan_slug": self.plan.slug,
                "transaction_type": "membership",
            },
        )
        self.assertEqual(payment.reader, self.reader)
        self.assertEqual(payment.related_membership_plan, self.plan)
        self.assertEqual(payment.related_membership, None)
        self.assertEqual(payment.amount, Decimal("15.25"))
        self.assertEqual(payment.currency, "USD")
        self.assertEqual(payment.transaction_type, PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE)
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)
        self.assertEqual(payment.external_reference, response_data["reference"])
        self.assertEqual(Membership.objects.count(), 0)
        self.assertEqual(Entitlement.objects.count(), 0)

    def test_server_generates_a_unique_reference_for_each_attempt(self):
        with patch(
            "apps.memberships.paystack._open_request",
            side_effect=self.success_response,
        ):
            first = self.post_initialize(
                {"plan_id": self.plan.pk},
                user=self.reader,
            )
            second = self.post_initialize(
                {"plan_id": self.plan.pk},
                user=self.reader,
            )

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertNotEqual(first.json()["reference"], second.json()["reference"])
        self.assertEqual(
            PaymentTransaction.objects.count(),
            2,
        )

    def test_inactive_and_unknown_plans_are_rejected(self):
        inactive_plan = MembershipPlan.objects.create(
            name="Inactive",
            slug="inactive",
            price=Decimal("10.00"),
            currency="USD",
            is_active=False,
        )
        with patch("apps.memberships.paystack._open_request") as open_request:
            inactive_response = self.post_initialize(
                {"plan_id": inactive_plan.pk},
                user=self.reader,
            )
            unknown_response = self.post_initialize(
                {"plan_id": 999999},
                user=self.reader,
            )

        self.assertEqual(inactive_response.status_code, 400)
        self.assertEqual(unknown_response.status_code, 400)
        open_request.assert_not_called()
        self.assertEqual(PaymentTransaction.objects.count(), 0)

    def test_invalid_prices_and_unsupported_currency_do_not_reach_provider(self):
        with patch("apps.memberships.paystack._open_request") as open_request:
            for price in (Decimal("0.00"), Decimal("-1.00"), Decimal("1.99")):
                with self.subTest(price=price):
                    self.plan.price = price
                    self.plan.save(update_fields=("price", "updated_at"))
                    response = self.post_initialize(user=self.reader)
                    self.assertEqual(response.status_code, 400)

            self.plan.price = Decimal("15.25")
            self.plan.currency = "EUR"
            self.plan.save(update_fields=("price", "currency", "updated_at"))
            currency_response = self.post_initialize(user=self.reader)

        self.assertEqual(currency_response.status_code, 400)
        open_request.assert_not_called()
        self.assertEqual(PaymentTransaction.objects.count(), 0)
        with self.assertRaises(PaystackRequestError):
            amount_to_paystack_subunits(None, "USD")

    def test_amount_conversion_uses_decimal_subunits_and_paystack_xof_rule(self):
        self.assertEqual(amount_to_paystack_subunits(Decimal("15.25"), "USD"), 1525)
        self.assertEqual(amount_to_paystack_subunits("1", "XOF"), 100)
        with self.assertRaises(PaystackRequestError):
            amount_to_paystack_subunits(Decimal("1.25"), "XOF")

    def test_client_cannot_override_reader_amount_currency_status_or_reference(self):
        attempted_overrides = {
            "plan_id": self.plan.pk,
            "reader_id": self.other_reader.pk,
            "amount": "0.01",
            "currency": "USD",
            "status": "SUCCESSFUL",
            "reference": "client-reference",
        }
        with patch("apps.memberships.paystack._open_request") as open_request:
            response = self.post_initialize(
                attempted_overrides,
                user=self.reader,
            )

        self.assertEqual(response.status_code, 400)
        self.assertIn("reader_id", response.json())
        self.assertIn("amount", response.json())
        open_request.assert_not_called()
        self.assertEqual(PaymentTransaction.objects.count(), 0)

    def test_provider_rejection_marks_attempt_failed(self):
        rejected_response = FakePaystackResponse(
            {"status": False, "message": "Provider error detail"},
        )
        with patch(
            "apps.memberships.paystack._open_request",
            return_value=rejected_response,
        ):
            response = self.post_initialize(user=self.reader)

        self.assertEqual(response.status_code, 502)
        self.assertNotIn("Provider error detail", response.content.decode())
        payment = PaymentTransaction.objects.get()
        self.assertEqual(payment.status, PaymentTransaction.Status.FAILED)
        self.assertIsNone(payment.external_reference)
        self.assertEqual(Membership.objects.count(), 0)
        self.assertEqual(Entitlement.objects.count(), 0)

    def test_timeout_and_connection_failure_mark_attempt_failed(self):
        failures = (TimeoutError("timeout"), URLError("connection failed"))
        for failure in failures:
            with self.subTest(failure=type(failure).__name__):
                with patch(
                    "apps.memberships.paystack._open_request",
                    side_effect=failure,
                ):
                    response = self.post_initialize(user=self.reader)

                self.assertEqual(response.status_code, 502)
                self.assertEqual(
                    PaymentTransaction.objects.order_by("-created_at").first().status,
                    PaymentTransaction.Status.FAILED,
                )

        self.assertEqual(PaymentTransaction.objects.count(), len(failures))
        self.assertEqual(Membership.objects.count(), 0)
        self.assertEqual(Entitlement.objects.count(), 0)

    def test_malformed_provider_response_marks_attempt_failed(self):
        malformed_response = FakePaystackResponse(
            {
                "status": True,
                "data": {
                    "authorization_url": "https://example.com/not-paystack",
                    "reference": "different-reference",
                },
            }
        )
        with patch(
            "apps.memberships.paystack._open_request",
            return_value=malformed_response,
        ):
            response = self.post_initialize(user=self.reader)

        self.assertEqual(response.status_code, 502)
        self.assertEqual(
            PaymentTransaction.objects.get().status,
            PaymentTransaction.Status.FAILED,
        )
        self.assertEqual(Membership.objects.count(), 0)
        self.assertEqual(Entitlement.objects.count(), 0)


@override_settings(**PAYSTACK_TEST_SETTINGS)
class ArticlePurchasePaymentInitializationTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.reader = User.objects.create_user(
            email="article-reader@example.com",
            password="Reader-password-123!",
            display_name="Article Reader",
        )
        self.creator = User.objects.create_user(
            email="article-creator@example.com",
            password="Creator-password-123!",
            display_name="Article Creator",
            role=User.Role.CREATOR,
        )
        self.category = Category.objects.create(
            name="Purchase category",
            slug="purchase-category",
        )
        self.article = self.create_article()
        self.endpoint = reverse("payments:article-purchase-initialize")

    def create_article(
        self,
        *,
        access_type=Article.AccessType.ONE_TIME_PURCHASE,
        status=Article.Status.PUBLISHED,
        price=Decimal("5.50"),
    ):
        return Article.objects.create(
            title="Premium article",
            slug=f"premium-{Article.objects.count()}",
            content=[{"type": "paragraph", "text": "Protected article content."}],
            author=self.creator,
            category=self.category,
            status=status,
            access_type=access_type,
            price=price,
        )

    def post_initialize(self, data=None, user=None):
        if user is not None:
            self.client.force_login(user)
        csrf = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        payload = dict(data or {"article_id": self.article.pk})
        payload.setdefault("terms_accepted", True)
        return self.client.post(
            self.endpoint,
            json.dumps(payload),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf,
        )

    def test_reader_initializes_checkout_using_article_price_and_safe_callback(self):
        captured = []

        def fake_open(request, timeout):
            payload = json.loads(request.data)
            captured.append((request, timeout, payload))
            return FakePaystackResponse(
                {
                    "status": True,
                    "data": {
                        "authorization_url": "https://checkout.paystack.com/session",
                        "access_code": "provider-access-code",
                        "reference": payload["reference"],
                    },
                }
            )

        with patch("apps.memberships.paystack._open_request", side_effect=fake_open):
            response = self.post_initialize(user=self.reader)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            set(response.json()),
            {"status", "authorization_url", "reference", "access_code"},
        )
        self.assertEqual(response.json()["status"], "initialized")
        payment = PaymentTransaction.objects.get()
        purchase = ArticlePurchase.objects.get()
        request, timeout, payload = captured[0]
        self.assertEqual(timeout, 10)
        self.assertEqual(request.full_url, "https://api.paystack.co/transaction/initialize")
        self.assertEqual(payload["amount"], "550")
        self.assertEqual(payload["currency"], "USD")
        self.assertEqual(payload["callback_url"], "http://localhost:5173/membership/payment/return")
        self.assertEqual(payload["reference"], payment.internal_reference)
        self.assertEqual(
            json.loads(payload["metadata"]),
            {
                "article_id": self.article.pk,
                "article_slug": self.article.slug,
                "internal_reference": payment.internal_reference,
                "purchase_id": purchase.pk,
                "transaction_type": "article_purchase",
            },
        )
        self.assertEqual(payment.related_article, self.article)
        self.assertEqual(payment.related_purchase, purchase)
        self.assertEqual(payment.amount, self.article.price)
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)
        self.assertEqual(purchase.reader, self.reader)
        self.assertEqual(purchase.status, ArticlePurchase.Status.PENDING)
        self.assertEqual(purchase.transaction_reference, payment.internal_reference)
        self.assertEqual(Entitlement.objects.count(), 0)

    def test_unauthenticated_and_non_reader_accounts_cannot_initialize(self):
        with patch("apps.memberships.paystack._open_request") as open_request:
            anonymous = self.post_initialize()
            non_reader = self.post_initialize(user=self.creator)

        self.assertEqual(anonymous.status_code, 403)
        self.assertEqual(non_reader.status_code, 403)
        open_request.assert_not_called()
        self.assertFalse(PaymentTransaction.objects.exists())
        self.assertFalse(ArticlePurchase.objects.exists())

    def test_client_cannot_override_price_reader_or_reference(self):
        response = self.post_initialize(
            {
                "article_id": self.article.pk,
                "reader_id": 99,
                "amount": "0.01",
                "currency": "USD",
                "reference": "client-reference",
            },
            user=self.reader,
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("amount", response.json())
        self.assertFalse(PaymentTransaction.objects.exists())
        self.assertFalse(ArticlePurchase.objects.exists())

    def test_unpublished_and_non_purchasable_articles_are_rejected(self):
        draft = self.create_article(status=Article.Status.DRAFT)
        free = self.create_article(access_type=Article.AccessType.FREE)
        with patch("apps.memberships.paystack._open_request") as open_request:
            draft_response = self.post_initialize(
                {"article_id": draft.pk},
                user=self.reader,
            )
            free_response = self.post_initialize(
                {"article_id": free.pk},
                user=self.reader,
            )
            missing_response = self.post_initialize(
                {"article_id": 999999},
                user=self.reader,
            )

        self.assertEqual(draft_response.status_code, 404)
        self.assertEqual(free_response.status_code, 409)
        self.assertEqual(missing_response.status_code, 404)
        open_request.assert_not_called()
        self.assertFalse(PaymentTransaction.objects.exists())
        self.assertFalse(ArticlePurchase.objects.exists())

    def test_existing_membership_access_prevents_an_article_charge(self):
        plan = MembershipPlan.objects.create(
            name="Qualifying",
            slug="qualifying",
            price=Decimal("10.00"),
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
        )
        article = self.create_article(access_type=Article.AccessType.MEMBER_OR_PURCHASE)
        now = timezone.now()
        Membership.objects.create(
            reader=self.reader,
            plan=plan,
            status=Membership.Status.ACTIVE,
            start_date=now,
            period_start=now,
            period_end=now + timedelta(days=30),
        )
        with patch("apps.memberships.paystack._open_request") as open_request:
            response = self.post_initialize(
                {"article_id": article.pk},
                user=self.reader,
            )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["status"], "already_accessible")
        open_request.assert_not_called()
        self.assertFalse(PaymentTransaction.objects.exists())
        self.assertFalse(ArticlePurchase.objects.exists())

    def test_existing_successful_purchase_prevents_a_second_charge(self):
        ArticlePurchase.objects.create(
            reader=self.reader,
            article=self.article,
            amount=self.article.price,
            currency=self.article.currency,
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference="ART-already-purchased",
            purchased_at=timezone.now(),
        )
        with patch(
            "apps.memberships.paystack._open_request",
            side_effect=self.success_response,
        ) as open_request:
            response = self.post_initialize(user=self.reader)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "initialized")
        self.assertTrue(PaymentTransaction.objects.exists())
        self.assertEqual(ArticlePurchase.objects.count(), 2)

    def test_unsupported_price_does_not_create_payment_records(self):
        self.article.price = Decimal("0.50")
        self.article.save(update_fields=("price", "updated_at"))
        with patch("apps.memberships.paystack._open_request") as open_request:
            response = self.post_initialize(user=self.reader)

        self.assertEqual(response.status_code, 400)
        open_request.assert_not_called()
        self.assertFalse(PaymentTransaction.objects.exists())
        self.assertFalse(ArticlePurchase.objects.exists())

    def test_duplicate_pending_purchase_is_not_initialized_twice(self):
        with patch(
            "apps.memberships.paystack._open_request",
            side_effect=self.success_response,
        ) as open_request:
            first = self.post_initialize(user=self.reader)
            second = self.post_initialize(
                {"article_id": self.article.pk},
                user=self.reader,
            )

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.json()["status"], "pending")
        self.assertEqual(second.json()["reference"], first.json()["reference"])
        self.assertEqual(open_request.call_count, 1)
        self.assertEqual(PaymentTransaction.objects.count(), 1)
        self.assertEqual(ArticlePurchase.objects.count(), 1)

    def test_provider_failure_marks_both_payment_and_purchase_failed(self):
        with patch(
            "apps.memberships.paystack._open_request",
            return_value=FakePaystackResponse(
                {"status": False, "message": "private provider detail"}
            ),
        ):
            response = self.post_initialize(user=self.reader)

        self.assertEqual(response.status_code, 502)
        self.assertNotIn("private provider detail", response.content.decode())
        payment = PaymentTransaction.objects.get()
        purchase = ArticlePurchase.objects.get()
        self.assertEqual(payment.status, PaymentTransaction.Status.FAILED)
        self.assertEqual(purchase.status, ArticlePurchase.Status.FAILED)
        self.assertEqual(Entitlement.objects.count(), 0)

    def success_response(self, request, timeout):
        payload = json.loads(request.data)
        return FakePaystackResponse(
            {
                "status": True,
                "data": {
                    "authorization_url": "https://checkout.paystack.com/session",
                    "reference": payload["reference"],
                },
            }
        )
