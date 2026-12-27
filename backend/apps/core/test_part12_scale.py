"""Part 12: query budgets, caps, connection settings and 503 handling."""
from datetime import datetime, timedelta, timezone as dt_timezone
from decimal import Decimal
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.db import OperationalError, connection
from django.test import Client, RequestFactory, SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.accounts.models import PublicationManager
from apps.articles.models import Article, Category
from apps.community.models import CommunityChannel, CommunityMessage
from apps.core.middleware import ServiceUnavailableMiddleware
from apps.core.models import Notification
from apps.core.query_params import MAX_SEARCH_LENGTH, clean_search, ensure_date_span
from apps.events.models import Event
from apps.memberships.models import Membership, MembershipPlan, PaymentTransaction
from apps.products.models import Order, Product, ShopCategory

User = get_user_model()


class QueryBudgetTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_superuser(
            email="owner12@example.test",
            password="Owner-password-123!",
            display_name="Owner Twelve",
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.member = User.objects.create_user(
            email="member12@example.test",
            password="Reader-password-123!",
            display_name="Member Twelve",
            username="member12",
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly Twelve",
            slug="monthly-twelve",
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
            price_paid=self.plan.price,
            status=Membership.Status.ACTIVE,
            period_start=now - timedelta(days=1),
            period_end=now + timedelta(days=20),
        )
        self.category = Category.objects.create(name="Stories", slug="stories-12")
        for index in range(14):
            Article.objects.create(
                title=f"Article number {index}",
                slug=f"article-12-{index}",
                content=[{"id": "p1", "type": "paragraph", "text": "Body text"}],
                author=self.owner,
                category=self.category,
                status=Article.Status.PUBLISHED,
                access_type=Article.AccessType.FREE,
                published_at=now - timedelta(hours=index),
            )
        self.paid_article = Article.objects.create(
            title="Paid article twelve",
            slug="paid-article-12",
            content=[{"id": "p1", "type": "paragraph", "text": "Secret body"}],
            author=self.owner,
            category=self.category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.MEMBER_OR_PURCHASE,
            price=Decimal("20"),
            currency="KES",
            preview_boundary="p1",
            published_at=now - timedelta(hours=20),
        )

        shop_category = ShopCategory.objects.create(name="Prints", slug="prints-12")
        for index in range(12):
            Product.objects.create(
                name=f"Print {index}",
                slug=f"print-12-{index}",
                short_description="A print",
                product_type=Product.ProductType.PHYSICAL,
                price=Decimal("1000"),
                currency="KES",
                stock_quantity=10,
                availability=Product.Availability.AVAILABLE,
                status=Product.Status.PUBLISHED,
                published_at=now - timedelta(hours=index),
                category=shop_category,
            )

        for index in range(12):
            Event.objects.create(
                title=f"Event twelve {index}",
                slug=f"event-12-{index}",
                venue="Nairobi",
                start_at=now + timedelta(days=index + 1),
                end_at=now + timedelta(days=index + 2),
                status=Event.Status.PUBLISHED,
                published_at=now - timedelta(hours=index),
                organizer_type=Event.OrganizerType.CREATOR,
            )

        self.general = CommunityChannel.objects.create(
            slug="general", name="General", kind=CommunityChannel.Kind.GENERAL
        )
        CommunityChannel.objects.create(
            slug="announcements",
            name="Announcements",
            kind=CommunityChannel.Kind.ANNOUNCEMENTS,
        )
        CommunityMessage.objects.bulk_create(
            [
                CommunityMessage(
                    channel=self.general,
                    author=self.member,
                    body=f"Message {index}",
                )
                for index in range(50)
            ]
        )
        Notification.objects.bulk_create(
            [
                Notification(
                    user=self.member,
                    kind=Notification.Kind.MODERATION,
                    text=f"Notice {index}",
                )
                for index in range(8)
            ]
        )
        Order.objects.create(
            reader=self.member,
            order_number="ORD-12-1",
            collection_code="COL-12-1",
            status=Order.Status.PAID,
            customer_name="Member Twelve",
            email=self.member.email,
            phone="+254700000012",
            subtotal=Decimal("1000"),
            total=Decimal("1000"),
        )

    def _api(self, user=None):
        client = APIClient()
        if user is not None:
            client.force_authenticate(user=user)
        return client

    def _queries(self, client, path):
        with CaptureQueriesContext(connection) as ctx:
            response = client.get(path)
        self.assertEqual(response.status_code, 200, f"{path}: {response.content[:300]}")
        return len(ctx), ctx

    def test_public_article_list_query_budget(self):
        count, _ = self._queries(self._api(), "/api/v1/articles/")
        self.assertLessEqual(count, 8)

    def test_article_detail_query_budget_anonymous_and_member(self):
        anon_count, _ = self._queries(
            self._api(), "/api/v1/articles/paid-article-12/"
        )
        self.assertLessEqual(anon_count, 8)
        member_count, _ = self._queries(
            self._api(self.member), "/api/v1/articles/paid-article-12/"
        )
        self.assertLessEqual(member_count, 8)

    def test_community_message_poll_query_budget(self):
        client = self._api(self.member)
        poll_count, _ = self._queries(
            client, "/api/v1/community/channels/general/messages/?after=0"
        )
        self.assertLessEqual(poll_count, 4, f"poll used {poll_count} queries")
        latest_count, _ = self._queries(
            client, "/api/v1/community/channels/general/messages/"
        )
        self.assertLessEqual(latest_count, 4, f"latest used {latest_count} queries")

    def test_channel_list_query_budget(self):
        count, ctx = self._queries(
            self._api(self.member), "/api/v1/community/channels/"
        )
        self.assertLessEqual(count, 8, f"channel list used {count} queries")

    def test_notification_count_query_budget(self):
        client = self._api(self.member)
        count, _ = self._queries(client, "/api/v1/notifications/count/")
        self.assertLessEqual(count, 2)
        list_count, _ = self._queries(client, "/api/v1/notifications/")
        self.assertLessEqual(list_count, 2)

    def test_account_home_query_budget(self):
        count, _ = self._queries(self._api(self.member), "/api/v1/auth/me/")
        self.assertLessEqual(count, 8)

    def test_studio_overview_query_budget(self):
        count, _ = self._queries(
            self._api(self.owner), "/api/v1/studio/dashboard/"
        )
        self.assertLessEqual(count, 20, f"dashboard used {count} queries")

    def test_finance_query_budget(self):
        count, _ = self._queries(
            self._api(self.owner), "/api/v1/studio/finance/"
        )
        self.assertLessEqual(count, 20, f"finance used {count} queries")

    def test_orders_board_query_budget(self):
        client = self._api(self.owner)
        count, _ = self._queries(client, "/api/v1/studio/product-orders/")
        self.assertLessEqual(count, 8)
        shop_count, _ = self._queries(client, "/api/v1/shop/studio/orders/")
        self.assertLessEqual(shop_count, 8)

    def test_shop_and_event_list_query_budgets(self):
        shop_count, _ = self._queries(self._api(), "/api/v1/shop/products/")
        self.assertLessEqual(shop_count, 8)
        event_count, _ = self._queries(self._api(), "/api/v1/events/")
        self.assertLessEqual(event_count, 8)

    def test_public_pagination_caps_page_size(self):
        response = self._api().get("/api/v1/articles/?page_size=500")
        self.assertEqual(response.status_code, 200)
        self.assertLessEqual(len(response.json()["results"]), 50)

    def test_studio_pagination_caps_page_size_at_100(self):
        response = self._api(self.owner).get(
            "/api/v1/studio/readers/?page_size=500"
        )
        self.assertEqual(response.status_code, 200)
        pagination = response.json()
        self.assertLessEqual(len(pagination["results"]), 100)

    def test_long_search_is_trimmed_not_unbounded(self):
        long_search = "a" * 300
        response = self._api().get("/api/v1/articles/", {"search": long_search})
        self.assertEqual(response.status_code, 200)
        request = RequestFactory().get("/", {"search": long_search})
        # QueryDict-like request for helper level check.
        class RequestLike:
            query_params = request.GET

        self.assertEqual(len(clean_search(RequestLike())), MAX_SEARCH_LENGTH)

    def test_date_ranges_over_366_days_are_rejected(self):
        client = self._api(self.owner)
        response = client.get(
            "/api/v1/studio/payments/",
            {"date_from": "2024-01-01", "date_to": "2025-12-31"},
        )
        self.assertEqual(response.status_code, 400)
        finance = client.get(
            "/api/v1/studio/finance/",
            {"range": "custom", "start": "2024-01-01", "end": "2025-12-31"},
        )
        self.assertEqual(finance.status_code, 400)
        transactions = client.get(
            "/api/v1/studio/finance/transactions/",
            {"range": "custom", "start": "2024-01-01", "end": "2025-12-31"},
        )
        self.assertEqual(transactions.status_code, 400)

    def test_date_range_within_366_days_is_allowed(self):
        client = self._api(self.owner)
        response = client.get(
            "/api/v1/studio/payments/",
            {"date_from": "2025-01-01", "date_to": "2026-01-01"},
        )
        self.assertEqual(response.status_code, 200, response.content)
        ensure_date_span(datetime(2025, 1, 1), datetime(2025, 12, 31))


class DatabaseHardeningTests(SimpleTestCase):
    def test_transaction_pooler_disables_session_reuse_and_server_cursors(self):
        from config.settings import parse_database_url

        config = parse_database_url(
            "postgresql://user:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres?sslmode=require"
        )
        self.assertEqual(config["PORT"], 6543)
        self.assertEqual(config["CONN_MAX_AGE"], 0)
        self.assertTrue(config["DISABLE_SERVER_SIDE_CURSORS"])

    def test_session_pooler_keeps_connection_reuse(self):
        from config.settings import parse_database_url

        config = parse_database_url(
            "postgresql://user:secret@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require"
        )
        self.assertEqual(config["PORT"], 5432)
        self.assertEqual(config["CONN_MAX_AGE"], 60)
        self.assertFalse(config["DISABLE_SERVER_SIDE_CURSORS"])

    def test_postgres_session_timeouts_are_applied(self):
        from apps.core.db_security import configure_postgres_session

        executed = []

        class FakeCursor:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def execute(self, sql, *params):
                executed.append(sql)

        fake_connection = MagicMock()
        fake_connection.vendor = "postgresql"
        fake_connection.cursor.return_value = FakeCursor()
        configure_postgres_session(sender=None, connection=fake_connection)
        self.assertEqual(
            executed,
            ["SET statement_timeout = 15000", "SET lock_timeout = 5000"],
        )

    def test_postgres_timeout_setup_skips_sqlite_and_never_crashes(self):
        from apps.core.db_security import configure_postgres_session

        sqlite_connection = MagicMock()
        sqlite_connection.vendor = "sqlite"
        configure_postgres_session(sender=None, connection=sqlite_connection)
        sqlite_connection.cursor.assert_not_called()

        failing_connection = MagicMock()
        failing_connection.vendor = "postgresql"
        failing_connection.cursor.side_effect = Exception("rejected by pooler")
        configure_postgres_session(sender=None, connection=failing_connection)

    def test_required_indexes_exist_on_models(self):
        checks = [
            (Membership, ("reader", "status", "period_end")),
            (Membership, ("status", "period_end")),
            (PaymentTransaction, ("status", "created_at")),
            (PaymentTransaction, ("reader", "created_at")),
            (Membership, ("reader", "created_at")),
            (Event, ("status", "published_at")),
        ]
        for model, fields in checks:
            if model is Membership and fields == ("reader", "created_at"):
                from apps.memberships.models import ArticlePurchase

                model = ArticlePurchase
            index_fields = [tuple(index.fields) for index in model._meta.indexes]
            self.assertIn(fields, index_fields, f"Missing index {fields} on {model}")


class ServiceUnavailableMiddlewareTests(SimpleTestCase):
    def test_operational_error_returns_calm_503_with_retry_after(self):
        request = RequestFactory().get("/api/v1/articles/")

        def failing_view(_request):
            raise OperationalError("connection timed out")

        middleware = ServiceUnavailableMiddleware(failing_view)
        with self.assertLogs("apps.core.middleware", level="ERROR"):
            response = middleware(request)
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response["Retry-After"], "5")
        import json

        body = json.loads(response.content)
        self.assertIn("busy", body["detail"].lower())
        self.assertEqual(body["retry_after"], 5)

    def test_normal_response_is_untouched(self):
        request = RequestFactory().get("/")
        middleware = ServiceUnavailableMiddleware(lambda _request: MagicMock(status_code=200))
        response = middleware(request)
        self.assertEqual(response.status_code, 200)
