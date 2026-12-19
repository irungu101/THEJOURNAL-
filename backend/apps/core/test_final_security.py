import tempfile
from pathlib import Path

from django.test import Client, TestCase, override_settings
from django.urls import reverse

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category


class SecuritySurfaceTests(TestCase):
    def setUp(self):
        self.reader = User.objects.create_user(
            email="sec-reader@example.test",
            password="Reader-password-123!",
            display_name="Reader",
            role=User.Role.READER,
        )
        self.creator = User.objects.create_user(
            email="sec-creator@example.test",
            password="Creator-password-123!",
            display_name="Creator",
            role=User.Role.CREATOR,
        )
        self.manager = User.objects.create_user(
            email="sec-owner@example.test",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.manager, is_primary_owner=True, is_active=True
        )
        self.category = Category.objects.create(name="Stories", slug="stories")

    def test_anonymous_studio_api_is_denied(self):
        for name in (
            "studio:dashboard",
            "studio:payment-list",
            "studio:reader-list",
            "studio:financial-summary",
            "studio:event-list-create",
            "studio:product-list-create",
            "studio:community-comments",
        ):
            with self.subTest(name=name):
                response = self.client.get(reverse(name))
                self.assertEqual(response.status_code, 403)

    def test_reader_and_plain_creator_cannot_open_studio_api(self):
        for user in (self.reader, self.creator):
            self.client.force_login(user)
            for name in ("studio:dashboard", "studio:payment-list"):
                with self.subTest(user=user.email, name=name):
                    response = self.client.get(reverse(name))
                    self.assertEqual(response.status_code, 403)
            self.client.logout()

    def test_manager_can_open_studio_api(self):
        self.client.force_login(self.manager)
        self.assertEqual(self.client.get(reverse("studio:dashboard")).status_code, 200)
        self.assertEqual(
            self.client.get(reverse("studio:payment-list")).status_code, 200
        )

    def test_admin_login_page_is_not_swallowed_by_frontend(self):
        response = self.client.get("/admin/")
        self.assertEqual(response.status_code, 302)
        self.assertIn("/admin/login/", response["Location"])
        login = self.client.get("/admin/login/")
        self.assertEqual(login.status_code, 200)
        self.assertIn("csrfmiddlewaretoken", login.content.decode())

    def test_health_is_not_redirected_to_https(self):
        with override_settings(
            SECURE_SSL_REDIRECT=True,
            SECURE_REDIRECT_EXEMPT=[r"^health/?$"],
            SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https"),
        ):
            response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b"ok")

    def test_plain_http_is_redirected_to_https_and_https_gets_hsts(self):
        with override_settings(
            SECURE_SSL_REDIRECT=True,
            SECURE_HSTS_SECONDS=3600,
            SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https"),
        ):
            plain = self.client.get("/robots.txt")
            self.assertEqual(plain.status_code, 301)
            self.assertTrue(plain["Location"].startswith("https://"))
            secure = self.client.get(
                "/robots.txt", HTTP_X_FORWARDED_PROTO="https"
            )
        self.assertEqual(secure.status_code, 200)
        self.assertEqual(secure["Strict-Transport-Security"], "max-age=3600")

    def test_public_frontend_does_not_leak_draft_article(self):
        draft = Article.objects.create(
            title="Draft Secret Title",
            slug="draft-secret-title",
            content=[{"type": "paragraph", "text": "draft body"}],
            author=self.creator,
            category=self.category,
            status=Article.Status.DRAFT,
        )
        tempdir = tempfile.TemporaryDirectory()
        self.addCleanup(tempdir.cleanup)
        Path(tempdir.name, "index.html").write_text(
            "<!doctype html><html><head><title>The Journal</title></head>"
            '<body><div id="root"></div></body></html>',
            encoding="utf-8",
        )
        with override_settings(FRONTEND_DIST_DIR=Path(tempdir.name)):
            response = self.client.get(f"/articles/{draft.slug}")
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("Draft Secret Title", response.content.decode())

    def test_api_route_inventory_resolves(self):
        names = (
            "health",
            "sitemap",
            "robots",
            "accounts:csrf",
            "accounts:login",
            "accounts:register",
            "accounts:password-reset-request",
            "accounts:google-oauth-start",
            "articles:article-list",
            "payments:membership-initialize",
            "payments:payment-verify",
            "payments:article-purchase-initialize",
            "payments:article-purchase-verify",
            "payments:product-purchase-initialize",
            "payments:product-purchase-verify",
            "payments:event-ticket-initialize",
            "payments:event-ticket-verify",
            "payments:payment-webhook",
            "memberships:plan-list",
            "memberships:reader-memberships",
            "memberships:reader-transactions",
            "memberships:creator-transactions",
            "studio:payment-list",
            "studio:financial-summary",
            "community:status",
        )
        for name in names:
            with self.subTest(name=name):
                self.assertTrue(reverse(name).startswith("/"))
        self.assertEqual(
            reverse("articles:article-detail", kwargs={"slug": "story"}),
            "/api/v1/articles/story/",
        )
        self.assertEqual(
            reverse("articles:creator-article-list-create"),
            "/api/v1/creator/articles/",
        )
        self.assertEqual(
            reverse("articles:creator-article-detail", kwargs={"pk": 7}),
            "/api/v1/creator/articles/7/",
        )
        self.assertEqual(
            reverse("studio:payment-reverify", kwargs={"pk": 7}),
            "/api/v1/studio/payments/7/reverify/",
        )
        self.assertEqual(reverse("payments:payment-webhook"), "/api/v1/payments/webhook/")
