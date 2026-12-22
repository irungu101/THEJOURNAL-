from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category
from apps.memberships.models import ArticlePurchase, Membership, MembershipPlan
from .views import ensure_channels
from .models import (
    CommunityChannel,
    CommunityMembershipState,
    CommunityMessage,
    MessageReport,
)


class CommunityTests(TestCase):
    def setUp(self):
        cache.clear()
        ensure_channels()
        self.owner = User.objects.create_user(
            email="community-owner@example.com",
            password="Owner-password-123!",
            display_name="Creator",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.member = User.objects.create_user(
            email="member@example.com",
            password="Reader-password-123!",
            display_name="Member One",
        )
        self.other_member = User.objects.create_user(
            email="member-two@example.com",
            password="Reader-password-123!",
            display_name="Member Two",
        )
        self.reader = User.objects.create_user(
            email="plain-reader@example.com",
            password="Reader-password-123!",
            display_name="Plain Reader",
        )
        self.buyer = User.objects.create_user(
            email="article-buyer@example.com",
            password="Reader-password-123!",
            display_name="Article Buyer",
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly Pass",
            slug="test-monthly-pass",
            price=Decimal("500"),
            currency="KES",
            duration_days=30,
            is_active=True,
        )
        now = timezone.now()
        self._give_pass(self.member, now - timedelta(days=1), now + timedelta(days=20))
        self._give_pass(self.other_member, now - timedelta(days=1), now + timedelta(days=20))
        category = Category.objects.create(name="General", slug="general-cat")
        article = Article.objects.create(
            title="Paid article",
            slug="paid-article",
            content=[{"id": "p1", "type": "paragraph", "text": "Text"}],
            author=self.owner,
            category=category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            price=Decimal("20"),
            currency="KES",
            preview_boundary="p1",
        )
        ArticlePurchase.objects.create(
            reader=self.buyer,
            article=article,
            amount=Decimal("20"),
            currency="KES",
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference="BUYER-REF-1",
            purchased_at=now,
            expires_at=None,
        )

    def _give_pass(self, user, start, end):
        return Membership.objects.create(
            reader=user,
            plan=self.plan,
            plan_name=self.plan.name,
            price_paid=self.plan.price,
            status=Membership.Status.ACTIVE,
            period_start=start,
            period_end=end,
        )

    def _post(self, slug="general", body="Hello community", **extra):
        return self.client.post(
            f"/api/v1/community/channels/{slug}/messages/",
            data={"body": body, **extra},
            content_type="application/json",
        )

    # ---- access control ----

    def test_logged_out_gets_403_and_no_content(self):
        self.assertEqual(self.client.get("/api/v1/community/channels/").status_code, 403)
        response = self.client.get("/api/v1/community/channels/general/messages/")
        self.assertEqual(response.status_code, 403)
        self.assertNotIn("results", response.json())

    def test_reader_without_pass_gets_403_and_no_content(self):
        self.client.force_login(self.member)
        self._post("general", "Members only secret")
        self.client.force_login(self.reader)
        response = self.client.get("/api/v1/community/channels/general/messages/")
        self.assertEqual(response.status_code, 403)
        self.assertNotIn("Members only secret", response.content.decode("utf-8"))
        self.assertEqual(self._post("general", "Let me in").status_code, 403)

    def test_single_article_buyer_gets_403(self):
        self.client.force_login(self.buyer)
        status = self.client.get("/api/v1/community/status/").json()
        self.assertFalse(status["is_member"])
        self.assertEqual(status["lock_reason"], "no_pass")
        self.assertEqual(self.client.get("/api/v1/community/channels/general/messages/").status_code, 403)

    def test_expired_member_is_locked_and_renewal_restores_history(self):
        membership = Membership.objects.filter(reader=self.member).first()
        self.client.force_login(self.member)
        self.assertEqual(self._post("general", "History message").status_code, 201)
        membership.period_end = timezone.now() - timedelta(seconds=1)
        membership.save(update_fields=("period_end", "updated_at"))
        response = self.client.get("/api/v1/community/channels/general/messages/")
        self.assertEqual(response.status_code, 403)
        status = self.client.get("/api/v1/community/status/").json()
        self.assertEqual(status["lock_reason"], "expired")
        # Renew: new active pass restores access and history.
        self._give_pass(self.member, timezone.now(), timezone.now() + timedelta(days=30))
        response = self.client.get("/api/v1/community/channels/general/messages/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("History message", response.content.decode("utf-8"))

    def test_owner_can_access_community_without_pass(self):
        self.client.force_login(self.owner)
        self.assertTrue(self.client.get("/api/v1/community/status/").json()["is_member"])
        self.assertEqual(self._post("general", "Owner here").status_code, 201)

    # ---- channels and posting ----

    def test_announcements_only_owner_can_post_members_can_read(self):
        self.client.force_login(self.owner)
        self.assertEqual(self._post("announcements", "Welcome!").status_code, 201)
        self.client.force_login(self.member)
        self.assertEqual(self._post("announcements", "Me too").status_code, 403)
        response = self.client.get("/api/v1/community/channels/announcements/messages/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("Welcome!", response.content.decode("utf-8"))

    def test_member_direct_thread_is_private_to_member_and_owner(self):
        self.client.force_login(self.member)
        slug = f"direct-{self.member.id}"
        self.assertEqual(self._post(slug, "Private question").status_code, 201)
        # Other member cannot see it.
        self.client.force_login(self.other_member)
        self.assertEqual(
            self.client.get(f"/api/v1/community/channels/{slug}/messages/").status_code,
            403,
        )
        self.assertEqual(self._post(slug, "Snooping").status_code, 403)
        # Owner can see it and reply.
        self.client.force_login(self.owner)
        self.assertEqual(
            self.client.get(f"/api/v1/community/channels/{slug}/messages/").status_code,
            200,
        )
        self.assertEqual(self._post(slug, "Owner reply").status_code, 201)

    def test_no_member_to_member_dm_endpoint(self):
        self.client.force_login(self.member)
        response = self.client.get(f"/api/v1/community/channels/direct-{self.other_member.id}/messages/")
        self.assertEqual(response.status_code, 403)

    def test_validation_empty_whitespace_and_over_1000_rejected(self):
        self.client.force_login(self.member)
        self.assertEqual(self._post("general", "").status_code, 400)
        self.assertEqual(self._post("general", "    ").status_code, 400)
        self.assertEqual(self._post("general", "x" * 1001).status_code, 400)
        self.assertEqual(self._post("general", "x" * 1000).status_code, 201)

    def test_duplicate_within_30_seconds_rejected(self):
        self.client.force_login(self.member)
        self.assertEqual(self._post("general", "Same words").status_code, 201)
        response = self._post("general", "Same words")
        self.assertEqual(response.status_code, 400)
        self.assertIn("same message", response.json()["detail"])

    def test_eleventh_message_in_a_minute_rejected_with_friendly_message(self):
        self.client.force_login(self.member)
        for index in range(10):
            self.assertEqual(self._post("general", f"Message number {index}").status_code, 201)
        response = self._post("general", "One too many")
        self.assertEqual(response.status_code, 429)
        self.assertIn("Slow down", response.json()["detail"])

    def test_xss_payload_is_stored_as_plain_text(self):
        self.client.force_login(self.member)
        payload = "<script>alert('x')</script> & hello"
        response = self._post("general", payload)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["body"], payload)
        self.assertEqual(response["Content-Type"].split(";")[0], "application/json")

    # ---- replies, reactions, polling ----

    def test_polling_cursor_returns_only_newer_and_empty_is_tiny(self):
        self.client.force_login(self.member)
        first = self._post("general", "First").json()
        self._post("general", "Second")
        response = self.client.get(
            f"/api/v1/community/channels/general/messages/?after={first['id']}"
        )
        data = response.json()
        self.assertEqual([item["body"] for item in data["results"]], ["Second"])
        last_id = data["results"][-1]["id"]
        empty = self.client.get(
            f"/api/v1/community/channels/general/messages/?after={last_id}"
        ).json()
        self.assertEqual(empty["results"], [])
        self.assertEqual(empty["pinned"], [])
        self.assertFalse(empty["has_more"])

    def test_load_earlier_uses_before_cursor(self):
        self.client.force_login(self.member)
        channel = CommunityChannel.objects.get(slug="general")
        now = timezone.now()
        bulk = [
            CommunityMessage(channel=channel, author=self.member, body=f"Message {i}", created_at=now)
            for i in range(55)
        ]
        created = []
        for item in bulk:
            item.save()
            created.append(item.id)
        ids = created
        latest = self.client.get("/api/v1/community/channels/general/messages/").json()
        self.assertEqual(latest["count"], 50)
        self.assertTrue(latest["has_more"])
        self.assertEqual(latest["results"][0]["id"], ids[5])
        earlier = self.client.get(
            f"/api/v1/community/channels/general/messages/?before={latest['results'][0]['id']}"
        ).json()
        self.assertEqual(earlier["count"], 5)
        self.assertFalse(earlier["has_more"])

    def test_reply_to_is_quoted_and_reactions_toggle(self):
        self.client.force_login(self.member)
        parent = self._post("general", "Original message").json()
        reply = self._post("general", "Replying", reply_to=parent["id"])
        self.assertEqual(reply.status_code, 201)
        self.assertEqual(reply.json()["reply_to_body"], "Original message")
        reaction = self.client.post(
            f"/api/v1/community/messages/{parent['id']}/reactions/",
            data={"emoji": "👍"},
            content_type="application/json",
        )
        self.assertEqual(reaction.json(), {"added": True})
        listing = self.client.get("/api/v1/community/channels/general/messages/").json()
        target = next(m for m in listing["results"] if m["id"] == parent["id"])
        self.assertEqual(target["reactions"][0]["count"], 1)
        self.assertTrue(target["reactions"][0]["reacted"])
        toggled = self.client.post(
            f"/api/v1/community/messages/{parent['id']}/reactions/",
            data={"emoji": "👍"},
            content_type="application/json",
        )
        self.assertEqual(toggled.json(), {"removed": True})
        bad = self.client.post(
            f"/api/v1/community/messages/{parent['id']}/reactions/",
            data={"emoji": "💩"},
            content_type="application/json",
        )
        self.assertEqual(bad.status_code, 400)

    def test_member_cannot_delete_other_members_message(self):
        self.client.force_login(self.member)
        message = self._post("general", "Mine").json()
        self.client.force_login(self.other_member)
        forbidden = self.client.post(f"/api/v1/community/messages/{message['id']}/delete/")
        self.assertEqual(forbidden.status_code, 403)
        self.client.force_login(self.member)
        own = self.client.post(f"/api/v1/community/messages/{message['id']}/delete/")
        self.assertEqual(own.status_code, 200)
        listing = self.client.get("/api/v1/community/channels/general/messages/").json()
        deleted = next(m for m in listing["results"] if m["id"] == message["id"])
        self.assertEqual(deleted["body"], "message removed")

    # ---- moderation ----

    def test_owner_pin_unpin_and_member_forbidden(self):
        self.client.force_login(self.owner)
        message = self._post("general", "Important").json()
        self.client.force_login(self.member)
        self.assertEqual(
            self.client.post(f"/api/v1/community/moderate/pin/{message['id']}/").status_code,
            403,
        )
        self.client.force_login(self.owner)
        self.assertEqual(
            self.client.post(f"/api/v1/community/moderate/pin/{message['id']}/").status_code,
            200,
        )
        listing = self.client.get("/api/v1/community/channels/general/messages/").json()
        self.assertEqual([m["id"] for m in listing["pinned"]], [message["id"]])
        self.assertEqual(
            self.client.post(f"/api/v1/community/moderate/unpin/{message['id']}/").status_code,
            200,
        )

    def test_owner_delete_message_shows_removed(self):
        self.client.force_login(self.member)
        message = self._post("general", "Bad words").json()
        self.client.force_login(self.owner)
        self.assertEqual(
            self.client.post(f"/api/v1/community/moderate/delete/{message['id']}/").status_code,
            200,
        )
        listing = self.client.get("/api/v1/community/channels/general/messages/").json()
        target = next(m for m in listing["results"] if m["id"] == message["id"])
        self.assertEqual(target["body"], "message removed")
        self.assertNotIn("Bad words", str(listing))

    def test_mute_remove_readmit_flow(self):
        self.client.force_login(self.owner)
        mute = self.client.post(
            f"/api/v1/community/moderate/mute/user/{self.member.id}/",
            data={"minutes": 60},
            content_type="application/json",
        )
        self.assertEqual(mute.status_code, 200)
        self.client.force_login(self.member)
        muted = self._post("general", "Can I talk?")
        self.assertEqual(muted.status_code, 403)
        self.assertIn("muted", muted.json()["detail"].lower())
        self.assertTrue(self.client.get("/api/v1/community/status/").json()["muted"])
        self.client.force_login(self.owner)
        self.client.post(f"/api/v1/community/moderate/remove/user/{self.member.id}/")
        self.client.force_login(self.member)
        self.assertEqual(self._post("general", "Still here?").status_code, 403)
        self.assertTrue(self.client.get("/api/v1/community/status/").json()["removed"])
        self.client.force_login(self.owner)
        readmit = self.client.post(
            f"/api/v1/community/moderate/readmit/user/{self.member.id}/"
        )
        self.assertEqual(readmit.status_code, 200)
        self.client.force_login(self.member)
        self.assertEqual(self._post("general", "Back again").status_code, 201)

    def test_report_review_dismiss_and_act(self):
        self.client.force_login(self.member)
        message = self._post("general", "Reported message").json()
        self.client.force_login(self.other_member)
        report = self.client.post(
            f"/api/v1/community/messages/{message['id']}/report/",
            data={"reason": "Spam"},
            content_type="application/json",
        )
        self.assertEqual(report.status_code, 201)
        self.client.force_login(self.owner)
        reports = self.client.get("/api/v1/community/owner/reports/").json()["results"]
        self.assertEqual(len(reports), 1)
        acted = self.client.post(
            f"/api/v1/community/owner/reports/{reports[0]['id']}/",
            data={"action": "act"},
            content_type="application/json",
        )
        self.assertEqual(acted.status_code, 200)
        self.assertIsNotNone(CommunityMessage.objects.get(pk=message["id"]).deleted_at)
        self.assertEqual(MessageReport.objects.get(pk=reports[0]["id"]).status, "ACTED")

    # ---- unread, guidelines, owner tools ----

    def test_unread_counts_and_read_cursor(self):
        self.client.force_login(self.member)
        self._post("general", "Unread one")
        self._post("general", "Unread two")
        channels = self.client.get("/api/v1/community/channels/").json()["results"]
        general = next(c for c in channels if c["slug"] == "general")
        self.assertEqual(general["unread_count"], 2)
        self.assertEqual(self._post("general", "Mine").status_code, 201)
        read = self.client.post(
            "/api/v1/community/channels/general/read/", data={}, content_type="application/json"
        )
        self.assertEqual(read.status_code, 200)
        channels = self.client.get("/api/v1/community/channels/").json()["results"]
        general = next(c for c in channels if c["slug"] == "general")
        self.assertEqual(general["unread_count"], 0)

    def test_guidelines_endpoint_removed_and_status_has_no_guidelines(self):
        self.client.force_login(self.member)
        response = self.client.post("/api/v1/community/guidelines/accept/", data={}, content_type="application/json")
        self.assertEqual(response.status_code, 404)
        status = self.client.get("/api/v1/community/status/").json()
        self.assertNotIn("guidelines_accepted", status)
        self.assertNotIn("warnings", status)

    def test_owner_inbox_members_and_stats(self):
        self.client.force_login(self.member)
        self._post(f"direct-{self.member.id}", "Question one")
        self.client.force_login(self.other_member)
        self._post(f"direct-{self.other_member.id}", "Question two")
        self.client.force_login(self.owner)
        inbox = self.client.get("/api/v1/community/owner/inbox/").json()["results"]
        self.assertNotIn("member_email", inbox[0])
        self.assertEqual(inbox[0]["member_username"], "MemberTwo")
        self.assertEqual(inbox[0]["last_message"], "Question two")
        members = self.client.get("/api/v1/community/owner/members/?search=membertwo").json()["results"]
        self.assertEqual(len(members), 1)
        self.assertNotIn("badges", members[0])
        self.assertNotIn("recently_active", members[0])
        self.assertEqual(self.client.get("/api/v1/community/owner/stats/").status_code, 404)

    def test_owner_tools_reject_normal_members(self):
        self.client.force_login(self.member)
        for path in (
            "/api/v1/community/owner/inbox/",
            "/api/v1/community/owner/reports/",
            "/api/v1/community/owner/members/",
            "/api/v1/community/owner/audit/",
        ):
            self.assertEqual(self.client.get(path).status_code, 403)
