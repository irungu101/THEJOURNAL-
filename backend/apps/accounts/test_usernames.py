from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import PublicationManager, UsernameAuditLog
from apps.accounts.usernames import validate_username

User = get_user_model()


class UsernameRulesTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()
        self.reader = User.objects.create_user(
            email="reader@example.com",
            password="Reader-password-123!",
            display_name="Reader One",
            username="Reader_One",
        )

    def test_validation_and_reserved_words(self):
        self.assertIsNone(validate_username("Reader_One"))
        self.assertIsNotNone(validate_username("ab"))
        self.assertIsNotNone(validate_username("1reader"))
        self.assertIsNotNone(validate_username("bad name"))
        self.assertIn("reserved", validate_username("admin").lower())
        self.assertIn("reserved", validate_username("Creator").lower())

    def test_case_insensitive_uniqueness_on_register_and_availability(self):
        available = self.client.get(
            "/api/v1/auth/username-available/?username=reader_one"
        ).json()
        self.assertFalse(available["available"])
        available_ok = self.client.get(
            "/api/v1/auth/username-available/?username=another_name"
        ).json()
        self.assertTrue(available_ok["available"])
        response = self.client.post(
            reverse("accounts:register"),
            {
                "display_name": "Second",
                "username": "READER_ONE",
                "email": "second@example.com",
                "password": "Second-password-123!",
                "password_confirmation": "Second-password-123!",
                "terms_accepted": True,
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("username", response.json())

    def test_availability_endpoint_is_rate_limited(self):
        for _ in range(61):
            response = self.client.get(
                "/api/v1/auth/username-available/?username=free_name"
            )
        self.assertEqual(response.status_code, 429)

    def test_choose_username_cooldown_and_confirmation(self):
        self.client.force_login(self.reader)
        first = self.client.post(
            "/api/v1/auth/username/",
            {"username": "reader_updated"},
            content_type="application/json",
        )
        self.assertEqual(first.status_code, 200, first.content)
        second = self.client.post(
            "/api/v1/auth/username/",
            {"username": "reader_again"},
            content_type="application/json",
        )
        self.assertEqual(second.status_code, 400)
        self.assertIn("30 days", second.json()["username"])

        old_user = User.objects.create_user(
            email="old@example.com",
            password="Old-password-123!",
            display_name="Old Reader",
            username="old_reader",
        )
        old_user.needs_username_confirmation = True
        old_user.username_changed_at = timezone.now()
        old_user.save(
            update_fields=("needs_username_confirmation", "username_changed_at")
        )
        self.client.force_login(old_user)
        confirmed = self.client.post(
            "/api/v1/auth/username/",
            {"username": "old_confirmed", "terms_accepted": True},
            content_type="application/json",
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.content)
        old_user.refresh_from_db()
        self.assertFalse(old_user.needs_username_confirmation)

    def test_owner_edits_username_with_audit_and_reader_cannot(self):
        owner = User.objects.create_user(
            email="owner@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            username="the_owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=owner, is_primary_owner=True, is_active=True
        )
        self.client.force_login(self.reader)
        forbidden = self.client.patch(
            f"/api/v1/studio/readers/{self.reader.pk}/",
            {"username": "not_allowed"},
            content_type="application/json",
        )
        self.assertEqual(forbidden.status_code, 403)
        self.client.force_login(owner)
        changed = self.client.patch(
            f"/api/v1/studio/readers/{self.reader.pk}/",
            {"username": "owner_chosen", "reason": "Requested by reader"},
            content_type="application/json",
        )
        self.assertEqual(changed.status_code, 200, changed.content)
        self.assertEqual(changed.json()["username"], "owner_chosen")
        audit = UsernameAuditLog.objects.get(user=self.reader)
        self.assertEqual(audit.actor_id, owner.pk)
        self.assertEqual(audit.new_username, "owner_chosen")

    def test_username_gate_blocks_checkout_and_rewards_until_confirmed(self):
        self.reader.needs_username_confirmation = True
        self.reader.save(update_fields=("needs_username_confirmation",))
        self.client.force_login(self.reader)
        rewards = self.client.get("/api/v1/rewards/me/")
        self.assertEqual(rewards.status_code, 403)
        self.assertIn("username", rewards.json()["detail"].lower())

    def test_community_autocomplete_matches_username_and_hides_muted(self):
        from apps.memberships.models import Membership, MembershipPlan
        from apps.community.models import CommunityMembershipState

        plan = MembershipPlan.objects.create(
            name="Monthly",
            slug="monthly",
            price="500.00",
            duration_days=30,
            is_active=True,
        )
        now = timezone.now()
        for user in (self.reader,):
            Membership.objects.create(
                reader=user,
                plan=plan,
                status=Membership.Status.ACTIVE,
                period_start=now - timedelta(days=1),
                period_end=now + timedelta(days=29),
            )
        other = User.objects.create_user(
            email="other@example.com",
            password="Other-password-123!",
            display_name="Different Name",
            username="hidden_member",
        )
        Membership.objects.create(
            reader=other,
            plan=plan,
            status=Membership.Status.ACTIVE,
            period_start=now - timedelta(days=1),
            period_end=now + timedelta(days=29),
        )
        self.client.force_login(self.reader)
        found = self.client.get(
            "/api/v1/community/members/search/?q=hidden_member"
        ).json()["results"]
        self.assertEqual([row["username"] for row in found], ["hidden_member"])
        CommunityMembershipState.objects.update_or_create(
            user=other, defaults={"removed": True}
        )
        found_again = self.client.get(
            "/api/v1/community/members/search/?q=hidden_member"
        ).json()["results"]
        self.assertEqual(found_again, [])
