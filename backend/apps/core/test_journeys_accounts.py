"""End-to-end journey tests: sign up, login, sessions, password reset."""
import re

from django.conf import settings
from django.contrib.sessions.models import Session
from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import AccountActionToken, User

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


class AccountJourneyTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()

    def register(self, client=None, **overrides):
        payload = {
            "display_name": "Journey Reader",
            "username": "journey_reader",
            "email": "journey@example.com",
            "password": "Reader-password-123!",
            "password_confirmation": "Reader-password-123!",
            "terms_accepted": True,
        }
        payload.update(overrides)
        return (client or self.client).post(
            reverse("accounts:register"), payload, content_type="application/json"
        )

    def login(self, client=None, email="journey@example.com", password="Reader-password-123!"):
        return (client or self.client).post(
            reverse("accounts:login"),
            {"email": email, "password": password},
            content_type="application/json",
        )

    def test_register_valid_duplicate_weak_and_bad_input(self):
        valid = self.register()
        self.assertEqual(valid.status_code, 201, valid.content)
        self.assertEqual(valid.json()["user"]["role"], "READER")
        self.assertEqual(User.objects.get(email="journey@example.com").role, User.Role.READER)
        self.assertEqual(self.client.get(reverse("accounts:me")).status_code, 200)

        duplicate = self.register(email="JOURNEY@example.com")
        self.assertEqual(duplicate.status_code, 400)
        self.assertIn("already exists", str(duplicate.json()).lower())

        weak = self.register(
            email="weak@example.com",
            username="weak_reader",
            password="123",
            password_confirmation="123",
        )
        self.assertEqual(weak.status_code, 400)
        self.assertIn("password", weak.json())

        mismatch = self.register(
            email="mismatch@example.com",
            username="mismatch_reader",
            password="Reader-password-123!",
            password_confirmation="Different-password-123!",
        )
        self.assertEqual(mismatch.status_code, 400)
        self.assertIn("do not match", str(mismatch.json()).lower())

        bad = self.register(email="not-an-email", display_name="", username="bad_reader")
        self.assertEqual(bad.status_code, 400)
        self.assertIn("email", bad.json())
        self.assertIn("display_name", bad.json())
        self.assertEqual(User.objects.count(), 1)

    def test_login_me_logout_and_wrong_password(self):
        self.register()
        self.assertEqual(self.client.post(reverse("accounts:logout")).status_code, 200)
        self.assertEqual(self.client.get(reverse("accounts:me")).status_code, 401)

        wrong = self.login(password="Wrong-password-999!")
        self.assertEqual(wrong.status_code, 400)
        self.assertEqual(wrong.json()["detail"], "The email or password is incorrect.")

        ok = self.login()
        self.assertEqual(ok.status_code, 200, ok.content)
        me = self.client.get(reverse("accounts:me"))
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["user"]["email"], "journey@example.com")
        self.assertEqual(self.client.post(reverse("accounts:logout")).status_code, 200)
        self.assertEqual(self.client.get(reverse("accounts:me")).status_code, 401)

    def test_password_reset_generic_message_token_once_and_expiry(self):
        self.register()
        self.client.post(reverse("accounts:logout"))
        mail.outbox.clear()

        known = self.client.post(
            reverse("accounts:password-reset-request"),
            {"email": "journey@example.com"},
            content_type="application/json",
        )
        missing = self.client.post(
            reverse("accounts:password-reset-request"),
            {"email": "nobody@example.com"},
            content_type="application/json",
        )
        self.assertEqual(known.status_code, 200)
        self.assertEqual(missing.status_code, 200)
        self.assertEqual(known.json(), missing.json())
        self.assertEqual(len(mail.outbox), 1)
        token = re.search(r"token=([A-Za-z0-9._=-]+)", mail.outbox[0].body).group(1)

        # Expired token is rejected.
        action = AccountActionToken.objects.filter(
            purpose=AccountActionToken.Purpose.PASSWORD_RESET
        ).latest("id")
        AccountActionToken.objects.filter(pk=action.pk).update(
            expires_at=timezone.now() - timezone.timedelta(minutes=1)
        )
        expired = self.client.post(
            reverse("accounts:password-reset-confirm"),
            {
                "token": token,
                "password": "Reader-new-password-456!",
                "password_confirmation": "Reader-new-password-456!",
            },
            content_type="application/json",
        )
        self.assertEqual(expired.status_code, 400)
        self.assertIn("expired", expired.json()["detail"].lower())

        # Fresh token works once, then is rejected on reuse.
        mail.outbox.clear()
        self.client.post(
            reverse("accounts:password-reset-request"),
            {"email": "journey@example.com"},
            content_type="application/json",
        )
        token = re.search(r"token=([A-Za-z0-9._=-]+)", mail.outbox[0].body).group(1)
        confirm = self.client.post(
            reverse("accounts:password-reset-confirm"),
            {
                "token": token,
                "password": "Reader-new-password-456!",
                "password_confirmation": "Reader-new-password-456!",
            },
            content_type="application/json",
        )
        self.assertEqual(confirm.status_code, 200, confirm.content)
        reused = self.client.post(
            reverse("accounts:password-reset-confirm"),
            {
                "token": token,
                "password": "Another-password-789!",
                "password_confirmation": "Another-password-789!",
            },
            content_type="application/json",
        )
        self.assertEqual(reused.status_code, 400)
        self.assertEqual(self.login(password="Reader-password-123!").status_code, 400)
        self.assertEqual(self.login(password="Reader-new-password-456!").status_code, 200)

    def test_third_login_signs_out_oldest_session_only(self):
        self.register()
        clients = [Client(), Client(), Client()]
        for client in clients:
            self.assertEqual(self.login(client=client).status_code, 200)
        self.assertEqual(Session.objects.count(), 2)
        self.assertIn(clients[0].get(reverse("accounts:me")).status_code, (401, 403))
        self.assertEqual(clients[1].get(reverse("accounts:me")).status_code, 200)
        self.assertEqual(clients[2].get(reverse("accounts:me")).status_code, 200)

    def test_login_and_reset_rate_limits(self):
        self.register()
        self.client.post(reverse("accounts:logout"))
        for index in range(10):
            status_code = self.login(password="Wrong-password-999!").status_code
            if index < 7:
                self.assertEqual(status_code, 400)
            else:
                self.assertEqual(status_code, 429)
        limited = self.login()
        self.assertEqual(limited.status_code, 429)

        cache.clear()
        for _ in range(5):
            response = self.client.post(
                reverse("accounts:password-reset-request"),
                {"email": "journey@example.com"},
                content_type="application/json",
            )
            self.assertEqual(response.status_code, 200)
        blocked = self.client.post(
            reverse("accounts:password-reset-request"),
            {"email": "journey@example.com"},
            content_type="application/json",
        )
        self.assertEqual(blocked.status_code, 429)

    @override_settings(**SECURE_OVERRIDES)
    def test_https_proxy_login_with_csrf_and_secure_cookies(self):
        https = {"HTTP_X_FORWARDED_PROTO": "https"}
        created = self.client.post(
            reverse("accounts:register"),
            {
                "display_name": "Journey Reader",
                "username": "journey_reader",
                "email": "journey@example.com",
                "password": "Reader-password-123!",
                "password_confirmation": "Reader-password-123!",
                "terms_accepted": True,
            },
            content_type="application/json",
            **https,
        )
        self.assertEqual(created.status_code, 201, created.content)
        self.client.post(reverse("accounts:logout"), **https)
        client = Client(enforce_csrf_checks=True)
        csrf_response = client.get(reverse("accounts:csrf"), **https)
        self.assertTrue(csrf_response.cookies[settings.CSRF_COOKIE_NAME]["secure"])
        token = csrf_response.json()["csrf_token"]
        logged_in = client.post(
            reverse("accounts:login"),
            {"email": "journey@example.com", "password": "Reader-password-123!"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
            HTTP_REFERER="https://testserver/",
            **https,
        )
        self.assertEqual(logged_in.status_code, 200, logged_in.content)
        self.assertTrue(logged_in.cookies[settings.SESSION_COOKIE_NAME]["secure"])
        self.assertEqual(client.get(reverse("accounts:me"), **https).status_code, 200)

        # Missing CSRF token is still rejected over HTTPS.
        no_csrf = client.post(
            reverse("accounts:logout"),
            content_type="application/json",
            **https,
        )
        self.assertEqual(no_csrf.status_code, 403)
