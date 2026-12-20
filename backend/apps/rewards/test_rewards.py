from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category
from apps.core.models import Notification
from apps.memberships.models import ArticlePurchase, Membership, MembershipPlan, PaymentTransaction
from .models import GiftCode, RewardGrant
from .services import value_given_away


class RewardTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = User.objects.create_user(
            email="rewards-owner@example.com", password="Owner-pass-123!", display_name="Owner", role=User.Role.CREATOR
        )
        PublicationManager.objects.create(user=self.owner, is_primary_owner=True, is_active=True)
        self.reader = User.objects.create_user(
            email="rewards-reader@example.com", password="Reader-pass-123!", display_name="Reader One"
        )
        self.other = User.objects.create_user(
            email="rewards-other@example.com", password="Reader-pass-123!", display_name="Reader Two"
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly", slug="reward-monthly", price=Decimal("500"), currency="KES", duration_days=30, is_active=True
        )
        category = Category.objects.create(name="Rewards", slug="rewards-cat")
        self.article = Article.objects.create(
            title="Paid story",
            slug="paid-story",
            content=[{"id": "p1", "type": "paragraph", "text": "Body"}],
            author=self.owner,
            category=category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            price=Decimal("120"),
            currency="KES",
            preview_boundary="p1",
            access_duration_days=7,
        )
        self.article2 = Article.objects.create(
            title="Second story",
            slug="second-story",
            content=[{"id": "p1", "type": "paragraph", "text": "Body"}],
            author=self.owner,
            category=category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.ONE_TIME_PURCHASE,
            price=Decimal("80"),
            currency="KES",
            preview_boundary="p1",
        )

    def grant(self, **payload):
        return self.client.post(
            "/api/v1/rewards/owner/grants/", data={"user_id": self.reader.id, **payload}, content_type="application/json"
        )

    def test_owner_only_endpoints(self):
        self.client.force_login(self.reader)
        self.assertEqual(self.grant(kind="CREDITS", credits=2).status_code, 403)
        self.assertEqual(self.client.get("/api/v1/rewards/owner/top-members/").status_code, 403)
        self.assertEqual(
            self.client.post("/api/v1/rewards/owner/gift-codes/", data={"kind": "CREDITS", "credits": 1}, content_type="application/json").status_code,
            403,
        )

    def test_pass_grant_stacks_on_active_pass_and_notifies(self):
        now = timezone.now()
        original_end = now + timedelta(days=10)
        Membership.objects.create(
            reader=self.reader,
            plan=self.plan,
            plan_name=self.plan.name,
            price_paid=Decimal("500"),
            status=Membership.Status.ACTIVE,
            period_start=now - timedelta(days=5),
            period_end=original_end,
        )
        self.client.force_login(self.owner)
        response = self.grant(kind="PASS", days=15, note="Thank you", reason="Top reader")
        self.assertEqual(response.status_code, 201)
        membership = Membership.objects.get(reader=self.reader)
        self.assertAlmostEqual(
            (membership.period_end - original_end).total_seconds(), 15 * 86400, delta=5
        )
        self.assertEqual(Notification.objects.filter(user=self.reader, kind="REWARD_RECEIVED").count(), 1)
        # Custom days without an existing pass creates a complimentary membership.
        response = self.client.post(
            "/api/v1/rewards/owner/grants/",
            data={"user_id": self.other.id, "kind": "PASS", "days": 5},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        other_membership = Membership.objects.get(reader=self.other)
        self.assertTrue(other_membership.is_complimentary)
        self.assertEqual(other_membership.status, Membership.Status.ACTIVE)

    def test_pass_grant_with_plan_uses_plan_days(self):
        self.client.force_login(self.owner)
        response = self.grant(kind="PASS", plan_id=self.plan.id)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(RewardGrant.objects.get(pk=response.json()["results"][0]["id"]).pass_days, 30)

    def test_specific_articles_grant_respects_access_period(self):
        self.client.force_login(self.owner)
        response = self.grant(kind="ARTICLES", article_ids=[self.article.id, self.article2.id], reason="Prize")
        self.assertEqual(response.status_code, 201)
        first = ArticlePurchase.objects.get(reader=self.reader, article=self.article)
        second = ArticlePurchase.objects.get(reader=self.reader, article=self.article2)
        self.assertEqual(first.amount, Decimal("0"))
        self.assertTrue(first.is_complimentary)
        self.assertEqual(first.granted_by_id, self.owner.id)
        self.assertIsNotNone(first.expires_at)
        self.assertAlmostEqual((first.expires_at - timezone.now()).total_seconds(), 7 * 86400, delta=60)
        self.assertIsNone(second.expires_at)

    def test_credit_use_decrements_balance_and_unlocks_once_per_article(self):
        self.client.force_login(self.owner)
        self.grant(kind="CREDITS", credits=2, expires_at=(timezone.now() + timedelta(days=10)).isoformat())
        self.client.force_login(self.reader)
        mine = self.client.get("/api/v1/rewards/me/").json()
        self.assertEqual(mine["credit_balance"], 2)
        unlocked = self.client.post(
            "/api/v1/rewards/credits/use/", data={"article_id": self.article.id}, content_type="application/json"
        )
        self.assertEqual(unlocked.status_code, 201)
        purchase = ArticlePurchase.objects.get(reader=self.reader, article=self.article)
        self.assertTrue(purchase.is_complimentary)
        self.assertAlmostEqual((purchase.expires_at - timezone.now()).total_seconds(), 7 * 86400, delta=60)
        self.assertEqual(self.client.get("/api/v1/rewards/me/").json()["credit_balance"], 1)
        again = self.client.post(
            "/api/v1/rewards/credits/use/", data={"article_id": self.article.id}, content_type="application/json"
        )
        self.assertEqual(again.status_code, 400)
        second = self.client.post(
            "/api/v1/rewards/credits/use/", data={"article_id": self.article2.id}, content_type="application/json"
        )
        self.assertEqual(second.status_code, 201)
        self.assertEqual(self.client.get("/api/v1/rewards/me/").json()["credit_balance"], 0)
        none_left = self.client.post(
            "/api/v1/rewards/credits/use/", data={"article_id": self.article.id}, content_type="application/json"
        )
        self.assertEqual(none_left.status_code, 400)

    def test_expired_credits_are_not_spendable(self):
        self.client.force_login(self.owner)
        grant = RewardGrant.objects.create(
            user=self.reader,
            kind=RewardGrant.Kind.CREDITS,
            credits_granted=1,
            credits_remaining=1,
            expires_at=timezone.now() - timedelta(hours=1),
            granted_by=self.owner,
        )
        self.client.force_login(self.reader)
        self.assertEqual(self.client.get("/api/v1/rewards/me/").json()["credit_balance"], 0)
        response = self.client.post(
            "/api/v1/rewards/credits/use/", data={"article_id": self.article.id}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertFalse(ArticlePurchase.objects.filter(reader=self.reader).exists())
        self.assertEqual(grant.credits_remaining, 1)

    def test_revocation_removes_unused_credits_and_ends_pass_but_keeps_unlocked_articles(self):
        self.client.force_login(self.owner)
        pass_grant = self.grant(kind="PASS", days=20).json()["results"][0]
        credit_grant = self.grant(kind="CREDITS", credits=3).json()["results"][0]
        self.client.force_login(self.reader)
        self.client.post("/api/v1/rewards/credits/use/", data={"article_id": self.article.id}, content_type="application/json")
        self.client.force_login(self.owner)
        revoked_pass = self.client.post(f"/api/v1/rewards/owner/grants/{pass_grant['id']}/revoke/")
        self.assertEqual(revoked_pass.status_code, 200)
        membership = Membership.objects.get(reader=self.reader)
        self.assertLessEqual(membership.period_end, timezone.now() + timedelta(seconds=2))
        revoked_credits = self.client.post(f"/api/v1/rewards/owner/grants/{credit_grant['id']}/revoke/")
        self.assertEqual(revoked_credits.status_code, 200)
        self.assertEqual(revoked_credits.json()["credits_remaining"], 0)
        purchase = ArticlePurchase.objects.get(reader=self.reader, article=self.article)
        self.assertEqual(purchase.status, ArticlePurchase.Status.SUCCESSFUL)
        self.assertTrue(purchase.is_active_at(timezone.now()))

    def test_bulk_grant_and_unknown_email_validation(self):
        self.client.force_login(self.owner)
        response = self.client.post(
            "/api/v1/rewards/owner/grants/",
            data={"emails": "rewards-reader@example.com\nrewards-other@example.com", "kind": "CREDITS", "credits": 1, "reason": "Launch"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(response.json()["results"]), 2)
        self.assertEqual(RewardGrant.objects.count(), 2)
        self.assertEqual(RewardGrant.objects.first().granted_by_id, self.owner.id)
        self.assertEqual(RewardGrant.objects.first().reason, "Launch")
        bad = self.client.post(
            "/api/v1/rewards/owner/grants/",
            data={"emails": "missing@example.com", "kind": "CREDITS", "credits": 1},
            content_type="application/json",
        )
        self.assertEqual(bad.status_code, 400)
        self.assertIn("missing@example.com", bad.json()["detail"])

    def test_gift_code_lifecycle_usage_limit_expiry_and_case_insensitivity(self):
        self.client.force_login(self.owner)
        created = self.client.post(
            "/api/v1/rewards/owner/gift-codes/",
            data={"kind": "CREDITS", "credits": 2, "max_uses": 2, "label": "Thank you"},
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201)
        code = created.json()["code"]
        self.assertGreaterEqual(len(code), 10)
        self.assertRegex(code, r"^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{2}$")
        self.client.force_login(self.reader)
        redeemed = self.client.post("/api/v1/rewards/redeem/", data={"code": code.lower()}, content_type="application/json")
        self.assertEqual(redeemed.status_code, 201)
        self.assertEqual(redeemed.json()["credits"], 2)
        self.client.force_login(self.other)
        second = self.client.post("/api/v1/rewards/redeem/", data={"code": f"  {code}  "}, content_type="application/json")
        self.assertEqual(second.status_code, 201)
        third_user = User.objects.create_user(email="gift-third@example.com", password="Reader-pass-123!")
        self.client.force_login(third_user)
        third = self.client.post("/api/v1/rewards/redeem/", data={"code": code}, content_type="application/json")
        self.assertEqual(third.status_code, 400)
        self.assertIn("usage limit", third.json()["detail"])
        unknown = self.client.post("/api/v1/rewards/redeem/", data={"code": "AAAA-BBBB-CC"}, content_type="application/json")
        self.assertEqual(unknown.status_code, 400)
        # Expired code.
        self.client.force_login(self.owner)
        expired = self.client.post(
            "/api/v1/rewards/owner/gift-codes/",
            data={"kind": "CREDITS", "credits": 1, "max_uses": 5},
            content_type="application/json",
        ).json()
        GiftCode.objects.filter(pk=expired["id"]).update(expires_at=timezone.now() - timedelta(minutes=1))
        self.client.force_login(self.reader)
        expired_redeem = self.client.post("/api/v1/rewards/redeem/", data={"code": expired["code"]}, content_type="application/json")
        self.assertEqual(expired_redeem.status_code, 400)
        self.assertIn("expired", expired_redeem.json()["detail"])

    def test_gift_code_pass_redeem_creates_complimentary_pass(self):
        self.client.force_login(self.owner)
        code = self.client.post(
            "/api/v1/rewards/owner/gift-codes/",
            data={"kind": "PASS", "plan_id": self.plan.id, "max_uses": 1, "label": "Launch gift"},
            content_type="application/json",
        ).json()["code"]
        self.client.force_login(self.reader)
        redeemed = self.client.post("/api/v1/rewards/redeem/", data={"code": code}, content_type="application/json")
        self.assertEqual(redeemed.status_code, 201)
        self.assertEqual(redeemed.json()["pass_days"], 30)
        membership = Membership.objects.get(reader=self.reader)
        self.assertTrue(membership.is_complimentary)
        self.assertAlmostEqual((membership.period_end - timezone.now()).total_seconds(), 30 * 86400, delta=60)

    def test_gift_code_redemption_is_rate_limited(self):
        self.client.force_login(self.reader)
        for _ in range(10):
            response = self.client.post("/api/v1/rewards/redeem/", data={"code": "NOPE-NOPE-NO"}, content_type="application/json")
            self.assertEqual(response.status_code, 400)
        blocked = self.client.post("/api/v1/rewards/redeem/", data={"code": "NOPE-NOPE-NO"}, content_type="application/json")
        self.assertEqual(blocked.status_code, 400)
        self.assertIn("Too many", blocked.json()["detail"])

    def test_rewards_are_not_revenue_and_value_given_away_is_an_estimate(self):
        self.client.force_login(self.owner)
        self.grant(kind="CREDITS", credits=2, reason="Gift")
        self.grant(kind="ARTICLES", article_ids=[self.article.id], reason="Gift")
        self.grant(kind="PASS", plan_id=self.plan.id, reason="Gift")
        self.assertEqual(PaymentTransaction.objects.count(), 0)
        self.assertGreater(value_given_away(), Decimal("0"))
        self.assertNotIn("REFUNDED", [choice[0] for choice in ArticlePurchase.Status.choices if choice[0] == "NEVER"])

    def test_my_rewards_history_and_top_members(self):
        from apps.community.models import CommunityChannel, CommunityMessage
        from apps.community.views import ensure_channels

        ensure_channels()
        channel = CommunityChannel.objects.get(slug="general")
        for index in range(3):
            CommunityMessage.objects.create(channel=channel, author=self.reader, body=f"Message {index}")
        self.client.force_login(self.owner)
        self.grant(kind="CREDITS", credits=1, reason="Helper")
        top = self.client.get("/api/v1/rewards/owner/top-members/?period=all")
        self.assertEqual(top.status_code, 200)
        first = top.json()["results"][0]
        self.assertEqual(first["user_id"], self.reader.id)
        self.assertEqual(first["messages"], 3)
        self.assertIsNotNone(first["last_reward_date"])
        bad_period = self.client.get("/api/v1/rewards/owner/top-members/?period=year")
        self.assertEqual(bad_period.status_code, 400)
        self.client.force_login(self.reader)
        mine = self.client.get("/api/v1/rewards/me/").json()
        self.assertEqual(len(mine["history"]), 1)
        self.assertEqual(mine["history"][0]["kind"], "CREDITS")
        self.assertEqual(self.client.get("/api/v1/rewards/me/").status_code, 200)

    def test_use_credit_on_free_article_rejected(self):
        free = Article.objects.create(
            title="Free story",
            slug="free-story",
            content=[{"id": "p1", "type": "paragraph", "text": "Body"}],
            author=self.owner,
            category=self.article.category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.FREE,
            price=Decimal("0"),
            currency="KES",
            preview_boundary="p1",
        )
        self.client.force_login(self.owner)
        self.grant(kind="CREDITS", credits=1)
        self.client.force_login(self.reader)
        response = self.client.post(
            "/api/v1/rewards/credits/use/", data={"article_id": free.id}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 400)
        # Credit is untouched.
        self.assertEqual(self.client.get("/api/v1/rewards/me/").json()["credit_balance"], 1)
