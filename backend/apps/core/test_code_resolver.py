"""Shared code resolver tests: every identifier, normalisation and outcome."""
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.core.codes import SHORT_CODE_ALPHABET, format_short_code, normalise_code
from apps.core.verification import verification_url
from apps.core.verification_resolve import repair_codes
from apps.events.models import Event, EventTicketOrder, IssuedTicket, TicketType
from apps.events.services import issue_tickets
from apps.memberships.models import PaymentTransaction
from apps.products.models import Order


@override_settings(ALLOWED_HOSTS=["testserver"], FRONTEND_URL="https://thejournal.test")
class CodeResolverTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client()
        self.reader = User.objects.create_user(
            email="resolver-reader@example.test",
            password="Reader-password-123!",
            display_name="Amina Njeri",
            username="resolveramina",
        )
        self.owner = User.objects.create_user(
            email="resolver-owner@example.test",
            password="Owner-password-123!",
            display_name="The Owner",
            username="resolverowner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.staff = User.objects.create_user(
            email="resolver-staff@example.test",
            password="Staff-password-123!",
            display_name="Staff Moderator",
            username="resolverstaff",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.staff, is_primary_owner=False, is_active=True
        )
        self.now = timezone.now()
        self.event = Event.objects.create(
            title="Future Talk",
            slug="resolver-future-talk",
            delivery_mode=Event.DeliveryMode.IN_PERSON,
            venue="Nairobi Hall",
            start_at=self.now + timedelta(hours=3),
            end_at=self.now + timedelta(hours=5),
            status=Event.Status.PUBLISHED,
            published_at=self.now,
        )
        self.ticket_type = TicketType.objects.create(
            event=self.event,
            name="Standard",
            price=Decimal("500.00"),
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
            unit_price=Decimal("500.00"),
            amount=Decimal("500.00"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TKT-RESOLVER-1",
            holder_name="Amina Njeri",
            holder_email="resolver-reader@example.test",
            purchased_at=self.now,
        )
        self.ticket = issue_tickets(self.ticket_order)[0]
        self.pickup = Order.objects.create(
            order_number="JNL-2026-0001",
            reader=self.reader,
            status=Order.Status.PAID,
            fulfilment_method=Order.FulfilmentMethod.COLLECTION,
            customer_name="Amina Njeri",
            phone="0712345678",
            email="resolver-reader@example.test",
            subtotal=Decimal("1500.00"),
            total=Decimal("1500.00"),
            currency="KES",
            payment_reference="ORD-RESOLVER-1",
            collection_code="PICKUPLONGTOKEN1234567890",
            short_code="K7M2P9XQ4R",
            paid_at=self.now,
        )
        self.delivery = Order.objects.create(
            order_number="JNL-2026-0002",
            reader=self.reader,
            status=Order.Status.CONFIRMED,
            fulfilment_method=Order.FulfilmentMethod.DELIVERY,
            customer_name="Amina Njeri",
            phone="0712345678",
            email="resolver-reader@example.test",
            subtotal=Decimal("1500.00"),
            total=Decimal("1500.00"),
            currency="KES",
            payment_reference="ORD-RESOLVER-2",
            collection_code="DELIVERYLONGTOKEN1234567890",
            short_code="H3N8W2Y6T4",
            paid_at=self.now,
        )
        self.payment = PaymentTransaction.objects.create(
            reader=self.reader,
            amount=Decimal("50.00"),
            currency="KES",
            transaction_type=PaymentTransaction.TransactionType.OTHER,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="ART-RESOLVER-1",
            confirmed_at=self.now,
            receipt_code="receipt-token_ABC123",
            short_code="R5P7X9M2Q4",
        )

    def test_short_code_alphabet_and_grouping(self):
        self.assertEqual(len(self.ticket.short_code), 10)
        for char in self.ticket.short_code:
            self.assertIn(char, SHORT_CODE_ALPHABET)
        self.assertNotIn("0", SHORT_CODE_ALPHABET)
        self.assertNotIn("O", SHORT_CODE_ALPHABET)
        self.assertNotIn("1", SHORT_CODE_ALPHABET)
        self.assertNotIn("I", SHORT_CODE_ALPHABET)
        self.assertNotIn("L", SHORT_CODE_ALPHABET)
        self.assertNotIn("U", SHORT_CODE_ALPHABET)
        self.assertEqual(format_short_code("K7M2P9XQ4R"), "K7M2P-9XQ4R")

    def test_every_identifier_format_resolves_for_all_five_item_types(self):
        self.client.force_login(self.staff)
        ticket = self.ticket
        ticket_identifiers = [
            ticket.short_code,
            format_short_code(ticket.short_code),
            ticket.code,
            verification_url(ticket.code),
            f"  {ticket.short_code.lower()}  ",
        ]
        for value in ticket_identifiers:
            response = self.client.get(f"/api/v1/studio/verify/", {"code": value})
            self.assertEqual(response.status_code, 200, value)
            self.assertEqual(response.json()["kind"], "ticket", value)

        order_identifiers = [
            self.pickup.short_code,
            format_short_code(self.pickup.short_code),
            self.pickup.collection_code,
            self.pickup.order_number,
            self.pickup.order_number.lower(),
            verification_url(self.pickup.collection_code),
        ]
        for value in order_identifiers:
            response = self.client.get(f"/api/v1/studio/verify/", {"code": value})
            self.assertEqual(response.status_code, 200, value)
            self.assertEqual(response.json()["kind"], "order", value)

        for value in [
            self.payment.short_code,
            format_short_code(self.payment.short_code),
            self.payment.receipt_code,
            verification_url(self.payment.receipt_code),
        ]:
            response = self.client.get(f"/api/v1/studio/verify/", {"code": value})
            self.assertEqual(response.status_code, 200, value)
            self.assertEqual(response.json()["kind"], "receipt", value)

    def test_normalisation_corpus(self):
        self.client.force_login(self.staff)
        code = self.pickup.short_code
        spaced = f" {code[:5].lower()}-{code[5:]} "
        forms = [
            spaced,
            f"{code[:5]} {code[5:]}",
            f"https://thejournal.test/verify/{code}",
            f"https://thejournal.test/verify/{code}/",
            f"https://thejournal.test/verify/{code}?utm_source=qr",
            f"\u200b{code}\u200b",
            f"{code[:5]}-{code[5:]}",
        ]
        for value in forms:
            response = self.client.get("/api/v1/studio/verify/", {"code": value})
            self.assertEqual(response.status_code, 200, repr(value))
            self.assertEqual(response.json()["kind"], "order", repr(value))
        self.assertEqual(normalise_code("k7m2p-9xq4r"), "K7M2P9XQ4R")

    def test_lookalike_characters_in_legacy_hex_tickets(self):
        self.client.force_login(self.staff)
        self.ticket.code = "A0B1C2D3E4F5A6B7C8D9E0F1A2B3C4D5"
        self.ticket.short_code = None
        self.ticket.save(update_fields=["code", "short_code"])
        typed = "AOBIC2D3E4F5A6B7C8D9EOF1A2B3C4D5"
        response = self.client.get("/api/v1/studio/verify/", {"code": typed})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["kind"], "ticket")

    def test_payment_reference_gives_helpful_message(self):
        self.client.force_login(self.staff)
        response = self.client.get("/api/v1/studio/verify/", {"code": "ORD-RESOLVER-1"})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["reason"], "payment_reference")
        self.assertEqual(
            response.json()["message"],
            "That is a payment reference. Use the code shown on the ticket or pass.",
        )

    def test_owner_and_staff_can_check_in_and_second_scan_reports_first_time(self):
        for user in (self.owner, self.staff):
            ticket_order = EventTicketOrder.objects.create(
                reader=self.reader,
                event=self.event,
                ticket_type=self.ticket_type,
                event_title=self.event.title,
                ticket_type_name=self.ticket_type.name,
                quantity=1,
                unit_price=Decimal("0"),
                amount=Decimal("0"),
                currency="KES",
                status=EventTicketOrder.Status.SUCCESSFUL,
                transaction_reference=f"TKTFREE-{user.pk}",
                holder_name="Amina Njeri",
                holder_email="resolver-reader@example.test",
                purchased_at=self.now,
            )
            ticket = issue_tickets(ticket_order)[0]
            client = Client()
            client.force_login(user)
            first = client.post(
                "/api/v1/studio/verify/",
                {"code": format_short_code(ticket.short_code), "action": "checkin"},
                content_type="application/json",
            )
            self.assertEqual(first.status_code, 200, first.content)
            second = client.post(
                "/api/v1/studio/verify/",
                {"code": ticket.code, "action": "checkin"},
                content_type="application/json",
            )
            self.assertEqual(second.status_code, 409)
            self.assertEqual(second.json()["reason"], "already_used")
            self.assertIn("Already used at", second.json()["detail"])
            self.assertIn(user.display_name, second.json()["detail"])

    def test_owner_action_repairs_missing_codes_and_is_idempotent(self):
        IssuedTicket.objects.filter(pk=self.ticket.pk).update(short_code=None)
        Order.objects.filter(pk=self.pickup.pk).update(short_code=None)
        PaymentTransaction.objects.filter(pk=self.payment.pk).update(short_code=None)
        result = repair_codes()
        self.assertEqual(result, {"tickets": 1, "orders": 1, "receipts": 1})
        self.ticket.refresh_from_db()
        self.pickup.refresh_from_db()
        self.payment.refresh_from_db()
        self.assertEqual(len(self.ticket.short_code), 10)
        self.assertEqual(len(self.pickup.short_code), 10)
        self.assertEqual(len(self.payment.short_code), 10)
        self.assertEqual(
            repair_codes(), {"tickets": 0, "orders": 0, "receipts": 0}
        )
        self.client.force_login(self.staff)
        denied = self.client.post("/api/v1/studio/payments/repair-codes/", {})
        self.assertIn(denied.status_code, (403, 404))
        self.client.force_login(self.owner)
        allowed = self.client.post("/api/v1/studio/payments/repair-codes/", {})
        self.assertEqual(allowed.status_code, 200, allowed.content)

    def test_unpaid_order_shows_its_status_message(self):
        self.client.force_login(self.staff)
        self.pickup.status = Order.Status.PENDING
        self.pickup.save(update_fields=["status"])
        response = self.client.get("/api/v1/studio/verify/", {"code": self.pickup.short_code})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["reason"], "unpaid")
        self.assertIn("not paid yet", response.json()["message"].lower())

    def test_event_window_early_in_window_and_late(self):
        early = Event.objects.create(
            title="Later Talk",
            slug="later-talk",
            venue="Hall",
            start_at=self.now + timedelta(days=2),
            end_at=self.now + timedelta(days=2, hours=2),
            status=Event.Status.PUBLISHED,
            published_at=self.now,
        )
        early_type = TicketType.objects.create(
            event=early, name="Standard", price=Decimal("0"), quantity_available=5
        )
        early_order = EventTicketOrder.objects.create(
            reader=self.reader,
            event=early,
            ticket_type=early_type,
            event_title=early.title,
            ticket_type_name=early_type.name,
            quantity=1,
            unit_price=Decimal("0"),
            amount=Decimal("0"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TKTFREE-EARLY",
            holder_name="Amina Njeri",
            holder_email="resolver-reader@example.test",
            purchased_at=self.now,
        )
        early_ticket = issue_tickets(early_order)[0]
        self.client.force_login(self.staff)
        response = self.client.get("/api/v1/studio/verify/", {"code": early_ticket.short_code})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["reason"], "too_early")
        self.assertIn("Check-in opens", response.json()["message"])

        late = Event.objects.create(
            title="Past Talk",
            slug="past-talk",
            venue="Hall",
            start_at=self.now + timedelta(days=1),
            end_at=self.now + timedelta(days=1, hours=2),
            status=Event.Status.PUBLISHED,
            published_at=self.now,
        )
        Event.objects.filter(pk=late.pk).update(
            start_at=self.now - timedelta(days=2),
            end_at=self.now - timedelta(days=2) + timedelta(hours=2),
        )
        late.refresh_from_db()
        late_type = TicketType.objects.create(
            event=late, name="Standard", price=Decimal("0"), quantity_available=5
        )
        late_order = EventTicketOrder.objects.create(
            reader=self.reader,
            event=late,
            ticket_type=late_type,
            event_title=late.title,
            ticket_type_name=late_type.name,
            quantity=1,
            unit_price=Decimal("0"),
            amount=Decimal("0"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TKTFREE-LATE",
            holder_name="Amina Njeri",
            holder_email="resolver-reader@example.test",
            purchased_at=self.now - timedelta(days=3),
        )
        late_ticket = issue_tickets(late_order)[0]
        response = self.client.get("/api/v1/studio/verify/", {"code": late_ticket.short_code})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["reason"], "window_closed")

    def test_cancelled_event_and_ticket_are_distinct(self):
        self.client.force_login(self.staff)
        self.event.status = Event.Status.ARCHIVED
        self.event.save(update_fields=["status"])
        response = self.client.get("/api/v1/studio/verify/", {"code": self.ticket.short_code})
        self.assertEqual(response.status_code, 410)
        self.assertEqual(response.json()["reason"], "event_cancelled")
        self.event.status = Event.Status.PUBLISHED
        self.event.save(update_fields=["status"])
        self.ticket_order.status = EventTicketOrder.Status.CANCELLED
        self.ticket_order.save(update_fields=["status"])
        response = self.client.get("/api/v1/studio/verify/", {"code": self.ticket.short_code})
        self.assertEqual(response.status_code, 410)
        self.assertEqual(response.json()["reason"], "ticket_cancelled")

    def test_unknown_code_is_404_and_anonymous_gets_sign_in_needed(self):
        response = self.client.get("/api/v1/studio/verify/", {"code": "NOPE-123"})
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["reason"], "sign_in_needed")
        self.client.force_login(self.staff)
        response = self.client.get("/api/v1/studio/verify/", {"code": "NOPE-123"})
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["reason"], "not_found")
        self.assertIn("NOPE123", response.json()["message"])

    def test_mfa_required_is_its_own_response(self):
        self.owner.totp_enabled_at = timezone.now()
        self.owner.save(update_fields=["totp_enabled_at"])
        self.client.force_login(self.owner)
        response = self.client.get("/api/v1/studio/verify/", {"code": self.ticket.short_code})
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "mfa_required")

    def test_staff_lookup_is_rate_limited(self):
        self.client.force_login(self.staff)
        for _ in range(61):
            response = self.client.get("/api/v1/studio/verify/", {"code": "NOPE-123"})
        self.assertEqual(response.status_code, 429)

    def test_qr_payload_uses_public_site_url_and_matches_route(self):
        with override_settings(FRONTEND_URL="https://thejournal.example"):
            self.assertEqual(
                verification_url(self.ticket.code),
                f"https://thejournal.example/verify/{self.ticket.code}",
            )
        self.assertEqual(
            verification_url("ABC123"),
            "https://thejournal.test/verify/ABC123",
        )

    def test_public_verify_used_returns_409_without_personal_data(self):
        self.client.force_login(self.staff)
        self.client.post(
            "/api/v1/studio/verify/",
            {"code": self.ticket.short_code, "action": "checkin"},
            content_type="application/json",
        )
        self.client.logout()
        response = self.client.get(f"/api/v1/verify/{self.ticket.short_code}/")
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["reason"], "already_used")
        raw = response.content.decode("utf-8")
        self.assertNotIn("Amina", raw)
        self.assertNotIn("resolver-reader@example.test", raw)
