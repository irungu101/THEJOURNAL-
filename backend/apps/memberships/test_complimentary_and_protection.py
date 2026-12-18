from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category
from apps.community.models import CommunityMessage, MessageReport
from .models import ArticlePurchase, Membership, MembershipPlan, PaymentTransaction


class ComplimentaryAndProtectionTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = User.objects.create_user(
            email="owner-demo@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="reader-demo@example.com",
            password="Reader-password-123!",
            display_name="Reader One",
        )
        self.category = Category.objects.create(name="Stories", slug="stories")
        self.plan = MembershipPlan.objects.create(
            name="Monthly Pass",
            slug="test-monthly-pass",
            price=Decimal("500"),
            currency="KES",
            duration_days=30,
            is_active=True,
        )
        self.article = Article.objects.create(
            title="A paid story",
            slug="a-paid-story",
            content=[
                {"id": "p1", "type": "paragraph", "text": "Public preview text."},
                {"id": "p2", "type": "paragraph", "text": "SECRETPAIDBODY marker."},
            ],
            author=self.owner,
            category=self.category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.METERED_PREVIEW,
            price=Decimal("20"),
            currency="KES",
            access_duration_days=30,
            preview_boundary="p1",
        )

    def _detail(self, client, client_article=None):
        article = client_article or self.article
        return client.get(f"/api/v1/articles/{article.slug}/")

    # ---- complimentary access (Part M) ----

    def test_owner_grants_complimentary_membership_and_reader_gets_access(self):
        self.client.force_login(self.owner)
        response = self.client.post(
            f"/api/v1/studio/readers/{self.reader.id}/complimentary/membership/",
            data={"plan_id": self.plan.id, "duration_days": 14},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.json()["is_complimentary"])
        self.assertEqual(Membership.objects.filter(is_complimentary=True).count(), 1)
        membership = Membership.objects.get(is_complimentary=True)
        self.assertEqual(membership.granted_by_id, self.owner.id)
        self.assertIsNotNone(membership.granted_at)
        self.assertEqual(membership.price_paid, Decimal("0"))
        self.assertIsNone(membership.paystack_reference)
        # Never passes through Paystack transactions or earnings.
        self.assertEqual(PaymentTransaction.objects.count(), 0)
        # Reader can read the paid article and enter the community.
        self.client.force_login(self.reader)
        detail = self._detail(self.client)
        self.assertTrue(detail.json()["has_full_content_access"])
        self.assertIn("SECRETPAIDBODY", str(detail.json()["content"]))
        status_response = self.client.get("/api/v1/community/status/")
        self.assertTrue(status_response.json()["is_member"])

    def test_complimentary_grant_is_owner_only(self):
        url = f"/api/v1/studio/readers/{self.reader.id}/complimentary/membership/"
        response = self.client.post(url, data={"plan_id": self.plan.id}, content_type="application/json")
        self.assertIn(response.status_code, (401, 403))
        self.client.force_login(self.reader)
        response = self.client.post(url, data={"plan_id": self.plan.id}, content_type="application/json")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(Membership.objects.count(), 0)

    def test_complimentary_membership_revoke_removes_access(self):
        self.client.force_login(self.owner)
        self.client.post(
            f"/api/v1/studio/readers/{self.reader.id}/complimentary/membership/",
            data={"plan_id": self.plan.id, "duration_days": 10},
            content_type="application/json",
        )
        membership = Membership.objects.get(is_complimentary=True)
        response = self.client.post(
            f"/api/v1/studio/readers/{self.reader.id}/complimentary/revoke/",
            data={"membership_id": membership.id},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.client.force_login(self.reader)
        self.assertFalse(self.client.get("/api/v1/community/status/").json()["is_member"])
        self.assertFalse(self._detail(self.client).json()["has_full_content_access"])

    def test_complimentary_article_grant_and_revoke(self):
        self.client.force_login(self.owner)
        response = self.client.post(
            f"/api/v1/studio/readers/{self.reader.id}/complimentary/article/",
            data={"article_id": self.article.id, "duration_days": 7},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        purchase = ArticlePurchase.objects.get(reader=self.reader, article=self.article)
        self.assertTrue(purchase.is_complimentary)
        self.assertEqual(purchase.amount, Decimal("0"))
        self.assertEqual(purchase.granted_by_id, self.owner.id)
        self.client.force_login(self.reader)
        self.assertTrue(self._detail(self.client).json()["has_full_content_access"])
        self.client.force_login(self.owner)
        revoke = self.client.post(
            f"/api/v1/studio/readers/{self.reader.id}/complimentary/revoke/",
            data={"purchase_id": purchase.id},
            content_type="application/json",
        )
        self.assertEqual(revoke.status_code, 200)
        purchase.refresh_from_db()
        self.assertEqual(purchase.status, ArticlePurchase.Status.REVOKED)
        self.client.force_login(self.reader)
        self.assertFalse(self._detail(self.client).json()["has_full_content_access"])

    def test_complimentary_grants_never_count_toward_revenue(self):
        self.client.force_login(self.owner)
        self.client.post(
            f"/api/v1/studio/readers/{self.reader.id}/complimentary/membership/",
            data={"plan_id": self.plan.id},
            content_type="application/json",
        )
        self.client.post(
            f"/api/v1/studio/readers/{self.reader.id}/complimentary/article/",
            data={"article_id": self.article.id},
            content_type="application/json",
        )
        dashboard = self.client.get("/api/v1/studio/dashboard/").json()
        self.assertEqual(dashboard["revenue"]["memberships"], [])
        self.assertEqual(dashboard["revenue"]["article_purchases"], [])
        self.assertEqual(dashboard["today_revenue"]["memberships"], [])

    # ---- content protection ----

    def test_logged_out_detail_never_includes_paid_body(self):
        response = self._detail(self.client)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertFalse(body["has_full_content_access"])
        self.assertNotIn("SECRETPAIDBODY", str(body["content"]))
        self.assertIn("Public preview text.", str(body["content"]))

    def test_logged_in_unentitled_detail_never_includes_paid_body(self):
        self.client.force_login(self.reader)
        body = self._detail(self.client).json()
        self.assertFalse(body["has_full_content_access"])
        self.assertNotIn("SECRETPAIDBODY", str(body["content"]))

    def test_list_and_search_never_discover_paid_body(self):
        response = self.client.get("/api/v1/articles/?search=SECRETPAIDBODY")
        self.assertEqual(response.json()["count"], 0)
        listing = self.client.get("/api/v1/articles/")
        self.assertNotIn("SECRETPAIDBODY", listing.content.decode("utf-8"))

    def test_sitemap_lists_titles_not_paid_body(self):
        response = self.client.get("/sitemap.xml")
        self.assertEqual(response.status_code, 200)
        text = response.content.decode("utf-8")
        self.assertIn("/articles/a-paid-story", text)
        self.assertNotIn("SECRETPAIDBODY", text)

    def test_robots_blocks_private_areas(self):
        text = self.client.get("/robots.txt").content.decode("utf-8")
        for path in ("/studio", "/community", "/api/"):
            self.assertIn(f"Disallow: {path}", text)

    def test_archived_article_is_hidden_but_buyer_keeps_access(self):
        self.client.force_login(self.owner)
        self.client.post(
            f"/api/v1/studio/readers/{self.reader.id}/complimentary/article/",
            data={"article_id": self.article.id},
            content_type="application/json",
        )
        delete = self.client.delete(f"/api/v1/creator/articles/{self.article.id}/")
        self.assertEqual(delete.status_code, 200)
        self.assertEqual(delete.json()["status"], "archived")
        self.article.refresh_from_db()
        self.assertEqual(self.article.status, Article.Status.ARCHIVED)
        # Public listing hides it.
        self.assertEqual(self.client.get("/api/v1/articles/").json()["count"], 0)
        # Buyer can still open the archived article.
        self.client.force_login(self.reader)
        detail = self._detail(self.client)
        self.assertEqual(detail.status_code, 200)
        self.assertIn("SECRETPAIDBODY", str(detail.json()["content"]))

    def test_article_without_buyers_still_hard_deletes(self):
        free = Article.objects.create(
            title="Free temporary",
            slug="free-temporary",
            content=[{"id": "p1", "type": "paragraph", "text": "Hello"}],
            author=self.owner,
            category=self.category,
            status=Article.Status.DRAFT,
            access_type=Article.AccessType.FREE,
        )
        self.client.force_login(self.owner)
        response = self.client.delete(f"/api/v1/creator/articles/{free.id}/")
        self.assertEqual(response.status_code, 204)
        self.assertFalse(Article.objects.filter(pk=free.id).exists())

    # ---- passes behavior ----

    def test_pass_grants_all_paid_articles_and_expiry_removes_access(self):
        now = timezone.now()
        membership = Membership.objects.create(
            reader=self.reader,
            plan=self.plan,
            plan_name=self.plan.name,
            price_paid=self.plan.price,
            status=Membership.Status.ACTIVE,
            period_start=now - timedelta(days=1),
            period_end=now + timedelta(days=1),
        )
        self.client.force_login(self.reader)
        self.assertTrue(self._detail(self.client).json()["has_full_content_access"])
        membership.period_end = now - timedelta(seconds=1)
        membership.save(update_fields=("period_end", "updated_at"))
        self.assertFalse(self._detail(self.client).json()["has_full_content_access"])

    def test_plan_price_change_does_not_affect_existing_pass(self):
        now = timezone.now()
        membership = Membership.objects.create(
            reader=self.reader,
            plan=self.plan,
            plan_name=self.plan.name,
            price_paid=self.plan.price,
            status=Membership.Status.ACTIVE,
            period_start=now,
            period_end=now + timedelta(days=30),
        )
        self.plan.price = Decimal("900")
        self.plan.save()
        membership.refresh_from_db()
        self.assertEqual(membership.price_paid, Decimal("500"))
        self.assertTrue(membership.is_currently_active())

    def test_paid_purchase_keeps_original_amount_after_price_change(self):
        purchase = ArticlePurchase.objects.create(
            reader=self.reader,
            article=self.article,
            amount=Decimal("10"),
            currency="KES",
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference="OLD-REF-1",
            purchased_at=timezone.now(),
            expires_at=timezone.now() + timedelta(days=30),
        )
        self.article.price = Decimal("20")
        self.article.save()
        purchase.refresh_from_db()
        self.assertEqual(purchase.amount, Decimal("10"))
        self.client.force_login(self.reader)
        self.assertTrue(self._detail(self.client).json()["has_full_content_access"])
