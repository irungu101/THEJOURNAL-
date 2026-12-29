from datetime import timedelta
from decimal import Decimal

from django.db import connection
from django.test import Client, TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.accounts.models import (
    AccountModerationAuditLog,
    PublicationManager,
    User,
)
from apps.articles.models import Article, Category
from apps.events.models import Event, EventTicketOrder, TicketType
from apps.memberships.models import (
    ArticlePurchase,
    Membership,
    MembershipPlan,
    PaymentTransaction,
)
from apps.products.models import Product, ProductOrder


class AccountsTestBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_superuser(
            email="owner-c@example.test",
            password="Owner-password-123!",
            display_name="Owner Account",
            username="owneracct",
        )
        cls.staff = User.objects.create_user(
            email="staff-c@example.test",
            password="Staff-password-123!",
            display_name="Staff Member",
            username="staffacct",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=cls.staff, is_primary_owner=False, is_active=True
        )
        cls.reader = User.objects.create_user(
            email="reader-c@example.test",
            password="Reader-password-123!",
            display_name="Reader One",
            username="readerone",
            role=User.Role.READER,
        )
        cls.member = User.objects.create_user(
            email="member-c@example.test",
            password="Member-password-123!",
            display_name="Member One",
            username="memberone",
            role=User.Role.READER,
        )
        cls.suspended = User.objects.create_user(
            email="suspended-c@example.test",
            password="Suspended-password-123!",
            display_name="Suspended One",
            username="suspendedone",
            role=User.Role.READER,
            banned_at=timezone.now(),
            banned_reason="Spam",
        )
        cls.plan = MembershipPlan.objects.create(
            name="Monthly pass",
            slug="monthly-c",
            price=Decimal("500"),
            currency="KES",
            duration_days=30,
            is_active=True,
        )
        now = timezone.now()
        cls.pass_row = Membership.objects.create(
            reader=cls.member,
            plan=cls.plan,
            plan_name=cls.plan.name,
            price_paid=Decimal("500"),
            status=Membership.Status.ACTIVE,
            period_start=now - timedelta(days=1),
            period_end=now + timedelta(days=20),
        )

    def login(self, user):
        client = Client()
        client.force_login(user)
        return client


class AccountsListTests(AccountsTestBase):
    def test_owner_sees_every_account_with_filters_and_pagination(self):
        client = self.login(self.owner)
        response = client.get("/api/v1/studio/accounts/")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["count"], 5)
        emails = {row["email"] for row in data["results"]}
        self.assertEqual(
            emails,
            {
                self.owner.email,
                self.staff.email,
                self.reader.email,
                self.member.email,
                self.suspended.email,
            },
        )
        row = next(r for r in data["results"] if r["id"] == self.member.id)
        self.assertEqual(row["account_type"], "Member")
        self.assertIn("last_login", row)
        self.assertEqual(row["username"], "memberone")

        members = client.get("/api/v1/studio/accounts/?filter=members").json()
        self.assertEqual([r["id"] for r in members["results"]], [self.member.id])
        not_members = client.get(
            "/api/v1/studio/accounts/?filter=not_members&page_size=100"
        ).json()
        self.assertNotIn(self.member.id, [r["id"] for r in not_members["results"]])
        suspended = client.get(
            "/api/v1/studio/accounts/?filter=suspended"
        ).json()
        self.assertEqual(
            [r["id"] for r in suspended["results"]], [self.suspended.id]
        )
        staff = client.get("/api/v1/studio/accounts/?filter=staff").json()
        self.assertEqual(
            {r["id"] for r in staff["results"]}, {self.owner.id, self.staff.id}
        )

        by_name = client.get("/api/v1/studio/accounts/?search=Member%20One").json()
        self.assertEqual([r["id"] for r in by_name["results"]], [self.member.id])
        by_username = client.get("/api/v1/studio/accounts/?search=@readerone").json()
        self.assertEqual([r["id"] for r in by_username["results"]], [self.reader.id])
        by_email = client.get(
            "/api/v1/studio/accounts/?search=staff-c@"
        ).json()
        self.assertEqual([r["id"] for r in by_email["results"]], [self.staff.id])

        sorted_by_pass = client.get(
            "/api/v1/studio/accounts/?sort=pass_expiry"
        ).json()
        self.assertEqual(sorted_by_pass["results"][0]["id"], self.member.id)
        sorted_by_name = client.get(
            "/api/v1/studio/accounts/?sort=name"
        ).json()
        self.assertEqual(
            sorted_by_name["results"][0]["display_name"], "Member One"
        )

        page = client.get("/api/v1/studio/accounts/?page_size=2&page=2").json()
        self.assertEqual(page["count"], 5)
        self.assertEqual(len(page["results"]), 2)

        long_search = "a" * 150
        self.assertEqual(
            client.get(f"/api/v1/studio/accounts/?search={long_search}").status_code,
            200,
        )
        self.assertEqual(
            client.get("/api/v1/studio/accounts/?filter=nope").status_code, 400
        )
        self.assertEqual(
            client.get("/api/v1/studio/accounts/?sort=nope").status_code, 400
        )

    def test_accounts_list_is_owner_only(self):
        for user in (self.staff, self.reader):
            self.assertEqual(
                self.login(user).get("/api/v1/studio/accounts/").status_code, 403
            )
        self.assertEqual(Client().get("/api/v1/studio/accounts/").status_code, 403)

    def test_accounts_list_query_count_does_not_grow_with_accounts(self):
        client = self.login(self.owner)
        # Warm the session so the measured requests have the same baseline.
        self.assertEqual(
            client.get("/api/v1/studio/accounts/").status_code, 200
        )
        with CaptureQueriesContext(connection) as first:
            self.assertEqual(
                client.get("/api/v1/studio/accounts/").status_code, 200
            )
        for index in range(6):
            User.objects.create_user(
                email=f"extra{index}-c@example.test",
                password="Reader-password-123!",
                display_name=f"Extra Reader {index}",
                username=f"extrareader{index}",
                role=User.Role.READER,
            )
        with CaptureQueriesContext(connection) as second:
            response = client.get("/api/v1/studio/accounts/")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["count"], 11)
        self.assertEqual(len(first), len(second))


class AccountDetailTests(AccountsTestBase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        now = timezone.now()
        cls.member.last_login = now
        cls.member.save(update_fields=["last_login"])
        category = Category.objects.create(name="Account", slug="account")
        cls.article = Article.objects.create(
            title="Account article",
            slug="account-article",
            author=cls.owner,
            category=category,
            status=Article.Status.PUBLISHED,
        )
        ArticlePurchase.objects.create(
            reader=cls.member,
            article=cls.article,
            amount=Decimal("100"),
            currency="KES",
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference="ACC-ART-1",
            purchased_at=now,
        )
        PaymentTransaction.objects.create(
            reader=cls.member,
            amount=Decimal("500"),
            currency="KES",
            status=PaymentTransaction.Status.SUCCESSFUL,
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            internal_reference="ACC-PAY-1",
            confirmed_at=now,
        )
        product = Product.objects.create(
            name="Account tote",
            slug="account-tote",
            price=Decimal("300"),
            currency="KES",
        )
        ProductOrder.objects.create(
            reader=cls.member,
            product=product,
            product_name=product.name,
            product_type=Product.ProductType.PHYSICAL,
            quantity=1,
            unit_price=Decimal("300"),
            amount=Decimal("300"),
            currency="KES",
            status=ProductOrder.Status.SUCCESSFUL,
            transaction_reference="ACC-ORD-1",
        )
        event = Event.objects.create(
            title="Account event",
            slug="account-event",
            venue="Journal Hall",
            start_at=now + timedelta(days=3),
            end_at=now + timedelta(days=3, hours=2),
        )
        ticket_type = TicketType.objects.create(
            event=event,
            name="Standard",
            price=Decimal("200"),
            quantity_available=50,
        )
        EventTicketOrder.objects.create(
            reader=cls.member,
            event=event,
            ticket_type=ticket_type,
            event_title=event.title,
            ticket_type_name=ticket_type.name,
            quantity=1,
            unit_price=Decimal("200"),
            amount=Decimal("200"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="ACC-TKT-1",
            holder_name="Member One",
            holder_email=cls.member.email,
        )
        AccountModerationAuditLog.objects.create(
            actor=cls.owner,
            target=cls.member,
            target_email=cls.member.email,
            action=AccountModerationAuditLog.Action.FAILED_2FA,
            reason="Wrong code",
        )

    def test_detail_includes_profile_pass_stats_and_recent_audit(self):
        client = self.login(self.owner)
        response = client.get(f"/api/v1/studio/accounts/{self.member.id}/")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["profile"]["username"], "memberone")
        self.assertEqual(data["profile"]["email"], self.member.email)
        self.assertIsNotNone(data["profile"]["last_login"])
        self.assertEqual(data["pass"]["plan_name"], "Monthly pass")
        self.assertTrue(data["pass"]["is_active"])
        self.assertFalse(data["pass"]["is_complimentary"])
        self.assertEqual(data["pass"]["expires_at"] is not None, True)
        self.assertEqual(data["stats"]["articles_bought"], 1)
        self.assertEqual(data["stats"]["total_spent"], "500.00")
        self.assertEqual(data["stats"]["orders"], 1)
        self.assertEqual(data["stats"]["tickets"], 1)
        self.assertEqual(len(data["recent_audit"]), 1)
        self.assertEqual(data["recent_audit"][0]["action_label"], "Two-factor verification failed")

        staff_detail = client.get(f"/api/v1/studio/accounts/{self.staff.id}/")
        self.assertEqual(staff_detail.status_code, 200)
        self.assertEqual(staff_detail.json()["profile"]["role"], "CREATOR")
        self.assertIsNone(staff_detail.json()["pass"])

    def test_detail_is_owner_only_and_blocks_idor(self):
        for user in (self.staff, self.reader):
            self.assertEqual(
                self.login(user)
                .get(f"/api/v1/studio/accounts/{self.member.id}/")
                .status_code,
                403,
            )
        self.assertEqual(
            Client()
            .get(f"/api/v1/studio/accounts/{self.member.id}/")
            .status_code,
            403,
        )
        self.assertEqual(
            self.login(self.owner)
            .get("/api/v1/studio/accounts/999999/")
            .status_code,
            404,
        )

    def test_patch_updates_only_owner_note(self):
        client = self.login(self.owner)
        response = client.patch(
            f"/api/v1/studio/accounts/{self.reader.id}/",
            data={
                "owner_note": "Met at the reading.",
                "role": "ADMIN",
                "is_staff": True,
                "is_superuser": True,
                "email": "hacked@example.test",
                "is_active": False,
                "banned_at": timezone.now().isoformat(),
                "username": "hacked",
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.reader.refresh_from_db()
        self.assertEqual(self.reader.owner_note, "Met at the reading.")
        self.assertEqual(self.reader.role, User.Role.READER)
        self.assertFalse(self.reader.is_staff)
        self.assertFalse(self.reader.is_superuser)
        self.assertEqual(self.reader.email, "reader-c@example.test")
        self.assertTrue(self.reader.is_active)
        self.assertIsNone(self.reader.banned_at)
        self.assertEqual(self.reader.username, "readerone")
        self.assertEqual(
            self.login(self.staff)
            .patch(
                f"/api/v1/studio/accounts/{self.reader.id}/",
                data={"owner_note": "Nope"},
                content_type="application/json",
            )
            .status_code,
            403,
        )

    def test_extend_pass_adds_days_and_validates(self):
        client = self.login(self.owner)
        before = self.pass_row.period_end
        response = client.post(
            f"/api/v1/studio/accounts/{self.member.id}/extend-pass/",
            data={"days": 10},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.pass_row.refresh_from_db()
        self.assertEqual(
            self.pass_row.period_end, before + timedelta(days=10)
        )
        self.assertEqual(
            client.post(
                f"/api/v1/studio/accounts/{self.member.id}/extend-pass/",
                data={"days": "bad"},
                content_type="application/json",
            ).status_code,
            400,
        )
        self.assertEqual(
            client.post(
                f"/api/v1/studio/accounts/{self.member.id}/extend-pass/",
                data={"days": 99999},
                content_type="application/json",
            ).status_code,
            400,
        )
        self.assertEqual(
            client.post(
                f"/api/v1/studio/accounts/{self.reader.id}/extend-pass/",
                data={"days": 10},
                content_type="application/json",
            ).status_code,
            404,
        )
        self.assertEqual(
            self.login(self.staff)
            .post(
                f"/api/v1/studio/accounts/{self.member.id}/extend-pass/",
                data={"days": 10},
                content_type="application/json",
            )
            .status_code,
            403,
        )


class AccountActivityLogFilterTests(AccountsTestBase):
    def test_log_filters_by_search_action_and_date(self):
        now = timezone.now()
        ban = AccountModerationAuditLog.objects.create(
            actor=self.owner,
            target=self.reader,
            target_email=self.reader.email,
            action=AccountModerationAuditLog.Action.BAN_ACCOUNT,
            reason="Repeated spam",
        )
        other = AccountModerationAuditLog.objects.create(
            actor=self.owner,
            target=self.member,
            target_email=self.member.email,
            action=AccountModerationAuditLog.Action.ENABLE_2FA,
            reason="Setup",
        )
        old = AccountModerationAuditLog.objects.create(
            actor=self.owner,
            target=self.reader,
            target_email=self.reader.email,
            action=AccountModerationAuditLog.Action.UNBAN_ACCOUNT,
            reason="Old event",
        )
        AccountModerationAuditLog.objects.filter(pk=old.pk).update(
            created_at=now - timedelta(days=30)
        )
        client = self.login(self.owner)

        by_username = client.get(
            "/api/v1/studio/account-actions/?search=@readerone"
        ).json()
        self.assertEqual(
            {row["action"] for row in by_username["results"]},
            {"BAN_ACCOUNT", "UNBAN_ACCOUNT"},
        )
        self.assertTrue(
            all(row["target_username"] == "readerone" for row in by_username["results"])
        )

        by_action = client.get(
            "/api/v1/studio/account-actions/?action=ENABLE_2FA"
        ).json()
        self.assertEqual([row["id"] for row in by_action["results"]], [other.id])

        by_reason = client.get(
            "/api/v1/studio/account-actions/?search=Repeated%20spam"
        ).json()
        self.assertEqual([row["id"] for row in by_reason["results"]], [ban.id])

        today = now.date().isoformat()
        by_date = client.get(
            f"/api/v1/studio/account-actions/?date_from={today}&date_to={today}"
        ).json()
        self.assertNotIn(old.id, [row["id"] for row in by_date["results"]])
        self.assertIn(ban.id, [row["id"] for row in by_date["results"]])

        self.assertEqual(
            client.get(
                "/api/v1/studio/account-actions/?date_from=not-a-date"
            ).status_code,
            400,
        )
        self.assertEqual(
            client.get(
                "/api/v1/studio/account-actions/?action=NOPE"
            ).status_code,
            400,
        )
        self.assertEqual(
            self.login(self.staff)
            .get("/api/v1/studio/account-actions/")
            .status_code,
            403,
        )
