from datetime import datetime, time, timedelta, timezone as dt_timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.core.test_journeys_commerce import PAYSTACK_TEST, FakePaystackResponse
from apps.memberships.models import PaymentTransaction
from .models import Event, EventTicketOrder, IssuedTicket, TicketType
from .services import (
    TicketSalesClosed,
    checkout_ticket,
    process_verified_event_ticket_order,
)

NAIROBI = ZoneInfo("Africa/Nairobi")


@override_settings(**PAYSTACK_TEST)
class EventDateLogicTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = User.objects.create_user(
            email="ev7-owner@example.com",
            password="Owner-pass-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(user=self.owner, is_primary_owner=True, is_active=True)
        self.reader = User.objects.create_user(
            email="ev7-reader@example.com",
            password="Reader-pass-123!",
            display_name="Reader",
        )
        self.now = timezone.now()

    def create_event(self, **overrides):
        values = {
            "title": "Date logic event",
            "slug": f"date-logic-{Event.objects.count() + 1}",
            "description": "An evening.",
            "venue": "The Hall",
            "delivery_mode": Event.DeliveryMode.IN_PERSON,
            "start_at": self.now + timedelta(days=3),
            "end_at": self.now + timedelta(days=3, hours=2),
            "timezone": "Africa/Nairobi",
            "status": Event.Status.PUBLISHED,
            "published_at": self.now,
        }
        values.update(overrides)
        start_at = values["start_at"]
        end_at = values.get("end_at")
        needs_bypass = start_at <= timezone.now() or (
            end_at is not None and end_at <= start_at
        )
        if not needs_bypass:
            return Event.objects.create(**values)
        real_start, real_end = start_at, end_at
        values["start_at"] = self.now + timedelta(days=3)
        values["end_at"] = self.now + timedelta(days=3, hours=2)
        event = Event.objects.create(**values)
        Event.objects.filter(pk=event.pk).update(start_at=real_start, end_at=real_end)
        event.refresh_from_db()
        return event

    def create_ticket(self, event, **overrides):
        values = {
            "event": event,
            "name": f"Ticket {TicketType.objects.count() + 1}",
            "price": Decimal("500"),
            "currency": "KES",
            "quantity_available": 10,
            "is_active": True,
        }
        values.update(overrides)
        return TicketType.objects.create(**values)

    def checkout(self, ticket, quantity=1):
        self.client.force_login(self.reader)
        with patch(
            "apps.memberships.paystack._open_request",
            side_effect=lambda request, timeout: FakePaystackResponse(
                __import__("json").loads(request.data)["reference"]
            ),
        ):
            return self.client.post(
                "/api/v1/payments/event/initialize/",
                {
                    "ticket_type_id": ticket.id,
                    "quantity": quantity,
                    "holder_name": "Reader One",
                    "holder_email": "ev7-reader@example.com",
                },
                content_type="application/json",
            )

    def test_no_end_time_means_2359_nairobi_on_start_day(self):
        self.client.force_login(self.owner)
        start = (self.now + timedelta(days=4)).isoformat()
        created = self.client.post(
            "/api/v1/studio/events/",
            {
                "title": "No end time",
                "venue": "The Hall",
                "delivery_mode": "IN_PERSON",
                "start_at": start,
                "timezone": "Africa/Nairobi",
                "status": "PUBLISHED",
            },
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201, created.content)
        event = Event.objects.get(pk=created.json()["id"])
        self.assertIsNone(event.end_at)
        local_start = event.start_at.astimezone(NAIROBI)
        expected = datetime.combine(local_start.date(), time(23, 59), tzinfo=NAIROBI)
        self.assertEqual(event.effective_end_at, expected.astimezone(dt_timezone.utc))
        self.assertEqual(
            datetime.fromisoformat(created.json()["effective_end_at"].replace("Z", "+00:00")),
            event.effective_end_at,
        )

        # An event from yesterday with no end time is treated as ended.
        yesterday = self.create_event(
            title="Yesterday",
            start_at=self.now - timedelta(days=1),
            end_at=None,
        )
        ticket = self.create_ticket(yesterday)
        self.assertTrue(yesterday.has_ended())
        response = self.checkout(ticket)
        self.assertEqual(response.status_code, 409)

    def test_no_tickets_after_event_ended(self):
        ended = self.create_event(
            title="Ended event",
            start_at=self.now - timedelta(days=2),
            end_at=self.now - timedelta(hours=1),
        )
        ticket = self.create_ticket(ended)
        response = self.checkout(ticket)
        self.assertEqual(response.status_code, 409)
        self.assertIn("closed", response.json()["detail"].lower())

    def test_stop_sales_at_start_option_default_keeps_sales_open_during_event(self):
        event = self.create_event(
            start_at=self.now + timedelta(hours=1),
            end_at=self.now + timedelta(hours=3),
        )
        ticket = self.create_ticket(event)
        # Move the event into the in-progress window.
        Event.objects.filter(pk=event.pk).update(
            start_at=self.now - timedelta(minutes=30),
            end_at=self.now + timedelta(minutes=90),
        )
        event.refresh_from_db()
        response = self.checkout(ticket)
        self.assertEqual(response.status_code, 200, response.content)

    def test_stop_sales_at_start_option_blocks_after_start(self):
        event = self.create_event(
            start_at=self.now + timedelta(hours=1),
            end_at=self.now + timedelta(hours=3),
            stop_sales_at_start=True,
        )
        ticket = self.create_ticket(event)
        Event.objects.filter(pk=event.pk).update(
            start_at=self.now - timedelta(minutes=5),
            end_at=self.now + timedelta(hours=2),
        )
        event.refresh_from_db()
        response = self.checkout(ticket)
        self.assertEqual(response.status_code, 409)

    def test_sale_window_must_sit_inside_event_end_on_create_and_edit(self):
        self.client.force_login(self.owner)
        event = self.create_event(
            start_at=self.now + timedelta(days=3),
            end_at=self.now + timedelta(days=3, hours=2),
        )
        tickets_url = f"/api/v1/studio/events/{event.pk}/tickets/"
        late = self.client.post(
            tickets_url,
            {
                "name": "Too late",
                "price": "500",
                "currency": "KES",
                "quantity_available": 5,
                "sales_start_at": (self.now + timedelta(days=1)).isoformat(),
                "sales_end_at": (self.now + timedelta(days=4)).isoformat(),
            },
            content_type="application/json",
        )
        self.assertEqual(late.status_code, 400)
        self.assertIn("sales_end_at", late.json())
        starts_after_end = self.client.post(
            tickets_url,
            {
                "name": "Starts late",
                "price": "500",
                "currency": "KES",
                "quantity_available": 5,
                "sales_start_at": (self.now + timedelta(days=4)).isoformat(),
            },
            content_type="application/json",
        )
        self.assertEqual(starts_after_end.status_code, 400)
        self.assertIn("sales_start_at", starts_after_end.json())
        valid = self.client.post(
            tickets_url,
            {
                "name": "Valid",
                "price": "500",
                "currency": "KES",
                "quantity_available": 5,
                "sales_start_at": (self.now + timedelta(days=1)).isoformat(),
                "sales_end_at": (self.now + timedelta(days=2)).isoformat(),
            },
            content_type="application/json",
        )
        self.assertEqual(valid.status_code, 201, valid.content)

        # Editing the event end earlier than an existing ticket sale end is rejected.
        TicketType.objects.filter(pk=valid.json()["id"]).update(
            sales_end_at=self.now + timedelta(days=4)
        )
        shortened = self.client.patch(
            f"/api/v1/studio/events/{event.pk}/",
            {"end_at": (self.now + timedelta(days=3, hours=1)).isoformat()},
            content_type="application/json",
        )
        self.assertEqual(shortened.status_code, 400)
        self.assertIn("end_at", shortened.json())

    def test_sale_window_state_blocks_before_start_and_after_end(self):
        event = self.create_event()
        not_started = self.create_ticket(
            event,
            name="Future ticket",
            sales_start_at=self.now + timedelta(days=1),
        )
        response = self.checkout(not_started)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(not_started.sales_status(), "NOT_STARTED")
        closed = self.create_ticket(
            event,
            name="Past ticket",
            sales_end_at=self.now - timedelta(minutes=5),
        )
        self.assertEqual(closed.sales_status(), "SALES_CLOSED")
        self.assertEqual(self.checkout(closed).status_code, 409)

    def test_ticket_price_must_be_whole_and_at_least_10_kes(self):
        self.client.force_login(self.owner)
        event = self.create_event()
        url = f"/api/v1/studio/events/{event.pk}/tickets/"
        for price, expected_error in (("10.50", "whole number"), ("5", "at least KES 10")):
            response = self.client.post(
                url,
                {
                    "name": f"Bad {price}",
                    "price": price,
                    "currency": "KES",
                    "quantity_available": 5,
                },
                content_type="application/json",
            )
            self.assertEqual(response.status_code, 400, price)
            self.assertIn(expected_error, response.json()["price"][0])
        good = self.client.post(
            url,
            {"name": "Minimum", "price": "10", "currency": "KES", "quantity_available": 5},
            content_type="application/json",
        )
        self.assertEqual(good.status_code, 201, good.content)
        free = self.client.post(
            url,
            {"name": "Free", "price": "0", "currency": "KES", "quantity_available": 5},
            content_type="application/json",
        )
        self.assertEqual(free.status_code, 201, free.content)
        bad_quantity = self.client.post(
            url,
            {"name": "Zero", "price": "500", "currency": "KES", "quantity_available": 0},
            content_type="application/json",
        )
        self.assertEqual(bad_quantity.status_code, 400)

    def test_reservation_that_cannot_finish_before_end_is_rejected(self):
        event = self.create_event(
            start_at=self.now + timedelta(minutes=10),
            end_at=self.now + timedelta(minutes=20),
        )
        ticket = self.create_ticket(event)
        response = self.checkout(ticket)
        self.assertEqual(response.status_code, 409)
        self.assertFalse(EventTicketOrder.objects.exists())

    def test_late_confirmation_after_event_end_still_fulfils(self):
        event = self.create_event(
            start_at=self.now + timedelta(hours=1),
            end_at=self.now + timedelta(hours=2),
        )
        ticket = self.create_ticket(event)
        order, payment, amount_subunits, reference = checkout_ticket(
            self.reader,
            ticket.id,
            1,
            "Reader One",
            "ev7-reader@example.com",
        )
        payment.external_reference = payment.internal_reference
        payment.save(update_fields=["external_reference", "updated_at"])
        # The event ends before the provider confirmation arrives.
        Event.objects.filter(pk=event.pk).update(
            start_at=self.now - timedelta(hours=2),
            end_at=self.now - timedelta(hours=1),
        )
        verification = SimpleNamespace(
            status="success",
            reference=payment.external_reference,
            amount=amount_subunits,
            currency=payment.currency,
            fees=None,
        )
        fulfilled = process_verified_event_ticket_order(reference, verification, reader_id=self.reader.id)
        self.assertEqual(fulfilled.status, EventTicketOrder.Status.SUCCESSFUL)
        self.assertEqual(IssuedTicket.objects.filter(order=fulfilled).count(), 1)
        self.assertEqual(PaymentTransaction.objects.get(pk=payment.pk).status, "SUCCESSFUL")

    def test_ended_events_leave_upcoming_list_but_existing_tickets_stay_viewable(self):
        ended = self.create_event(
            title="Past gathering",
            start_at=self.now - timedelta(hours=3),
            end_at=self.now - timedelta(hours=1),
        )
        upcoming = self.create_event(
            title="Future gathering",
            start_at=self.now + timedelta(days=2),
            end_at=self.now + timedelta(days=2, hours=2),
        )
        ended_ticket = self.create_ticket(ended)
        order = EventTicketOrder.objects.create(
            reader=self.reader,
            event=ended,
            ticket_type=ended_ticket,
            event_title=ended.title,
            ticket_type_name=ended_ticket.name,
            quantity=1,
            unit_price=Decimal("0"),
            amount=Decimal("0"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TKT-ENDED-1",
            holder_name="Reader One",
            holder_email="ev7-reader@example.com",
            purchased_at=self.now - timedelta(days=1),
        )
        IssuedTicket.objects.create(
            order=order,
            event=ended,
            ticket_type=ended_ticket,
            ticket_index=1,
            code="ENDEDCODE",
            holder_name="Reader One",
        )
        listing = self.client.get("/api/v1/events/").json()["results"]
        slugs = [item["slug"] for item in listing]
        self.assertIn(upcoming.slug, slugs)
        self.assertNotIn(ended.slug, slugs)

        self.client.force_login(self.reader)
        detail = self.client.get(f"/api/v1/events/me/tickets/{order.pk}/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(len(detail.json()["tickets"]), 1)

    def test_public_sales_states(self):
        self.client.force_login(self.owner)
        event = self.create_event(
            start_at=self.now + timedelta(days=3),
            end_at=self.now + timedelta(days=3, hours=2),
        )
        ticket = self.create_ticket(
            event,
            name="Standard",
            quantity_available=1,
            sales_start_at=self.now + timedelta(days=1),
        )
        detail = self.client.get(f"/api/v1/events/{event.slug}/").json()
        self.assertEqual(detail["sales_status"], "NOT_STARTED")
        TicketType.objects.filter(pk=ticket.pk).update(sales_start_at=self.now - timedelta(hours=1))
        detail = self.client.get(f"/api/v1/events/{event.slug}/").json()
        self.assertEqual(detail["sales_status"], "ON_SALE")
        self.assertEqual(detail["ticket_types"][0]["sales_status"], "ON_SALE")
        EventTicketOrder.objects.create(
            reader=self.reader,
            event=event,
            ticket_type=ticket,
            event_title=event.title,
            ticket_type_name=ticket.name,
            quantity=1,
            unit_price=Decimal("500"),
            amount=Decimal("500"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TKT-SOLD-1",
            holder_name="Reader One",
            holder_email="ev7-reader@example.com",
            purchased_at=self.now,
        )
        detail = self.client.get(f"/api/v1/events/{event.slug}/").json()
        self.assertEqual(detail["sales_status"], "SOLD_OUT")
        Event.objects.filter(pk=event.pk).update(
            start_at=self.now - timedelta(hours=3),
            end_at=self.now - timedelta(hours=1),
        )
        self.client.logout()
        self.client.force_login(self.owner)
        detail = self.client.get(f"/api/v1/events/{event.slug}/").json()
        self.assertEqual(detail["sales_status"], "EVENT_ENDED")
