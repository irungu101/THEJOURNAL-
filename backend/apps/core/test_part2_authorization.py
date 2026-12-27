"""Authorization regression tests: IDOR, mass assignment, banned/revoked states."""

from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category
from apps.community.models import CommunityChannel, CommunityMessage
from apps.community.views import ensure_channels
from apps.core.models import Notification
from apps.events.models import Event, EventTicketOrder, TicketType
from apps.events.services import issue_tickets
from apps.memberships.models import Membership, MembershipPlan, PaymentTransaction
from apps.products.models import Order, Product
from apps.rewards.models import RewardGrant


@override_settings(ALLOWED_HOSTS=["testserver"], FRONTEND_URL="https://thejournal.test")
class Part2AuthorizationTests(TestCase):
    def setUp(self):
        cache.clear()
        ensure_channels()
        self.reader_a = User.objects.create_user(
            email="reader-a@example.test",
            password="Reader-password-123!",
            display_name="Reader A",
            username="readera",
            role=User.Role.READER,
        )
        self.reader_b = User.objects.create_user(
            email="reader-b@example.test",
            password="Reader-password-123!",
            display_name="Reader B",
            username="readerb",
            role=User.Role.READER,
        )
        self.revoked = User.objects.create_user(
            email="revoked@example.test",
            password="Reader-password-123!",
            display_name="Revoked Reader",
            username="revokedreader",
            role=User.Role.READER,
        )
        self.expired = User.objects.create_user(
            email="expired@example.test",
            password="Reader-password-123!",
            display_name="Expired Reader",
            username="expiredreader",
            role=User.Role.READER,
        )
        self.owner = User.objects.create_user(
            email="owner@example.test",
            password="Owner-password-123!",
            display_name="The Owner",
            username="owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.staff = User.objects.create_user(
            email="staff@example.test",
            password="Staff-password-123!",
            display_name="Staff",
            username="staffwriter",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.staff, is_primary_owner=False, is_active=True
        )
        self.banned = User.objects.create_user(
            email="banned@example.test",
            password="Reader-password-123!",
            display_name="Banned",
            username="bannedreader",
            role=User.Role.READER,
            banned_at=timezone.now(),
            banned_reason="Test",
        )
        now = timezone.now()
        self.plan = MembershipPlan.objects.create(
            name="Monthly pass",
            slug="part2-pass",
            price=Decimal("500.00"),
            currency="KES",
            duration_days=30,
            is_active=True,
        )
        for reader in (self.reader_a, self.reader_b):
            Membership.objects.create(
                reader=reader,
                plan=self.plan,
                plan_name=self.plan.name,
                price_paid=self.plan.price,
                status=Membership.Status.ACTIVE,
                period_start=now - timedelta(days=1),
                period_end=now + timedelta(days=20),
            )
        Membership.objects.create(
            reader=self.revoked,
            plan=self.plan,
            plan_name=self.plan.name,
            price_paid=self.plan.price,
            status=Membership.Status.REVOKED,
            period_start=now - timedelta(days=1),
            period_end=now + timedelta(days=20),
        )
        Membership.objects.create(
            reader=self.expired,
            plan=self.plan,
            plan_name=self.plan.name,
            price_paid=self.plan.price,
            status=Membership.Status.ACTIVE,
            period_start=now - timedelta(days=40),
            period_end=now - timedelta(days=1),
        )

        self.category = Category.objects.create(
            name="Essays", slug="essays", is_active=True
        )
        self.event = Event.objects.create(
            title="Future Talk",
            slug="future-talk",
            delivery_mode=Event.DeliveryMode.IN_PERSON,
            venue="Nairobi Hall",
            start_at=now + timedelta(days=3),
            status=Event.Status.PUBLISHED,
            published_at=now,
        )
        self.ticket_type = TicketType.objects.create(
            event=self.event,
            name="Standard",
            price=Decimal("0.00"),
            currency="KES",
            quantity_available=20,
        )
        self.ticket_order = EventTicketOrder.objects.create(
            reader=self.reader_a,
            event=self.event,
            ticket_type=self.ticket_type,
            event_title=self.event.title,
            ticket_type_name=self.ticket_type.name,
            quantity=1,
            unit_price=Decimal("0.00"),
            amount=Decimal("0.00"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TKT-PART2-A",
            holder_name="Reader A",
            holder_email="reader-a@example.test",
            purchased_at=now,
        )
        issue_tickets(self.ticket_order)
        self.order = Order.objects.create(
            order_number="JNL-PART2-0001",
            reader=self.reader_a,
            status=Order.Status.PAID,
            fulfilment_method=Order.FulfilmentMethod.COLLECTION,
            customer_name="Reader A",
            phone="0712345678",
            email="reader-a@example.test",
            subtotal=Decimal("1500.00"),
            total=Decimal("1500.00"),
            currency="KES",
            payment_reference="SHOP-PART2-A",
            collection_code="ABCDEFGHJKLMNPQRSTUVWXYZ",
            paid_at=now,
        )
        self.payment = PaymentTransaction.objects.create(
            reader=self.reader_a,
            amount=Decimal("500.00"),
            currency="KES",
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="PAY-PART2-A",
            confirmed_at=now,
        )
        self.notification = Notification.objects.create(
            user=self.reader_a,
            kind=Notification.Kind.ORDER_PAID,
            text="Your order was paid.",
        )
        self.channel = CommunityChannel.objects.get(slug="general")
        self.message_a = CommunityMessage.objects.create(
            channel=self.channel, author=self.reader_a, body="Message from A"
        )
        RewardGrant.objects.create(
            user=self.reader_a,
            kind=RewardGrant.Kind.CREDITS,
            credits_granted=1,
            credits_remaining=1,
            note="ONLY-FOR-READER-A",
            granted_by=self.owner,
        )

    # ---- 2b. IDOR ---------------------------------------------------------

    def test_orders_tickets_receipts_and_pdfs_are_owner_scoped(self):
        self.client.force_login(self.reader_b)
        for path in (
            f"/api/v1/shop/me/orders/{self.order.pk}/",
            f"/api/v1/events/me/tickets/{self.ticket_order.pk}/",
            f"/api/v1/tickets/{self.ticket_order.pk}/pdf/",
            f"/api/v1/receipts/{self.payment.internal_reference}/pdf/",
        ):
            self.assertEqual(self.client.get(path).status_code, 404, path)
        for path in (
            f"/api/v1/shop/me/orders/{self.order.pk}/resend-receipt/",
            f"/api/v1/events/me/tickets/{self.ticket_order.pk}/resend/",
        ):
            self.assertEqual(self.client.post(path).status_code, 404, path)
        self.client.force_login(self.reader_a)
        self.assertEqual(
            self.client.get(f"/api/v1/shop/me/orders/{self.order.pk}/").status_code, 200
        )
        self.assertEqual(
            self.client.get(f"/api/v1/tickets/{self.ticket_order.pk}/pdf/").status_code,
            200,
        )
        self.assertEqual(
            self.client.get(
                f"/api/v1/receipts/{self.payment.internal_reference}/pdf/"
            ).status_code,
            200,
        )

    def test_notifications_and_payment_verify_are_owner_scoped(self):
        self.client.force_login(self.reader_b)
        self.assertEqual(
            self.client.post(f"/api/v1/notifications/{self.notification.pk}/read/").status_code,
            404,
        )
        self.notification.refresh_from_db()
        self.assertFalse(self.notification.read)
        listed = self.client.get("/api/v1/notifications/").content.decode()
        self.assertNotIn("Your order was paid.", listed)
        self.assertEqual(
            self.client.post(
                "/api/v1/payments/verify/",
                {"reference": self.payment.internal_reference},
                content_type="application/json",
            ).status_code,
            404,
        )

    def test_community_message_delete_is_owner_scoped(self):
        self.client.force_login(self.reader_b)
        response = self.client.post(
            f"/api/v1/community/messages/{self.message_a.pk}/delete/"
        )
        self.assertEqual(response.status_code, 403)
        self.message_a.refresh_from_db()
        self.assertIsNone(self.message_a.deleted_at)
        self.client.force_login(self.reader_a)
        self.assertEqual(
            self.client.post(
                f"/api/v1/community/messages/{self.message_a.pk}/delete/"
            ).status_code,
            200,
        )
        self.message_a.refresh_from_db()
        self.assertIsNotNone(self.message_a.deleted_at)

    def test_rewards_me_only_shows_own_grants(self):
        self.client.force_login(self.reader_a)
        own = self.client.get("/api/v1/rewards/me/").content.decode()
        self.assertIn("ONLY-FOR-READER-A", own)
        self.client.force_login(self.reader_b)
        other = self.client.get("/api/v1/rewards/me/").content.decode()
        self.assertNotIn("ONLY-FOR-READER-A", other)

    # ---- 2c. Mass assignment ---------------------------------------------

    def test_user_profile_patch_rejects_privilege_fields(self):
        self.client.force_login(self.reader_a)
        for payload in (
            {"is_staff": True},
            {"is_superuser": True},
            {"role": "ADMIN"},
            {"banned_at": None, "banned_reason": ""},
            {"is_active": False},
        ):
            response = self.client.patch(
                "/api/v1/auth/me/", payload, content_type="application/json"
            )
            self.assertEqual(response.status_code, 400, payload)
        self.reader_a.refresh_from_db()
        self.assertFalse(self.reader_a.is_staff)
        self.assertFalse(self.reader_a.is_superuser)
        self.assertEqual(self.reader_a.role, User.Role.READER)
        self.assertTrue(self.reader_a.is_active)

    def test_article_create_and_update_cannot_set_author(self):
        self.client.force_login(self.owner)
        response = self.client.post(
            "/api/v1/creator/articles/",
            {
                "title": "Mass assignment story",
                "content": [{"type": "paragraph", "text": "Hello"}],
                "category": "essays",
                "author": self.reader_b.id,
                "id": 9999,
                "views": 500,
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        article = Article.objects.get(title="Mass assignment story")
        self.assertEqual(article.author_id, self.owner.id)
        self.assertNotEqual(article.pk, 9999)
        response = self.client.patch(
            f"/api/v1/creator/articles/{article.pk}/",
            {"title": "Renamed story", "author": self.reader_b.id},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        article.refresh_from_db()
        self.assertEqual(article.author_id, self.owner.id)

    def test_product_event_and_order_writes_ignore_forbidden_fields(self):
        self.client.force_login(self.owner)
        response = self.client.post(
            "/api/v1/studio/products/",
            {
                "name": "Mass product",
                "price": "100.00",
                "id": 9999,
                "created_by": self.reader_b.id,
                "owner": self.reader_b.id,
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        product = Product.objects.get(name="Mass product")
        self.assertNotEqual(product.pk, 9999)

        start = (timezone.now() + timedelta(days=5)).isoformat()
        response = self.client.post(
            "/api/v1/studio/events/",
            {
                "title": "Mass event",
                "venue": "The Hall",
                "start_at": start,
                "id": 9999,
                "created_by": self.reader_b.id,
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        event = Event.objects.get(title="Mass event")
        self.assertNotEqual(event.pk, 9999)

        response = self.client.post(
            f"/api/v1/shop/studio/orders/{self.order.pk}/transition/",
            {
                "status": "PROCESSING",
                "total": "1.00",
                "reader": self.reader_b.id,
                "collection_code": "HACKED",
            },
            content_type="application/json",
        )
        self.assertIn(response.status_code, (200, 400), response.content)
        self.order.refresh_from_db()
        self.assertEqual(self.order.total, Decimal("1500.00"))
        self.assertEqual(self.order.reader_id, self.reader_a.id)
        self.assertEqual(self.order.collection_code, "ABCDEFGHJKLMNPQRSTUVWXYZ")

    def test_community_message_create_ignores_system_fields(self):
        self.client.force_login(self.reader_a)
        response = self.client.post(
            "/api/v1/community/channels/general/messages/",
            {
                "body": "A clean message",
                "author": self.reader_b.id,
                "pinned": True,
                "deleted_at": timezone.now().isoformat(),
                "channel": 999,
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        message = CommunityMessage.objects.filter(body="A clean message").first()
        self.assertIsNotNone(message)
        self.assertEqual(message.author_id, self.reader_a.id)
        self.assertFalse(message.pinned)
        self.assertIsNone(message.deleted_at)

    def test_settings_writes_are_limited_to_owner(self):
        self.client.force_login(self.staff)
        response = self.client.patch(
            "/api/v1/studio/settings/",
            {"site_title": "Hacked by staff"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)
        self.client.force_login(self.reader_a)
        response = self.client.patch(
            "/api/v1/community/settings/",
            {"name": "Hacked by reader"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)

    # ---- 2d. Banned, revoked and expired states --------------------------

    def test_banned_account_is_blocked_on_every_authenticated_path(self):
        client = Client()
        checks = (
            ("get", "/api/v1/auth/me/", None),
            ("get", "/api/v1/notifications/", None),
            ("get", "/api/v1/community/channels/", None),
            ("post", "/api/v1/payments/article/initialize/", {"article_id": 1}),
            ("post", "/api/v1/rewards/redeem/", {"code": "ABC"}),
            ("post", "/api/v1/community/channels/general/messages/", {"body": "hi"}),
        )
        for method, path, payload in checks:
            client.force_login(self.banned)
            if method == "get":
                response = client.get(path)
            else:
                response = client.post(
                    path, payload or {}, content_type="application/json"
                )
            self.assertEqual(response.status_code, 403, path)

    def test_revoked_and_expired_passes_cannot_use_community(self):
        for user in (self.revoked, self.expired):
            client = Client()
            client.force_login(user)
            self.assertEqual(client.get("/api/v1/community/channels/").status_code, 403)
            self.assertEqual(
                client.get("/api/v1/community/channels/general/messages/").status_code,
                403,
            )
            self.assertEqual(
                client.post(
                    "/api/v1/community/channels/general/messages/",
                    {"body": "Should not pass"},
                    content_type="application/json",
                ).status_code,
                403,
            )
