"""Part 13: public caching, ETags, cache routing, email and worker settings."""
import importlib.util
from datetime import timedelta
from decimal import Decimal
from unittest.mock import MagicMock, patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache, caches
from django.test import Client, RequestFactory, SimpleTestCase, TestCase, override_settings
from django.utils import timezone

from apps.articles.models import Article, Category
from apps.core.caching import get_rate_limit_cache
from apps.core.email import run_email_safely
from apps.core.public_cache import (
    bump_public_cache_version,
    get_cache_version,
    public_cache_key,
)
from apps.core.throttling import SENSITIVE_SCOPES, ScopedRateThrottle
from apps.memberships.models import MembershipPlan

User = get_user_model()


class PublicCacheTestCase(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = User.objects.create_superuser(
            email="owner13@example.test",
            password="Owner-password-123!",
            display_name="Owner Thirteen",
        )
        self.category = Category.objects.create(name="Stories", slug="stories-13")
        for index in range(3):
            Article.objects.create(
                title=f"Article {index}",
                slug=f"article-13-{index}",
                content=[{"id": "p1", "type": "paragraph", "text": "Public body"}],
                author=self.owner,
                category=self.category,
                status=Article.Status.PUBLISHED,
                access_type=Article.AccessType.FREE,
                published_at=timezone.now() - timedelta(hours=index),
            )
        self.client = Client()

    def request_for(self, path):
        return RequestFactory().get(path)


class PublicListCacheTests(PublicCacheTestCase):
    def test_article_list_is_cached_and_revalidated(self):
        first = self.client.get("/api/v1/articles/?page_size=5")
        self.assertEqual(first.status_code, 200)
        self.assertTrue(first["ETag"])
        self.assertEqual(first["Cache-Control"], "no-cache")

        request = self.request_for("/api/v1/articles/?page_size=5")
        self.assertIsNotNone(cache.get(public_cache_key("articles", request)))

        # Bulk update bypasses signals, so the cached copy is still served.
        Article.objects.filter(slug="article-13-0").update(title="Changed in bulk")
        second = self.client.get("/api/v1/articles/?page_size=5")
        self.assertEqual(second.content, first.content)

    def test_saving_an_article_invalidates_the_list(self):
        self.client.get("/api/v1/articles/?page_size=5")
        article = Article.objects.get(slug="article-13-0")
        article.title = "A fresh headline"
        article.save()

        response = self.client.get("/api/v1/articles/?page_size=5")
        self.assertEqual(response.status_code, 200)
        self.assertIn("A fresh headline", response.content.decode())

    def test_query_strings_get_separate_cache_entries(self):
        filtered = self.client.get("/api/v1/articles/?category=stories-13")
        other = self.client.get("/api/v1/articles/?category=missing-slug")
        self.assertEqual(filtered.status_code, 200)
        self.assertEqual(other.status_code, 200)
        self.assertNotEqual(filtered.content, other.content)

        first = public_cache_key(
            "articles", self.request_for("/api/v1/articles/?category=stories-13")
        )
        second = public_cache_key(
            "articles", self.request_for("/api/v1/articles/?category=missing-slug")
        )
        self.assertNotEqual(first, second)

    def test_etag_returns_304(self):
        first = self.client.get("/api/v1/articles/?page_size=5")
        etag = first["ETag"]
        second = self.client.get(
            "/api/v1/articles/?page_size=5", HTTP_IF_NONE_MATCH=etag
        )
        self.assertEqual(second.status_code, 304)
        self.assertEqual(second["ETag"], etag)
        self.assertEqual(second["Cache-Control"], "no-cache")

    def test_category_and_plan_lists_are_cached(self):
        MembershipPlan.objects.create(
            name="Monthly Thirteen",
            slug="monthly-thirteen",
            price=Decimal("500"),
            currency="KES",
            duration_days=30,
            is_active=True,
        )
        categories = self.client.get("/api/v1/categories/")
        plans = self.client.get("/api/v1/memberships/plans/")
        self.assertEqual(categories.status_code, 200)
        self.assertEqual(plans.status_code, 200)
        self.assertEqual(categories["Cache-Control"], "no-cache")
        self.assertEqual(plans["Cache-Control"], "no-cache")
        self.assertTrue(categories["ETag"])
        self.assertTrue(plans["ETag"])

        self.assertIsNotNone(
            cache.get(public_cache_key("categories", self.request_for("/api/v1/categories/")))
        )
        self.assertIsNotNone(
            cache.get(
                public_cache_key(
                    "plans", self.request_for("/api/v1/memberships/plans/")
                )
            )
        )

    def test_version_bump_clears_old_entries(self):
        self.client.get("/api/v1/categories/")
        before = get_cache_version("categories")
        bump_public_cache_version("categories")
        self.assertEqual(get_cache_version("categories"), before + 1)
        self.assertIsNone(
            cache.get(public_cache_key("categories", self.request_for("/api/v1/categories/")))
        )


class PrivateResponseTests(PublicCacheTestCase):
    def test_paid_article_detail_is_not_cached(self):
        paid = Article.objects.create(
            title="Paid story",
            slug="paid-story-13",
            content=[{"id": "p1", "type": "paragraph", "text": "Secret paid body"}],
            author=self.owner,
            category=self.category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.PAID,
            published_at=timezone.now(),
        )
        response = self.client.get(f"/api/v1/articles/{paid.slug}/")
        self.assertIn(response.status_code, (200, 402, 403))
        self.assertIn("no-store", response["Cache-Control"])
        self.assertFalse(response.get("ETag"))
        self.assertIsNone(
            cache.get(
                public_cache_key(
                    "articles", self.request_for(f"/api/v1/articles/{paid.slug}/")
                )
            )
        )
        self.assertNotIn(b"Secret paid body", response.content)

    def test_settings_endpoint_stays_private(self):
        response = self.client.get("/api/v1/site/settings/")
        self.assertIn("no-store", response["Cache-Control"])
        self.assertFalse(response.get("ETag"))


class ThrottleCacheRoutingTests(TestCase):
    def test_sensitive_scopes_use_the_rate_limit_cache(self):
        throttle = ScopedRateThrottle()
        self.assertIs(throttle.cache_for_scope("account_login"), get_rate_limit_cache())
        self.assertIs(throttle.cache_for_scope("payment_initialize"), caches["rate_limit"])
        self.assertIs(throttle.cache_for_scope("public_verify"), cache)

    def test_sensitive_scope_list_is_complete(self):
        for scope in (
            "account_login",
            "account_registration",
            "account_sensitive",
            "account_invitation_redeem",
            "account_password_reset_request",
            "account_password_reset_confirm",
            "account_google",
            "payment_initialize",
            "studio_payment_reverify",
        ):
            self.assertIn(scope, SENSITIVE_SCOPES)

    def test_cache_configuration_has_two_aliases(self):
        self.assertIn("locmem", settings.CACHES["default"]["BACKEND"])
        self.assertIn("rate_limit", settings.CACHES)
        self.assertIn("locmem", settings.CACHES["rate_limit"]["BACKEND"])


class LoginLockoutCacheTests(PublicCacheTestCase):
    def test_failed_logins_are_counted_in_the_rate_limit_cache(self):
        from apps.accounts import lockout

        lockout.clear_failures("login", "reader@example.test")
        for _ in range(lockout.LOCKOUT_THRESHOLD):
            lockout.register_failure("login", "reader@example.test")
        self.assertTrue(lockout.is_locked("login", "reader@example.test"))
        key = lockout._key("login", "reader@example.test")
        self.assertIsNotNone(get_rate_limit_cache().get(key))
        lockout.clear_failures("login", "reader@example.test")


class EmailHelperTests(SimpleTestCase):
    def test_immediate_send_when_commit_is_disabled(self):
        sender = MagicMock()
        with override_settings(EMAIL_ON_COMMIT=False):
            self.assertTrue(run_email_safely(sender, context="test"))
        sender.assert_called_once()

    def test_failures_are_swallowed(self):
        with override_settings(EMAIL_ON_COMMIT=False):
            self.assertFalse(run_email_safely(MagicMock(side_effect=OSError), context="test"))


class DeferredEmailTests(TestCase):
    def test_send_runs_after_commit(self):
        sender = MagicMock()
        with override_settings(EMAIL_ON_COMMIT=True):
            with self.captureOnCommitCallbacks(execute=True) as callbacks:
                run_email_safely(sender, context="deferred")
            self.assertEqual(len(callbacks), 1)
        sender.assert_called_once()


class GunicornConfigTests(SimpleTestCase):
    def test_threaded_worker_settings(self):
        path = settings.BASE_DIR / "gunicorn.conf.py"
        spec = importlib.util.spec_from_file_location("gunicorn_conf", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.assertEqual(module.worker_class, "gthread")
        self.assertGreaterEqual(module.threads, 2)
        self.assertEqual(module.workers, 1)
        self.assertFalse(module.preload_app)


class DeliveryHeaderThreadSafetyTests(SimpleTestCase):
    def test_asset_cache_has_a_lock(self):
        from apps.core.middleware import DeliverySecurityMiddleware

        middleware = DeliverySecurityMiddleware(lambda request: None)
        self.assertTrue(hasattr(middleware, "_asset_cache_lock"))
        middleware._cache_put("a", b"one")
        self.assertEqual(middleware._cache_get("a"), b"one")

    def test_public_api_keeps_revalidation_header(self):
        from django.http import JsonResponse

        from apps.core.middleware import DeliverySecurityMiddleware

        def public_view(request):
            response = JsonResponse({"ok": True})
            response._allow_public_no_cache = True
            return response

        request = RequestFactory().get("/api/v1/articles/")
        response = DeliverySecurityMiddleware(public_view)(request)
        self.assertEqual(response["Cache-Control"], "no-cache")

        private = DeliverySecurityMiddleware(
            lambda request: JsonResponse({"ok": True})
        )(request)
        self.assertIn("no-store", private["Cache-Control"])
