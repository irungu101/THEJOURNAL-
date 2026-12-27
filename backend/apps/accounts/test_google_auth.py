import json
from unittest.mock import patch

from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from .models import User

GOOGLE_OVERRIDES = dict(
    GOOGLE_OAUTH_CLIENT_ID="test-client-id",
    GOOGLE_OAUTH_CLIENT_SECRET="test-secret",
    GOOGLE_OAUTH_REDIRECT_URI="http://testserver/api/v1/auth/google/callback/",
)


class FakeResponse:
    def __init__(self, payload):
        self.payload = payload

    def read(self, *_args):
        return json.dumps(self.payload).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


def make_claims(**overrides):
    claims = {
        "aud": "test-client-id",
        "iss": "https://accounts.google.com",
        "exp": int(timezone.now().timestamp()) + 3600,
        "email_verified": True,
        "email": "google.reader@example.test",
        "name": "Google Reader",
        "picture": "https://example.test/avatar.png",
    }
    claims.update(overrides)
    return claims


@override_settings(**GOOGLE_OVERRIDES)
class GoogleAuthTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()

    def start_google(self, client=None, next_path="/articles"):
        client = client or self.client
        response = client.get(
            reverse("accounts:google-oauth-start"),
            {"next": next_path},
        )
        self.assertEqual(response.status_code, 200, response.content)
        return client.session["google_oauth_state"]

    def callback(self, claims, client=None, code="auth-code", state=None):
        client = client or self.client
        if state is None:
            state = self.start_google(client)
        with patch(
            "apps.accounts.views._open_google_https",
            side_effect=[
                FakeResponse({"id_token": "fake-id-token"}),
                FakeResponse(claims),
            ],
        ):
            return client.get(
                reverse("accounts:google-oauth-callback"),
                {"code": code, "state": state},
            )

    def test_new_google_user_is_created_with_username_step_required(self):
        response = self.callback(make_claims())
        self.assertEqual(response.status_code, 302)
        self.assertIn("/choose-username", response["Location"])
        self.assertIn("next=/articles", response["Location"])

        user = User.objects.get(email="google.reader@example.test")
        self.assertEqual(user.role, User.Role.READER)
        self.assertFalse(user.has_usable_password())
        self.assertTrue(user.needs_username_confirmation)
        self.assertTrue(user.username)
        self.assertEqual(user.display_name, "Google Reader")
        self.assertEqual(user.avatar_url, "https://example.test/avatar.png")
        me = self.client.get(reverse("accounts:me"))
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["user"]["email"], "google.reader@example.test")

    def test_existing_verified_email_is_linked_and_signed_in(self):
        existing = User.objects.create_user(
            email="google.reader@example.test",
            password="Reader-password-123!",
            display_name="Existing Reader",
            username="existing_reader",
        )
        response = self.callback(make_claims(), state=self.start_google())
        self.assertEqual(response.status_code, 302)
        self.assertTrue(response["Location"].endswith("/articles"))
        self.assertEqual(User.objects.count(), 1)
        me = self.client.get(reverse("accounts:me"))
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["user"]["id"], existing.pk)
        existing.refresh_from_db()
        self.assertFalse(existing.needs_username_confirmation)
        self.assertEqual(existing.avatar_url, "https://example.test/avatar.png")

    def test_unverified_email_is_rejected_and_not_linked(self):
        existing = User.objects.create_user(
            email="google.reader@example.test",
            password="Reader-password-123!",
            display_name="Existing Reader",
            username="existing_reader",
        )
        response = self.callback(make_claims(email_verified=False))
        self.assertEqual(response.status_code, 302)
        self.assertIn("oauth_error=email_unverified", response["Location"])
        self.assertEqual(self.client.get(reverse("accounts:me")).status_code, 401)
        existing.refresh_from_db()
        self.assertEqual(existing.avatar_url, "")

    def test_new_unverified_email_creates_no_account(self):
        response = self.callback(make_claims(email_verified="false"))
        self.assertIn("oauth_error=email_unverified", response["Location"])
        self.assertFalse(
            User.objects.filter(email="google.reader@example.test").exists()
        )

    def test_tampered_state_is_rejected(self):
        self.start_google()
        response = self.callback(make_claims(), state="tampered-state")
        self.assertEqual(response.status_code, 302)
        self.assertIn("oauth_error=invalid_state", response["Location"])
        self.assertEqual(self.client.get(reverse("accounts:me")).status_code, 401)

    def test_expired_state_is_rejected(self):
        state = self.start_google()
        session = self.client.session
        session["google_oauth_started_at"] = timezone.now().timestamp() - 3600
        session.save()
        response = self.callback(make_claims(), state=state)
        self.assertEqual(response.status_code, 302)
        self.assertIn("oauth_error=state_expired", response["Location"])

    def test_wrong_audience_is_rejected(self):
        response = self.callback(make_claims(aud="another-client"))
        self.assertEqual(response.status_code, 302)
        self.assertIn("oauth_error=invalid_id_token", response["Location"])
        self.assertFalse(
            User.objects.filter(email="google.reader@example.test").exists()
        )

    def test_expired_token_is_rejected(self):
        response = self.callback(
            make_claims(exp=int(timezone.now().timestamp()) - 60)
        )
        self.assertIn("oauth_error=invalid_id_token", response["Location"])

    def test_cancelled_consent_returns_friendly_error_code(self):
        response = self.client.get(
            reverse("accounts:google-oauth-callback"),
            {"error": "access_denied"},
        )
        self.assertEqual(response.status_code, 302)
        self.assertIn("oauth_error=access_denied", response["Location"])

    def test_missing_configuration_returns_503_and_hides_button_flag(self):
        with override_settings(
            GOOGLE_OAUTH_CLIENT_ID="",
            GOOGLE_OAUTH_CLIENT_SECRET="",
            GOOGLE_OAUTH_REDIRECT_URI="",
        ):
            response = self.client.get(reverse("accounts:google-oauth-start"))
            self.assertEqual(response.status_code, 503)
            public = self.client.get("/api/v1/site/settings/").json()
            self.assertFalse(public["googleEnabled"])
        public = self.client.get("/api/v1/site/settings/").json()
        self.assertTrue(public["googleEnabled"])

    def test_session_limit_revokes_oldest_google_session(self):
        User.objects.create_user(
            email="google.reader@example.test",
            password="Reader-password-123!",
            display_name="Existing Reader",
            username="existing_reader",
        )
        clients = [Client(), Client(), Client()]
        for client in clients[:2]:
            response = self.callback(make_claims(), client=client)
            self.assertEqual(response.status_code, 302)
        self.assertEqual(Session.objects.count(), 2)
        self.assertEqual(clients[0].get(reverse("accounts:me")).status_code, 200)
        self.assertEqual(clients[1].get(reverse("accounts:me")).status_code, 200)

        self.callback(make_claims(), client=clients[2])
        self.assertIn(
            clients[0].get(reverse("accounts:me")).status_code,
            (401, 403),
        )
        self.assertEqual(clients[1].get(reverse("accounts:me")).status_code, 200)
        self.assertEqual(clients[2].get(reverse("accounts:me")).status_code, 200)
