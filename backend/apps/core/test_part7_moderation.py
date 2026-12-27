from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.test import Client, TestCase
from django.utils import timezone

from apps.accounts.models import (
    AccountModerationAuditLog,
    PublicationManager,
    User,
)
from apps.accounts.moderation import BANNED_MESSAGE
from apps.community.models import CommunityMembershipState, has_active_membership
from apps.core.models import Notification
from apps.memberships.models import (
    Entitlement,
    Membership,
    MembershipPlan,
    PaymentTransaction,
)
from apps.memberships.services import (
    VerifiedPaymentConfirmation,
    confirm_payment_transaction,
)


class Part7ModerationTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()
        self.owner = User.objects.create_user(
            email="owner@example.test",
            password="Owner-password-123!",
            display_name="Owner",
            username="owner_p7",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.staff = User.objects.create_user(
            email="staff@example.test",
            password="Staff-password-123!",
            display_name="Staff",
            username="staff_p7",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.staff, is_primary_owner=False, is_active=True
        )
        self.reader = User.objects.create_user(
            email="reader@example.test",
            password="Reader-password-123!",
            display_name="Amina Njeri",
            username="amina_p7",
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly",
            slug="monthly-p7",
            price=Decimal("500.00"),
            currency="KES",
            billing_interval=MembershipPlan.BillingInterval.MONTHLY,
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
        Entitlement.objects.filter(source_membership=self.membership).update(
            status=Entitlement.Status.ACTIVE
        )

    def test_revoke_ends_pass_keeps_history_notifies_and_audits(self):
        self.client.force_login(self.owner)
        response = self.client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/revoke-membership/",
            {"reason": "Chargeback"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.membership.refresh_from_db()
        self.assertEqual(self.membership.status, Membership.Status.REVOKED)
        self.assertIsNotNone(self.membership.revoked_at)
        self.assertEqual(self.membership.revoked_by_id, self.owner.pk)
        self.assertEqual(self.membership.revoke_reason, "Chargeback")
        self.assertLessEqual(self.membership.period_end, timezone.now())
        self.assertTrue(
            Entitlement.objects.filter(
                source_membership=self.membership,
                status=Entitlement.Status.REVOKED,
            ).exists()
        )
        self.assertFalse(has_active_membership(self.reader))
        self.assertTrue(
            Notification.objects.filter(
                user=self.reader, kind="MEMBERSHIP_REVOKED"
            ).exists()
        )
        audit = AccountModerationAuditLog.objects.get(
            action=AccountModerationAuditLog.Action.REVOKE_MEMBERSHIP
        )
        self.assertEqual(audit.actor_id, self.owner.pk)
        self.assertEqual(audit.target_id, self.reader.pk)
        self.assertEqual(audit.reason, "Chargeback")

        history = self.client.get(
            f"/api/v1/studio/readers/{self.reader.pk}/memberships/"
        )
        self.assertEqual(history.status_code, 200)
        row = history.json()["results"][0]
        self.assertEqual(row["status"], "REVOKED")
        self.assertEqual(row["revoke_reason"], "Chargeback")

    def test_revoke_works_for_complimentary_pass(self):
        now = timezone.now()
        comp = Membership.objects.create(
            reader=self.reader,
            plan=self.plan,
            plan_name=self.plan.name,
            price_paid=0,
            duration_days=7,
            status=Membership.Status.ACTIVE,
            start_date=now,
            period_start=now,
            period_end=now + timedelta(days=7),
            is_complimentary=True,
        )
        self.client.force_login(self.owner)
        response = self.client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/revoke-membership/",
            {"membership_id": comp.pk},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        comp.refresh_from_db()
        self.assertEqual(comp.status, Membership.Status.REVOKED)

    def test_banned_user_cannot_login_old_session_dies_and_api_gets_403(self):
        # Existing reader session created before the ban.
        self.client.force_login(self.reader)
        me_before = self.client.get("/api/v1/auth/me/")
        self.assertEqual(me_before.status_code, 200)

        owner_client = Client()
        owner_client.force_login(self.owner)
        ban = owner_client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/ban/",
            {"reason": "Abuse"},
            content_type="application/json",
        )
        self.assertEqual(ban.status_code, 200, ban.content)
        self.reader.refresh_from_db()
        self.assertIsNotNone(self.reader.banned_at)
        self.assertEqual(self.reader.banned_reason, "Abuse")
        self.assertEqual(self.reader.banned_by_id, self.owner.pk)
        self.assertTrue(
            CommunityMembershipState.objects.get(user=self.reader).removed
        )

        blocked = self.client.get("/api/v1/auth/me/")
        self.assertEqual(blocked.status_code, 403)
        self.assertEqual(blocked.json()["detail"], BANNED_MESSAGE)
        self.assertNotIn("_auth_user_id", self.client.session)

        again = self.client.get("/api/v1/notifications/")
        self.assertEqual(again.status_code, 403)

        fresh = Client()
        login = fresh.post(
            "/api/v1/auth/login/",
            {"email": self.reader.email, "password": "Reader-password-123!"},
            content_type="application/json",
        )
        self.assertEqual(login.status_code, 403)
        self.assertEqual(login.json()["detail"], BANNED_MESSAGE)
        self.assertNotIn("_auth_user_id", fresh.session)

        audit = AccountModerationAuditLog.objects.get(
            action=AccountModerationAuditLog.Action.BAN_ACCOUNT
        )
        self.assertEqual(audit.actor_id, self.owner.pk)
        self.assertEqual(audit.target_id, self.reader.pk)
        self.assertEqual(audit.reason, "Abuse")

    def test_unban_restores_login_and_audits(self):
        self.client.force_login(self.owner)
        self.client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/ban/",
            {"reason": "Mistake"},
            content_type="application/json",
        )
        unban = self.client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/unban/",
            {"reason": "Appeal accepted"},
            content_type="application/json",
        )
        self.assertEqual(unban.status_code, 200, unban.content)
        self.reader.refresh_from_db()
        self.assertIsNone(self.reader.banned_at)
        self.assertEqual(self.reader.banned_reason, "")
        fresh = Client()
        login = fresh.post(
            "/api/v1/auth/login/",
            {"email": self.reader.email, "password": "Reader-password-123!"},
            content_type="application/json",
        )
        self.assertEqual(login.status_code, 200, login.content)
        self.assertTrue(
            AccountModerationAuditLog.objects.filter(
                action=AccountModerationAuditLog.Action.UNBAN_ACCOUNT,
                actor=self.owner,
                target=self.reader,
                reason="Appeal accepted",
            ).exists()
        )

    def test_protections_and_owner_only_permissions(self):
        self.client.force_login(self.owner)
        self_ban = self.client.post(
            f"/api/v1/studio/readers/{self.owner.pk}/ban/",
            {"reason": "Self"},
            content_type="application/json",
        )
        self.assertEqual(self_ban.status_code, 400)
        staff_ban = self.client.post(
            f"/api/v1/studio/readers/{self.staff.pk}/ban/",
            {"reason": "Staff"},
            content_type="application/json",
        )
        self.assertEqual(staff_ban.status_code, 400)
        self.owner.refresh_from_db()
        self.staff.refresh_from_db()
        self.assertIsNone(self.owner.banned_at)
        self.assertIsNone(self.staff.banned_at)

        staff_client = Client()
        staff_client.force_login(self.staff)
        for path in (
            f"/api/v1/studio/readers/{self.reader.pk}/ban/",
            f"/api/v1/studio/readers/{self.reader.pk}/unban/",
            f"/api/v1/studio/readers/{self.reader.pk}/revoke-membership/",
        ):
            response = staff_client.post(
                path, {"reason": "No"}, content_type="application/json"
            )
            self.assertEqual(response.status_code, 403, path)

    def test_unauthenticated_cannot_moderate(self):
        for path in (
            f"/api/v1/studio/readers/{self.reader.pk}/ban/",
            f"/api/v1/studio/readers/{self.reader.pk}/revoke-membership/",
        ):
            response = self.client.post(path, {}, content_type="application/json")
            self.assertIn(response.status_code, (401, 403))

    def test_banned_reader_payments_are_held_not_granted(self):
        now = timezone.now()
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount=Decimal("500.00"),
            currency="KES",
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            status=PaymentTransaction.Status.PENDING,
            internal_reference="MEM-BANNED-HELD-1",
            external_reference="MEM-BANNED-HELD-1",
            related_membership_plan=self.plan,
        )
        self.client.force_login(self.owner)
        self.client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/ban/",
            {"reason": "Suspended"},
            content_type="application/json",
        )
        result = confirm_payment_transaction(
            VerifiedPaymentConfirmation(
                internal_reference=payment.internal_reference,
                reader_id=self.reader.pk,
                amount=Decimal("500.00"),
                currency="KES",
                external_reference=payment.external_reference,
                membership_plan_id=self.plan.pk,
            )
        )
        self.assertEqual(result.status, PaymentTransaction.Status.MISMATCH)
        self.assertIsNone(result.confirmed_at)
        self.assertEqual(result.verify_reason_code, "account_banned")
        self.assertIn("held", result.verify_message.lower())

    def test_readers_list_has_suspended_filter_and_badge(self):
        self.client.force_login(self.owner)
        self.client.post(
            f"/api/v1/studio/readers/{self.reader.pk}/ban/",
            {"reason": "Rules"},
            content_type="application/json",
        )
        banned = self.client.get("/api/v1/studio/readers/?status=banned")
        self.assertEqual(banned.status_code, 200)
        rows = banned.json()["results"]
        self.assertEqual([row["id"] for row in rows], [self.reader.pk])
        self.assertTrue(rows[0]["is_banned"])
        self.assertEqual(rows[0]["banned_reason"], "Rules")
        all_rows = self.client.get("/api/v1/studio/readers/").json()["results"]
        self.assertEqual(len(all_rows), 1)
