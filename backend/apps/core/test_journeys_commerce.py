"""End-to-end journey tests: article purchase and membership pass."""
import hashlib
import hmac
import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category
from apps.memberships.models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    MembershipPlan,
    PaymentTransaction,
)
from apps.memberships.paystack import PaystackVerification

PAYSTACK_TEST = {
    "PAYSTACK_PUBLIC_KEY": "pk_test_public",
    "PAYSTACK_SECRET_KEY": "sk_test_secret",
    "PAYSTACK_BASE_URL": "https://api.paystack.co",
}
WEBHOOK = "/api/v1/payments/webhook/"


def sign(body, secret="sk_test_secret"):
    return hmac.new(secret.encode(), body, hashlib.sha512).hexdigest()


class FakePaystackResponse:
    def __init__(self, reference):
        self.body = json.dumps(
            {
                "status": True,
                "data": {
                    "authorization_url": "https://checkout.paystack.com/session",
                    "access_code": "access-code",
                    "reference": reference,
                },
            }
        ).encode()
        self.status_code = 200

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def getcode(self):
        return self.status_code

    def read(self, size=-1):
        return self.body[:size]


class CommerceBase(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()
        self.owner = User.objects.create_user(
            email="owner@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="reader@example.com",
            password="Reader-password-123!",
            display_name="Reader One",
        )
        self.other = User.objects.create_user(
            email="other@example.com",
            password="Reader-password-123!",
            display_name="Reader Two",
        )
        self.category = Category.objects.create(name="Stories", slug="stories")
        self.article = Article.objects.create(
            title="Paid story",
            slug="paid-story",
            content=[
                {"id": "p1", "type": "paragraph", "text": "Preview text here."},
                {"id": "p2", "type": "paragraph", "text": "Secret paid ending."},
            ],
            author=self.owner,
            category=self.category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            price=Decimal("200.00"),
            currency="KES",
            preview_boundary="p1",
        )

    def init_payment(self, url, payload, client=None):
        client = client or self.client
        captured = {}

        def fake_open(request, timeout):
            data = json.loads(request.data)
            captured["payload"] = data
            return FakePaystackResponse(data["reference"])

        with patch("apps.memberships.paystack._open_request", side_effect=fake_open):
            response = client.post(url, payload, content_type="application/json")
        return response, captured

    def verify_reference(self, reference, **overrides):
        payment = PaymentTransaction.objects.get(internal_reference=reference)
        fields = {
            "status": "success",
            "reference": payment.external_reference or reference,
            "amount": int(payment.amount * 100),
            "currency": payment.currency,
            "customer_email": payment.reader.email,
            "fees": None,
        }
        fields.update(overrides)
        return PaystackVerification(**fields)

    def post_webhook(self, reference, verification=None, *, signature=None, event="charge.success"):
        body = json.dumps(
            {"event": event, "data": {"reference": reference}}, separators=(",", ":")
        ).encode()
        if verification is None:
            verification = self.verify_reference(reference)
        headers = {
            "HTTP_X_PAYSTACK_SIGNATURE": signature
            if signature is not None
            else sign(body)
        }
        with patch(
            "apps.memberships.payment_views.verify_paystack_transaction",
            return_value=verification,
        ):
            return self.client.post(
                WEBHOOK, body, content_type="application/json", **headers
            )


@override_settings(**PAYSTACK_TEST)
class ArticlePurchaseJourneyTests(CommerceBase):
    detail_url = "/api/v1/articles/paid-story/"
    init_url = "/api/v1/payments/article/initialize/"
    verify_url = "/api/v1/payments/article/verify/"

    def test_logged_out_and_unentitled_reader_see_preview_only(self):
        self.assertEqual(self.client.get(self.detail_url).status_code, 200)
        preview = self.client.get(self.detail_url).json()
        self.assertFalse(preview["has_full_content_access"])
        self.assertNotIn("Secret paid ending.", json.dumps(preview["content"]))

        self.client.force_login(self.reader)
        paywalled = self.client.get(self.detail_url).json()
        self.assertFalse(paywalled["has_full_content_access"])
        self.assertNotIn("Secret paid ending.", json.dumps(paywalled["content"]))

    def test_full_purchase_flow_terms_price_webhook_once_and_price_change(self):
        self.client.force_login(self.reader)
        no_terms = self.client.post(
            self.init_url, {"article_id": self.article.id}, content_type="application/json"
        )
        self.assertEqual(no_terms.status_code, 400)
        self.assertFalse(PaymentTransaction.objects.exists())

        initialized, captured = self.init_payment(
            self.init_url, {"article_id": self.article.id, "terms_accepted": True}
        )
        self.assertEqual(initialized.status_code, 200, initialized.content)
        reference = initialized.json()["reference"]
        self.assertEqual(captured["payload"]["amount"], "20000")
        self.assertEqual(captured["payload"]["currency"], "KES")
        payment = PaymentTransaction.objects.get(internal_reference=reference)
        self.assertEqual(payment.amount, Decimal("200.00"))
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)

        first = self.post_webhook(reference)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json(), {"status": "processed"})
        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        purchase = ArticlePurchase.objects.get(transaction_reference=reference)
        self.assertEqual(purchase.status, ArticlePurchase.Status.SUCCESSFUL)
        self.assertEqual(Entitlement.objects.filter(reader=self.reader).count(), 1)

        duplicate = self.post_webhook(reference)
        self.assertEqual(duplicate.status_code, 200)
        verified = self.client.post(
            self.verify_url, {"reference": reference}, content_type="application/json"
        )
        self.assertEqual(verified.status_code, 200)
        self.assertEqual(ArticlePurchase.objects.filter(reader=self.reader).count(), 1)
        self.assertEqual(Entitlement.objects.filter(reader=self.reader).count(), 1)

        unlocked = self.client.get(self.detail_url).json()
        self.assertTrue(unlocked["has_full_content_access"])
        self.assertIn("Secret paid ending.", json.dumps(unlocked["content"]))

        # Price change does not remove earlier buyer access or change their amount.
        self.article.price = Decimal("900.00")
        self.article.save(update_fields=["price", "updated_at"])
        purchase.refresh_from_db()
        self.assertEqual(purchase.amount, Decimal("200.00"))
        self.assertTrue(self.client.get(self.detail_url).json()["has_full_content_access"])

    def test_mismatch_bad_signature_and_failed_payment_grant_nothing(self):
        self.client.force_login(self.reader)
        response, _ = self.init_payment(
            self.init_url, {"article_id": self.article.id, "terms_accepted": True}
        )
        reference = response.json()["reference"]

        bad_sig = self.post_webhook(reference, signature="not-a-valid-signature")
        self.assertEqual(bad_sig.status_code, 401)
        none = self.post_webhook(reference, signature="")
        self.assertEqual(none.status_code, 401)

        wrong_amount = self.verify_reference(reference, amount=1)
        mismatch = self.post_webhook(reference, wrong_amount)
        self.assertEqual(mismatch.status_code, 200)
        payment = PaymentTransaction.objects.get(internal_reference=reference)
        self.assertIn(payment.status, (PaymentTransaction.Status.MISMATCH, PaymentTransaction.Status.PENDING))
        self.assertFalse(ArticlePurchase.objects.filter(status=ArticlePurchase.Status.SUCCESSFUL).exists())
        self.assertFalse(self.article.has_full_content_access(self.reader))

        self.client.force_login(self.other)
        response2, _ = self.init_payment(
            self.init_url, {"article_id": self.article.id, "terms_accepted": True}
        )
        ref2 = response2.json()["reference"]
        failed = self.post_webhook(ref2, self.verify_reference(ref2, status="failed"))
        self.assertEqual(failed.status_code, 503)
        self.assertFalse(
            ArticlePurchase.objects.filter(
                reader=self.other, status=ArticlePurchase.Status.SUCCESSFUL
            ).exists()
        )
        self.assertFalse(self.article.has_full_content_access(self.other))


@override_settings(**PAYSTACK_TEST)
class MembershipPassJourneyTests(CommerceBase):
    init_url = "/api/v1/payments/membership/initialize/"
    verify_url = "/api/v1/payments/verify/"

    def setUp(self):
        super().setUp()
        self.plan = MembershipPlan.objects.create(
            name="Monthly Pass",
            slug="journey-monthly-pass",
            price=Decimal("500.00"),
            currency="KES",
            duration_days=30,
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
            is_active=True,
        )
        self.client.get("/api/v1/community/status/")

    def buy_pass(self, reader):
        client = Client()
        client.force_login(reader)
        response, _ = self.init_payment(
            self.init_url,
            {"plan_id": self.plan.id, "terms_accepted": True},
            client=client,
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["reference"], PaymentTransaction.objects.latest("id").internal_reference)
        reference = response.json()["reference"]
        webhook = self.post_webhook(reference)
        self.assertEqual(webhook.status_code, 200, webhook.content)
        membership = Membership.objects.filter(reader=reader, status=Membership.Status.ACTIVE).latest("id")
        return membership

    def test_pass_unlocks_articles_and_community_and_expiry_locks_renewal_restores(self):
        self.client.force_login(self.reader)
        self.assertFalse(
            self.client.get("/api/v1/articles/paid-story/").json()["has_full_content_access"]
        )
        self.assertEqual(self.client.get("/api/v1/community/channels/").status_code, 403)

        membership = self.buy_pass(self.reader)
        self.client.force_login(self.reader)
        self.assertTrue(self.client.get("/api/v1/articles/paid-story/").json()["has_full_content_access"])
        self.assertEqual(self.client.get("/api/v1/community/channels/").status_code, 200)

        # Expiry mid-session locks community and paywalls articles.
        Membership.objects.filter(pk=membership.pk).update(
            period_end=timezone.now() - timedelta(minutes=1)
        )
        self.assertEqual(self.client.get("/api/v1/community/channels/").status_code, 403)
        self.assertFalse(self.client.get("/api/v1/articles/paid-story/").json()["has_full_content_access"])

        # Renewal restores both.
        self.buy_pass(self.reader)
        self.client.force_login(self.reader)
        self.assertEqual(self.client.get("/api/v1/community/channels/").status_code, 200)
        self.assertTrue(self.client.get("/api/v1/articles/paid-story/").json()["has_full_content_access"])

    def test_early_renewal_stacks_onto_existing_end_date(self):
        membership = self.buy_pass(self.reader)
        first_end = membership.period_end
        renewed = self.buy_pass(self.reader)
        self.assertEqual(renewed.pk, membership.pk)
        expected = first_end + timedelta(days=30)
        self.assertAlmostEqual(
            (renewed.period_end - expected).total_seconds(), 0, delta=5
        )
        self.assertLess(first_end, renewed.period_end)
        self.assertEqual(Membership.objects.filter(reader=self.reader).count(), 1)
