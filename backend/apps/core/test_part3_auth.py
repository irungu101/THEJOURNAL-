"""Authentication and session hardening tests (Part 3)."""

from datetime import timedelta
from io import StringIO

import pyotp
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.core.management import call_command
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import (
    AccountActionToken,
    AccountModerationAuditLog,
    PublicationManager,
    User,
)
from apps.accounts.onboarding import create_action_token
from apps.accounts.views import _safe_next_path
from apps.core.models import SiteSettings


@override_settings(ALLOWED_HOSTS=["testserver"], FRONTEND_URL="https://thejournal.test")
class Part3AuthTests(TestCase):
    def setUp(self):
        cache.clear()
        self.reader = User.objects.create_user(
            email="reader@example.test",
            password="Reader-password-123!",
            display_name="Reader",
            username="readerone",
            role=User.Role.READER,
        )
        self.owner = User.objects.create_user(
            email="owner@example.test",
            password="Owner-password-123!",
            display_name="Owner",
            username="ownerone",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )

    def _login(self, email, password, remember=False, ip="10.0.0.1"):
        return self.client.post(
            "/api/v1/auth/login/",
            {"email": email, "password": password, "remember_me": remember},
            content_type="application/json",
            REMOTE_ADDR=ip,
        )

    # ---- Lockout ----------------------------------------------------------

    def test_login_locks_after_eight_failures_and_unlocks_when_cache_clears(self):
        for _ in range(8):
            response = self._login("reader@example.test", "Wrong-password-123!")
            self.assertIn(response.status_code, (400, 429))
        locked = self._login("reader@example.test", "Reader-password-123!")
        self.assertEqual(locked.status_code, 429)
        self.assertNotIn("email", locked.json())
        # Unlock after the window (simulated by clearing the cache).
        cache.clear()
        unlocked = self._login("reader@example.test", "Reader-password-123!")
        self.assertEqual(unlocked.status_code, 200)

    def test_failed_login_message_is_generic_and_account_lock_isolated(self):
        response = self._login("unknown@example.test", "Wrong-password-123!")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json()["detail"], "The email or password is incorrect."
        )
        for _ in range(8):
            self._login("reader@example.test", "Wrong-password-123!")
        locked = self._login("reader@example.test", "Reader-password-123!")
        self.assertEqual(locked.status_code, 429)
        other = self._login("owner@example.test", "Owner-password-123!", ip="10.0.0.2")
        self.assertEqual(other.status_code, 200)

    # ---- Sessions ---------------------------------------------------------

    def test_session_key_rotates_on_login(self):
        client = Client()
        session = client.session
        session["probe"] = "1"
        session.save()
        old_key = session.session_key
        response = client.post(
            "/api/v1/auth/login/",
            {
                "email": "reader@example.test",
                "password": "Reader-password-123!",
                "remember_me": True,
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertNotEqual(client.session.session_key, old_key)

    def test_staff_login_gets_twelve_hour_expiry_and_reader_fourteen_days(self):
        self._login("owner@example.test", "Owner-password-123!", remember=True)
        owner_session = Session.objects.get(session_key=self.client.session.session_key)
        remaining = owner_session.expire_date - timezone.now()
        self.assertLess(remaining, timedelta(hours=13))
        self.assertGreater(remaining, timedelta(hours=10))
        self.client.logout()
        self._login("reader@example.test", "Reader-password-123!", remember=True, ip="10.0.0.3")
        reader_session = Session.objects.get(session_key=self.client.session.session_key)
        remaining = reader_session.expire_date - timezone.now()
        self.assertGreater(remaining, timedelta(days=13))

    # ---- Password reset and password change ------------------------------

    def test_reset_token_is_single_use_and_other_sessions_die(self):
        other_client = Client()
        other_client.force_login(self.reader)
        self.assertEqual(other_client.get("/api/v1/auth/me/").status_code, 200)

        _token, raw = create_action_token(
            purpose=AccountActionToken.Purpose.PASSWORD_RESET,
            email=self.reader.email,
            user=self.reader,
            lifetime=timedelta(hours=1),
        )
        payload = {
            "token": raw,
            "password": "Brand-new-secret-456!",
            "password_confirmation": "Brand-new-secret-456!",
        }
        first = self.client.post(
            "/api/v1/auth/password-reset/confirm/",
            payload,
            content_type="application/json",
        )
        self.assertEqual(first.status_code, 200, first.content)
        second = self.client.post(
            "/api/v1/auth/password-reset/confirm/",
            payload,
            content_type="application/json",
        )
        self.assertEqual(second.status_code, 400)
        # Every existing session of the reader is invalidated.
        self.assertEqual(other_client.get("/api/v1/auth/me/").status_code, 401)

    def test_expired_reset_token_is_rejected(self):
        _token, raw = create_action_token(
            purpose=AccountActionToken.Purpose.PASSWORD_RESET,
            email=self.reader.email,
            user=self.reader,
            lifetime=timedelta(seconds=-5),
        )
        response = self.client.post(
            "/api/v1/auth/password-reset/confirm/",
            {
                "token": raw,
                "password": "Brand-new-secret-456!",
                "password_confirmation": "Brand-new-secret-456!",
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)

    def test_password_change_requires_ten_characters_and_kills_other_sessions(self):
        other_client = Client()
        other_client.force_login(self.reader)
        self.client.force_login(self.reader)
        short = self.client.post(
            "/api/v1/auth/password/change/",
            {
                "current_password": "Reader-password-123!",
                "new_password": "ninechars",
                "new_password_confirmation": "ninechars",
            },
            content_type="application/json",
        )
        self.assertEqual(short.status_code, 400)
        ok = self.client.post(
            "/api/v1/auth/password/change/",
            {
                "current_password": "Reader-password-123!",
                "new_password": "Long-enough-pass-9!",
                "new_password_confirmation": "Long-enough-pass-9!",
            },
            content_type="application/json",
        )
        self.assertEqual(ok.status_code, 200, ok.content)
        self.assertEqual(other_client.get("/api/v1/auth/me/").status_code, 401)
        # The active session stays signed in.
        self.assertEqual(self.client.get("/api/v1/auth/me/").status_code, 200)

    def test_reset_request_returns_generic_message_and_locks_silently(self):
        responses = []
        for _ in range(9):
            responses.append(
                self.client.post(
                    "/api/v1/auth/password-reset/",
                    {"email": "nobody@example.test"},
                    content_type="application/json",
                    REMOTE_ADDR="10.9.9.9",
                )
            )
        for response in responses:
            self.assertIn(response.status_code, (200, 429))
            if response.status_code == 200:
                self.assertIn("If an active account matches", response.json()["detail"])

    # ---- Open redirects ---------------------------------------------------

    def test_safe_next_path_rejects_malicious_targets(self):
        bad = [
            "https://evil.example/steal",
            "http://evil.example",
            "//evil.example/path",
            "/\\evil.example",
            "\\\\evil.example",
            "javascript:alert(1)",
            "/javascript:alert(1)",
            "data:text/html,<script>alert(1)</script>",
            "/articles\r\nSet-Cookie: x=1",
            " /\\evil.example",
            "///evil.example",
            "",
            None,
        ]
        for value in bad:
            self.assertEqual(_safe_next_path(value), "/", repr(value))
        self.assertEqual(_safe_next_path("/articles?page=2"), "/articles?page=2")
        self.assertEqual(_safe_next_path("/membership"), "/membership")

    # ---- Two-factor authentication ---------------------------------------

    def _enable_two_factor(self):
        self.client.force_login(self.owner)
        setup = self.client.post("/api/v1/auth/2fa/setup/")
        self.assertEqual(setup.status_code, 200, setup.content)
        secret = setup.json()["secret"]
        self.assertTrue(setup.json()["qr_data_uri"].startswith("data:image/png"))
        code = pyotp.TOTP(secret).now()
        enable = self.client.post(
            "/api/v1/auth/2fa/enable/", {"code": code}, content_type="application/json"
        )
        self.assertEqual(enable.status_code, 200, enable.content)
        recovery = enable.json()["recovery_codes"]
        self.assertEqual(len(recovery), 10)
        self.owner.refresh_from_db()
        self.assertIsNotNone(self.owner.totp_enabled_at)
        self.assertNotIn(recovery[0], self.owner.mfa_recovery_codes)
        return secret, recovery

    def test_owner_studio_is_blocked_until_two_factor_is_verified(self):
        secret, _recovery = self._enable_two_factor()
        client = Client()
        client.force_login(self.owner)
        blocked = client.get("/api/v1/studio/dashboard/")
        self.assertEqual(blocked.status_code, 403)
        self.assertEqual(blocked.json()["code"], "mfa_required")
        status_payload = client.get("/api/v1/auth/2fa/status/").json()
        self.assertTrue(status_payload["required"])
        self.assertFalse(status_payload["verified"])
        wrong = client.post(
            "/api/v1/auth/2fa/verify/", {"code": "000000"}, content_type="application/json"
        )
        self.assertEqual(wrong.status_code, 400)
        verified = client.post(
            "/api/v1/auth/2fa/verify/",
            {"code": pyotp.TOTP(secret).now()},
            content_type="application/json",
        )
        self.assertEqual(verified.status_code, 200, verified.content)
        self.assertEqual(client.get("/api/v1/studio/dashboard/").status_code, 200)
        self.assertTrue(
            AccountModerationAuditLog.objects.filter(
                action="FAILED_2FA", target=self.owner
            ).exists()
        )

    def test_recovery_code_works_once_and_reset_command_clears_two_factor(self):
        _secret, recovery = self._enable_two_factor()
        client = Client()
        client.force_login(self.owner)
        first = client.post(
            "/api/v1/auth/2fa/recover/",
            {"code": recovery[0]},
            content_type="application/json",
        )
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(client.get("/api/v1/studio/dashboard/").status_code, 200)
        other = Client()
        other.force_login(self.owner)
        reused = other.post(
            "/api/v1/auth/2fa/recover/",
            {"code": recovery[0]},
            content_type="application/json",
        )
        self.assertEqual(reused.status_code, 400)
        self.assertTrue(
            AccountModerationAuditLog.objects.filter(
                action="RECOVERY_CODE_USED", target=self.owner
            ).exists()
        )
        out = StringIO()
        call_command("reset_2fa", "owner@example.test", stdout=out)
        self.assertIn("reset", out.getvalue().lower())
        self.owner.refresh_from_db()
        self.assertIsNone(self.owner.totp_enabled_at)
        fresh = Client()
        fresh.force_login(self.owner)
        self.assertEqual(fresh.get("/api/v1/studio/dashboard/").status_code, 200)

    def test_require_staff_two_factor_setting_blocks_staff_without_enrolment(self):
        staff = User.objects.create_user(
            email="staff@example.test",
            password="Staff-password-123!",
            display_name="Staff",
            username="staffwriter",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=staff, is_primary_owner=False, is_active=True
        )
        settings_row = SiteSettings.load()
        settings_row.require_staff_2fa = True
        settings_row.save()
        client = Client()
        client.force_login(staff)
        blocked = client.get("/api/v1/studio/dashboard/")
        self.assertEqual(blocked.status_code, 403)
        self.assertEqual(blocked.json()["code"], "mfa_required")
        # A reader account is never asked for two-factor authentication.
        reader_client = Client()
        reader_client.force_login(self.reader)
        self.assertEqual(reader_client.get("/api/v1/auth/me/").status_code, 200)
