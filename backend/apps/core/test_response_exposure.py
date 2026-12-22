import json
from datetime import timedelta
from decimal import Decimal

from django.test import Client, TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.community.models import CommunityChannel, CommunityMessage, MessageReport
from apps.core.models import SiteSettings
from apps.events.models import Event, TicketType
from apps.memberships.models import Membership, MembershipPlan
from apps.products.models import Order, OrderItem, Product, ProductOrder


class ResponseExposureTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.owner = User.objects.create_user(
            email="owner-exposure@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            username="owner_exposure",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="reader-exposure@example.com",
            password="Reader-password-123!",
            display_name="Reader One",
            username="reader_one",
        )
        self.other = User.objects.create_user(
            email="other-exposure@example.com",
            password="Other-password-123!",
            display_name="Reader Two",
            username="reader_two",
        )
        now = timezone.now()
        plan, _ = MembershipPlan.objects.get_or_create(
            slug="exposure-plan",
            defaults={"name": "Exposure Plan", "price": Decimal("500.00")},
        )
        for user in (self.reader, self.other):
            Membership.objects.create(
                reader=user,
                plan=plan,
                plan_name=plan.name,
                price_paid=plan.price,
                status=Membership.Status.ACTIVE,
                period_start=now - timedelta(days=1),
                period_end=now + timedelta(days=20),
            )

    def _assert_no_secret_keys(self, payload):
        text = json.dumps(payload)
        for forbidden in ("password", "pbkdf2_", "session_key", "reset_token", "SUPABASE_SERVICE_KEY"):
            self.assertNotIn(forbidden, text)

    def test_profile_exposes_only_own_email(self):
        self.client.force_login(self.reader)
        response = self.client.get("/api/v1/auth/me/")
        self.assertEqual(response.status_code, 200)
        data = response.json()["user"]
        self.assertEqual(data["email"], "reader-exposure@example.com")
        self._assert_no_secret_keys(data)

    def test_community_messages_use_usernames_not_emails(self):
        channel = CommunityChannel.objects.create(
            slug="general", name="General", kind=CommunityChannel.Kind.GENERAL
        )
        CommunityMessage.objects.create(channel=channel, author=self.reader, body="Hello")
        self.client.force_login(self.other)
        response = self.client.get("/api/v1/community/channels/general/messages/")
        self.assertEqual(response.status_code, 200)
        text = json.dumps(response.json())
        self.assertNotIn("reader-exposure@example.com", text)
        self.assertIn("reader_one", text)
        self._assert_no_secret_keys(response.json())

    def test_owner_community_inbox_has_no_member_email(self):
        direct = CommunityChannel.objects.create(
            slug=f"direct-{self.reader.id}",
            name="Message the creator",
            kind=CommunityChannel.Kind.DIRECT,
        )
        CommunityMessage.objects.create(channel=direct, author=self.reader, body="Hi owner")
        self.client.force_login(self.owner)
        response = self.client.get("/api/v1/community/owner/inbox/")
        self.assertEqual(response.status_code, 200)
        text = json.dumps(response.json())
        self.assertNotIn("reader-exposure@example.com", text)
        self.assertIn("reader_one", text)
        self._assert_no_secret_keys(response.json())

        members = self.client.get("/api/v1/community/owner/members/").json()
        self.assertNotIn("reader-exposure@example.com", json.dumps(members))
        self.assertNotIn("other-exposure@example.com", json.dumps(members))

        report = MessageReport.objects.create(
            message=CommunityMessage.objects.get(body="Hi owner"),
            reporter=self.reader,
            reason="test",
        )
        reports = self.client.get("/api/v1/community/owner/reports/").json()
        self.assertNotIn("reader-exposure@example.com", json.dumps(reports))

        audit = self.client.get("/api/v1/community/owner/audit/").json()
        self.assertNotIn("owner-exposure@example.com", json.dumps(audit))
        self.assertTrue(report.pk)

    def test_collection_code_only_for_buyer_and_owner(self):
        product = Product.objects.create(
            name="Notebook",
            slug="notebook-exposure",
            product_type=Product.ProductType.PHYSICAL,
            price=Decimal("900.00"),
            currency="KES",
            stock_quantity=3,
            status=Product.Status.PUBLISHED,
            published_at=timezone.now(),
        )
        order = Order.objects.create(
            order_number="JNL-2026-9001",
            reader=self.reader,
            status=Order.Status.PAID,
            customer_name="Reader One",
            phone="0712345678",
            email=self.reader.email,
            subtotal=Decimal("900.00"),
            total=Decimal("900.00"),
            currency="KES",
            payment_reference="ORD-EXPOSURE",
            collection_code="CODE1234",
        )
        OrderItem.objects.create(
            order=order,
            product=product,
            product_name=product.name,
            unit_price=Decimal("900.00"),
            quantity=1,
            line_total=Decimal("900.00"),
        )
        self.client.force_login(self.reader)
        mine = self.client.get(f"/api/v1/shop/me/orders/{order.pk}/")
        self.assertEqual(mine.status_code, 200)
        self.assertEqual(mine.json()["collection_code"], "CODE1234")

        self.client.force_login(self.other)
        peer = self.client.get(f"/api/v1/shop/me/orders/{order.pk}/")
        self.assertEqual(peer.status_code, 404)
        self.assertNotIn("CODE1234", json.dumps(peer.json()))
        public = self.client.get("/api/v1/shop/products/")
        self.assertEqual(public.status_code, 200)
        self.assertNotIn("CODE1234", json.dumps(public.json()))

        self.client.force_login(self.owner)
        owner_view = self.client.get(f"/api/v1/shop/studio/orders/{order.pk}/")
        self.assertEqual(owner_view.status_code, 200)
        self.assertEqual(owner_view.json()["collection_code"], "CODE1234")

    def test_studio_endpoints_reject_anonymous_and_plain_readers(self):
        endpoints = [
            "/api/v1/studio/dashboard/",
            "/api/v1/studio/readers/",
            "/api/v1/creator/articles/",
            "/api/v1/studio/events/",
            "/api/v1/studio/products/",
            "/api/v1/studio/product-orders/",
            "/api/v1/studio/ticket-orders/",
            "/api/v1/shop/studio/orders/",
            "/api/v1/shop/studio/settings/",
            "/api/v1/shop/studio/categories/",
            "/api/v1/studio/settings/",
            "/api/v1/rewards/owner/grants/",
            "/api/v1/studio/finance/",
            "/api/v1/studio/financial-summary/",
            "/api/v1/studio/newsletter/subscribers/export/",
            "/api/v1/studio/uploads/image/",
            "/api/v1/memberships/creator/plans/",
            "/api/v1/promotions/creator/",
            "/api/v1/studio/community/comments/",
            "/api/v1/community/owner/inbox/",
        ]
        for path in endpoints:
            anonymous = self.client.get(path)
            self.assertIn(anonymous.status_code, (401, 403), path)
            self.client.force_login(self.reader)
            reader = self.client.get(path)
            self.assertEqual(reader.status_code, 403, path)
            self.client.logout()

    def test_public_endpoints_hide_secrets(self):
        now = timezone.now()
        SiteSettings.objects.update_or_create(pk=1, defaults={"shop_enabled": True, "events_enabled": True})
        event = Event.objects.create(
            title="Public talk",
            slug="public-talk",
            delivery_mode=Event.DeliveryMode.ONLINE,
            start_at=now + timedelta(days=3),
            end_at=now + timedelta(days=3, hours=1),
            status=Event.Status.PUBLISHED,
            published_at=now,
        )
        TicketType.objects.create(
            event=event,
            name="Standard",
            price=Decimal("500.00"),
            currency="KES",
            quantity_available=5,
        )
        Product.objects.create(
            name="Guide",
            slug="guide-exposure",
            product_type=Product.ProductType.DIGITAL,
            price=Decimal("0.00"),
            currency="KES",
            digital_delivery_url="https://example.com/guide.pdf",
            status=Product.Status.PUBLISHED,
            published_at=now,
        )
        for path in (
            "/api/v1/site/settings/",
            "/api/v1/events/",
            f"/api/v1/events/{event.slug}/",
            "/api/v1/products/",
            "/api/v1/shop/products/",
        ):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200, path)
            text = json.dumps(response.json())
            self.assertNotIn("owner-exposure@example.com", text, path)
            self.assertNotIn("SUPABASE", text, path)
            self._assert_no_secret_keys(response.json())
        self.assertNotIn(
            "sk_test",
            json.dumps(self.client.get("/api/v1/site/settings/").json()),
        )
