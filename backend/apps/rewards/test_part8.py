from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category
from apps.core.models import Notification
from apps.memberships.models import Membership, MembershipPlan
from apps.rewards.models import RewardGrant
from apps.rewards.services import grant_reward, revoke_grant


class Part8RewardsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = User.objects.create_user(
            email="p8-owner@example.com",
            password="Owner-pass-123!",
            username="p8_owner",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(user=self.owner, is_primary_owner=True, is_active=True)
        self.reader = User.objects.create_user(
            email="p8-reader@example.com",
            password="Reader-pass-123!",
            username="p8_reader",
            display_name="Amina Wanjiku",
            role=User.Role.READER,
        )
        self.other = User.objects.create_user(
            email="p8-other@example.com",
            password="Reader-pass-123!",
            username="p8_other",
            display_name="Brian Otieno",
            role=User.Role.READER,
        )
        self.member = User.objects.create_user(
            email="p8-member@example.com",
            password="Reader-pass-123!",
            username="p8_member",
            display_name="Cynthia Mwikali",
            role=User.Role.READER,
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly Pass",
            slug="p8-monthly",
            price=Decimal("500"),
            currency="KES",
            duration_days=30,
            is_active=True,
        )
        now = timezone.now()
        Membership.objects.create(
            reader=self.member,
            plan=self.plan,
            plan_name=self.plan.name,
            price_paid=Decimal("500"),
            duration_days=30,
            status=Membership.Status.ACTIVE,
            period_start=now - timedelta(days=2),
            period_end=now + timedelta(days=28),
        )

    def _grant_days_ago(self, actor, user, grant, days_ago):
        RewardGrant.objects.filter(pk=grant.id).update(created_at=timezone.now() - timedelta(days=days_ago))

    def test_owner_only(self):
        self.client.force_login(self.reader)
        self.assertEqual(self.client.get("/api/v1/rewards/owner/readers/").status_code, 403)

    def test_readers_overview_statuses_filters_search_and_30_day_warning(self):
        recent = grant_reward(self.reader, self.owner, "PASS", days=30)
        self._grant_days_ago(self.owner, self.reader, recent, 12)
        old = grant_reward(self.other, self.owner, "CREDITS", credits=2)
        self._grant_days_ago(self.owner, self.other, old, 45)
        self.client.force_login(self.owner)

        data = self.client.get("/api/v1/rewards/owner/readers/").json()
        self.assertEqual(data["count"], 3)
        rows = {row["username"]: row for row in data["results"]}
        self.assertTrue(rows["p8_reader"]["rewarded"])
        self.assertEqual(rows["p8_reader"]["last_reward_label"], "30 membership days")
        self.assertTrue(rows["p8_reader"]["recent_reward"])
        self.assertEqual(rows["p8_reader"]["days_since_last_reward"], 12)
        self.assertTrue(rows["p8_reader"]["is_member"])
        self.assertFalse(rows["p8_other"]["is_member"])
        self.assertTrue(rows["p8_member"]["is_member"])
        self.assertFalse(rows["p8_member"]["rewarded"])
        self.assertFalse(rows["p8_other"]["recent_reward"])

        not_rewarded = self.client.get("/api/v1/rewards/owner/readers/?filter=not_rewarded").json()
        self.assertEqual([row["username"] for row in not_rewarded["results"]], ["p8_member"])
        rewarded = self.client.get("/api/v1/rewards/owner/readers/?filter=rewarded").json()
        self.assertEqual({row["username"] for row in rewarded["results"]}, {"p8_reader", "p8_other"})
        members = self.client.get("/api/v1/rewards/owner/readers/?filter=members_only").json()
        self.assertEqual({row["username"] for row in members["results"]}, {"p8_member", "p8_reader"})
        searched = self.client.get("/api/v1/rewards/owner/readers/?search=@amina").json()
        self.assertEqual([row["username"] for row in searched["results"]], ["p8_reader"])
        self.assertEqual(
            self.client.get("/api/v1/rewards/owner/readers/?filter=nope").status_code, 400
        )

    def test_history_status_labels_for_active_used_up_expired_and_revoked(self):
        active = grant_reward(self.reader, self.owner, "CREDITS", credits=2)
        used_up = grant_reward(self.reader, self.owner, "CREDITS", credits=1)
        RewardGrant.objects.filter(pk=used_up.id).update(credits_remaining=0)
        expired = grant_reward(self.reader, self.owner, "CREDITS", credits=3, expires_at=timezone.now() + timedelta(days=1))
        RewardGrant.objects.filter(pk=expired.id).update(expires_at=timezone.now() - timedelta(days=1))
        revoked = grant_reward(self.other, self.owner, "CREDITS", credits=4)
        revoke_grant(revoked, self.owner)
        self.client.force_login(self.owner)
        rows = self.client.get("/api/v1/rewards/owner/grants/").json()["results"]
        statuses = {row["id"]: row["status"] for row in rows}
        self.assertEqual(statuses[active.id], "ACTIVE")
        self.assertEqual(statuses[used_up.id], "USED_UP")
        self.assertEqual(statuses[expired.id], "EXPIRED")
        self.assertEqual(statuses[revoked.id], "REVOKED")

    def test_rewards_apply_immediately_and_notify(self):
        now = timezone.now()
        grant_reward(self.reader, self.owner, "PASS", days=10)
        pass_grant = RewardGrant.objects.filter(user=self.reader, kind=RewardGrant.Kind.PASS).first()
        membership = Membership.objects.get(pk=pass_grant.membership_id)
        self.assertTrue(membership.is_complimentary)
        self.assertAlmostEqual((membership.period_end - now).total_seconds(), 10 * 86400, delta=60)

        grant_reward(self.reader, self.owner, "CREDITS", credits=3)
        self.client.force_login(self.reader)
        mine = self.client.get("/api/v1/rewards/me/").json()
        self.assertEqual(mine["credit_balance"], 3)
        self.assertEqual(len(mine["history"]), 2)
        self.assertTrue(all(item["status"] == "ACTIVE" for item in mine["history"]))
        self.assertEqual(
            Notification.objects.filter(user=self.reader, kind="REWARD_RECEIVED").count(), 2
        )

    def test_paid_article_filter(self):
        category = Category.objects.create(name="Essays", slug="p8-essays")
        Article.objects.create(
            title="Paid essay",
            slug="p8-paid-essay",
            content=[{"id": "p1", "type": "paragraph", "text": "Body"}],
            author=self.owner,
            category=category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.PAID,
            price=Decimal("100"),
            currency="KES",
            preview_boundary="p1",
        )
        Article.objects.create(
            title="Free essay",
            slug="p8-free-essay",
            content=[{"id": "p1", "type": "paragraph", "text": "Body"}],
            author=self.owner,
            category=category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.FREE,
            price=Decimal("0"),
            currency="KES",
            preview_boundary="p1",
        )
        paid = self.client.get("/api/v1/articles/?access=paid").json()
        self.assertEqual([row["slug"] for row in paid["results"]], ["p8-paid-essay"])
        self.assertEqual(self.client.get("/api/v1/articles/?access=wrong").status_code, 400)
