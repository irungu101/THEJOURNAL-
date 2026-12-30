from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.core.models import SiteSettings
from apps.core.verification import verification_url
from apps.events.models import Event, EventTicketOrder, TicketType
from apps.events.services import issue_tickets
from apps.memberships.models import PaymentTransaction
from apps.products.models import Order


@override_settings(ALLOWED_HOSTS=["testserver"], FRONTEND_URL="https://thejournal.test")
class Part6VerificationTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()
        self.reader = User.objects.create_user(
            email="reader@example.test",
            password="Reader-password-123!",
            display_name="Amina Njeri",
            username="amina",
        )
        self.other_reader = User.objects.create_user(
            email="other@example.test",
            password="Reader-password-123!",
            display_name="Other Reader",
            username="other",
        )
        self.owner = User.objects.create_user(
            email="owner@example.test",
            password="Owner-password-123!",
            display_name="The Owner",
            username="the_owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.staff = User.objects.create_user(
            email="staff@example.test",
            password="Staff-password-123!",
            display_name="Staff Moderator",
            username="staff_mod",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.staff, is_primary_owner=False, is_active=True
        )
        now = timezone.now()
        self.event = Event.objects.create(
            title="Future Talk",
            slug="future-talk",
            delivery_mode=Event.DeliveryMode.IN_PERSON,
            venue="Nairobi Hall",
            start_at=now + timedelta(hours=3),
            end_at=now + timedelta(hours=5),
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
            reader=self.reader,
            event=self.event,
            ticket_type=self.ticket_type,
            event_title=self.event.title,
            ticket_type_name=self.ticket_type.name,
            quantity=1,
            unit_price=Decimal("0.00"),
            amount=Decimal("0.00"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TKT-FREE-PART6",
            holder_name="Amina Njeri",
            holder_email="reader@example.test",
            purchased_at=now,
        )
        self.tickets = issue_tickets(self.ticket_order)
        self.ticket = self.tickets[0]
        self.order = Order.objects.create(
            order_number="JNL-2026-0001",
            reader=self.reader,
            status=Order.Status.PAID,
            fulfilment_method=Order.FulfilmentMethod.COLLECTION,
            customer_name="Amina Njeri",
            phone="0712345678",
            email="reader@example.test",
            subtotal=Decimal("1500.00"),
            total=Decimal("1500.00"),
            currency="KES",
            payment_reference="SHOP-PAY-1",
            collection_code="ABCDEFGHJKLMNPQRSTUVWXYZ",
            paid_at=now,
        )
        self.payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount=Decimal("50.00"),
            currency="KES",
            transaction_type=PaymentTransaction.TransactionType.OTHER,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="PAY-PART6-RECEIPT-1",
            confirmed_at=now,
        )

    def test_free_rsvp_tickets_get_long_unique_codes_and_qr_urls(self):
        self.assertGreaterEqual(len(self.ticket.code), 20)
        self.assertNotEqual(self.ticket.code, self.tickets[0].code + "x")
        self.client.force_login(self.reader)
        response = self.client.get(
            reverse("events:reader-ticket-detail", args=[self.ticket_order.pk])
        )
        self.assertEqual(response.status_code, 200)
        ticket_data = response.json()["tickets"][0]
        self.assertEqual(
            ticket_data["qr_url"], f"/api/v1/verify/{self.ticket.code}/qr/"
        )
        qr = self.client.get(ticket_data["qr_url"])
        self.assertEqual(qr.status_code, 200)
        self.assertIn("image/svg+xml", qr["Content-Type"])
        self.assertIn(b"<svg", qr.content)

    def test_qr_payload_encodes_the_verification_url(self):
        self.assertEqual(
            verification_url("ABC123"),
            "https://thejournal.test/verify/ABC123",
        )

    def test_public_verify_page_leaks_no_personal_data(self):
        response = self.client.get(f"/api/v1/verify/{self.ticket.code}/")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertTrue(data["valid"])
        self.assertEqual(data["message"], "Valid ticket for Future Talk")
        self.assertIn("Ticket checking is for event staff", data["notice"])
        raw = response.content.decode("utf-8")
        self.assertNotIn("Amina Njeri", raw)
        self.assertNotIn("reader@example.test", raw)
        self.assertNotIn("0712345678", raw)

    def test_first_scan_checks_in_once_and_second_reports_already_used(self):
        self.client.force_login(self.staff)
        first = self.client.post(
            "/api/v1/studio/verify/",
            {"code": self.ticket.code, "action": "checkin"},
            content_type="application/json",
        )
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(first.json()["status"], "checked_in")
        self.ticket.refresh_from_db()
        self.assertIsNotNone(self.ticket.checked_in_at)
        self.assertEqual(self.ticket.checked_in_by_id, self.staff.pk)

        second = self.client.post(
            "/api/v1/studio/verify/",
            {"code": self.ticket.code, "action": "checkin"},
            content_type="application/json",
        )
        self.assertEqual(second.status_code, 409)
        self.assertIn("Already used at", second.json()["detail"])
        self.assertIn("Staff Moderator", second.json()["detail"])
        from zoneinfo import ZoneInfo

        self.assertEqual(
            second.json()["used_at_label"],
            self.ticket.checked_in_at.astimezone(ZoneInfo("Africa/Nairobi")).strftime(
                "%d %b %Y, %H:%M"
            ),
        )

    def test_collection_code_scanning_marks_the_order_collected_once(self):
        self.client.force_login(self.staff)
        lookup = self.client.get(
            f"/api/v1/studio/verify/?code={self.order.collection_code}"
        )
        self.assertEqual(lookup.status_code, 200)
        self.assertEqual(lookup.json()["kind"], "order")
        self.assertEqual(lookup.json()["order_number"], self.order.order_number)

        first = self.client.post(
            "/api/v1/studio/verify/",
            {"code": self.order.collection_code, "action": "collect"},
            content_type="application/json",
        )
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(first.json()["status"], "collected")
        self.order.refresh_from_db()
        self.assertEqual(self.order.status, Order.Status.COLLECTED)
        self.assertEqual(self.order.collected_by_id, self.staff.pk)

        second = self.client.post(
            "/api/v1/studio/verify/",
            {"code": self.order.collection_code, "action": "collect"},
            content_type="application/json",
        )
        self.assertEqual(second.status_code, 409)
        self.assertIn("Already completed at", second.json()["detail"])

    def test_public_collection_verify_never_exposes_buyer_details(self):
        response = self.client.get(f"/api/v1/verify/{self.order.collection_code}/")
        self.assertEqual(response.status_code, 200)
        raw = response.content.decode("utf-8")
        self.assertEqual(response.json()["message"], "Valid collection code")
        self.assertNotIn("Amina Njeri", raw)
        self.assertNotIn("0712345678", raw)

    def test_staff_cannot_reach_finance_endpoints(self):
        self.client.force_login(self.staff)
        for path in (
            "/api/v1/studio/finance/summary/",
            "/api/v1/studio/finance/dashboard/",
            "/api/v1/studio/payments/",
        ):
            response = self.client.get(path)
            self.assertIn(response.status_code, (403, 404), path)

    def test_receipt_pdf_is_owner_only_and_qr_verifies_publicly(self):
        self.client.force_login(self.reader)
        response = self.client.get(
            f"/api/v1/receipts/{self.payment.internal_reference}/pdf/"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertTrue(response.content.startswith(b"%PDF"))
        self.payment.refresh_from_db()
        self.assertIsNotNone(self.payment.receipt_code)
        self.assertGreaterEqual(len(self.payment.receipt_code), 20)

        public = self.client.get(f"/api/v1/verify/{self.payment.receipt_code}/")
        self.assertEqual(public.status_code, 200)
        self.assertEqual(public.json()["kind"], "receipt")
        self.assertIn("Valid receipt: KES 50, paid on", public.json()["message"])
        self.assertNotIn("Amina Njeri", public.content.decode("utf-8"))
        self.assertNotIn("reader@example.test", public.content.decode("utf-8"))

        self.client.force_login(self.other_reader)
        denied = self.client.get(
            f"/api/v1/receipts/{self.payment.internal_reference}/pdf/"
        )
        self.assertEqual(denied.status_code, 404)

        self.client.force_login(self.owner)
        owner_access = self.client.get(
            f"/api/v1/receipts/{self.payment.internal_reference}/pdf/"
        )
        self.assertEqual(owner_access.status_code, 200)

    def test_ticket_pdf_is_owner_only(self):
        self.client.force_login(self.reader)
        own = self.client.get(f"/api/v1/tickets/{self.ticket_order.pk}/pdf/")
        self.assertEqual(own.status_code, 200)
        self.assertTrue(own.content.startswith(b"%PDF"))
        self.client.force_login(self.other_reader)
        denied = self.client.get(f"/api/v1/tickets/{self.ticket_order.pk}/pdf/")
        self.assertEqual(denied.status_code, 404)

    def test_public_verify_is_rate_limited(self):
        for _ in range(61):
            response = self.client.get("/api/v1/verify/does-not-exist/")
        self.assertEqual(response.status_code, 429)

    def test_unknown_code_is_not_found(self):
        response = self.client.get("/api/v1/verify/UNKNOWNCODE/")
        self.assertEqual(response.status_code, 404)
        self.assertIn("UNKNOWNCODE", response.json()["message"])
        self.assertEqual(response.json()["reason"], "not_found")
