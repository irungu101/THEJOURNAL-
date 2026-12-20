from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import User
from apps.core.models import SiteSettings
from .models import Event, EventTicketOrder, IssuedTicket, TicketType
from .services import issue_tickets, send_ticket_receipt


class EventPart6Tests(TestCase):
    def setUp(self):
        cache.clear()
        self.reader = User.objects.create_user(
            email="ev-reader@example.com", password="Reader-pass-123!", display_name="Reader"
        )
        self.other = User.objects.create_user(
            email="ev-other@example.com", password="Reader-pass-123!", display_name="Other"
        )
        now = timezone.now()
        self.event = Event.objects.create(
            title="Live reading",
            slug="live-reading",
            description="An evening of stories.",
            venue="The Hall",
            delivery_mode=Event.DeliveryMode.IN_PERSON,
            start_at=now + timedelta(days=3),
            end_at=now + timedelta(days=3, hours=2),
            timezone="UTC",
            status=Event.Status.PUBLISHED,
            published_at=now,
        )
        self.free_ticket = TicketType.objects.create(
            event=self.event,
            name="Free entry",
            price=Decimal("0"),
            currency="KES",
            quantity_available=10,
            per_order_limit=2,
            is_active=True,
        )
        self.paid_ticket = TicketType.objects.create(
            event=self.event,
            name="Standard",
            price=Decimal("500"),
            currency="KES",
            quantity_available=10,
            per_order_limit=3,
            is_active=True,
        )

    def checkout(self, ticket, quantity=1, email="ev-reader@example.com"):
        return self.client.post(
            "/api/v1/payments/event/initialize/",
            data={
                "ticket_type_id": ticket.id,
                "quantity": quantity,
                "holder_name": "Reader One",
                "holder_email": email,
                "terms_accepted": True,
            },
            content_type="application/json",
        )

    def test_free_rsvp_skips_paystack_and_issues_unique_tickets(self):
        self.client.force_login(self.reader)
        with patch("django.core.mail.send_mail") as mail:
            response = self.checkout(self.free_ticket, 2)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["free"])
        self.assertEqual(body["status"], "successful")
        order = EventTicketOrder.objects.get(pk=body["order"]["id"])
        self.assertEqual(order.status, EventTicketOrder.Status.SUCCESSFUL)
        tickets = list(IssuedTicket.objects.filter(order=order))
        self.assertEqual(len(tickets), 2)
        self.assertEqual(len({ticket.code for ticket in tickets}), 2)
        self.assertEqual(mail.call_count, 1)

    def test_per_order_limit_is_enforced_across_orders(self):
        self.client.force_login(self.reader)
        with patch("django.core.mail.send_mail"):
            too_many = self.checkout(self.free_ticket, 3)
            self.assertEqual(too_many.status_code, 400)
            first = self.checkout(self.free_ticket, 2)
            self.assertEqual(first.status_code, 200)
            second = self.checkout(self.free_ticket, 1)
            self.assertEqual(second.status_code, 400)
            self.assertIn("limit", second.json()["detail"])
        self.assertEqual(EventTicketOrder.objects.count(), 1)

    def test_email_failure_never_blocks_fulfilment(self):
        self.client.force_login(self.reader)
        with patch("django.core.mail.send_mail", side_effect=RuntimeError("smtp down")):
            response = self.checkout(self.free_ticket, 1)
            order = EventTicketOrder.objects.get(pk=response.json()["order"]["id"])
            failed = send_ticket_receipt(order)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(order.status, EventTicketOrder.Status.SUCCESSFUL)
        self.assertEqual(order.tickets.count(), 1)
        self.assertFalse(failed)

    def test_toggle_off_blocks_new_sales_but_existing_tickets_stay_viewable(self):
        self.client.force_login(self.reader)
        with patch("django.core.mail.send_mail"):
            response = self.checkout(self.free_ticket, 1)
        self.assertEqual(response.status_code, 200)
        order_id = response.json()["order"]["id"]
        settings = SiteSettings.load()
        settings.events_enabled = False
        settings.save()
        blocked = self.checkout(self.free_ticket, 1)
        self.assertEqual(blocked.status_code, 409)
        self.assertIn("Events are taking a break", blocked.json()["detail"])
        detail = self.client.get(f"/api/v1/events/me/tickets/{order_id}/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["event_title"], "Live reading")
        self.assertEqual(len(detail.json()["tickets"]), 1)

    def test_ticket_order_idor_and_resend_rate_limit(self):
        self.client.force_login(self.reader)
        with patch("django.core.mail.send_mail"):
            order_id = self.checkout(self.free_ticket, 1).json()["order"]["id"]
        other_order = EventTicketOrder.objects.get(pk=order_id)
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(f"/api/v1/events/me/tickets/{order_id}/").status_code, 404)
        self.assertEqual(
            self.client.post(f"/api/v1/events/me/tickets/{order_id}/resend/").status_code, 404
        )
        self.client.force_login(self.reader)
        with patch("django.core.mail.send_mail") as mail:
            sent = self.client.post(f"/api/v1/events/me/tickets/{order_id}/resend/")
        self.assertEqual(sent.status_code, 200)
        self.assertTrue(sent.json()["sent"])
        self.assertEqual(mail.call_count, 1)
        limited = self.client.post(f"/api/v1/events/me/tickets/{order_id}/resend/")
        self.assertEqual(limited.status_code, 429)
        self.assertIn("wait a minute", limited.json()["detail"].lower())
        cache.clear()
        with patch("django.core.mail.send_mail", side_effect=RuntimeError("smtp down")):
            failed = self.client.post(f"/api/v1/events/me/tickets/{order_id}/resend/")
        self.assertEqual(failed.status_code, 200)
        self.assertFalse(failed.json()["sent"])
        self.assertIn("could not send", failed.json()["detail"])
        self.assertEqual(other_order.tickets.count(), 1)

    def test_check_in_duplicate_and_issued_ticket_codes_are_unique(self):
        order = EventTicketOrder.objects.create(
            reader=self.reader,
            event=self.event,
            ticket_type=self.free_ticket,
            event_title=self.event.title,
            ticket_type_name=self.free_ticket.name,
            quantity=1,
            unit_price=Decimal("0"),
            amount=Decimal("0"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TKT-TEST-1",
            holder_name="Reader One",
            holder_email="ev-reader@example.com",
            purchased_at=timezone.now(),
        )
        issue_tickets(order)
        code = order.tickets.first().code
        owner = User.objects.create_user(
            email="ev-owner@example.com", password="Owner-pass-123!", role=User.Role.CREATOR
        )
        from apps.accounts.models import PublicationManager

        PublicationManager.objects.create(user=owner, is_primary_owner=True, is_active=True)
        self.client.force_login(owner)
        first = self.client.post(
            f"/api/v1/studio/events/{self.event.id}/check-in/",
            data={"code": code},
            content_type="application/json",
        )
        self.assertEqual(first.status_code, 200)
        second = self.client.post(
            f"/api/v1/studio/events/{self.event.id}/check-in/",
            data={"code": code},
            content_type="application/json",
        )
        self.assertEqual(second.status_code, 409)
        self.assertIn("Already checked in at", second.json()["detail"])
