from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import (
    AccountModerationAuditLog,
    PublicationManager,
    User,
)
from apps.core.models import SiteSettings
from apps.memberships.models import Membership, MembershipPlan, PaymentTransaction


@override_settings(ALLOWED_HOSTS=["testserver"], OWNER_STEP_UP_REQUIRED=True)
class OwnerStepUpTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.owner = User.objects.create_user(
            email="owner8@example.test",
            password="Owner-password-123!",
            display_name="Owner",
            username="owner8",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.staff = User.objects.create_user(
            email="staff8@example.test",
            password="Staff-password-123!",
            display_name="Staff",
            username="staff8",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.staff, is_primary_owner=False, is_active=True
        )
        self.reader = User.objects.create_user(
            email="reader8@example.test",
            password="Reader-password-123!",
            display_name="Amina Njeri",
            username="amina8",
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly",
            slug="monthly-8",
            price=Decimal("500.00"),
            currency="KES",
            is_active=True,
        )
        now = timezone.now()
        self.membership = Membership.objects.create(
            reader=self.reader,
            plan=self.plan,
            plan_name=self.plan.name,
            price_paid=Decimal("500.00"),
            duration_days=30,
            status=Membership.Status.ACTIVE,
            start_date=now,
            period_start=now,
            period_end=now + timedelta(days=30),
        )
        self.payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount=Decimal("500.00"),
            currency="KES",
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            status=PaymentTransaction.Status.PENDING,
            internal_reference="PAY-STEPUP-8",
        )

    def _step_up(self):
        return self.client.post(
            "/api/v1/studio/step-up/",
            {"password": "Owner-password-123!"},
            content_type="application/json",
        )

    def test_ban_requires_step_up_then_works_for_ten_minutes(self):
        self.client.force_login(self.owner)
        blocked = self.client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/ban/",
            {"reason": "Abuse"},
            content_type="application/json",
        )
        self.assertEqual(blocked.status_code, 403)
        self.assertTrue(blocked.json()["step_up_required"])
        self.assertIsNone(User.objects.get(pk=self.reader.pk).banned_at)

        wrong = self.client.post(
            "/api/v1/studio/step-up/",
            {"password": "wrong-password"},
            content_type="application/json",
        )
        self.assertEqual(wrong.status_code, 400)
        ok = self._step_up()
        self.assertEqual(ok.status_code, 200)
        self.assertTrue(ok.json()["ok"])

        allowed = self.client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/ban/",
            {"reason": "Abuse"},
            content_type="application/json",
        )
        self.assertEqual(allowed.status_code, 200, allowed.content)
        self.assertIsNotNone(User.objects.get(pk=self.reader.pk).banned_at)

        session = self.client.session
        session["owner_step_up_at"] = (timezone.now() - timedelta(minutes=11)).timestamp()
        session.save()
        unban = self.client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/unban/",
            {"reason": "Appeal"},
            content_type="application/json",
        )
        self.assertEqual(unban.status_code, 403)
        self.assertTrue(unban.json()["step_up_required"])

    def test_inline_password_satisfies_step_up_for_revoke(self):
        self.client.force_login(self.owner)
        response = self.client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/revoke-membership/",
            {"reason": "Chargeback", "current_password": "Owner-password-123!"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.membership.refresh_from_db()
        self.assertEqual(self.membership.status, Membership.Status.REVOKED)

    def test_manual_resolve_requires_step_up(self):
        self.client.force_login(self.owner)
        response = self.client.post(
            f"/api/v1/studio/payments/{self.payment.pk}/resolve/",
            {"reason": "Checked statement"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertTrue(response.json()["step_up_required"])

    def test_owner_notification_email_change_requires_step_up(self):
        self.client.force_login(self.owner)
        blocked = self.client.patch(
            "/api/v1/studio/settings/",
            {"owner_notification_email": "new-owner@example.test"},
            content_type="application/json",
        )
        self.assertEqual(blocked.status_code, 403)
        self.assertTrue(blocked.json()["step_up_required"])
        self._step_up()
        allowed = self.client.patch(
            "/api/v1/studio/settings/",
            {"owner_notification_email": "new-owner@example.test"},
            content_type="application/json",
        )
        self.assertEqual(allowed.status_code, 200, allowed.content)
        self.assertEqual(
            SiteSettings.load().owner_notification_email,
            "new-owner@example.test",
        )

    def test_staff_and_reader_cannot_use_step_up_or_actions(self):
        for user in (self.staff, self.reader):
            self.client.force_login(user)
            step = self.client.post(
                "/api/v1/studio/step-up/",
                {"password": "Owner-password-123!"},
                content_type="application/json",
            )
            self.assertIn(step.status_code, (403, 404))
            ban = self.client.post(
                f"/api/v1/studio/readers/{self.reader.pk}/ban/",
                {"reason": "Nope"},
                content_type="application/json",
            )
            self.assertIn(ban.status_code, (403, 404))
            revoke = self.client.post(
                f"/api/v1/studio/readers/{self.reader.pk}/revoke-membership/",
                {"reason": "Nope"},
                content_type="application/json",
            )
            self.assertIn(revoke.status_code, (403, 404))
            log = self.client.get("/api/v1/studio/account-actions/")
            self.assertIn(log.status_code, (403, 404))

    def test_account_actions_log_lists_and_filters_entries_owner_only(self):
        self.client.force_login(self.owner)
        self._step_up()
        self.client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/revoke-membership/",
            {"reason": "Chargeback"},
            content_type="application/json",
        )
        self.client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/ban/",
            {"reason": "Abuse"},
            content_type="application/json",
        )
        response = self.client.get("/api/v1/studio/account-actions/")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertGreaterEqual(data["count"], 2)
        actions = {row["action"] for row in data["results"]}
        self.assertEqual(actions, {"REVOKE_MEMBERSHIP", "BAN_ACCOUNT"})
        filtered = self.client.get(
            "/api/v1/studio/account-actions/", {"action": "BAN_ACCOUNT"}
        )
        self.assertEqual(filtered.status_code, 200)
        self.assertEqual(filtered.json()["count"], 1)
        self.assertEqual(
            filtered.json()["results"][0]["action"], "BAN_ACCOUNT"
        )
        self.assertNotIn("owner@example.test", str(filtered.json()))
        anonymous = Client()
        self.assertEqual(
            anonymous.get("/api/v1/studio/account-actions/").status_code, 403
        )

    def test_readers_filters_members_not_members_and_suspended(self):
        other = User.objects.create_user(
            email="other8@example.test",
            password="Reader-password-123!",
            display_name="Other",
            username="other8",
        )
        banned = User.objects.create_user(
            email="banned8@example.test",
            password="Reader-password-123!",
            display_name="Banned",
            username="banned8",
            banned_at=timezone.now(),
        )
        self.client.force_login(self.owner)
        members = self.client.get("/api/v1/studio/readers/?type=member").json()
        self.assertEqual([row["id"] for row in members["results"]], [self.reader.pk])
        not_members = self.client.get("/api/v1/studio/readers/?type=reader").json()
        self.assertIn(other.pk, [row["id"] for row in not_members["results"]])
        self.assertNotIn(self.reader.pk, [row["id"] for row in not_members["results"]])
        suspended = self.client.get("/api/v1/studio/readers/?status=banned").json()
        self.assertEqual([row["id"] for row in suspended["results"]], [banned.pk])
        member_row = members["results"][0]
        self.assertEqual(member_row["account_type"], "Member")
        self.assertTrue(member_row["pass_expires_at"])
