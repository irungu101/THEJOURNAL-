from datetime import timedelta
from decimal import Decimal
from urllib.parse import parse_qs, urlsplit

from django.core import mail
from django.urls import reverse
from django.utils import timezone
from unittest.mock import patch
from rest_framework.test import APITestCase

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, ArticleComment, Category
from apps.memberships.models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    MembershipPlan,
    PaymentTransaction,
)
from apps.promotions.models import Promotion
from .models import (
    NewsletterActionToken,
    NewsletterCampaign,
    NewsletterDelivery,
    NewsletterDraft,
    NewsletterSubscriber,
)


class StudioManagementApiTests(APITestCase):
    def setUp(self):
        mail.outbox = []
        self.reader = User.objects.create_user(
            email="reader@example.test",
            password="Reader-password-123!",
            display_name="Reader One",
        )
        self.other_reader = User.objects.create_user(
            email="other@example.test",
            password="Reader-password-123!",
            display_name="Reader Two",
        )
        self.primary_manager = User.objects.create_user(
            email="primary@example.test",
            password="Manager-password-123!",
            display_name="Primary Manager",
            role=User.Role.CREATOR,
        )
        self.second_manager = User.objects.create_user(
            email="second@example.test",
            password="Manager-password-123!",
            display_name="Second Manager",
            role=User.Role.CREATOR,
        )
        self.inactive_manager = User.objects.create_user(
            email="inactive@example.test",
            password="Manager-password-123!",
            display_name="Inactive Manager",
            role=User.Role.CREATOR,
        )
        self.ordinary_creator = User.objects.create_user(
            email="creator@example.test",
            password="Creator-password-123!",
            display_name="Ordinary Creator",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.primary_manager,
            is_primary_owner=True,
            is_active=True,
        )
        PublicationManager.objects.create(
            user=self.second_manager,
            is_primary_owner=False,
            is_active=True,
        )
        PublicationManager.objects.create(
            user=self.inactive_manager,
            is_primary_owner=False,
            is_active=False,
        )
        self.category = Category.objects.create(
            name="Studio tests",
            slug="studio-tests",
            description="Test articles",
            display_order=1,
        )
        self.plan = MembershipPlan.objects.create(
            name="Reader plan",
            slug="reader-plan",
            price=Decimal("10.00"),
            currency="USD",
            is_active=True,
        )

    def set_manager(self, user=None):
        self.client.force_authenticate(user=user or self.primary_manager)

    def test_primary_and_second_active_managers_can_access_dashboard_and_readers(self):
        for manager in (self.primary_manager, self.second_manager):
            with self.subTest(manager=manager.email):
                self.client.force_authenticate(user=manager)
                self.assertEqual(
                    self.client.get(reverse("studio:dashboard")).status_code,
                    200,
                )
                self.assertEqual(
                    self.client.get(reverse("studio:reader-list")).status_code,
                    200,
                )

    def test_inactive_manager_creator_and_reader_are_denied(self):
        for user in (
            self.inactive_manager,
            self.ordinary_creator,
            self.reader,
        ):
            with self.subTest(user=user.email):
                self.client.force_authenticate(user=user)
                response = self.client.get(reverse("studio:reader-list"))
                self.assertEqual(response.status_code, 403)

    def test_reader_search_filter_and_pagination(self):
        for index in range(3):
            User.objects.create_user(
                email=f"catalog-{index}@example.test",
                password="Reader-password-123!",
                display_name=f"Catalog Reader {index}",
            )
        inactive = User.objects.create_user(
            email="inactive-reader@example.test",
            password="Reader-password-123!",
            display_name="Inactive Reader",
            is_active=False,
        )
        self.set_manager()

        response = self.client.get(
            reverse("studio:reader-list"),
            {
                "search": "example.test",
                "status": "active",
                "page_size": 2,
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 5)
        self.assertEqual(len(response.data["results"]), 2)
        self.assertIsNotNone(response.data["next"])
        self.assertTrue(all(item["is_active"] for item in response.data["results"]))

        second_page = self.client.get(
            reverse("studio:reader-list"),
            {
                "search": "example.test",
                "status": "active",
                "page_size": 2,
                "page": 2,
            },
        )
        self.assertEqual(len(second_page.data["results"]), 2)

        inactive_response = self.client.get(
            reverse("studio:reader-list"),
            {"search": inactive.email, "status": "inactive"},
        )
        self.assertEqual(inactive_response.data["count"], 1)
        self.assertEqual(inactive_response.data["results"][0]["id"], inactive.pk)

        invalid_filter = self.client.get(
            reverse("studio:reader-list"),
            {"status": "suspended"},
        )
        self.assertEqual(invalid_filter.status_code, 400)

    def test_reader_detail_and_histories_are_scoped_and_exclude_private_payment_data(self):
        membership = Membership.objects.create(
            reader=self.reader,
            plan=self.plan,
            status=Membership.Status.ACTIVE,
            period_start=timezone.now() - timedelta(days=1),
            period_end=timezone.now() + timedelta(days=29),
        )
        article = Article.objects.create(
            title="A purchased essay",
            slug="purchased-essay",
            author=self.primary_manager,
            category=self.category,
            status=Article.Status.PUBLISHED,
        )
        purchase = ArticlePurchase.objects.create(
            reader=self.reader,
            article=article,
            amount=Decimal("4.00"),
            currency="USD",
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference="purchase-private-reference",
            purchased_at=timezone.now(),
        )
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount=Decimal("10.00"),
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="internal-reader-reference",
            external_reference="external-provider-reference",
            metadata={"private_provider_payload": "must not be returned"},
            related_membership=membership,
            related_membership_plan=self.plan,
            confirmed_at=timezone.now(),
        )
        Entitlement.objects.get_or_create(
            reader=self.reader,
            source_membership=membership,
            defaults={
                "kind": Entitlement.Kind.MEMBERSHIP,
                "source_transaction": payment,
                "ends_at": membership.period_end,
            },
        )
        Membership.objects.create(
            reader=self.other_reader,
            plan=self.plan,
            status=Membership.Status.EXPIRED,
            period_start=timezone.now() - timedelta(days=60),
            period_end=timezone.now() - timedelta(days=30),
        )
        self.set_manager()

        detail = self.client.get(
            reverse("studio:reader-detail", args=(self.reader.pk,)),
        )
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data["email"], self.reader.email)
        self.assertNotIn("password", detail.data)
        self.assertNotIn("last_login", detail.data)

        memberships = self.client.get(
            reverse("studio:reader-memberships", args=(self.reader.pk,)),
        )
        self.assertEqual(memberships.data["count"], 1)
        self.assertTrue(memberships.data["results"][0]["is_currently_active"])

        purchases = self.client.get(
            reverse("studio:reader-purchases", args=(self.reader.pk,)),
        )
        self.assertEqual(purchases.data["count"], 1)
        self.assertEqual(
            purchases.data["results"][0]["article_title"],
            article.title,
        )
        self.assertNotIn("transaction_reference", purchases.data["results"][0])

        transactions = self.client.get(
            reverse("studio:reader-transactions", args=(self.reader.pk,)),
        )
        self.assertEqual(transactions.data["count"], 1)
        self.assertEqual(
            transactions.data["results"][0]["internal_reference"],
            payment.internal_reference,
        )
        self.assertNotIn("metadata", transactions.data["results"][0])
        self.assertNotIn("external_reference", transactions.data["results"][0])

        entitlements = self.client.get(
            reverse("studio:reader-entitlements", args=(self.reader.pk,)),
        )
        self.assertEqual(entitlements.data["count"], 2)

        other_reader_history = self.client.get(
            reverse("studio:reader-memberships", args=(self.other_reader.pk,)),
        )
        self.assertEqual(other_reader_history.data["count"], 1)
        self.assertNotEqual(
            other_reader_history.data["results"][0]["id"],
            memberships.data["results"][0]["id"],
        )

        non_reader_detail = self.client.get(
            reverse("studio:reader-detail", args=(self.ordinary_creator.pk,)),
        )
        self.assertEqual(non_reader_detail.status_code, 404)


    def test_subscribe_requires_confirmation_and_consumes_hashed_token_once(self):
        self.set_manager()
        response = self.client.post(
            reverse("newsletter:subscribe"),
            {"email": " Reader@Example.Test "},
            format="json",
        )

        self.assertEqual(response.status_code, 202)
        self.assertEqual(len(mail.outbox), 1)
        subscriber = NewsletterSubscriber.objects.get(email="reader@example.test")
        self.assertEqual(subscriber.status, NewsletterSubscriber.Status.PENDING)
        token_value = parse_qs(
            urlsplit(mail.outbox[0].body.strip().splitlines()[-1]).fragment
        )["token"][0]
        token = NewsletterActionToken.objects.get(subscriber=subscriber)
        self.assertNotEqual(token.token_hash, token_value)

        confirm_url = reverse("newsletter:confirm")
        confirmed = self.client.post(
            confirm_url,
            {"token": token_value},
            format="json",
        )
        repeated = self.client.post(
            confirm_url,
            {"token": token_value},
            format="json",
        )

        self.assertEqual(confirmed.status_code, 200)
        self.assertEqual(repeated.status_code, 400)
        subscriber.refresh_from_db()
        self.assertEqual(subscriber.status, NewsletterSubscriber.Status.ACTIVE)
        self.assertIsNotNone(
            NewsletterActionToken.objects.get(pk=token.pk).consumed_at
        )

    def test_subscription_email_failure_is_explicit_and_token_is_disabled(self):
        with patch(
            "apps.studio.newsletter.deliver_action_email",
            side_effect=RuntimeError("email backend unavailable"),
        ):
            with self.assertLogs("apps.studio.newsletter_views", level="ERROR"):
                response = self.client.post(
                    reverse("newsletter:subscribe"),
                    {"email": "reader@example.test"},
                    format="json",
                )

        self.assertEqual(response.status_code, 503)
        subscriber = NewsletterSubscriber.objects.get(email="reader@example.test")
        self.assertEqual(subscriber.status, NewsletterSubscriber.Status.PENDING)
        token = NewsletterActionToken.objects.get(subscriber=subscriber)
        self.assertIsNotNone(token.consumed_at)

    def test_campaign_sends_only_to_confirmed_subscribers_and_cannot_repeat(self):
        self.set_manager()
        active = NewsletterSubscriber.objects.create(
            email="active@example.test",
            status=NewsletterSubscriber.Status.ACTIVE,
            confirmed_at=timezone.now(),
        )
        NewsletterSubscriber.objects.create(
            email="pending@example.test",
            status=NewsletterSubscriber.Status.PENDING,
        )
        draft = NewsletterDraft.objects.create(
            title="Weekly note",
            subject="A publication update",
            body_text="This is the newsletter.",
            created_by=self.primary_manager,
        )

        send_url = reverse(
            "studio:newsletter-campaign-send",
            args=(draft.pk,),
        )
        sent = self.client.post(send_url, {}, format="json")
        repeated = self.client.post(send_url, {}, format="json")
        edited = self.client.patch(
            reverse("studio:newsletter-draft-detail", args=(draft.pk,)),
            {"title": "Changed after send"},
            format="json",
        )

        self.assertEqual(sent.status_code, 201)
        self.assertEqual(sent.data["status"], NewsletterCampaign.Status.SENT)
        self.assertEqual(sent.data["recipient_count"], 1)
        self.assertEqual(sent.data["accepted_count"], 1)
        self.assertEqual(repeated.status_code, 409)
        self.assertEqual(edited.status_code, 409)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [active.email])
        self.assertIn("/newsletter/unsubscribe#token=", mail.outbox[0].body)
        self.assertEqual(
            NewsletterDelivery.objects.filter(
                campaign_id=sent.data["id"],
                status=NewsletterDelivery.Status.ACCEPTED,
            ).count(),
            1,
        )

        token_value = parse_qs(
            urlsplit(mail.outbox[0].body.strip().splitlines()[-1]).fragment
        )["token"][0]
        unsubscribed = self.client.post(
            reverse("newsletter:unsubscribe"),
            {"token": token_value},
            format="json",
        )
        self.assertEqual(unsubscribed.status_code, 200)
        active.refresh_from_db()
        self.assertEqual(active.status, NewsletterSubscriber.Status.UNSUBSCRIBED)

    def test_campaign_records_partial_provider_failure(self):
        self.set_manager()
        NewsletterSubscriber.objects.create(
            email="first@example.test",
            status=NewsletterSubscriber.Status.ACTIVE,
            confirmed_at=timezone.now(),
        )
        NewsletterSubscriber.objects.create(
            email="second@example.test",
            status=NewsletterSubscriber.Status.ACTIVE,
            confirmed_at=timezone.now(),
        )
        draft = NewsletterDraft.objects.create(
            title="Weekly note",
            subject="A publication update",
            body_text="This is the newsletter.",
            created_by=self.primary_manager,
        )

        with self.assertLogs("apps.studio.newsletter", level="ERROR"):
            with patch(
                "apps.studio.newsletter.deliver_action_email",
                side_effect=[None, RuntimeError("provider unavailable")],
            ):
                response = self.client.post(
                    reverse("studio:newsletter-campaign-send", args=(draft.pk,)),
                    {},
                    format="json",
                )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["status"], NewsletterCampaign.Status.PARTIAL)
        self.assertEqual(response.data["accepted_count"], 1)
        self.assertEqual(response.data["failed_count"], 1)

    def test_community_moderation_exposes_article_slug_and_hides_comment_publicly(self):
        article = Article.objects.create(
            title="Community Story",
            slug="community-story",
            content=[{"type": "paragraph", "text": "Story body", "id": "block-1"}],
            author=self.primary_manager,
            category=self.category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.FREE,
        )
        comment = ArticleComment.objects.create(
            article=article,
            author=self.reader,
            author_name="Reader One",
            content="A visible comment",
            status=ArticleComment.Status.PUBLISHED,
        )
        self.set_manager()

        listing = self.client.get(reverse("studio:community-comments"))
        self.assertEqual(listing.status_code, 200)
        item = listing.data["results"][0]
        self.assertEqual(item["article_title"], "Community Story")
        self.assertEqual(item["article_slug"], "community-story")
        self.assertEqual(item["author_name"], "Reader One")

        dashboard = self.client.get(reverse("studio:dashboard"))
        self.assertEqual(dashboard.status_code, 200)
        activity = dashboard.data["recent_community_activity"][0]
        self.assertEqual(activity["author_name"], "Reader One")
        self.assertEqual(activity["article_slug"], "community-story")

        moderated = self.client.post(
            reverse("studio:community-comment-moderate", args=(comment.pk,)),
            {"status": "HIDDEN", "moderation_note": "Hidden from public view"},
            format="json",
        )
        self.assertEqual(moderated.status_code, 200)
        self.assertEqual(moderated.data["status"], "HIDDEN")
        self.assertEqual(moderated.data["article_slug"], "community-story")

        public_comments = self.client.get(
            reverse("articles:article-comments", kwargs={"slug": article.slug})
        )
        self.assertEqual(public_comments.status_code, 200)
        self.assertEqual(public_comments.data, [])

    def test_dashboard_counts_and_revenue_use_only_successful_unrefunded_current_month_payments(self):
        now = timezone.now()
        Membership.objects.create(
            reader=self.reader,
            plan=self.plan,
            status=Membership.Status.ACTIVE,
            period_start=now - timedelta(days=1),
            period_end=now + timedelta(days=29),
        )
        Article.objects.create(
            title="Published story",
            slug="published-story",
            author=self.primary_manager,
            category=self.category,
            status=Article.Status.PUBLISHED,
        )
        Article.objects.create(
            title="Draft story",
            slug="draft-story",
            author=self.primary_manager,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        Promotion.objects.create(
            title="Draft offer",
            slug="draft-offer",
            status=Promotion.Status.DRAFT,
        )
        Promotion.objects.create(
            title="Published offer",
            slug="published-offer",
            destination_url="https://example.test/offer",
            status=Promotion.Status.PUBLISHED,
            show_on_offers=True,
        )

        def create_payment(reference, amount, payment_status, confirmed_at):
            return PaymentTransaction.objects.create(
                reader=self.reader,
                amount=Decimal(amount),
                currency="USD",
                transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
                status=payment_status,
                internal_reference=reference,
                metadata={"private": "do not expose"},
                confirmed_at=confirmed_at,
            )

        create_payment(
            "successful-current-month",
            "15.25",
            PaymentTransaction.Status.SUCCESSFUL,
            now,
        )
        create_payment(
            "pending-current-month",
            "25.00",
            PaymentTransaction.Status.PENDING,
            None,
        )
        create_payment(
            "refunded-current-month",
            "30.00",
            PaymentTransaction.Status.REFUNDED,
            now,
        )
        create_payment(
            "successful-last-month",
            "40.00",
            PaymentTransaction.Status.SUCCESSFUL,
            now.replace(day=1) - timedelta(days=1),
        )

        self.set_manager()
        response = self.client.get(reverse("studio:dashboard"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["summary"]["registered_readers"], 2)
        self.assertEqual(response.data["summary"]["active_memberships"], 1)
        self.assertEqual(response.data["summary"]["published_articles"], 1)
        self.assertEqual(response.data["summary"]["draft_articles"], 1)
        self.assertEqual(response.data["summary"]["promotions"], 2)
        self.assertEqual(response.data["summary"]["eligible_promotions"], 1)
        self.assertEqual(response.data["financial_period"]["timezone"], "UTC")
        self.assertEqual(
            response.data["financial_period"]["label"],
            "Current calendar month to date",
        )
        self.assertEqual(
            response.data["revenue"]["memberships"],
            [
                {
                    "currency": "USD",
                    "amount": "15.25",
                    "successful_transactions": 1,
                }
            ],
        )
        self.assertEqual(response.data["revenue"]["article_purchases"], [])
        self.assertNotIn("metadata", response.data["recent_transactions"][0])
