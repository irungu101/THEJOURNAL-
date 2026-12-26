from pathlib import Path

from django.conf import settings
from django.core.cache import cache
from django.test import Client, TestCase, override_settings

from apps.core.models import SiteSettings

SECURITY_HEADERS = (
    "X-Content-Type-Options",
    "Referrer-Policy",
    "Permissions-Policy",
    "Cross-Origin-Opener-Policy",
    "X-Frame-Options",
)


class Part8SecurityAndDeliveryTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()

    def _assert_headers(self, response):
        self.assertEqual(response["X-Content-Type-Options"], "nosniff")
        self.assertEqual(
            response["Referrer-Policy"], "strict-origin-when-cross-origin"
        )
        policy = response["Permissions-Policy"]
        self.assertIn("camera=(self)", policy)
        self.assertIn("microphone=()", policy)
        self.assertIn("geolocation=()", policy)
        self.assertIn("payment=(self)", policy)
        self.assertEqual(response["Cross-Origin-Opener-Policy"], "same-origin-allow-popups")
        self.assertEqual(response["X-Frame-Options"], "DENY")

    def test_security_headers_on_main_page_and_api(self):
        index_path = Path(settings.FRONTEND_DIST_DIR) / "index.html"
        self.assertTrue(index_path.is_file())
        page = self.client.get("/")
        self.assertEqual(page.status_code, 200)
        self._assert_headers(page)
        self.assertIn("Content-Security-Policy-Report-Only", page)
        self.assertNotIn("Content-Security-Policy", page)
        self.assertIn("no-store", page["Cache-Control"].lower())

        api = self.client.get("/api/v1/site/settings/")
        self.assertEqual(api.status_code, 200)
        self._assert_headers(api)
        self.assertIn("Content-Security-Policy-Report-Only", api)
        self.assertIn("no-store", api["Cache-Control"].lower())

    def test_csp_allowlist_mentions_required_providers(self):
        csp = settings.CONTENT_SECURITY_POLICY
        for domain in (
            "https://js.paystack.co",
            "https://checkout.paystack.com",
            "https://api.paystack.co",
            "https://accounts.google.com",
            "qaladesk.com",
            "https://*.supabase.co",
            "https://fonts.gstatic.com",
        ):
            self.assertIn(domain, csp)
        self.assertIn("frame-ancestors 'none'", csp)

    @override_settings(CSP_ENFORCE=True)
    def test_csp_switches_to_enforcing_when_enabled(self):
        response = self.client.get("/api/v1/site/settings/")
        self._assert_headers(response)
        self.assertIn("Content-Security-Policy", response)
        self.assertNotIn("Content-Security-Policy-Report-Only", response)

    def test_hashed_assets_are_immutable_and_compressed(self):
        assets_dir = Path(settings.FRONTEND_DIST_DIR) / "assets"
        candidates = list(assets_dir.glob("index-*.js")) if assets_dir.is_dir() else []
        if not candidates:
            self.skipTest("frontend build output is not present")
        asset = candidates[0]
        response = self.client.get(
            f"/assets/{asset.name}", HTTP_ACCEPT_ENCODING="gzip"
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("immutable", response["Cache-Control"])
        self.assertIn("max-age=31536000", response["Cache-Control"])
        self.assertEqual(response["Content-Encoding"], "gzip")
        self.assertIn(
            response["Content-Type"].split(";")[0],
            ("application/javascript", "text/javascript"),
        )

    def test_api_is_not_cacheable(self):
        for path in ("/api/v1/site/settings/", "/api/v1/verify/UNKNOWNCODE/"):
            response = self.client.get(path)
            self.assertRegex(response["Cache-Control"], r"no-store|no-cache")

    def test_security_txt_uses_owner_email_and_robots_blocks_private_paths(self):
        settings_row = SiteSettings.load()
        settings_row.owner_notification_email = "owner@thejournal.test"
        settings_row.save()
        security = self.client.get("/.well-known/security.txt")
        self.assertEqual(security.status_code, 200)
        self.assertIn("text/plain", security["Content-Type"])
        self.assertIn("Contact: mailto:owner@thejournal.test", security.content.decode())
        self.assertIn("Expires:", security.content.decode())
        robots = self.client.get("/robots.txt")
        body = robots.content.decode()
        for path in ("/studio", "/account", "/cart", "/checkout", "/api/"):
            self.assertIn(f"Disallow: {path}", body)

    def test_health_and_paystack_webhook_still_work(self):
        health = self.client.get("/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.content, b"ok")
        webhook = self.client.post(
            "/api/v1/payments/webhook/",
            data=b"{}",
            content_type="application/json",
        )
        self.assertEqual(webhook.status_code, 401)
        self.assertIn("json", webhook["Content-Type"])
        self.assertNotIn("Traceback", webhook.content.decode())
        self.assertNotIn(settings.SECRET_KEY, webhook.content.decode())

    def test_cookie_and_throttle_basics(self):
        self.assertTrue(settings.SESSION_COOKIE_HTTPONLY)
        self.assertFalse(settings.CSRF_COOKIE_HTTPONLY)
        self.assertEqual(settings.SESSION_COOKIE_SAMESITE, "Lax")
        self.assertEqual(settings.CSRF_COOKIE_SAMESITE, "Lax")
        rates = settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]
        self.assertIn("account_login", rates)
        self.assertIn("account_password_reset_request", rates)
        self.assertIn("account_password_reset_confirm", rates)
        self.assertGreater(settings.PASSWORD_RESET_TIMEOUT, 0)
        self.assertLessEqual(settings.PASSWORD_RESET_TIMEOUT, 3600)

    def test_unknown_api_error_does_not_leak_settings(self):
        response = self.client.get("/api/v1/does-not-exist/")
        self.assertIn(response.status_code, (404, 405))
        body = response.content.decode("utf-8", errors="ignore")
        self.assertNotIn(settings.SECRET_KEY, body)
        self.assertNotIn("Traceback", body)
