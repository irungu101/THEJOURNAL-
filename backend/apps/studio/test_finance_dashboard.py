from datetime import datetime, timezone as dt_timezone
from decimal import Decimal

from django.test import TestCase

from apps.accounts.models import PublicationManager, User
from apps.memberships.models import PaymentTransaction


class FinanceDashboardTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="fin-owner@example.com", password="Owner-pass-123!", role=User.Role.CREATOR
        )
        PublicationManager.objects.create(user=self.owner, is_primary_owner=True, is_active=True)
        self.reader = User.objects.create_user(email="fin-reader@example.com", password="Reader-pass-123!")

    def _payment(self, reference, amount, tx_type, status=PaymentTransaction.Status.SUCCESSFUL, created_at=None):
        payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount=Decimal(str(amount)),
            currency="KES",
            transaction_type=tx_type,
            status=status,
            internal_reference=reference,
            external_reference=reference if status == PaymentTransaction.Status.SUCCESSFUL else None,
        )
        if created_at is not None:
            PaymentTransaction.objects.filter(pk=payment.pk).update(created_at=created_at)
        return payment

    def test_owner_only_and_zero_data_state(self):
        self.client.force_login(self.reader)
        self.assertEqual(self.client.get("/api/v1/studio/finance/").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/studio/finance/transactions/").status_code, 403)
        self.client.force_login(self.owner)
        dashboard = self.client.get("/api/v1/studio/finance/?range=30d")
        self.assertEqual(dashboard.status_code, 200)
        data = dashboard.json()
        self.assertEqual(data["range_total"], "0.00")
        self.assertEqual(data["cards"]["all_time"], "0.00")
        self.assertEqual([source["amount"] for source in data["sources"]], ["0.00", "0.00", "0.00", "0.00"])
        self.assertFalse(data["operational"]["has_data"])
        self.assertEqual(data["top_articles"], [])
        self.assertEqual(data["top_products"], [])
        self.assertEqual(data["top_events"], [])
        listing = self.client.get("/api/v1/studio/finance/transactions/")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(listing.json()["results"], [])
        self.assertEqual(listing.json()["count"], 0)

    def test_totals_by_source_and_range_with_exclusions(self):
        T = PaymentTransaction.TransactionType
        self._payment("A1", 100, T.ARTICLE_PURCHASE)
        self._payment("M1", 200, T.MEMBERSHIP_PURCHASE)
        self._payment("S1", 300, T.PRODUCT_PURCHASE)
        self._payment("E1", 400, T.EVENT_TICKET)
        self._payment("F1", 999, T.ARTICLE_PURCHASE, status=PaymentTransaction.Status.FAILED)
        self._payment("P1", 50, T.ARTICLE_PURCHASE, status=PaymentTransaction.Status.PENDING)
        self._payment("R1", 60, T.MEMBERSHIP_PURCHASE, status=PaymentTransaction.Status.REFUNDED)
        self.client.force_login(self.owner)
        data = self.client.get("/api/v1/studio/finance/?range=30d").json()
        self.assertEqual(data["range_total"], "1000.00")
        totals = {source["source"]: source for source in data["sources"]}
        self.assertEqual(totals["articles"]["amount"], "100.00")
        self.assertEqual(totals["memberships"]["amount"], "200.00")
        self.assertEqual(totals["shop"]["amount"], "300.00")
        self.assertEqual(totals["events"]["amount"], "400.00")
        self.assertEqual(totals["articles"]["count"], 1)
        self.assertEqual(totals["memberships"]["share"] + totals["shop"]["share"] + totals["events"]["share"] + totals["articles"]["share"], 100.0)
        self.assertEqual(data["cards"]["pending"], "50.00")
        self.assertTrue(data["operational"]["has_data"])
        listing = self.client.get("/api/v1/studio/finance/transactions/?range=30d").json()
        self.assertEqual(listing["count"], 4)
        references = {row["reference"] for row in listing["results"]}
        self.assertEqual(references, {"A1", "M1", "S1", "E1"})
        filtered = self.client.get("/api/v1/studio/finance/transactions/?range=30d&type=shop&search=S1").json()
        self.assertEqual(filtered["count"], 1)
        self.assertEqual(filtered["results"][0]["type"], "shop")

    def test_nairobi_day_boundaries_for_custom_range_and_today(self):
        T = PaymentTransaction.TransactionType
        # 20:30 UTC on 15 June = 23:30 EAT on 15 June.
        self._payment("EARLY", 100, T.ARTICLE_PURCHASE, created_at=datetime(2026, 6, 15, 20, 30, tzinfo=dt_timezone.utc))
        # 21:30 UTC on 15 June = 00:30 EAT on 16 June.
        self._payment("LATE", 200, T.ARTICLE_PURCHASE, created_at=datetime(2026, 6, 15, 21, 30, tzinfo=dt_timezone.utc))
        self.client.force_login(self.owner)
        day15 = self.client.get("/api/v1/studio/finance/?range=custom&start=2026-06-15&end=2026-06-15").json()
        self.assertEqual(day15["range_total"], "100.00")
        day16 = self.client.get("/api/v1/studio/finance/?range=custom&start=2026-06-16&end=2026-06-16").json()
        self.assertEqual(day16["range_total"], "200.00")
        tx_day15 = self.client.get(
            "/api/v1/studio/finance/transactions/?range=custom&start=2026-06-15&end=2026-06-15"
        ).json()
        self.assertEqual([row["reference"] for row in tx_day15["results"]], ["EARLY"])

    def test_csv_export_contents_and_search(self):
        T = PaymentTransaction.TransactionType
        self._payment("CSV-1", 150, T.ARTICLE_PURCHASE)
        self._payment("CSV-2", 250, T.MEMBERSHIP_PURCHASE)
        self._payment("CSV-FAIL", 999, T.ARTICLE_PURCHASE, status=PaymentTransaction.Status.FAILED)
        self.client.force_login(self.owner)
        response = self.client.get("/api/v1/studio/finance/transactions/?range=30d&export=csv")
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/csv", response["Content-Type"])
        self.assertIn("attachment", response["Content-Disposition"])
        text = response.content.decode("utf-8")
        header = text.splitlines()[0]
        self.assertEqual(
            header, "Reference,Type,Description,Customer,Amount,Currency,Status,Created at (Nairobi)"
        )
        self.assertIn("CSV-1", text)
        self.assertIn("CSV-2", text)
        self.assertNotIn("CSV-FAIL", text)
        self.assertIn("KES", "KES")
        self.assertIn("fin-reader@example.com", text)
        searched = self.client.get("/api/v1/studio/finance/transactions/?range=30d&search=CSV-2").json()
        self.assertEqual(searched["count"], 1)
        self.assertEqual(searched["results"][0]["reference"], "CSV-2")

    def test_financial_summary_and_dashboard_always_return_every_field(self):
        self.client.force_login(self.owner)
        summary = self.client.get("/api/v1/studio/financial-summary/")
        self.assertEqual(summary.status_code, 200)
        data = summary.json()
        for key in ("memberships", "article_purchases", "products", "event_tickets"):
            self.assertEqual(data["categories"][key], [])
        self.assertEqual(data["pending"], [])
        self.assertEqual(data["failed"], [])
        self.assertEqual(data["refunds"], [])
        self.assertEqual(data["organiser_settlements"], [])
        self.assertIn("fees", data["notes"])
        self.assertIn("customer_fee_surcharge", data["notes"])
        dashboard = self.client.get("/api/v1/studio/finance/?range=30d").json()
        for key in (
            "range", "range_total", "range_refunds", "range_net", "range_pending",
            "sources", "chart", "top_readers", "top_articles", "top_products",
            "top_events", "cards", "operational",
        ):
            self.assertIn(key, dashboard)
        self.assertIsInstance(dashboard["sources"], list)
        self.assertEqual(len(dashboard["sources"]), 4)
        self.assertIsInstance(dashboard["chart"], list)
        self.assertIsInstance(dashboard["operational"]["upcoming_events"], list)

    def test_old_style_null_details_do_not_break_finance(self):
        T = PaymentTransaction.TransactionType
        blank_reader = User.objects.create_user(
            email="fin-null-reader@example.com",
            password="Reader-pass-123!",
            display_name="",
        )
        payment = PaymentTransaction.objects.create(
            reader=blank_reader,
            amount=Decimal("250.00"),
            currency="KES",
            transaction_type=T.PRODUCT_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="NULL-1",
            external_reference="NULL-1",
            metadata={},
            mismatch_reason={},
        )
        self.client.force_login(self.owner)
        dashboard = self.client.get("/api/v1/studio/finance/?range=30d")
        self.assertEqual(dashboard.status_code, 200)
        top = dashboard.json()["top_readers"]
        self.assertEqual(top[0]["name"], "")
        self.assertEqual(top[0]["email"], blank_reader.email)
        summary = self.client.get("/api/v1/studio/financial-summary/")
        self.assertEqual(summary.status_code, 200)
        listing = self.client.get("/api/v1/studio/finance/transactions/?range=30d")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(listing.json()["count"], 1)
        self.assertIn("Shop order", listing.json()["results"][0]["description"])
        self.assertEqual(payment.mismatch_reason, {})

    def test_operational_numbers_and_top_lists(self):
        from apps.events.models import Event
        from apps.products.models import Order, Product, ShopSettings
        from django.utils import timezone
        from datetime import timedelta

        self.client.force_login(self.owner)
        product = Product.objects.create(
            name="Tote bag",
            slug="fin-tote",
            short_description="Bag",
            full_description="Bag",
            price=Decimal("300"),
            currency="KES",
            status=Product.Status.PUBLISHED,
            stock_quantity=1,
        )
        order = Order.objects.create(
            reader=self.reader,
            order_number="JNL-2026-0001",
            status=Order.Status.PAID,
            customer_name="Reader",
            phone="0712345678",
            email="fin-reader@example.com",
            subtotal=Decimal("300"),
            total=Decimal("300"),
            currency="KES",
        )
        Event.objects.create(
            title="Future reading",
            slug="future-reading",
            start_at=timezone.now() + timedelta(days=3),
            end_at=timezone.now() + timedelta(days=3, hours=2),
            venue="Nairobi",
            delivery_mode="IN_PERSON",
            timezone="UTC",
            status=Event.Status.PUBLISHED,
        )
        ShopSettings.objects.update_or_create(pk=1, defaults={"low_stock_threshold": 5})
        data = self.client.get("/api/v1/studio/finance/?range=30d").json()
        self.assertEqual(data["operational"]["orders_awaiting_collection"], 1)
        self.assertEqual(data["operational"]["low_stock_products"], 1)
        self.assertEqual(len(data["operational"]["upcoming_events"]), 1)
        self.assertEqual(data["operational"]["upcoming_events"][0]["title"], "Future reading")
        self.assertIn("value_given_away", data["operational"])
        dashboard = self.client.get("/api/v1/studio/dashboard/")
        self.assertEqual(dashboard.status_code, 200)
        self.assertIn("revenue_today", dashboard.json()["summary_extra"])
        self.assertIn("orders_to_prepare", dashboard.json()["summary_extra"])
        self.assertIn("needs_attention", dashboard.json())
        order.delete()
        product.delete()

    def test_overview_today_earnings_matches_finance_today_card(self):
        from datetime import timedelta
        from django.utils import timezone

        T = PaymentTransaction.TransactionType
        now = timezone.now()
        self._payment("TODAY-ART", 1200, T.ARTICLE_PURCHASE, created_at=now)
        self._payment("TODAY-MEM", 300, T.MEMBERSHIP_PURCHASE, created_at=now)
        self._payment("TODAY-SHOP", 500, T.PRODUCT_PURCHASE, created_at=now)
        self._payment("TODAY-FAIL", 999, T.ARTICLE_PURCHASE, status=PaymentTransaction.Status.FAILED)
        self._payment("OLD-ART", 700, T.ARTICLE_PURCHASE, created_at=now - timedelta(days=3))
        self.client.force_login(self.owner)
        overview = self.client.get("/api/v1/studio/dashboard/").json()
        finance = self.client.get("/api/v1/studio/finance/?range=today").json()
        self.assertEqual(overview["summary_extra"]["revenue_today"], finance["cards"]["today"])
        self.assertEqual(overview["summary_extra"]["revenue_today"], "2000.00")
