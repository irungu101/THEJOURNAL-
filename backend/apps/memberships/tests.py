from datetime import timedelta

from django.core.exceptions import ValidationError
from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import CreatorProfile, PublicationManager, User
from apps.articles.models import Article, Category
from .models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    MembershipPlan,
    PaymentTransaction,
)
from .services import (
    VerifiedPaymentConfirmation,
    activate_article_purchase_from_transaction,
    activate_membership_from_transaction,
    confirm_payment_transaction,
    refund_article_purchase,
    refund_payment_transaction,
    sync_article_purchase_entitlement,
    sync_membership_entitlement,
)


class MembershipFoundationTests(TestCase):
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
        CreatorProfile.objects.create(
            user=self.creator,
            is_publication_owner=True,
        )
        PublicationManager.objects.create(
            user=self.creator,
            is_primary_owner=True,
            is_active=True,
        )
        self.admin = User.objects.create_superuser(
            email="admin@example.com",
            password="Admin-password-123!",
            display_name="Admin",
        )
        self.category = Category.objects.create(
            name="Test Category",
            slug="test-category",
        )
        self.monthly = MembershipPlan.objects.create(
            name="Monthly",
            slug="monthly",
            description="Monthly access",
            price="10.00",
            currency="USD",
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
            benefits=["premium articles"],
            is_active=True,
        )
        self.inactive = MembershipPlan.objects.create(
            name="Old Plan",
            slug="old-plan",
            price="5.00",
            is_active=False,
        )

    def create_article(self, access_type, **overrides):
        values = {
            "title": "Test Article",
            "slug": f"test-{access_type.lower()}",
            "subtitle": "Subtitle",
            "content": [
                {"type": "paragraph", "text": "Preview", "id": "preview"},
                {"type": "paragraph", "text": "Full", "id": "full"},
            ],
            "author": self.creator,
            "category": self.category,
            "status": Article.Status.PUBLISHED,
            "published_at": timezone.now() - timedelta(days=1),
            "access_type": access_type,
            "preview_boundary": "preview",
        }
        values.update(overrides)
        return Article.objects.create(**values)

    def create_successful_membership(self, reader=None, plan=None, period_end=None):
        reader = reader or self.reader
        plan = plan or self.monthly
        now = timezone.now()
        membership = Membership.objects.create(
            reader=reader,
            plan=plan,
            status=Membership.Status.ACTIVE,
            start_date=now,
            period_start=now,
            period_end=period_end or now + timedelta(days=30),
        )
        sync_membership_entitlement(membership)
        return membership

    def create_successful_purchase(self, article, reader=None):
        reader = reader or self.reader
        purchase = ArticlePurchase.objects.create(
            reader=reader,
            article=article,
            amount="3.50",
            currency="USD",
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference=f"purchase-{article.slug}-{reader.id}",
            purchased_at=timezone.now(),
        )
        sync_article_purchase_entitlement(purchase)
        return purchase

    def csrf_token(self):
        response = self.client.get(reverse("accounts:csrf"))
        self.assertEqual(response.status_code, 200)
        return response.json()["csrf_token"]

    def post_with_csrf(self, url, data):
        return self.client.post(
            url,
            data,
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf_token(),
        )

    def test_public_plan_visibility(self):
        response = self.client.get(reverse("memberships:plan-list"))
        self.assertEqual(response.status_code, 200)
        slugs = [item["slug"] for item in response.json()]
        self.assertIn("monthly", slugs)
        self.assertNotIn("old-plan", slugs)

        detail = self.client.get(reverse(
            "memberships:plan-detail",
            kwargs={"slug": "monthly"},
        ))
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["billing_interval"], "MONTHLY")

        inactive = self.client.get(reverse(
            "memberships:plan-detail",
            kwargs={"slug": "old-plan"},
        ))
        self.assertEqual(inactive.status_code, 404)

    def test_creator_can_create_and_deactivate_plan(self):
        self.client.force_login(self.creator)
        response = self.post_with_csrf(
            reverse("memberships:creator-plan-list-create"),
            data={
                "name": "Annual",
                "slug": "annual",
                "price": "80.00",
                "currency": "USD",
                "billing_interval": "ANNUAL",
                "benefits": ["premium"],
                "is_active": True,
            },
        )
        self.assertEqual(response.status_code, 201)
        plan = MembershipPlan.objects.get(slug="annual")
        deactivate = self.client.patch(
            reverse("memberships:creator-plan-detail", kwargs={"pk": plan.pk}),
            data='{"is_active": false}',
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf_token(),
        )
        self.assertEqual(deactivate.status_code, 200)
        plan.refresh_from_db()
        self.assertFalse(plan.is_active)

        update = self.client.patch(
            reverse("memberships:creator-plan-detail", kwargs={"pk": plan.pk}),
            data='{"name": "Annual Plus", "description": "Updated benefits", "price": "95.00", "benefits": ["premium", "events"], "is_active": true}',
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf_token(),
        )
        self.assertEqual(update.status_code, 200)
        plan.refresh_from_db()
        self.assertEqual(plan.name, "Annual Plus")
        self.assertEqual(plan.description, "Updated benefits")
        self.assertEqual(str(plan.price), "95.00")
        self.assertEqual(plan.benefits, ["premium", "events"])
        self.assertTrue(plan.is_active)

    def test_reader_cannot_manage_plans(self):
        self.client.force_login(self.reader)
        response = self.post_with_csrf(
            reverse("memberships:creator-plan-list-create"),
            data={"name": "Hack"},
        )
        self.assertEqual(response.status_code, 403)

    def test_active_cancelled_and_expired_memberships_control_entitlements(self):
        membership = self.create_successful_membership()
        entitlement = Entitlement.objects.get(source_membership=membership)
        self.assertTrue(entitlement.is_active_at())

        membership.status = Membership.Status.CANCELLED
        membership.cancelled_at = timezone.now()
        membership.save(update_fields=("status", "cancelled_at", "updated_at"))
        sync_membership_entitlement(membership)
        entitlement.refresh_from_db()
        self.assertTrue(entitlement.is_active_at())

        membership.period_end = timezone.now() - timedelta(seconds=1)
        membership.save(update_fields=("period_end", "updated_at"))
        sync_membership_entitlement(membership)
        entitlement.refresh_from_db()
        self.assertFalse(entitlement.is_active_at())
        self.assertEqual(entitlement.status, Entitlement.Status.EXPIRED)

    def test_failed_membership_has_no_entitlement_access(self):
        membership = Membership.objects.create(
            reader=self.reader,
            plan=self.monthly,
            status=Membership.Status.FAILED,
            period_end=timezone.now() + timedelta(days=30),
        )
        entitlement = sync_membership_entitlement(membership)
        self.assertFalse(entitlement.is_active_at())

    def test_duplicate_successful_article_purchase_is_prevented(self):
        article = self.create_article(Article.AccessType.ONE_TIME_PURCHASE)
        purchase = self.create_successful_purchase(article)
        sync_article_purchase_entitlement(purchase)

        with self.assertRaises(Exception):
            ArticlePurchase.objects.create(
                reader=self.reader,
                article=article,
                amount="3.50",
                currency="USD",
                status=ArticlePurchase.Status.SUCCESSFUL,
                transaction_reference="different-reference",
                purchased_at=timezone.now(),
            )

    def test_refunded_purchase_revokes_entitlement(self):
        article = self.create_article(Article.AccessType.ONE_TIME_PURCHASE)
        purchase = self.create_successful_purchase(article)
        entitlement = Entitlement.objects.get(source_purchase=purchase)
        self.assertTrue(entitlement.is_active_at())

        refund_article_purchase(purchase)
        entitlement.refresh_from_db()
        self.assertEqual(purchase.status, ArticlePurchase.Status.REFUNDED)
        self.assertEqual(entitlement.status, Entitlement.Status.REVOKED)
        self.assertFalse(entitlement.is_active_at())

    def test_transaction_confirmation_and_activation_are_idempotent(self):
        article = self.create_article(Article.AccessType.ONE_TIME_PURCHASE)
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount="3.50",
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.PENDING,
            internal_reference="tx-article-idempotent",
            related_article=article,
        )
        confirmation = VerifiedPaymentConfirmation(
            internal_reference="tx-article-idempotent",
            reader_id=self.reader.id,
            amount=payment.amount,
            currency=payment.currency,
            article_id=article.id,
        )
        confirmed = confirm_payment_transaction(confirmation)
        confirmed_again = confirm_payment_transaction(confirmation)
        self.assertEqual(confirmed.pk, confirmed_again.pk)
        self.assertEqual(PaymentTransaction.objects.filter(internal_reference="tx-article-idempotent").count(), 1)

        purchase = activate_article_purchase_from_transaction(payment=confirmed_again, article=article)
        purchase_again = activate_article_purchase_from_transaction(payment=confirmed_again, article=article)
        self.assertEqual(purchase.pk, purchase_again.pk)
        self.assertEqual(
            ArticlePurchase.objects.filter(reader=self.reader, article=article, status="SUCCESSFUL").count(),
            1,
        )
        self.assertEqual(
            Entitlement.objects.filter(source_purchase=purchase, status=Entitlement.Status.ACTIVE).count(),
            1,
        )

    def test_failed_transaction_never_grants_access(self):
        article = self.create_article(Article.AccessType.ONE_TIME_PURCHASE)
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount="3.50",
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.PENDING,
            internal_reference="tx-failed",
            related_article=article,
        )
        payment.status = PaymentTransaction.Status.FAILED
        payment.save(update_fields=("status", "updated_at"))
        payment.refresh_from_db()
        with self.assertRaises(ValueError):
            activate_article_purchase_from_transaction(payment, article)
        self.assertFalse(ArticlePurchase.objects.filter(reader=self.reader, article=article).exists())

    def test_membership_activation_is_idempotent(self):
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount="10.00",
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="tx-membership",
            related_membership_plan=self.monthly,
        )
        now = timezone.now()
        membership = activate_membership_from_transaction(
            payment,
            period_start=now,
            period_end=now + timedelta(days=30),
        )
        membership_again = activate_membership_from_transaction(
            payment,
            period_start=now,
            period_end=now + timedelta(days=30),
        )
        self.assertEqual(membership.pk, membership_again.pk)
        self.assertEqual(Membership.objects.filter(reader=self.reader, plan=self.monthly).count(), 1)
        entitlement = Entitlement.objects.get(source_membership=membership)
        self.assertTrue(entitlement.is_active_at())

    def test_all_article_access_types(self):
        free = self.create_article(Article.AccessType.FREE, slug="free")
        registered = self.create_article(Article.AccessType.REGISTERED, slug="registered")
        metered = self.create_article(Article.AccessType.METERED_PREVIEW, slug="metered")
        purchase = self.create_article(Article.AccessType.ONE_TIME_PURCHASE, slug="purchase")
        members = self.create_article(Article.AccessType.MEMBERS_ONLY, slug="members")
        member_purchase = self.create_article(
            Article.AccessType.MEMBER_OR_PURCHASE,
            slug="member-purchase",
        )

        self.assertTrue(free.has_full_content_access(None))
        self.assertFalse(registered.has_full_content_access(None))
        self.assertFalse(members.has_full_content_access(None))
        self.assertFalse(purchase.has_full_content_access(None))
        self.assertFalse(member_purchase.has_full_content_access(None))

        self.assertTrue(registered.has_full_content_access(self.reader))
        self.assertFalse(metered.has_full_content_access(self.reader))
        self.assertFalse(purchase.has_full_content_access(self.reader))
        self.assertFalse(members.has_full_content_access(self.reader))
        self.assertFalse(member_purchase.has_full_content_access(self.reader))

        membership = self.create_successful_membership()
        self.assertTrue(metered.has_full_content_access(self.reader))
        self.assertFalse(purchase.has_full_content_access(self.reader))
        self.assertTrue(members.has_full_content_access(self.reader))
        self.assertTrue(member_purchase.has_full_content_access(self.reader))

        self.create_successful_purchase(purchase)
        self.assertTrue(purchase.has_full_content_access(self.reader))

        refunded = self.create_article(
            Article.AccessType.ONE_TIME_PURCHASE,
            slug="refund-purchase",
        )
        refunded_purchase = self.create_successful_purchase(refunded)
        self.assertTrue(refunded.has_full_content_access(self.reader))
        membership.status = Membership.Status.EXPIRED
        membership.period_end = timezone.now() - timedelta(seconds=1)
        membership.save(update_fields=("status", "period_end", "updated_at"))
        sync_membership_entitlement(membership)
        refund_article_purchase(refunded_purchase)
        self.assertFalse(refunded.has_full_content_access(self.reader))

    def test_plan_qualified_membership_is_required_for_restricted_article(self):
        article = self.create_article(
            Article.AccessType.MEMBERS_ONLY,
            slug="specific-plan",
            required_membership_plan=self.monthly,
        )
        other_plan = MembershipPlan.objects.create(
            name="Other",
            slug="other",
            price="1.00",
        )
        membership = Membership.objects.create(
            reader=self.reader,
            plan=other_plan,
            status=Membership.Status.ACTIVE,
            start_date=timezone.now(),
            period_start=timezone.now(),
            period_end=timezone.now() + timedelta(days=30),
        )
        sync_membership_entitlement(membership)
        self.assertFalse(article.has_full_content_access(self.reader))

        qualifying = Membership.objects.create(
            reader=self.reader,
            plan=self.monthly,
            status=Membership.Status.ACTIVE,
            start_date=timezone.now(),
            period_start=timezone.now(),
            period_end=timezone.now() + timedelta(days=30),
        )
        sync_membership_entitlement(qualifying)
        self.assertTrue(article.has_full_content_access(self.reader))

    def test_creator_and_administrator_keep_full_access(self):
        article = self.create_article(Article.AccessType.MEMBERS_ONLY)
        self.assertTrue(article.has_full_content_access(self.creator))
        self.assertTrue(article.has_full_content_access(self.admin))

    def test_authorized_developer_and_owner_manager_api(self):
        developer = User.objects.create_user(
            email="developer@example.com",
            password="Developer-password-123!",
            display_name="Developer",
            role=User.Role.CREATOR,
        )

        self.client.force_login(self.reader)
        unauthorized = self.client.post(
            reverse("accounts:publication-manager-list-create"),
            data={"user": developer.id, "is_primary_owner": False},
            content_type="application/json",
        )
        self.assertEqual(unauthorized.status_code, 403)

        self.client.force_login(self.creator)
        grant = self.post_with_csrf(
            reverse("accounts:publication-manager-list-create"),
            {"user": developer.id, "is_primary_owner": False},
        )
        self.assertIn(grant.status_code, (200, 201))
        manager = PublicationManager.objects.get(user=developer)
        self.assertTrue(manager.is_active)

        creator_endpoints = (
            "creator-plan-list-create",
            "creator-memberships",
            "creator-purchases",
            "creator-transactions",
        )
        self.client.force_login(developer)
        for endpoint in creator_endpoints:
            response = self.client.get(reverse(f"memberships:{endpoint}"))
            self.assertEqual(response.status_code, 200)

        revoke = self.client.patch(
            reverse("accounts:publication-manager-detail", kwargs={"pk": manager.pk}),
            data='{"is_active": false}',
            content_type="application/json",
            HTTP_X_CSRFTOKEN=self.csrf_token(),
        )
        self.assertEqual(revoke.status_code, 200)
        manager.refresh_from_db()
        developer.refresh_from_db()
        self.assertFalse(manager.is_active)
        self.assertTrue(developer.is_active)

        self.client.force_login(developer)
        for endpoint in creator_endpoints:
            response = self.client.get(reverse(f"memberships:{endpoint}"))
            self.assertEqual(response.status_code, 403)

    def test_publication_owner_permissions_and_non_owner_creator(self):
        non_owner = User.objects.create_user(
            email="other-creator@example.com",
            password="Creator-password-123!",
            display_name="Other Creator",
            role=User.Role.CREATOR,
        )
        CreatorProfile.objects.create(user=non_owner, is_publication_owner=False)

        creator_endpoints = (
            "creator-plan-list-create",
            "creator-memberships",
            "creator-purchases",
            "creator-transactions",
        )
        self.client.force_login(non_owner)
        for endpoint in creator_endpoints:
            response = self.client.get(reverse(f"memberships:{endpoint}"))
            self.assertEqual(response.status_code, 403)

        self.client.force_login(self.creator)
        response = self.client.get(reverse("memberships:creator-memberships"))
        self.assertEqual(response.status_code, 200)

        self.client.force_login(self.admin)
        response = self.client.get(reverse("memberships:creator-memberships"))
        self.assertEqual(response.status_code, 200)

    def test_creator_financial_lists_include_reader_details_and_filters(self):
        membership = self.create_successful_membership()
        membership_payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount="10.00",
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            status=PaymentTransaction.Status.PENDING,
            internal_reference="membership-internal-reference",
            external_reference="membership-external-reference",
            related_membership=membership,
            related_membership_plan=self.monthly,
        )
        article = self.create_article(
            Article.AccessType.ONE_TIME_PURCHASE,
            slug="creator-purchase-record",
        )
        purchase = self.create_successful_purchase(article)
        purchase_payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount="3.50",
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="purchase-internal-reference",
            external_reference="purchase-external-reference",
            related_purchase=purchase,
            related_article=article,
        )
        initial_entitlement_ids = set(
            Entitlement.objects.values_list("id", flat=True)
        )
        initial_transaction_ids = set(
            PaymentTransaction.objects.values_list("id", flat=True)
        )

        self.client.force_login(self.creator)
        membership_response = self.client.get(
            reverse("memberships:creator-memberships"),
            {"status": "ACTIVE", "plan": self.monthly.slug},
        )
        self.assertEqual(membership_response.status_code, 200)
        membership_data = membership_response.json()["results"]
        self.assertEqual(len(membership_data), 1)
        self.assertEqual(membership_data[0]["reader"]["email"], self.reader.email)
        self.assertEqual(
            membership_data[0]["transaction_reference"],
            membership_payment.external_reference,
        )
        self.assertEqual(membership_data[0]["plan"]["slug"], self.monthly.slug)

        purchase_response = self.client.get(
            reverse("memberships:creator-purchases"),
            {"status": "SUCCESSFUL"},
        )
        self.assertEqual(purchase_response.status_code, 200)
        purchase_data = purchase_response.json()["results"]
        self.assertEqual(len(purchase_data), 1)
        self.assertEqual(purchase_data[0]["reader"]["email"], self.reader.email)
        self.assertEqual(purchase_data[0]["article_title"], article.title)
        self.assertEqual(
            purchase_data[0]["transaction_reference"],
            purchase.transaction_reference,
        )

        transaction_response = self.client.get(
            reverse("memberships:creator-transactions"),
            {"status": "PENDING", "transaction_type": "MEMBERSHIP_PURCHASE"},
        )
        self.assertEqual(transaction_response.status_code, 200)
        transaction_data = transaction_response.json()["results"]
        self.assertEqual(len(transaction_data), 1)
        self.assertEqual(
            transaction_data[0]["reader"]["email"],
            self.reader.email,
        )
        self.assertEqual(
            transaction_data[0]["internal_reference"],
            membership_payment.internal_reference,
        )
        self.assertNotIn(
            purchase_payment.internal_reference,
            [item["internal_reference"] for item in transaction_data],
        )

        self.client.force_login(self.reader)
        reader_memberships = self.client.get(
            reverse("memberships:reader-memberships")
        ).json()["results"]
        self.assertEqual(len(reader_memberships), 1)
        self.assertNotIn("reader", reader_memberships[0])

        self.assertEqual(
            set(Entitlement.objects.values_list("id", flat=True)),
            initial_entitlement_ids,
        )
        self.assertEqual(
            set(PaymentTransaction.objects.values_list("id", flat=True)),
            initial_transaction_ids,
        )

    def test_payment_confirmation_rejects_reader_amount_currency_and_relationship_mismatch(self):
        article = self.create_article(Article.AccessType.ONE_TIME_PURCHASE)
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount="3.50",
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.PENDING,
            internal_reference="tx-validation",
            related_article=article,
        )

        wrong_reader = VerifiedPaymentConfirmation(
            internal_reference=payment.internal_reference,
            reader_id=self.other_reader.id,
            amount=payment.amount,
            currency=payment.currency,
            article_id=article.id,
        )
        with self.assertRaises(ValueError):
            confirm_payment_transaction(wrong_reader)

        wrong_amount = VerifiedPaymentConfirmation(
            internal_reference=payment.internal_reference,
            reader_id=self.reader.id,
            amount=__import__("decimal").Decimal("30.00"),
            currency=payment.currency,
            article_id=article.id,
        )
        with self.assertRaises(ValueError):
            confirm_payment_transaction(wrong_amount)

        wrong_article = VerifiedPaymentConfirmation(
            internal_reference=payment.internal_reference,
            reader_id=self.reader.id,
            amount=payment.amount,
            currency=payment.currency,
            article_id=self.create_article(
                Article.AccessType.ONE_TIME_PURCHASE,
                slug="wrong-article",
            ).id,
        )
        with self.assertRaises(ValueError):
            confirm_payment_transaction(wrong_article)

        payment.refresh_from_db()
        self.assertEqual(payment.status, PaymentTransaction.Status.PENDING)

    def test_failed_and_refunded_transactions_cannot_be_confirmed_or_reactivated(self):
        article = self.create_article(Article.AccessType.ONE_TIME_PURCHASE)
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount="3.50",
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.FAILED,
            internal_reference="tx-terminal-failed",
            related_article=article,
        )
        confirmation = VerifiedPaymentConfirmation(
            internal_reference=payment.internal_reference,
            reader_id=self.reader.id,
            amount=payment.amount,
            currency=payment.currency,
            article_id=article.id,
        )
        with self.assertRaises(ValueError):
            confirm_payment_transaction(confirmation)
        with self.assertRaises(ValueError):
            activate_article_purchase_from_transaction(payment, article)

        refunded_payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount="3.50",
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.REFUNDED,
            internal_reference="tx-terminal-refunded",
            related_article=article,
        )
        refunded_confirmation = VerifiedPaymentConfirmation(
            internal_reference=refunded_payment.internal_reference,
            reader_id=self.reader.id,
            amount=refunded_payment.amount,
            currency=refunded_payment.currency,
            article_id=article.id,
        )
        with self.assertRaises(ValueError):
            confirm_payment_transaction(refunded_confirmation)

    def test_duplicate_refund_revoke_entitlement_and_transaction(self):
        article = self.create_article(Article.AccessType.ONE_TIME_PURCHASE)
        purchase = self.create_successful_purchase(article)
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount="3.50",
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="tx-refund-idempotent",
            related_article=article,
            related_purchase=purchase,
        )

        refunded = refund_payment_transaction(payment)
        refunded_again = refund_payment_transaction(refunded)
        purchase.refresh_from_db()
        entitlement = Entitlement.objects.get(source_purchase=purchase)
        self.assertEqual(refunded.status, PaymentTransaction.Status.REFUNDED)
        self.assertEqual(refunded_again.status, PaymentTransaction.Status.REFUNDED)
        self.assertEqual(purchase.status, ArticlePurchase.Status.REFUNDED)
        self.assertEqual(entitlement.status, Entitlement.Status.REVOKED)
        self.assertFalse(article.has_full_content_access(self.reader))

    def test_future_membership_start_does_not_grant_access(self):
        now = timezone.now()
        membership = Membership.objects.create(
            reader=self.reader,
            plan=self.monthly,
            status=Membership.Status.ACTIVE,
            start_date=now + timedelta(days=1),
            period_start=now + timedelta(days=1),
            period_end=now + timedelta(days=31),
        )
        sync_membership_entitlement(membership)
        entitlement = Entitlement.objects.get(source_membership=membership)
        article = self.create_article(
            Article.AccessType.MEMBERS_ONLY,
            slug="future-membership",
        )
        self.assertFalse(entitlement.is_active_at())
        self.assertFalse(article.has_full_content_access(self.reader))

    def test_bulk_transaction_refund_revokes_runtime_purchase_access(self):
        article = self.create_article(Article.AccessType.ONE_TIME_PURCHASE)
        purchase = self.create_successful_purchase(article)
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount="3.50",
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="tx-bulk-refund",
            related_article=article,
            related_purchase=purchase,
        )
        self.assertTrue(article.has_full_content_access(self.reader))

        PaymentTransaction.objects.filter(pk=payment.pk).update(
            status=PaymentTransaction.Status.REFUNDED
        )
        entitlement = Entitlement.objects.get(source_purchase=purchase)

        self.assertFalse(entitlement.is_active_at())
        self.assertFalse(article.has_full_content_access(self.reader))

    def test_bulk_purchase_refund_revokes_runtime_purchase_access(self):
        article = self.create_article(Article.AccessType.ONE_TIME_PURCHASE)
        purchase = self.create_successful_purchase(article)
        self.assertTrue(article.has_full_content_access(self.reader))

        ArticlePurchase.objects.filter(pk=purchase.pk).update(
            status=ArticlePurchase.Status.REFUNDED
        )
        purchase.refresh_from_db()
        entitlement = Entitlement.objects.get(source_purchase=purchase)

        self.assertFalse(entitlement.is_active_at())
        self.assertFalse(article.has_full_content_access(self.reader))

    def test_membership_renewal_extends_existing_period(self):
        now = timezone.now()
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount="10.00",
            currency="USD",
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="tx-renewal",
            related_membership_plan=self.monthly,
        )
        membership = activate_membership_from_transaction(
            payment,
            period_start=now,
            period_end=now + timedelta(days=30),
        )
        renewal_end = now + timedelta(days=60)
        renewal = activate_membership_from_transaction(
            payment,
            period_start=now + timedelta(days=30),
            period_end=renewal_end,
        )

        membership.refresh_from_db()
        self.assertEqual(membership.pk, renewal.pk)
        self.assertEqual(membership.period_end, renewal_end)
        self.assertEqual(
            Membership.objects.filter(reader=self.reader, plan=self.monthly).count(),
            1,
        )

    def test_only_one_publication_owner_can_exist(self):
        other_creator = User.objects.create_user(
            email="second-owner@example.com",
            password="Creator-password-123!",
            role=User.Role.CREATOR,
        )
        other_profile = CreatorProfile.objects.create(
            user=other_creator,
            is_publication_owner=False,
        )
        other_profile.is_publication_owner = True
        with self.assertRaises(ValidationError):
            other_profile.save()

        self.creator.creator_profile.refresh_from_db()
        other_profile.refresh_from_db()
        self.assertTrue(self.creator.creator_profile.is_publication_owner)
        self.assertFalse(other_profile.is_publication_owner)
        self.assertEqual(
            CreatorProfile.objects.filter(is_publication_owner=True).count(),
            1,
        )

    def test_readers_cannot_read_other_reader_records(self):
        membership = self.create_successful_membership()
        purchase_article = self.create_article(
            Article.AccessType.ONE_TIME_PURCHASE,
            slug="private-purchase",
        )
        purchase = self.create_successful_purchase(purchase_article)

        self.client.force_login(self.other_reader)
        membership_response = self.client.get(reverse("memberships:reader-memberships"))
        purchase_response = self.client.get(reverse("memberships:reader-purchases"))
        entitlement_response = self.client.get(reverse("memberships:reader-entitlements"))
        transaction_response = self.client.get(reverse("memberships:reader-transactions"))

        self.assertEqual(membership_response.status_code, 200)
        self.assertEqual(membership_response.json()["count"], 0)
        self.assertEqual(purchase_response.json()["count"], 0)
        self.assertEqual(entitlement_response.json()["count"], 0)
        self.assertEqual(transaction_response.json()["count"], 0)

        self.assertFalse(
            ArticlePurchase.objects.filter(
                reader=self.reader,
                id=purchase.id,
            ).filter(reader=self.other_reader).exists()
        )

    def test_reader_cannot_access_creator_financial_records(self):
        self.client.force_login(self.reader)
        endpoints = (
            "creator-plan-list-create",
            "creator-memberships",
            "creator-purchases",
            "creator-transactions",
        )
        for name in endpoints:
            response = self.client.get(reverse(f"memberships:{name}"))
            self.assertEqual(response.status_code, 403)

    def test_reader_cannot_create_own_paid_entitlement_through_api(self):
        article = self.create_article(Article.AccessType.ONE_TIME_PURCHASE)
        self.client.force_login(self.reader)
        response = self.post_with_csrf(
            reverse("memberships:reader-purchases"),
            data={
                "article": article.id,
                "status": "SUCCESSFUL",
            },
        )
        self.assertEqual(response.status_code, 405)
        self.assertFalse(
            ArticlePurchase.objects.filter(reader=self.reader, article=article).exists()
        )
