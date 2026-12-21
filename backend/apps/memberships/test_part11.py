from datetime import datetime, timezone as dt_timezone
from decimal import Decimal

from django.test import Client, TestCase
from django.urls import reverse

from apps.accounts.models import PublicationManager, User
from .models import PaymentTransaction


class StudioPaymentsFilterAndExportTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.owner = User.objects.create_user(
            email="pay11-owner@example.com",
            password="Owner-pass-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="reader11@example.com",
            password="Reader-pass-123!",
            display_name="Reader Eleven",
            username="reader_eleven",
        )
        self.list_url = reverse("studio:payment-list")
        self.export_url = reverse("studio:payment-export")
        self.late = self.make_payment(
            reference="MEM-LATE-1",
            created_at=datetime(2026, 12, 18, 21, 30, tzinfo=dt_timezone.utc),  # 19 Dec 00:30 Nairobi
            status=PaymentTransaction.Status.MISMATCH,
            mismatch_reason={"reason": "amount_mismatch", "expected_amount": "500.00", "received_amount": "100.00", "expected_currency": "KES", "received_currency": "KES"},
        )
        self.early = self.make_payment(
            reference="MEM-EARLY-1",
            created_at=datetime(2026, 12, 18, 20, 30, tzinfo=dt_timezone.utc),  # 18 Dec 23:30 Nairobi
            status=PaymentTransaction.Status.SUCCESSFUL,
        )

    def make_payment(self, *, reference, created_at, status, mismatch_reason=None):
        values = {
            "reader": self.reader,
            "amount": Decimal("500.00"),
            "currency": "KES",
            "transaction_type": PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            "status": status,
            "internal_reference": reference,
            "external_reference": reference,
        }
        if mismatch_reason is not None:
            values["mismatch_reason"] = mismatch_reason
        payment = PaymentTransaction.objects.create(**values)
        PaymentTransaction.objects.filter(pk=payment.pk).update(created_at=created_at)
        payment.refresh_from_db()
        return payment

    def test_search_by_reference_email_and_username(self):
        self.client.force_login(self.owner)
        for term in ("reader11@example.com", "@reader_eleven"):
            response = self.client.get(self.list_url, {"search": term})
            self.assertEqual(response.status_code, 200, term)
            references = [row["internal_reference"] for row in response.json()["results"]]
            self.assertEqual(set(references), {"MEM-LATE-1", "MEM-EARLY-1"}, term)
        response = self.client.get(self.list_url, {"search": "MEM-EARLY"})
        self.assertEqual(
            [row["internal_reference"] for row in response.json()["results"]],
            ["MEM-EARLY-1"],
        )
        response = self.client.get(self.list_url, {"search": "@nobody"})
        self.assertEqual(response.json()["results"], [])
        response = self.client.get(self.list_url, {"search": "MEM-LATE-1"})
        self.assertEqual(
            [row["internal_reference"] for row in response.json()["results"]],
            ["MEM-LATE-1"],
        )

    def test_date_range_uses_nairobi_days(self):
        self.client.force_login(self.owner)
        response = self.client.get(self.list_url, {"date_from": "2026-12-19"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row["internal_reference"] for row in response.json()["results"]],
            ["MEM-LATE-1"],
        )
        response = self.client.get(self.list_url, {"date_to": "2026-12-18"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row["internal_reference"] for row in response.json()["results"]],
            ["MEM-EARLY-1"],
        )
        response = self.client.get(
            self.list_url, {"date_from": "2026-12-19", "date_to": "2026-12-18"}
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("date_to", response.json())
        response = self.client.get(self.list_url, {"date_from": "18/12/2026"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("date_from", response.json())

    def test_csv_export_is_filtered_and_owner_only(self):
        self.client.force_login(self.owner)
        response = self.client.get(
            self.export_url,
            {"status": "MISMATCH", "search": "MEM-LATE-1"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "text/csv")
        self.assertIn("attachment; filename=", response["Content-Disposition"])
        text = response.content.decode("utf-8")
        header = text.splitlines()[0]
        self.assertIn("Recorded,Status,Type,Reader,Email,Username", header)
        self.assertIn("MEM-LATE-1", text)
        self.assertIn("Held for review", text)
        self.assertIn("@reader_eleven", text)
        self.assertIn("amount mismatch", text)
        self.assertNotIn("MEM-EARLY-1", text)

        self.client.force_login(self.reader)
        forbidden = self.client.get(self.export_url)
        self.assertEqual(forbidden.status_code, 403)
        self.client.logout()
        self.assertEqual(self.client.get(self.export_url).status_code, 403)
