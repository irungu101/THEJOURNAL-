import tempfile
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category
from apps.memberships.models import ArticlePurchase, PaymentTransaction
from apps.memberships.services import sync_article_purchase_entitlement


class ArticleEditorRuleTests(TestCase):
    def setUp(self):
        self.creator = User.objects.create_user(
            email="editor@example.test",
            password="Editor-password-123!",
            display_name="Editor",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.creator, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="buyer@example.test",
            password="Buyer-password-123!",
            display_name="Buyer",
            role=User.Role.READER,
        )
        self.category = Category.objects.create(name="Stories", slug="stories")
        self.client.force_login(self.creator)
        self.list_url = reverse("articles:creator-article-list-create")

    def csrf_headers(self):
        token = self.client.get(reverse("accounts:csrf")).json()["csrf_token"]
        return {"HTTP_X_CSRFTOKEN": token}

    def post_json(self, url, data):
        return self.client.post(
            url, data, content_type="application/json", **self.csrf_headers()
        )

    def patch_json(self, url, data):
        return self.client.patch(
            url, data, content_type="application/json", **self.csrf_headers()
        )

    def payload(self, **overrides):
        data = {
            "title": "A Paid Story",
            "content": [
                {"type": "paragraph", "text": "Preview block", "id": "preview-1"},
                {"type": "paragraph", "text": "Secret paid body", "id": "paid-1"},
            ],
            "category": "stories",
            "access_type": "ONE_TIME_PURCHASE",
            "preview_boundary": "preview-1",
            "price": "500",
            "currency": "KES",
            "access_duration_days": 30,
            "status": "DRAFT",
        }
        data.update(overrides)
        return data

    def test_paid_article_accepts_whole_kes_minimum_and_duration(self):
        response = self.post_json(self.list_url, self.payload())
        self.assertEqual(response.status_code, 201, response.content)
        data = response.json()
        self.assertEqual(data["price"], "500.00")
        self.assertEqual(data["access_duration_days"], 30)

    def test_price_below_ten_kes_is_rejected(self):
        response = self.post_json(
            self.list_url, self.payload(price="9")
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("price", response.json())

    def test_price_with_cents_is_rejected_for_kes(self):
        response = self.post_json(
            self.list_url, self.payload(price="100.50")
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("price", response.json())

    def test_invalid_access_period_is_rejected(self):
        response = self.post_json(
            self.list_url,
            self.payload(access_duration_days=14),
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("access_duration_days", response.json())

    def test_lifetime_access_period_is_allowed(self):
        response = self.post_json(
            self.list_url,
            self.payload(access_duration_days=None),
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertIsNone(response.json()["access_duration_days"])

    def test_past_schedule_is_rejected(self):
        past = (timezone.now() - timedelta(minutes=5)).isoformat()
        response = self.post_json(
            self.list_url,
            self.payload(status="SCHEDULED", scheduled_at=past),
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("scheduled_at", response.json())

    def test_scheduled_article_goes_live_at_request_time_when_due(self):
        future = timezone.now() + timedelta(hours=2)
        response = self.post_json(
            self.list_url,
            self.payload(
                title="Scheduled Story",
                status="SCHEDULED",
                scheduled_at=future.isoformat(),
            ),
        )
        self.assertEqual(response.status_code, 201, response.content)
        article = Article.objects.get(pk=response.json()["id"])
        self.client.logout()
        self.assertEqual(
            self.client.get(reverse("articles:article-detail", kwargs={"slug": article.slug})).status_code,
            404,
        )
        Article.objects.filter(pk=article.pk).update(
            scheduled_at=timezone.now() - timedelta(minutes=1)
        )
        detail = self.client.get(reverse("articles:article-detail", kwargs={"slug": article.slug}))
        self.assertEqual(detail.status_code, 200, detail.content)
        self.assertEqual(detail.json()["status"], "PUBLISHED")
        listing = self.client.get(reverse("articles:article-list"))
        slugs = [item["slug"] for item in listing.json()["results"]]
        self.assertIn(article.slug, slugs)

    def test_manage_detail_reports_buyers_and_earnings_and_excludes_complimentary(self):
        article = Article.objects.create(
            title="Paid Story",
            slug="paid-story",
            content=[{"type": "paragraph", "text": "Secret", "id": "paid-1"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            preview_boundary="paid-1",
            price=Decimal("500.00"),
            currency="KES",
        )
        now = timezone.now()
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount=Decimal("500.00"),
            currency="KES",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="ART-STATS-1",
            external_reference="ART-STATS-1",
            related_article=article,
            confirmed_at=now,
        )
        purchase = ArticlePurchase.objects.create(
            reader=self.reader,
            article=article,
            amount=Decimal("500.00"),
            currency="KES",
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference="ART-STATS-1",
            purchased_at=now,
        )
        payment.related_purchase = purchase
        payment.save(update_fields=("related_purchase",))
        sync_article_purchase_entitlement(purchase)
        other = User.objects.create_user(
            email="gift@example.test",
            password="Gift-password-123!",
            display_name="Gift",
            role=User.Role.READER,
        )
        ArticlePurchase.objects.create(
            reader=other,
            article=article,
            amount=Decimal("0.00"),
            currency="KES",
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference="COMP-STATS-1",
            purchased_at=now,
            is_complimentary=True,
        )
        response = self.client.get(
            reverse("articles:creator-article-detail", kwargs={"pk": article.pk})
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["buyers_count"], 1)
        self.assertEqual(response.json()["total_earnings"], "500.00")

    def test_price_change_grandfathers_existing_buyers_and_keeps_access(self):
        article = Article.objects.create(
            title="Grandfathered Story",
            slug="grandfathered-story",
            content=[
                {"type": "paragraph", "text": "Preview", "id": "preview-1"},
                {"type": "paragraph", "text": "Secret paid body", "id": "paid-1"},
            ],
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            preview_boundary="preview-1",
            price=Decimal("500.00"),
            currency="KES",
        )
        now = timezone.now()
        purchase = ArticlePurchase.objects.create(
            reader=self.reader,
            article=article,
            amount=Decimal("500.00"),
            currency="KES",
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference="ART-OLD-PRICE",
            purchased_at=now,
        )
        sync_article_purchase_entitlement(purchase)

        patch = self.patch_json(
            reverse("articles:creator-article-detail", kwargs={"pk": article.pk}),
            {"price": "900", "currency": "KES"},
        )
        self.assertEqual(patch.status_code, 200, patch.content)
        self.assertEqual(patch.json()["price"], "900.00")
        article.refresh_from_db()
        purchase.refresh_from_db()
        self.assertEqual(article.price, Decimal("900.00"))
        self.assertEqual(purchase.amount, Decimal("500.00"))

        self.client.force_login(self.reader)
        detail = self.client.get(
            reverse("articles:article-detail", kwargs={"slug": article.slug})
        )
        self.assertEqual(detail.status_code, 200)
        self.assertTrue(detail.json()["has_full_content_access"])
        self.assertIn("Secret paid body", str(detail.json()["content"]))

        # Changing Paid to Free never revokes existing access.
        self.client.force_login(self.creator)
        free = self.patch_json(
            reverse("articles:creator-article-detail", kwargs={"pk": article.pk}),
            {"access_type": "FREE", "price": None},
        )
        self.assertEqual(free.status_code, 200, free.content)
        self.client.force_login(self.reader)
        detail = self.client.get(
            reverse("articles:article-detail", kwargs={"slug": article.slug})
        )
        self.assertTrue(detail.json()["has_full_content_access"])

    def test_plain_reader_cannot_open_manage_detail(self):
        article = Article.objects.create(
            title="Private Draft",
            content=[],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        self.client.force_login(self.reader)
        response = self.client.get(
            reverse("articles:creator-article-detail", kwargs={"pk": article.pk})
        )
        self.assertIn(response.status_code, (403, 404))


class ArticleSeoAndLeakTests(TestCase):
    def setUp(self):
        self.tempdir = tempfile.TemporaryDirectory()
        Path(self.tempdir.name, "index.html").write_text(
            "<!doctype html><html><head>"
            "<title>The Journal — A space for the in-between</title>"
            '<meta name="description" content="Thoughtful writing and good conversation, gathered in one place." />'
            "</head><body><div id=\"root\"></div></body></html>",
            encoding="utf-8",
        )
        self.creator = User.objects.create_user(
            email="seo@example.test",
            password="Editor-password-123!",
            display_name="Editor",
            role=User.Role.CREATOR,
        )
        self.category = Category.objects.create(name="Stories", slug="stories")
        self.article = Article.objects.create(
            title="Hidden Body Story",
            slug="hidden-body-story",
            subtitle="A short public excerpt for previews.",
            content=[
                {"type": "paragraph", "text": "Public preview text", "id": "preview-1"},
                {"type": "paragraph", "text": "TOP-SECRET-PAID-BODY-TOKEN", "id": "paid-1"},
            ],
            featured_image_url="https://cdn.example.test/cover.jpg",
            author=self.creator,
            category=self.category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(days=1),
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            preview_boundary="preview-1",
            price=Decimal("500.00"),
            currency="KES",
        )

    def tearDown(self):
        self.tempdir.cleanup()

    def test_paid_body_never_leaks_in_list_search_sitemap_or_unentitled_detail(self):
        listing = self.client.get(reverse("articles:article-list"))
        self.assertNotContains(listing, "TOP-SECRET-PAID-BODY-TOKEN")
        preview = listing.json()["results"][0].get("preview_text", "")
        self.assertIn("Public preview text", preview)
        self.assertNotIn("TOP-SECRET-PAID-BODY-TOKEN", preview)
        search = self.client.get(reverse("articles:article-list"), {"search": "TOP-SECRET"})
        self.assertEqual(search.json()["count"], 0)
        sitemap = self.client.get("/sitemap.xml")
        self.assertNotContains(sitemap, "TOP-SECRET-PAID-BODY-TOKEN")
        detail = self.client.get(
            reverse("articles:article-detail", kwargs={"slug": self.article.slug})
        )
        self.assertEqual(detail.status_code, 200)
        self.assertNotIn("TOP-SECRET-PAID-BODY-TOKEN", str(detail.json()["content"]))
        self.assertFalse(detail.json()["has_full_content_access"])

    def test_article_page_has_server_rendered_social_tags_without_paid_body(self):
        with override_settings(FRONTEND_DIST_DIR=Path(self.tempdir.name)):
            response = self.client.get("/articles/hidden-body-story")
        self.assertEqual(response.status_code, 200)
        html = response.content.decode()
        self.assertIn("<title>Hidden Body Story</title>", html)
        self.assertIn('property="og:title" content="Hidden Body Story"', html)
        self.assertIn("A short public excerpt for previews.", html)
        self.assertIn("https://cdn.example.test/cover.jpg", html)
        self.assertIn('name="twitter:card" content="summary_large_image"', html)
        self.assertIn("og:url", html)
        self.assertNotIn("TOP-SECRET-PAID-BODY-TOKEN", html)

    def test_other_pages_get_their_own_title_and_description(self):
        with override_settings(FRONTEND_DIST_DIR=Path(self.tempdir.name)):
            response = self.client.get("/membership")
        html = response.content.decode()
        self.assertIn("Membership — The Journal", html)
        self.assertIn("one-time membership pass", html)
