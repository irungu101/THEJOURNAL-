from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.core.models import Notification
from apps.memberships.models import Membership, MembershipPlan
from .models import CommunityChannel, CommunityMessage
from .views import ensure_channels


class CommunityInboxPart6Tests(TestCase):
    def setUp(self):
        cache.clear()
        ensure_channels()
        self.owner = User.objects.create_user(
            email="p6-owner@example.com",
            password="Owner-pass-123!",
            display_name="Owner",
            username="owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(user=self.owner, is_primary_owner=True, is_active=True)
        self.staff = User.objects.create_user(
            email="p6-staff@example.com",
            password="Staff-pass-123!",
            display_name="Staff",
            username="staffwriter",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(user=self.staff, is_primary_owner=False, is_active=True)
        self.member = User.objects.create_user(
            email="p6-member@example.com",
            password="Member-pass-123!",
            display_name="Member One",
            username="memberone",
        )
        self.other = User.objects.create_user(
            email="p6-other@example.com",
            password="Other-pass-123!",
            display_name="Member Two",
            username="membertwo",
        )
        self.plan = MembershipPlan.objects.create(
            name="Pass", slug="p6-pass", price=Decimal("500"), currency="KES", duration_days=30, is_active=True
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

    def post_message(self, body, slug):
        return self.client.post(
            f"/api/v1/community/channels/{slug}/messages/",
            data={"body": body},
            content_type="application/json",
        )

    def test_owner_inbox_lists_threads_unread_and_staff_can_use_it(self):
        slug = f"direct-{self.member.id}"
        self.client.force_login(self.member)
        self.assertEqual(self.post_message("Hello creator", slug).status_code, 201)
        self.assertEqual(self.post_message("Second note", slug).status_code, 201)
        for account in (self.owner, self.staff):
            self.client.force_login(account)
            inbox = self.client.get("/api/v1/community/owner/inbox/")
            self.assertEqual(inbox.status_code, 200)
            payload = inbox.json()
            self.assertEqual(len(payload["results"]), 1)
            self.assertEqual(payload["results"][0]["channel_slug"], slug)
            self.assertGreaterEqual(payload["results"][0]["unread_count"], 2)
            self.assertGreaterEqual(payload["unread_threads"], 1)

    def test_normal_member_gets_403_on_inbox_endpoints(self):
        slug = f"direct-{self.member.id}"
        self.client.force_login(self.member)
        self.assertEqual(self.post_message("Private hello", slug).status_code, 201)
        self.assertEqual(self.client.get("/api/v1/community/owner/inbox/").status_code, 403)
        self.assertEqual(
            self.client.post(f"/api/v1/community/owner/inbox/{slug}/resolve/").status_code, 403
        )
        self.assertEqual(
            self.client.post(f"/api/v1/community/owner/inbox/{slug}/unread/").status_code, 403
        )

    def test_reply_visible_only_to_that_member_and_mark_unread_works(self):
        slug = f"direct-{self.member.id}"
        self.client.force_login(self.member)
        self.post_message("Hello creator", slug)
        self.client.force_login(self.owner)
        reply = self.post_message("Hello member", slug)
        self.assertEqual(reply.status_code, 201)
        self.client.force_login(self.member)
        thread = self.client.get(f"/api/v1/community/channels/{slug}/messages/")
        self.assertEqual(thread.status_code, 200)
        bodies = [row["body"] for row in thread.json()["results"]]
        self.assertIn("Hello member", bodies)
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(f"/api/v1/community/channels/{slug}/messages/").status_code, 403)
        self.client.force_login(self.owner)
        marking = self.client.post(f"/api/v1/community/owner/inbox/{slug}/unread/")
        self.assertEqual(marking.status_code, 200)
        self.assertGreaterEqual(marking.json()["unread_count"], 1)
        resolved = self.client.post(f"/api/v1/community/owner/inbox/{slug}/resolve/")
        self.assertTrue(resolved.json()["resolved"])
        self.assertTrue(CommunityChannel.objects.get(slug=slug).owner_resolved)

    def test_notification_created_only_when_member_starts_new_thread(self):
        slug = f"direct-{self.member.id}"
        self.client.force_login(self.member)
        self.post_message("First private message", slug)
        self.assertEqual(
            Notification.objects.filter(user=self.owner, kind="PRIVATE_MESSAGE").count(), 1
        )
        self.assertEqual(
            Notification.objects.filter(user=self.staff, kind="PRIVATE_MESSAGE").count(), 1
        )
        self.post_message("Second private message", slug)
        self.assertEqual(
            Notification.objects.filter(user=self.owner, kind="PRIVATE_MESSAGE").count(), 1
        )
        # Owner replies and second member starts their own thread.
        self.client.force_login(self.owner)
        self.post_message("Reply", slug)
        self.assertEqual(
            Notification.objects.filter(user=self.owner, kind="PRIVATE_MESSAGE").count(), 1
        )
        self.client.force_login(self.other)
        other_slug = f"direct-{self.other.id}"
        self.post_message("Thread from member two", other_slug)
        self.assertEqual(
            Notification.objects.filter(user=self.owner, kind="PRIVATE_MESSAGE").count(), 2
        )

    def test_new_thread_starters_appear_in_mention_search(self):
        slug = f"direct-{self.member.id}"
        self.client.force_login(self.member)
        self.post_message("Hello", slug)
        # Even if the pass later ends, a thread starter is still searchable.
        Membership.objects.filter(reader=self.member).update(period_end=timezone.now() - timedelta(days=1))
        self.client.force_login(self.owner)
        results = self.client.get("/api/v1/community/members/search/?q=memberone").json()["results"]
        self.assertIn(self.member.id, [row["id"] for row in results])
