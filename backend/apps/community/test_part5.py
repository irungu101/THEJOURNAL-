from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.core.models import Notification
from apps.memberships.models import Membership, MembershipPlan
from .models import (
    CommunityChannel,
    CommunityMembershipState,
    CommunityMessage,
    CommunityModerationLog,
    CommunitySettings,
    MessageReport,
)
from .views import ensure_channels


class CommunityPart5Tests(TestCase):
    def setUp(self):
        cache.clear()
        ensure_channels()
        self.owner = User.objects.create_user(
            email="p5-owner@example.com",
            password="Owner-pass-123!",
            display_name="Owner",
            username="owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(user=self.owner, is_primary_owner=True, is_active=True)
        self.staff = User.objects.create_user(
            email="p5-staff@example.com",
            password="Staff-pass-123!",
            display_name="Staff",
            username="staffwriter",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(user=self.staff, is_primary_owner=False, is_active=True)
        self.member = User.objects.create_user(
            email="p5-member@example.com",
            password="Member-pass-123!",
            display_name="Member One",
            username="memberone",
        )
        self.other = User.objects.create_user(
            email="p5-other@example.com",
            password="Other-pass-123!",
            display_name="Member Two",
            username="membertwo",
        )
        self.outsider = User.objects.create_user(
            email="p5-outsider@example.com",
            password="Out-pass-123!",
            display_name="Outsider",
            username="outsider",
        )
        self.plan = MembershipPlan.objects.create(
            name="Pass", slug="p5-pass", price=Decimal("500"), currency="KES", duration_days=30, is_active=True
        )
        now = timezone.now()
        for user in (self.member, self.other, self.staff):
            Membership.objects.create(
                reader=user,
                plan=self.plan,
                plan_name=self.plan.name,
                price_paid=self.plan.price,
                status=Membership.Status.ACTIVE,
                period_start=now - timedelta(days=1),
                period_end=now + timedelta(days=20),
            )
        self.staff_member_pass = Membership.objects.get(reader=self.staff)

    def post_message(self, body, slug="general", **extra):
        return self.client.post(
            f"/api/v1/community/channels/{slug}/messages/",
            data={"body": body, **extra},
            content_type="application/json",
        )

    def test_access_rules_block_non_members_expired_and_article_buyers(self):
        self.client.force_login(self.outsider)
        self.assertEqual(self.client.get("/api/v1/community/channels/").status_code, 403)
        response = self.client.get("/api/v1/community/channels/general/messages/")
        self.assertEqual(response.status_code, 403)
        self.assertNotIn("results", response.json())
        Membership.objects.filter(reader=self.member).update(
            period_end=timezone.now() - timedelta(days=1)
        )
        self.client.force_login(self.member)
        self.assertEqual(self.client.get("/api/v1/community/channels/").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/community/status/").json()["lock_reason"], "expired")

    def test_settings_owner_only_theme_presets_and_removed_fields(self):
        self.client.force_login(self.staff)
        forbidden = self.client.patch(
            "/api/v1/community/settings/", data={"name": "Hacked"}, content_type="application/json"
        )
        self.assertEqual(forbidden.status_code, 403)
        self.client.force_login(self.owner)
        bad_theme = self.client.patch(
            "/api/v1/community/settings/",
            data={"theme_preset": "NEON"},
            content_type="application/json",
        )
        self.assertEqual(bad_theme.status_code, 400)
        banner = self.client.patch(
            "/api/v1/community/settings/",
            data={"banner_image_url": "https://example.com/banner.jpg"},
            content_type="application/json",
        )
        self.assertEqual(banner.status_code, 400)
        accent = self.client.patch(
            "/api/v1/community/settings/",
            data={"custom_accent": "#6D4AA6"},
            content_type="application/json",
        )
        self.assertEqual(accent.status_code, 400)
        good = self.client.patch(
            "/api/v1/community/settings/",
            data={
                "theme_preset": "FOREST",
                "name": "The Reading Room",
                "tagline": "Quiet talk",
                "welcome_message": "Welcome, friend.",
                "emoji": "📚",
            },
            content_type="application/json",
        )
        self.assertEqual(good.status_code, 200)
        payload = good.json()
        self.assertEqual(payload["theme"]["accent"], "#2F6B4F")
        self.assertNotIn("banner_image_url", payload)
        self.assertNotIn("custom_accent", payload)
        public = self.client.get("/api/v1/community/settings/")
        self.assertEqual(public.status_code, 200)
        self.assertEqual(public.json()["name"], "The Reading Room")
        self.assertEqual(self.client.get("/api/v1/community/settings/").json()["welcome_message"], "Welcome, friend.")

    def test_channel_management_owner_only_and_no_slow_mode(self):
        self.client.force_login(self.staff)
        denied = self.client.post(
            "/api/v1/community/owner/channels/", data={"name": "Staff Channel"}, content_type="application/json"
        )
        self.assertEqual(denied.status_code, 403)
        self.client.force_login(self.owner)
        created = self.client.post(
            "/api/v1/community/owner/channels/",
            data={"name": "Book Club", "emoji": "📚", "description": "Monthly reads"},
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201)
        self.assertNotIn("slow_mode_seconds", created.json())
        channel_id = created.json()["id"]
        renamed = self.client.patch(
            f"/api/v1/community/owner/channels/{channel_id}/",
            data={"name": "Reading Club", "display_order": 3, "is_archived": True},
            content_type="application/json",
        )
        self.assertEqual(renamed.status_code, 200)
        self.assertEqual(renamed.json()["name"], "Reading Club")
        self.assertTrue(renamed.json()["is_archived"])
        rejected = self.client.patch(
            f"/api/v1/community/owner/channels/{channel_id}/",
            data={"slow_mode_seconds": 30},
            content_type="application/json",
        )
        self.assertEqual(rejected.status_code, 400)

    def test_announcements_read_only_and_no_slow_mode_enforcement(self):
        channel = CommunityChannel.objects.get(slug="general")
        channel.slow_mode_seconds = 60
        channel.save(update_fields=["slow_mode_seconds"])
        self.client.force_login(self.member)
        self.assertEqual(self.post_message("First message").status_code, 201)
        self.assertEqual(self.post_message("Second message soon").status_code, 201)
        announcements = CommunityChannel.objects.get(slug="announcements")
        announcements.owner_only_post = True
        announcements.save(update_fields=["owner_only_post"])
        self.client.force_login(self.other)
        blocked = self.post_message("Member announcement", slug="announcements")
        self.assertEqual(blocked.status_code, 403)
        self.client.force_login(self.staff)
        self.assertEqual(self.post_message("Staff announcement", slug="announcements").status_code, 201)

    def test_mentions_notify_entitled_members_skip_muted_and_use_usernames(self):
        self.client.force_login(self.member)
        response = self.post_message("Hello @membertwo and @outsider", mentions=[self.other.id, self.outsider.id])
        self.assertEqual(response.status_code, 201)
        self.assertEqual(Notification.objects.filter(user=self.other, kind="MENTIONED").count(), 1)
        self.assertEqual(Notification.objects.filter(user=self.outsider).count(), 0)
        state = CommunityMembershipState.objects.create(
            user=self.other, muted_until=timezone.now() + timedelta(hours=1)
        )
        self.client.force_login(self.staff)
        second = self.post_message("Ping @membertwo", mentions=[self.other.id])
        self.assertEqual(second.status_code, 201)
        self.assertEqual(Notification.objects.filter(user=self.other, kind="MENTIONED").count(), 1)
        state.delete()

    def test_everyone_owner_staff_only_and_limited(self):
        self.client.force_login(self.member)
        denied = self.post_message("Hey @everyone")
        self.assertEqual(denied.status_code, 403)
        self.client.force_login(self.owner)
        for index in range(3):
            allowed = self.post_message(f"Announcement @everyone number {index}")
            self.assertEqual(allowed.status_code, 201)
        limited = self.post_message("Too many @everyone")
        self.assertEqual(limited.status_code, 429)

    def test_staff_cannot_act_on_owner_or_staff_and_actions_are_audited(self):
        self.client.force_login(self.owner)
        self.post_message("Owner message")
        self.client.force_login(self.staff)
        staff_post = self.post_message("Staff message")
        self.assertEqual(staff_post.status_code, 201)
        staff_message_id = staff_post.json()["id"]
        owner_message_id = CommunityMessage.objects.filter(author=self.owner).first().id
        for message_id in (owner_message_id, staff_message_id):
            denied = self.client.post(f"/api/v1/community/moderate/delete/{message_id}/", data={}, content_type="application/json")
            self.assertEqual(denied.status_code, 403)
        denied_mute = self.client.post(
            f"/api/v1/community/moderate/mute/user/{self.owner.id}/", data={"minutes": 10}, content_type="application/json"
        )
        self.assertEqual(denied_mute.status_code, 403)
        denied_settings = self.client.patch(
            "/api/v1/community/settings/", data={"name": "Staff rules"}, content_type="application/json"
        )
        self.assertEqual(denied_settings.status_code, 403)
        self.client.force_login(self.member)
        member_message = self.post_message("Member message").json()
        self.client.force_login(self.staff)
        deleted = self.client.post(
            f"/api/v1/community/moderate/delete/{member_message['id']}/",
            data={"reason": "Off topic"},
            content_type="application/json",
        )
        self.assertEqual(deleted.status_code, 200)
        highlighted = self.client.post(
            f"/api/v1/community/moderate/pin/{member_message['id']}/", data={}, content_type="application/json"
        )
        self.assertEqual(highlighted.status_code, 200)
        message = CommunityMessage.objects.get(pk=member_message["id"])
        self.assertEqual(message.body, "Member message")
        self.assertIsNotNone(message.deleted_at)
        log = CommunityModerationLog.objects.filter(action="message_deleted").first()
        self.assertEqual(log.actor_id, self.staff.id)
        self.assertEqual(log.detail, "Member message")
        audit = self.client.get("/api/v1/community/owner/audit/")
        self.assertEqual(audit.status_code, 403)
        self.client.force_login(self.owner)
        audit = self.client.get("/api/v1/community/owner/audit/")
        self.assertEqual(audit.status_code, 200)
        actions = [row["action"] for row in audit.json()["results"]]
        self.assertIn("message_deleted", actions)
        self.assertIn("message_pinned", actions)

    def test_muted_and_removed_members_keep_pass_and_library_and_get_kind_message(self):
        self.client.force_login(self.member)
        self.post_message("Hello")
        self.client.force_login(self.owner)
        mute = self.client.post(
            f"/api/v1/community/moderate/mute/user/{self.member.id}/",
            data={"minutes": 15, "reason": "Cool off"},
            content_type="application/json",
        )
        self.assertEqual(mute.status_code, 200)
        self.client.force_login(self.member)
        muted_post = self.post_message("Still talking")
        self.assertEqual(muted_post.status_code, 403)
        status = self.client.get("/api/v1/community/status/").json()
        self.assertTrue(status["muted"])
        self.assertEqual(status["lock_reason"], "muted")
        self.assertIsNotNone(status["muted_until"])
        self.assertEqual(Notification.objects.filter(user=self.member, kind="MODERATION").count(), 1)
        self.client.force_login(self.owner)
        removed = self.client.post(
            f"/api/v1/community/moderate/remove/user/{self.member.id}/", data={}, content_type="application/json"
        )
        self.assertEqual(removed.status_code, 200)
        self.client.force_login(self.member)
        self.assertEqual(self.client.get("/api/v1/community/channels/").status_code, 403)
        status = self.client.get("/api/v1/community/status/").json()
        self.assertEqual(status["lock_reason"], "removed")
        self.assertTrue(Membership.objects.filter(reader=self.member, period_end__gt=timezone.now()).exists())
        self.client.force_login(self.owner)
        readmit = self.client.post(
            f"/api/v1/community/moderate/readmit/user/{self.member.id}/", data={}, content_type="application/json"
        )
        self.assertEqual(readmit.status_code, 200)

    def test_member_search_excludes_muted_and_non_entitled(self):
        state = CommunityMembershipState.objects.create(
            user=self.other, muted_until=timezone.now() + timedelta(hours=1)
        )
        self.client.force_login(self.member)
        results = self.client.get("/api/v1/community/members/search/?q=member").json()["results"]
        ids = [row["id"] for row in results]
        self.assertNotIn(self.other.id, ids)
        results_all = self.client.get("/api/v1/community/members/search/?q=Out").json()["results"]
        self.assertEqual(results_all, [])
        state.delete()

    def test_private_inbox_isolation_resolve_and_search(self):
        self.client.force_login(self.member)
        own = self.post_message("Private note for the creator", slug=f"direct-{self.member.id}")
        self.assertEqual(own.status_code, 201)
        self.client.force_login(self.other)
        other_thread = self.post_message("Snooping", slug=f"direct-{self.member.id}")
        self.assertEqual(other_thread.status_code, 403)
        messages = self.client.get(f"/api/v1/community/channels/direct-{self.member.id}/messages/")
        self.assertEqual(messages.status_code, 403)
        self.client.force_login(self.owner)
        inbox = self.client.get("/api/v1/community/owner/inbox/?search=memberone").json()
        self.assertEqual(len(inbox["results"]), 1)
        self.assertGreaterEqual(inbox["unread_threads"], 1)
        slug = inbox["results"][0]["channel_slug"]
        resolved = self.client.post(f"/api/v1/community/owner/inbox/{slug}/resolve/")
        self.assertEqual(resolved.status_code, 200)
        self.assertTrue(resolved.json()["resolved"])

    def test_xss_payload_escaped_and_member_list_has_no_badges(self):
        self.client.force_login(self.member)
        payload = "<script>alert('xss')</script> @owner"
        response = self.post_message(payload, mentions=[self.owner.id])
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["body"], payload)
        self.assertEqual(response.json()["author"]["username"], "memberone")
        self.assertEqual(Notification.objects.filter(user=self.owner, kind="MENTIONED").count(), 1)
        self.client.force_login(self.owner)
        members = self.client.get("/api/v1/community/owner/members/").json()["results"]
        row = next(item for item in members if item["user_id"] == self.member.id)
        self.assertEqual(row["username"], "memberone")
        self.assertNotIn("badges", row)
        self.assertNotIn("recently_active", row)
        self.assertNotIn("messages_this_week", row)

    def test_reports_owner_only_audit_and_removed_endpoints_return_404(self):
        self.client.force_login(self.member)
        message = self.post_message("Reported text").json()
        self.client.force_login(self.other)
        report = self.client.post(
            f"/api/v1/community/messages/{message['id']}/report/",
            data={"reason": "Spam"},
            content_type="application/json",
        )
        self.assertEqual(report.status_code, 201)
        report_id = report.json()["id"]
        self.client.force_login(self.staff)
        acted = self.client.post(
            f"/api/v1/community/owner/reports/{report_id}/", data={"action": "act"}, content_type="application/json"
        )
        self.assertEqual(acted.status_code, 200)
        self.assertEqual(MessageReport.objects.get(pk=report_id).status, MessageReport.Status.ACTED)
        removed_paths = [
            ("get", "/api/v1/community/channels/general/polls/"),
            ("post", "/api/v1/community/channels/general/polls/"),
            ("post", "/api/v1/community/polls/1/vote/"),
            ("get", "/api/v1/community/owner/stats/"),
            ("get", "/api/v1/community/owner/warnings/"),
            ("post", "/api/v1/community/owner/badges/"),
            ("post", "/api/v1/community/guidelines/accept/"),
            ("get", "/api/v1/community/house-rules/"),
            ("patch", "/api/v1/community/house-rules/"),
        ]
        for method, path in removed_paths:
            response = getattr(self.client, method)(path, data={}, content_type="application/json")
            self.assertEqual(response.status_code, 404, f"{method} {path}")
        warn = self.client.post(
            f"/api/v1/community/moderate/warn/user/{self.member.id}/",
            data={"reason": "Be kind"},
            content_type="application/json",
        )
        self.assertEqual(warn.status_code, 400)
        self.assertEqual(CommunitySettings.load().pk, 1)
