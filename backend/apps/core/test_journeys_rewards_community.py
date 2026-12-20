"""End-to-end journey tests: rewards, gift codes and community."""
import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.community.models import CommunityChannel, CommunityMessage
from apps.core.models import Notification
from apps.memberships.models import ArticlePurchase, Membership, MembershipPlan, PaymentTransaction
from apps.rewards.models import GiftCode, RewardGrant

from .test_journeys_commerce import PAYSTACK_TEST, CommerceBase, FakePaystackResponse


class RewardsJourneyTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()
        self.owner = User.objects.create_user(
            email="rewards-owner@example.com",
            password="Owner-pass-123!",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="rewards-reader@example.com",
            password="Reader-pass-123!",
            display_name="Reader One",
        )
        self.other = User.objects.create_user(
            email="rewards-other@example.com",
            password="Reader-pass-123!",
            display_name="Reader Two",
        )
        self.third = User.objects.create_user(
            email="rewards-third@example.com", password="Reader-pass-123!"
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly", slug="reward-monthly", price=Decimal("500"),
            currency="KES", duration_days=30, is_active=True,
        )
        from apps.articles.models import Article, Category

        category = Category.objects.create(name="Rewards", slug="rewards-journey")
        self.article = Article.objects.create(
            title="Reward story",
            slug="reward-story",
            content=[
                {"id": "p1", "type": "paragraph", "text": "Preview."},
                {"id": "p2", "type": "paragraph", "text": "Paid body."},
            ],
            author=self.owner,
            category=category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            price=Decimal("120"),
            currency="KES",
            preview_boundary="p1",
        )

    def grant(self, **payload):
        return self.client.post(
            "/api/v1/rewards/owner/grants/",
            {"user_id": self.reader.id, **payload},
            content_type="application/json",
        )

    def test_free_pass_credits_spend_once_revoke_and_no_revenue(self):
        self.client.force_login(self.owner)
        pass_grant = self.grant(kind="PASS", days=7).json()["results"][0]
        self.assertTrue(
            Membership.objects.filter(reader=self.reader, status=Membership.Status.ACTIVE).exists()
        )
        credits = self.grant(kind="CREDITS", credits=1, reason="Thanks").json()["results"][0]

        self.client.force_login(self.reader)
        self.assertEqual(self.client.get("/api/v1/rewards/me/").json()["credit_balance"], 1)
        used = self.client.post(
            "/api/v1/rewards/credits/use/",
            {"article_id": self.article.id},
            content_type="application/json",
        )
        self.assertEqual(used.status_code, 201, used.content)
        again = self.client.post(
            "/api/v1/rewards/credits/use/",
            {"article_id": self.article.id},
            content_type="application/json",
        )
        self.assertEqual(again.status_code, 400)
        self.assertTrue(self.article.has_full_content_access(self.reader))
        purchase = ArticlePurchase.objects.get(reader=self.reader, article=self.article)
        self.assertTrue(purchase.is_complimentary)
        self.assertEqual(purchase.amount, Decimal("0"))

        # Revoke pass and unused credits; unlocked article stays.
        self.client.force_login(self.owner)
        self.assertEqual(
            self.client.post(f"/api/v1/rewards/owner/grants/{pass_grant['id']}/revoke/").status_code,
            200,
        )
        self.assertFalse(
            Membership.objects.filter(
                reader=self.reader, status=Membership.Status.ACTIVE,
                period_end__gt=timezone.now(),
            ).exists()
        )
        self.assertEqual(
            self.client.post(f"/api/v1/rewards/owner/grants/{credits['id']}/revoke/").status_code,
            200,
        )
        self.assertTrue(self.article.has_full_content_access(self.reader))

        # Complimentary access never appears in revenue.
        finance = self.client.get("/api/v1/studio/finance/?range=30d").json()
        self.assertEqual(finance["range_total"], "0.00")
        self.assertEqual(PaymentTransaction.objects.count(), 0)

    def test_gift_code_lifecycle_limits_expiry_case_and_rate_limit(self):
        self.client.force_login(self.owner)
        created = self.client.post(
            "/api/v1/rewards/owner/gift-codes/",
            {"kind": "CREDITS", "credits": 2, "max_uses": 1, "label": "Thank you"},
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201)
        code = created.json()["code"]
        self.client.force_login(self.reader)
        redeemed = self.client.post(
            "/api/v1/rewards/redeem/", {"code": code.lower()}, content_type="application/json"
        )
        self.assertEqual(redeemed.status_code, 201, redeemed.content)
        self.assertEqual(redeemed.json()["credits"], 2)
        self.client.force_login(self.other)
        over_limit = self.client.post(
            "/api/v1/rewards/redeem/", {"code": code}, content_type="application/json"
        )
        self.assertEqual(over_limit.status_code, 400)
        self.assertIn("usage limit", over_limit.json()["detail"].lower())

        expired = GiftCode.objects.get(pk=created.json()["id"])
        self.client.force_login(self.owner)
        second = self.client.post(
            "/api/v1/rewards/owner/gift-codes/",
            {"kind": "CREDITS", "credits": 1, "max_uses": 5},
            content_type="application/json",
        ).json()
        GiftCode.objects.filter(pk=second["id"]).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )
        self.client.force_login(self.other)
        expired_response = self.client.post(
            "/api/v1/rewards/redeem/", {"code": second["code"]}, content_type="application/json"
        )
        self.assertEqual(expired_response.status_code, 400)
        self.assertIn("expired", expired_response.json()["detail"].lower())

        # Rate limit after repeated invalid attempts.
        cache.clear()
        self.client.force_login(self.third)
        for _ in range(10):
            bad = self.client.post(
                "/api/v1/rewards/redeem/",
                {"code": "AAAA-BBBB-CC"},
                content_type="application/json",
            )
            self.assertEqual(bad.status_code, 400)
        blocked = self.client.post(
            "/api/v1/rewards/redeem/", {"code": "AAAA-BBBB-CC"}, content_type="application/json"
        )
        self.assertEqual(blocked.status_code, 400)
        self.assertIn("Too many", blocked.json()["detail"])
        self.assertEqual(expired.pk, created.json()["id"])


class CommunityJourneyTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()
        self.owner = User.objects.create_user(
            email="comm-owner@example.com", password="Owner-pass-123!", role=User.Role.CREATOR
        )
        PublicationManager.objects.create(user=self.owner, is_primary_owner=True, is_active=True)
        self.staff = User.objects.create_user(
            email="comm-staff@example.com", password="Owner-pass-123!", role=User.Role.CREATOR
        )
        PublicationManager.objects.create(user=self.staff, is_primary_owner=False, is_active=True)
        self.other_staff = User.objects.create_user(
            email="comm-staff2@example.com", password="Owner-pass-123!", role=User.Role.CREATOR
        )
        PublicationManager.objects.create(
            user=self.other_staff, is_primary_owner=False, is_active=True
        )
        self.member = User.objects.create_user(
            email="comm-member@example.com", password="Reader-pass-123!", display_name="Member One"
        )
        self.other = User.objects.create_user(
            email="comm-other@example.com", password="Reader-pass-123!", display_name="Member Two"
        )
        self.outsider = User.objects.create_user(
            email="comm-outsider@example.com", password="Reader-pass-123!"
        )
        self.plan = MembershipPlan.objects.create(
            name="Pass", slug="comm-pass", price=Decimal("500"), currency="KES",
            duration_days=30, is_active=True,
        )
        now = timezone.now()
        for user in (self.member, self.other, self.staff, self.other_staff):
            Membership.objects.create(
                reader=user,
                plan=self.plan,
                plan_name=self.plan.name,
                price_paid=self.plan.price,
                status=Membership.Status.ACTIVE,
                period_start=now - timedelta(days=1),
                period_end=now + timedelta(days=20),
            )
        from apps.articles.models import Article, Category

        self.category = Category.objects.create(name="Comm", slug="comm-journey")
        self.article = Article.objects.create(
            title="Member library story",
            slug="member-library-story",
            content=[
                {"id": "p1", "type": "paragraph", "text": "Preview."},
                {"id": "p2", "type": "paragraph", "text": "Library paid body."},
            ],
            author=self.owner,
            category=self.category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            price=Decimal("200"),
            currency="KES",
            preview_boundary="p1",
        )

    def post_message(self, body, **extra):
        return self.client.post(
            "/api/v1/community/channels/general/messages/",
            {"body": body, **extra},
            content_type="application/json",
        )

    def test_non_member_gets_403_with_no_content_and_member_posts_replies_reacts_mentions(self):
        self.client.force_login(self.outsider)
        blocked = self.client.get("/api/v1/community/channels/")
        self.assertEqual(blocked.status_code, 403)
        self.assertNotIn("general", blocked.content.decode().lower())
        self.assertEqual(
            self.client.get("/api/v1/community/channels/general/messages/").status_code, 403
        )

        self.client.force_login(self.member)
        posted = self.post_message("Hello @Member Two", mentions=[self.other.id])
        self.assertEqual(posted.status_code, 201, posted.content)
        message = posted.json()
        self.assertEqual(Notification.objects.filter(user=self.other, kind="MENTIONED").count(), 1)
        self.assertEqual(Notification.objects.filter(user=self.outsider).count(), 0)

        reply = self.post_message("Replying to you", reply_to=message["id"])
        self.assertEqual(reply.status_code, 201)
        self.assertEqual(reply.json()["reply_to_body"], "Hello @Member Two")

        reacted = self.client.post(
            f"/api/v1/community/messages/{message['id']}/reactions/",
            {"emoji": "👍"},
            content_type="application/json",
        )
        self.assertEqual(reacted.status_code, 200)
        self.assertEqual(reacted.json(), {"added": True})

    def test_owner_creates_channel_and_changes_settings(self):
        self.client.force_login(self.owner)
        created = self.client.post(
            "/api/v1/community/owner/channels/",
            {"name": "Book Club", "description": "Monthly reads"},
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201, created.content)
        self.assertTrue(CommunityChannel.objects.filter(slug="book-club").exists())
        changed = self.client.patch(
            "/api/v1/community/settings/",
            {"name": "The Reading Room"},
            content_type="application/json",
        )
        self.assertEqual(changed.status_code, 200, changed.content)
        self.assertEqual(changed.json()["name"], "The Reading Room")

    def test_staff_moderator_can_mute_delete_but_not_settings_money_rewards_or_staff(self):
        self.client.force_login(self.member)
        message = self.post_message("Reported message").json()

        self.client.force_login(self.staff)
        deleted = self.client.post(
            f"/api/v1/community/moderate/delete/{message['id']}/",
            {"reason": "Off topic"},
            content_type="application/json",
        )
        self.assertEqual(deleted.status_code, 200)
        self.assertIsNotNone(CommunityMessage.objects.get(pk=message["id"]).deleted_at)
        muted = self.client.post(
            f"/api/v1/community/moderate/mute/user/{self.member.id}/",
            {"minutes": 10, "reason": "Cool off"},
            content_type="application/json",
        )
        self.assertEqual(muted.status_code, 200)

        # Staff cannot change settings, channels, house rules.
        self.assertEqual(
            self.client.patch(
                "/api/v1/community/settings/", {"name": "Hacked"}, content_type="application/json"
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/v1/community/owner/channels/",
                {"name": "Staff channel"},
                content_type="application/json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.patch(
                "/api/v1/community/house-rules/", {"body": "Mine"}, content_type="application/json"
            ).status_code,
            403,
        )
        # Staff cannot touch rewards, money, or other staff.
        self.assertEqual(
            self.client.post(
                "/api/v1/rewards/owner/grants/",
                {"user_id": self.reader_id(), "kind": "CREDITS", "credits": 1},
                content_type="application/json",
            ).status_code,
            403,
        )
        self.assertEqual(self.client.get("/api/v1/studio/finance/").status_code, 403)
        self.assertEqual(
            self.client.post(
                f"/api/v1/community/moderate/mute/user/{self.other_staff.id}/",
                {"minutes": 10},
                content_type="application/json",
            ).status_code,
            403,
        )

    def reader_id(self):
        return self.member.id

    def test_removed_member_keeps_pass_and_library(self):
        self.client.force_login(self.owner)
        granted = self.client.post(
            f"/api/v1/studio/readers/{self.member.id}/complimentary/article/",
            {"article_id": self.article.id},
            content_type="application/json",
        )
        self.assertEqual(granted.status_code, 201, granted.content)
        removed = self.client.post(
            f"/api/v1/community/moderate/remove/user/{self.member.id}/",
            {},
            content_type="application/json",
        )
        self.assertEqual(removed.status_code, 200, removed.content)

        self.client.force_login(self.member)
        self.assertEqual(self.client.get("/api/v1/community/channels/").status_code, 403)
        self.assertTrue(
            Membership.objects.filter(
                reader=self.member, status=Membership.Status.ACTIVE,
                period_end__gt=timezone.now(),
            ).exists()
        )
        article = self.client.get("/api/v1/articles/member-library-story/")
        self.assertEqual(article.status_code, 200)
        self.assertTrue(article.json()["has_full_content_access"])
        self.assertIn("Library paid body.", json.dumps(article.json()["content"]))

    def test_private_message_the_creator_thread_isolation(self):
        self.client.force_login(self.member)
        own = self.client.post(
            f"/api/v1/community/channels/direct-{self.member.id}/messages/",
            {"body": "Private note for the creator"},
            content_type="application/json",
        )
        self.assertEqual(own.status_code, 201, own.content)

        self.client.force_login(self.other)
        self.assertEqual(
            self.client.get(f"/api/v1/community/channels/direct-{self.member.id}/messages/").status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                f"/api/v1/community/channels/direct-{self.member.id}/messages/",
                {"body": "Snooping"},
                content_type="application/json",
            ).status_code,
            403,
        )
        # Other member only sees own thread listing, not member's thread.
        channels = self.client.get("/api/v1/community/channels/").json()["results"]
        slugs = [row["slug"] for row in channels]
        self.assertIn(f"direct-{self.other.id}", slugs)
        self.assertNotIn(f"direct-{self.member.id}", slugs)

        self.client.force_login(self.owner)
        inbox = self.client.get("/api/v1/community/owner/inbox/")
        self.assertEqual(inbox.status_code, 200)
        self.assertTrue(any(row["channel_slug"] == f"direct-{self.member.id}" for row in inbox.json()["results"]))
