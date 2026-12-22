from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.memberships.models import Membership, MembershipPlan
from .models import GiftCode, RewardGrant


class StreamlinedRewardTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = User.objects.create_user(
            email="p9-owner@example.com",
            password="Owner-pass-123!",
            display_name="Owner",
            username="p9_owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="p9-reader@example.com",
            password="Reader-pass-123!",
            display_name="Reader One",
            username="p9_reader",
        )
        self.other = User.objects.create_user(
            email="p9-other@example.com",
            password="Reader-pass-123!",
            display_name="Reader Two",
            username="p9_other",
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly",
            slug="p9-monthly",
            price=Decimal("500"),
            currency="KES",
            duration_days=30,
            is_active=True,
        )

    def test_reward_by_usernames_including_several_readers(self):
        self.client.force_login(self.owner)
        response = self.client.post(
            "/api/v1/rewards/owner/grants/",
            data={
                "usernames": ["@p9_reader", "p9_other"],
                "kind": "PASS",
                "days": 7,
                "note": "Thank you",
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(len(response.json()["results"]), 2)
        self.assertEqual(
            RewardGrant.objects.filter(kind=RewardGrant.Kind.PASS, pass_days=7).count(),
            2,
        )
        self.assertTrue(
            Membership.objects.filter(reader=self.reader, is_complimentary=True).exists()
        )

    def test_custom_code_uniqueness_and_case_insensitive(self):
        self.client.force_login(self.owner)
        created = self.client.post(
            "/api/v1/rewards/owner/gift-codes/",
            data={"kind": "PASS", "days": 7, "max_uses": 5, "custom_code": "thanks2026"},
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(created.json()["code"], "THANKS2026")
        duplicate = self.client.post(
            "/api/v1/rewards/owner/gift-codes/",
            data={"kind": "PASS", "days": 7, "custom_code": "Thanks2026"},
            content_type="application/json",
        )
        self.assertEqual(duplicate.status_code, 400)
        self.assertIn("already in use", duplicate.json()["detail"])
        invalid = self.client.post(
            "/api/v1/rewards/owner/gift-codes/",
            data={"kind": "PASS", "days": 7, "custom_code": "no spaces!"},
            content_type="application/json",
        )
        self.assertEqual(invalid.status_code, 400)

    def test_one_use_per_person_per_code_and_friendly_message(self):
        code = GiftCode.objects.create(
            code="THANKS100",
            kind=GiftCode.Kind.PASS,
            pass_days=7,
            max_uses=10,
            created_by=self.owner,
        )
        self.client.force_login(self.reader)
        first = self.client.post(
            "/api/v1/rewards/redeem/",
            data={"code": "thanks100"},
            content_type="application/json",
        )
        self.assertEqual(first.status_code, 201, first.content)
        self.assertEqual(
            first.json()["detail"],
            "Code applied: you received 7 days of membership.",
        )
        second = self.client.post(
            "/api/v1/rewards/redeem/",
            data={"code": "THANKS100"},
            content_type="application/json",
        )
        self.assertEqual(second.status_code, 400)
        self.assertIn("already used", second.json()["detail"])
        code.refresh_from_db()
        self.assertEqual(code.used_count, 1)

        self.client.force_login(self.other)
        other = self.client.post(
            "/api/v1/rewards/redeem/",
            data={"code": "THANKS100"},
            content_type="application/json",
        )
        self.assertEqual(other.status_code, 201, other.content)
        code.refresh_from_db()
        self.assertEqual(code.used_count, 2)

    def test_code_days_stack_on_active_pass(self):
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
        GiftCode.objects.create(
            code="STACK7",
            kind=GiftCode.Kind.PASS,
            pass_days=7,
            max_uses=1,
            created_by=self.owner,
        )
        self.client.force_login(self.reader)
        response = self.client.post(
            "/api/v1/rewards/redeem/",
            data={"code": "stack7"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        membership = Membership.objects.get(reader=self.reader)
        self.assertAlmostEqual(
            (membership.period_end - original_end).total_seconds(),
            7 * 86400,
            delta=5,
        )

    def test_credit_code_message_and_owner_history_fields(self):
        self.client.force_login(self.owner)
        created = self.client.post(
            "/api/v1/rewards/owner/gift-codes/",
            data={"kind": "CREDITS", "credits": 3, "max_uses": 2, "label": "Gift"},
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201, created.content)
        code = created.json()["code"]
        self.client.force_login(self.reader)
        redeemed = self.client.post(
            "/api/v1/rewards/redeem/",
            data={"code": code.lower()},
            content_type="application/json",
        )
        self.assertEqual(redeemed.status_code, 201, redeemed.content)
        self.assertEqual(
            redeemed.json()["detail"],
            "Code applied: you received 3 free article credits.",
        )
        self.client.force_login(self.owner)
        self.client.post(
            "/api/v1/rewards/owner/grants/",
            data={"usernames": ["p9_reader"], "kind": "CREDITS", "credits": 1},
            content_type="application/json",
        )
        history = self.client.get("/api/v1/rewards/owner/grants/").json()["results"]
        self.assertEqual(len(history), 2)
        code_row = next(row for row in history if "Gift code" in row["reason"])
        direct_row = next(row for row in history if "Gift code" not in row["reason"])
        self.assertEqual(code_row["user_username"], "p9_reader")
        self.assertEqual(code_row["granted_by"], "Gift code")
        self.assertEqual(code_row["credits_granted"], 3)
        self.assertEqual(direct_row["granted_by"], "@p9_owner")

    def test_owner_only_grants_and_codes(self):
        self.client.force_login(self.reader)
        self.assertEqual(
            self.client.get("/api/v1/rewards/owner/grants/").status_code, 403
        )
        self.assertEqual(
            self.client.post(
                "/api/v1/rewards/owner/gift-codes/",
                data={"kind": "CREDITS", "credits": 1},
                content_type="application/json",
            ).status_code,
            403,
        )
