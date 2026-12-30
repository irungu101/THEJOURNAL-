from datetime import timedelta
from zoneinfo import ZoneInfo

from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, ArticleDailyView, Category
from apps.studio.models import NewsletterSubscriber

NAIROBI = ZoneInfo("Africa/Nairobi")
BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"


class ReadingInsightsTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="views-owner@example.com",
            password="Owner-pass-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="views-reader@example.com",
            password="Reader-pass-123!",
            display_name="Reader",
        )
        self.category = Category.objects.create(name="Ideas", slug="ideas")
        self.article = Article.objects.create(
            author=self.owner,
            title="View test story",
            slug="view-test-story",
            content=[{"type": "paragraph", "text": "Body."}],
            category=self.category,
            access_type=Article.AccessType.FREE,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now() - timedelta(hours=1),
        )

    def test_public_view_counts_once_per_browser_and_ignores_bots_and_owner(self):
        url = f"/api/v1/articles/{self.article.slug}/"
        first = self.client.get(url, HTTP_USER_AGENT=BROWSER_UA)
        self.assertEqual(first.status_code, 200)
        today = timezone.localdate(timezone=NAIROBI)
        row = ArticleDailyView.objects.get(article=self.article, date=today)
        self.assertEqual(row.view_count, 1)
        cookie_name = f"jv_{self.article.pk}"
        self.assertIn(cookie_name, first.cookies)

        self.client.cookies[cookie_name] = "1"
        second = self.client.get(url, HTTP_USER_AGENT=BROWSER_UA)
        self.assertEqual(second.status_code, 200)
        row.refresh_from_db()
        self.assertEqual(row.view_count, 1)

        self.client.cookies.pop(cookie_name, None)
        self.client.get(url, HTTP_USER_AGENT="Googlebot/2.1")
        row.refresh_from_db()
        self.assertEqual(row.view_count, 1)

        self.client.force_login(self.owner)
        self.client.get(url, HTTP_USER_AGENT=BROWSER_UA)
        row.refresh_from_db()
        self.assertEqual(row.view_count, 1)

        self.client.force_login(self.reader)
        self.client.get(url, HTTP_USER_AGENT=BROWSER_UA)
        row.refresh_from_db()
        self.assertEqual(row.view_count, 2)

    def test_daily_view_model_stores_no_personal_data(self):
        field_names = {field.name for field in ArticleDailyView._meta.get_fields()}
        self.assertEqual(field_names, {"id", "article", "date", "view_count"})

    def test_insights_endpoint_numbers_match_seeded_data(self):
        today = timezone.localdate(timezone=NAIROBI)
        ArticleDailyView.objects.create(
            article=self.article, date=today, view_count=7
        )
        ArticleDailyView.objects.create(
            article=self.article, date=today - timedelta(days=2), view_count=3
        )
        ArticleDailyView.objects.create(
            article=self.article, date=today - timedelta(days=40), view_count=100
        )
        NewsletterSubscriber.objects.create(
            email="new-sub@example.com", status="ACTIVE"
        )
        self.assertEqual(
            self.client.get("/api/v1/studio/insights/").status_code, 403
        )
        self.client.force_login(self.reader)
        self.assertEqual(
            self.client.get("/api/v1/studio/insights/").status_code, 403
        )
        self.client.force_login(self.owner)
        response = self.client.get("/api/v1/studio/insights/")
        self.assertEqual(response.status_code, 200, response.content)
        data = response.json()
        self.assertEqual(data["views_last_7"], 10)
        self.assertEqual(data["views_last_30"], 10)
        self.assertEqual(data["top_articles"][0]["slug"], self.article.slug)
        self.assertEqual(data["top_articles"][0]["views"], 10)
        self.assertEqual(len(data["daily"]), 14)
        self.assertEqual(data["new_subscribers"], 1)
        self.assertEqual(data["new_members"], 0)

        listing = self.client.get("/api/v1/creator/articles/")
        self.assertEqual(listing.status_code, 200, listing.content)
        rows = listing.json()["results"]
        target = next(row for row in rows if row["slug"] == self.article.slug)
        self.assertEqual(target["views"], 10)
