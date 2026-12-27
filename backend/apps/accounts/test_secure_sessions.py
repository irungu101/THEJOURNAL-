import re
from urllib.parse import parse_qs, urlsplit

from django.conf import settings
from django.contrib.sessions.models import Session
from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.urls import reverse

from .models import User


SECURE_OVERRIDES = dict(
    DEBUG=False,
    ALLOWED_HOSTS=["testserver", "localhost"],
    SECURE_SSL_REDIRECT=True,
    SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https"),
    SECURE_REDIRECT_EXEMPT=[r"^health/?$"],
    SECURE_HSTS_SECONDS=3600,
    SECURE_HSTS_INCLUDE_SUBDOMAINS=False,
    SECURE_HSTS_PRELOAD=False,
    SESSION_COOKIE_SECURE=True,
    CSRF_COOKIE_SECURE=True,
    SESSION_COOKIE_SAMESITE="Lax",
    CSRF_COOKIE_SAMESITE="Lax",
    CSRF_TRUSTED_ORIGINS=["https://testserver"],
)


@override_settings(**SECURE_OVERRIDES)
class SecureProxySessionTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()
        self.https = {"HTTP_X_FORWARDED_PROTO": "https"}

    def test_health_stays_200_without_redirect_and_has_no_hsts_dependency(self):
        for path in ("/health", "/health/"):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.content, b"ok")
            secure = self.client.get(path, **self.https)
            self.assertEqual(secure.status_code, 200)
            self.assertEqual(secure.content, b"ok")

    def test_plain_http_is_redirected_to_https(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 301)
        self.assertTrue(response["Location"].startswith("https://"))

    def test_password_login_registration_reset_and_logout_work_behind_proxy(self):
        # Registration sets a secure, Lax session cookie.
        register = self.client.post(
            reverse("accounts:register"),
            {
                "display_name": "Secure Reader",
                "username": "secure_reader",
                "email": "secure@example.test",
                "password": "Reader-password-123!",
                "password_confirmation": "Reader-password-123!",
                "terms_accepted": True,
            },
            content_type="application/json",
            **self.https,
        )
        self.assertEqual(register.status_code, 201, register.content)
        session_cookie = register.cookies[settings.SESSION_COOKIE_NAME]
        self.assertTrue(session_cookie["secure"])
        self.assertEqual(session_cookie["samesite"], "Lax")
        self.assertEqual(
            self.client.get(reverse("accounts:me"), **self.https).status_code, 200
        )

        # Logout, then password login.
        logout = self.client.post(reverse("accounts:logout"), **self.https)
        self.assertEqual(logout.status_code, 200)
        login = self.client.post(
            reverse("accounts:login"),
            {"email": "secure@example.test", "password": "Reader-password-123!"},
            content_type="application/json",
            **self.https,
        )
        self.assertEqual(login.status_code, 200, login.content)
        self.assertTrue(login.cookies[settings.SESSION_COOKIE_NAME]["secure"])
        self.assertEqual(
            login.cookies[settings.SESSION_COOKIE_NAME]["samesite"], "Lax"
        )
        self.assertEqual(
            self.client.get(reverse("accounts:me"), **self.https).status_code, 200
        )

        # Password reset request and confirm over HTTPS.
        reset_request = self.client.post(
            reverse("accounts:password-reset-request"),
            {"email": "secure@example.test"},
            content_type="application/json",
            **self.https,
        )
        self.assertEqual(reset_request.status_code, 200, reset_request.content)
        self.assertEqual(len(mail.outbox), 1)
        match = re.search(r"token=([A-Za-z0-9._=-]+)", mail.outbox[0].body)
        self.assertIsNotNone(match)
        token = match.group(1)
        confirm = self.client.post(
            reverse("accounts:password-reset-confirm"),
            {
                "token": token,
                "password": "Reader-new-password-456!",
                "password_confirmation": "Reader-new-password-456!",
            },
            content_type="application/json",
            **self.https,
        )
        self.assertEqual(confirm.status_code, 200, confirm.content)
        login_old = self.client.post(
            reverse("accounts:login"),
            {"email": "secure@example.test", "password": "Reader-password-123!"},
            content_type="application/json",
            **self.https,
        )
        self.assertEqual(login_old.status_code, 400)
        login_new = self.client.post(
            reverse("accounts:login"),
            {"email": "secure@example.test", "password": "Reader-new-password-456!"},
            content_type="application/json",
            **self.https,
        )
        self.assertEqual(login_new.status_code, 200, login_new.content)

    def test_csrf_protected_post_over_https_works_with_secure_cookie(self):
        client = Client(enforce_csrf_checks=True)
        csrf_response = client.get(reverse("accounts:csrf"), **self.https)
        self.assertTrue(csrf_response.cookies[settings.CSRF_COOKIE_NAME]["secure"])
        self.assertEqual(
            csrf_response.cookies[settings.CSRF_COOKIE_NAME]["samesite"], "Lax"
        )
        token = csrf_response.json()["csrf_token"]
        response = client.post(
            reverse("accounts:login"),
            {"email": "nobody@example.test", "password": "wrong"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
            HTTP_REFERER="https://testserver/",
            **self.https,
        )
        self.assertEqual(response.status_code, 400)
        self.assertNotIn("CSRF", response.content.decode())

    def test_google_oauth_start_and_callback_keep_lax_session_and_https(self):
        with override_settings(
            GOOGLE_OAUTH_CLIENT_ID="test-client-id",
            GOOGLE_OAUTH_CLIENT_SECRET="test-secret",
            GOOGLE_OAUTH_REDIRECT_URI="https://testserver/api/v1/auth/google/callback/",
        ):
            start = self.client.get(
                reverse("accounts:google-oauth-start"), **self.https
            )
            self.assertEqual(start.status_code, 200, start.content)
            url = start.json()["authorization_url"]
            query = parse_qs(urlsplit(url).query)
            self.assertEqual(query["response_type"], ["code"])
            self.assertIn("state", query)
            self.assertTrue(
                self.client.cookies[settings.SESSION_COOKIE_NAME]["secure"]
            )
            self.assertEqual(
                self.client.cookies[settings.SESSION_COOKIE_NAME]["samesite"], "Lax"
            )
            callback = self.client.get(
                reverse("accounts:google-oauth-callback")
                + "?code=abc&state=wrong-state",
                **self.https,
            )
            self.assertEqual(callback.status_code, 302)
            self.assertIn("oauth_error=invalid_state", callback["Location"])

    def test_session_limit_allows_two_logins_and_signs_out_oldest_only_at_third(self):
        User.objects.create_user(
            email="limit@example.test",
            password="Limit-password-123!",
            display_name="Limit Reader",
            role=User.Role.READER,
        )
        clients = [Client(), Client(), Client()]
        for client in clients[:2]:
            response = client.post(
                reverse("accounts:login"),
                {"email": "limit@example.test", "password": "Limit-password-123!"},
                content_type="application/json",
                **self.https,
            )
            self.assertEqual(response.status_code, 200)
        # Two sessions are allowed and both stay signed in.
        self.assertEqual(clients[0].get(reverse("accounts:me"), **self.https).status_code, 200)
        self.assertEqual(clients[1].get(reverse("accounts:me"), **self.https).status_code, 200)
        self.assertEqual(Session.objects.count(), 2)

        third = clients[2].post(
            reverse("accounts:login"),
            {"email": "limit@example.test", "password": "Limit-password-123!"},
            content_type="application/json",
            **self.https,
        )
        self.assertEqual(third.status_code, 200)
        # The oldest session is signed out; the newest two still work.
        self.assertIn(
            clients[0].get(reverse("accounts:me"), **self.https).status_code,
            (401, 403),
        )
        self.assertEqual(clients[1].get(reverse("accounts:me"), **self.https).status_code, 200)
        self.assertEqual(clients[2].get(reverse("accounts:me"), **self.https).status_code, 200)
