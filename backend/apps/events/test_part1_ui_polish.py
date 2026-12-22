from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.test import Client, TestCase
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.memberships.models import PaymentTransaction
from .models import Event, EventTicketOrder, IssuedTicket, TicketType
from .services import TicketSalesClosed, checkout_ticket, process_verified_event_ticket_order


class EventSalesWindowTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.owner = User.objects.create_user(
            email="ev1-owner@example.com",
            password="Owner-pass-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="ev1-reader@example.com",
            password="Reader-pass-123!",
            display_name="Reader",
        )
        self.now = timezone.now()

    def event_payload(self, **overrides):
        payload = {
            "title": "Window event",
            "venue": "The Hall",
            "delivery_mode": "IN_PERSON",
            "start_at": (self.now + timedelta(days=3)).isoformat(),
            "end_at": (self.now + timedelta(days=3, hours=2)).isoformat(),
            "timezone": "Africa/Nairobi",
            "status": "DRAFT",
        }
        payload.update(overrides)
        return payload

    def create_event(self, **overrides):
        values = {
            "title": f"Event {Event.objects.count() + 1}",
            "slug": f"event-{Event.objects.count() + 1}",
            "venue": "The Hall",
            "delivery_mode": Event.DeliveryMode.IN_PERSON,
            "start_at": self.now + timedelta(days=3),
            "end_at": self.now + timedelta(days=3, hours=2),
            "status": Event.Status.PUBLISHED,
            "published_at": self.now,
        }
        values.update(overrides)
        return Event.objects.create(**values)

    def create_ticket(self, event, **overrides):
        values = {
            "event": event,
            "name": f"Ticket {TicketType.objects.count() + 1}",
            "price": Decimal("0"),
            "currency": "KES",
            "quantity_available": 10,
            "is_active": True,
        }
        values.update(overrides)
        return TicketType.objects.create(**values)

    def test_past_start_rejected(self):
        self.client.force_login(self.owner)
        response = self.client.post(
            "/api/v1/studio/events/",
            self.event_payload(
                start_at=(self.now - timedelta(hours=1)).isoformat(),
                end_at=(self.now + timedelta(hours=2)).isoformat(),
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("start_at", response.json())

    def test_end_before_start_too_short_and_too_long_rejected(self):
        self.client.force_login(self.owner)
        start = self.now + timedelta(days=2)
        for end, field in (
            (start - timedelta(minutes=1), "end_at"),
            (start + timedelta(minutes=10), "end_at"),
            (start + timedelta(days=14, minutes=1), "end_at"),
        ):
            response = self.client.post(
                "/api/v1/studio/events/",
                self.event_payload(start_at=start.isoformat(), end_at=end.isoformat()),
                content_type="application/json",
            )
            self.assertEqual(response.status_code, 400, end)
            self.assertIn(field, response.json())
        valid = self.client.post(
            "/api/v1/studio/events/",
            self.event_payload(
                start_at=start.isoformat(),
                end_at=(start + timedelta(minutes=15)).isoformat(),
            ),
            content_type="application/json",
        )
        self.assertEqual(valid.status_code, 201, valid.content)

    def test_event_sales_window_validation_on_api(self):
        self.client.force_login(self.owner)
        start = self.now + timedelta(days=3)
        end = start + timedelta(hours=2)
        # Close before start is allowed.
        before_start = self.client.post(
            "/api/v1/studio/events/",
            self.event_payload(
                start_at=start.isoformat(),
                end_at=end.isoformat(),
                sales_end_at=(start - timedelta(hours=2)).isoformat(),
            ),
            content_type="application/json",
        )
        self.assertEqual(before_start.status_code, 201, before_start.content)
        event_id = before_start.json()["id"]

        # Close before open rejected.
        early_close = self.client.post(
            "/api/v1/studio/events/",
            self.event_payload(
                title="Early close",
                start_at=start.isoformat(),
                end_at=end.isoformat(),
                sales_start_at=(self.now + timedelta(days=1)).isoformat(),
                sales_end_at=(self.now + timedelta(hours=12)).isoformat(),
            ),
            content_type="application/json",
        )
        self.assertEqual(early_close.status_code, 400)
        self.assertIn("sales_end_at", early_close.json())

        # Close after event end rejected.
        late_close = self.client.post(
            "/api/v1/studio/events/",
            self.event_payload(
                title="Late close",
                start_at=start.isoformat(),
                end_at=end.isoformat(),
                sales_end_at=(end + timedelta(hours=1)).isoformat(),
            ),
            content_type="application/json",
        )
        self.assertEqual(late_close.status_code, 400)
        self.assertIn("sales_end_at", late_close.json())

        # Sales open must be in the future.
        past_open = self.client.patch(
            f"/api/v1/studio/events/{event_id}/",
            {"sales_start_at": (self.now - timedelta(hours=1)).isoformat()},
            content_type="application/json",
        )
        self.assertEqual(past_open.status_code, 400)
        self.assertIn("sales_start_at", past_open.json())

    def test_purchase_blocked_before_open_after_close_and_after_end(self):
        before_open = self.create_event(sales_start_at=self.now + timedelta(hours=2))
        ticket = self.create_ticket(before_open)
        with self.assertRaises(TicketSalesClosed):
            checkout_ticket(self.reader, ticket.id, 1, "Reader", "r@example.com")
        self.assertEqual(before_open.sales_status(), "NOT_STARTED")

        after_close = self.create_event(
            sales_end_at=self.now + timedelta(hours=2)
        )
        after_close.sales_end_at = self.now - timedelta(minutes=1)
        Event.objects.filter(pk=after_close.pk).update(
            sales_end_at=self.now - timedelta(minutes=1)
        )
        after_close.refresh_from_db()
        ticket = self.create_ticket(after_close)
        with self.assertRaises(TicketSalesClosed):
            checkout_ticket(self.reader, ticket.id, 1, "Reader", "r@example.com")
        self.assertEqual(after_close.sales_status(), "SALES_CLOSED")

        ended = self.create_event()
        Event.objects.filter(pk=ended.pk).update(
            start_at=self.now - timedelta(hours=2),
            end_at=self.now - timedelta(hours=1),
        )
        ended.refresh_from_db()
        ticket = self.create_ticket(ended)
        with self.assertRaises(TicketSalesClosed):
            checkout_ticket(self.reader, ticket.id, 1, "Reader", "r@example.com")
        self.assertEqual(ended.sales_status(), "EVENT_ENDED")

    def test_late_confirmation_after_sales_close_fulfils(self):
        event = self.create_event(sales_end_at=self.now + timedelta(hours=1))
        ticket = self.create_ticket(event, price=Decimal("500"))
        order, payment, amount_subunits, reference = checkout_ticket(
            self.reader, ticket.id, 1, "Reader", "ev1-reader@example.com"
        )
        payment.external_reference = payment.internal_reference
        payment.save(update_fields=["external_reference", "updated_at"])
        Event.objects.filter(pk=event.pk).update(
            start_at=self.now - timedelta(hours=3),
            end_at=self.now - timedelta(hours=2),
            sales_end_at=self.now - timedelta(minutes=5),
        )
        from types import SimpleNamespace

        verification = SimpleNamespace(
            status="success",
            reference=payment.external_reference,
            amount=amount_subunits,
            currency=payment.currency,
            fees=None,
        )
        fulfilled = process_verified_event_ticket_order(
            reference, verification, reader_id=self.reader.id
        )
        self.assertEqual(fulfilled.status, EventTicketOrder.Status.SUCCESSFUL)
        self.assertEqual(IssuedTicket.objects.filter(order=fulfilled).count(), 1)
        self.assertEqual(
            PaymentTransaction.objects.get(pk=payment.pk).status, "SUCCESSFUL"
        )

    def test_edit_rules_for_sold_tickets(self):
        event = self.create_event()
        ticket = self.create_ticket(event, quantity_available=5)
        order = EventTicketOrder.objects.create(
            reader=self.reader,
            event=event,
            ticket_type=ticket,
            event_title=event.title,
            ticket_type_name=ticket.name,
            quantity=3,
            unit_price=Decimal("0"),
            amount=Decimal("0"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TKT-EDIT-1",
            holder_name="Reader",
            holder_email="ev1-reader@example.com",
            purchased_at=self.now,
        )
        self.assertTrue(order.pk)

        self.client.force_login(self.owner)
        too_low = self.client.patch(
            f"/api/v1/studio/events/{event.pk}/tickets/{ticket.pk}/",
            {"quantity_available": 2},
            content_type="application/json",
        )
        self.assertEqual(too_low.status_code, 400)
        self.assertIn("quantity_available", too_low.json())

        moved_start = self.client.patch(
            f"/api/v1/studio/events/{event.pk}/",
            {"start_at": (self.now + timedelta(days=5)).isoformat()},
            content_type="application/json",
        )
        self.assertEqual(moved_start.status_code, 400)
        self.assertIn("start_at", moved_start.json())

        shorter = self.client.patch(
            f"/api/v1/studio/events/{event.pk}/",
            {"end_at": (self.now + timedelta(days=3, hours=1)).isoformat()},
            content_type="application/json",
        )
        self.assertEqual(shorter.status_code, 400)
        self.assertIn("end_at", shorter.json())

        # Extending the end and keeping quantity at or above sold is allowed.
        extended = self.client.patch(
            f"/api/v1/studio/events/{event.pk}/",
            {"end_at": (self.now + timedelta(days=3, hours=4)).isoformat()},
            content_type="application/json",
        )
        self.assertEqual(extended.status_code, 200, extended.content)
        same = self.client.patch(
            f"/api/v1/studio/events/{event.pk}/tickets/{ticket.pk}/",
            {"quantity_available": 3},
            content_type="application/json",
        )
        self.assertEqual(same.status_code, 200, same.content)

    def test_event_accepts_sales_window_fields_in_api(self):
        self.client.force_login(self.owner)
        start = self.now + timedelta(days=4)
        end = start + timedelta(hours=2)
        response = self.client.post(
            "/api/v1/studio/events/",
            self.event_payload(
                start_at=start.isoformat(),
                end_at=end.isoformat(),
                sales_start_at=(self.now + timedelta(hours=1)).isoformat(),
                sales_end_at=(start - timedelta(hours=1)).isoformat(),
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        data = response.json()
        self.assertIsNotNone(data["sales_start_at"])
        self.assertIsNotNone(data["sales_end_at"])
