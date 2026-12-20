"""End-to-end journey tests: shop orders and events."""
import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.core.models import Notification, SiteSettings
from apps.events.models import EventTicketOrder, IssuedTicket, TicketType
from apps.memberships.models import PaymentTransaction
from apps.products.models import Order, Product
from apps.products.shop_services import stock_available

from .test_journeys_commerce import PAYSTACK_TEST, CommerceBase, FakePaystackResponse


@override_settings(**PAYSTACK_TEST)
class ShopJourneyTests(CommerceBase):
    init_url = "/api/v1/payments/shop/initialize/"
    verify_url = "/api/v1/payments/shop/verify/"

    def setUp(self):
        super().setUp()
        self.product = Product.objects.create(
            name="Tote bag",
            slug="tote-bag",
            product_type=Product.ProductType.PHYSICAL,
            price=Decimal("800.00"),
            currency="KES",
            stock_quantity=3,
            status=Product.Status.PUBLISHED,
            published_at=timezone.now(),
        )

    def checkout(self, product=None, quantity=1, reader=None, terms_accepted=True):
        product = product or self.product
        client = self.client
        if reader is not None:
            client = Client()
            client.force_login(reader)
        payload = {
            "items": [{"product_id": product.pk, "quantity": quantity, "price": "1.00"}],
            "customer": {"full_name": "Reader One", "phone": "0712345678"},
            "fulfilment_method": "COLLECTION",
            "terms_accepted": terms_accepted,
        }
        captured = {}

        def fake_open(request, timeout):
            data = json.loads(request.data)
            captured["payload"] = data
            return FakePaystackResponse(data["reference"])

        with patch("apps.memberships.paystack._open_request", side_effect=fake_open):
            response = client.post(self.init_url, payload, content_type="application/json")
        return response, captured, client

    def test_terms_required_and_server_totals_with_reservation(self):
        self.client.force_login(self.reader)
        no_terms, _, _ = self.checkout(terms_accepted=False)
        self.assertEqual(no_terms.status_code, 400)
        self.assertFalse(Order.objects.exists())

        response, captured, _ = self.checkout()
        self.assertEqual(response.status_code, 200, response.content)
        reference = response.json()["reference"]
        order = Order.objects.get(payment_reference=reference)
        self.assertEqual(order.status, Order.Status.PENDING)
        self.assertEqual(order.total, Decimal("800.00"))
        self.assertEqual(captured["payload"]["amount"], "80000")
        self.assertIsNotNone(order.reservation_expires_at)
        self.assertEqual(order.collection_code and len(order.collection_code), 8)
        self.assertEqual(order.order_number[:4], order.order_number[:4].upper())
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 3)
        self.assertEqual(stock_available(product=self.product), 2)

        # Webhook fulfils once, issues collection code and decrements stock.
        webhook = self.post_webhook(reference)
        self.assertEqual(webhook.status_code, 200, webhook.content)
        self.assertEqual(webhook.json(), {"status": "processed"})
        order.refresh_from_db()
        self.assertEqual(order.status, Order.Status.PAID)
        self.assertTrue(order.collection_code)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 2)

        # Duplicate webhook and browser verify do not double-fulfil.
        self.assertEqual(self.post_webhook(reference).status_code, 200)
        verified = self.client.post(
            self.verify_url, {"reference": reference}, content_type="application/json"
        )
        self.assertEqual(verified.status_code, 200)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock_quantity, 2)

        receipt = self.client.get(f"/api/v1/shop/me/orders/{order.pk}/")
        self.assertEqual(receipt.status_code, 200)
        self.assertEqual(receipt.json()["order_number"], order.order_number)
        self.assertEqual(receipt.json()["collection_code"], order.collection_code)

        # Owner marks ready: buyer gets an in-app notification.
        self.client.force_login(self.owner)
        ready = self.client.post(
            f"/api/v1/shop/studio/orders/{order.pk}/transition/",
            {"status": "READY"},
            content_type="application/json",
        )
        self.assertEqual(ready.status_code, 200, ready.content)
        self.assertTrue(
            Notification.objects.filter(user=self.reader, kind="ORDER_READY").exists()
        )

        # Paid order cannot be cancelled.
        cancel = self.client.post(
            f"/api/v1/shop/studio/orders/{order.pk}/transition/",
            {"status": "CANCELLED"},
            content_type="application/json",
        )
        self.assertEqual(cancel.status_code, 400)

        # Collect by code succeeds once, second attempt is friendly.
        collected = self.client.post(
            "/api/v1/shop/studio/collect/",
            {"code": order.collection_code},
            content_type="application/json",
        )
        self.assertEqual(collected.status_code, 200, collected.content)
        self.assertEqual(collected.json()["status"], "COLLECTED")
        again = self.client.post(
            "/api/v1/shop/studio/collect/",
            {"code": order.collection_code},
            content_type="application/json",
        )
        self.assertEqual(again.status_code, 400)
        self.assertIn("already collected", again.json()["detail"].lower())

    def test_last_item_cannot_oversell_and_reservation_expiry_frees_stock(self):
        last = Product.objects.create(
            name="Last copy",
            slug="last-copy",
            product_type=Product.ProductType.PHYSICAL,
            price=Decimal("500.00"),
            currency="KES",
            stock_quantity=1,
            status=Product.Status.PUBLISHED,
            published_at=timezone.now(),
        )
        first, _, _ = self.checkout(product=last, reader=self.reader)
        self.assertEqual(first.status_code, 200, first.content)
        second, _, _ = self.checkout(product=last, reader=self.other)
        self.assertEqual(second.status_code, 400)
        self.assertIn("Only 0 left", second.json()["detail"])

        order = Order.objects.get(pk=Order.objects.latest("id").pk)
        Order.objects.filter(pk=order.pk).update(
            reservation_expires_at=timezone.now() - timedelta(minutes=1)
        )
        third, _, _ = self.checkout(product=last, reader=self.other)
        self.assertEqual(third.status_code, 200, third.content)
        self.assertEqual(stock_available(product=last), 0)

    def test_shop_disabled_blocks_new_checkout_but_orders_stay_viewable(self):
        response, _, _ = self.checkout(reader=self.reader)
        self.assertEqual(response.status_code, 200)
        reference = response.json()["reference"]
        order = Order.objects.get(payment_reference=reference)
        self.assertEqual(self.post_webhook(reference).status_code, 200)

        settings_obj = SiteSettings.load()
        settings_obj.shop_enabled = False
        settings_obj.save()
        blocked, _, _ = self.checkout(reader=self.reader)
        self.assertEqual(blocked.status_code, 409)
        self.assertIn("taking a short break", blocked.json()["detail"])

        self.client.force_login(self.reader)
        viewable = self.client.get(f"/api/v1/shop/me/orders/{order.pk}/")
        self.assertEqual(viewable.status_code, 200)
        listing = self.client.get("/api/v1/shop/me/orders/")
        self.assertEqual(listing.status_code, 200)
        self.assertGreaterEqual(len(listing.json()), 1)
        settings_obj.shop_enabled = True
        settings_obj.save()


@override_settings(**PAYSTACK_TEST)
class EventJourneyTests(CommerceBase):
    init_url = "/api/v1/payments/event/initialize/"

    def create_event_via_studio(self, **overrides):
        self.client.force_login(self.owner)
        now = timezone.now()
        payload = {
            "title": "Live reading",
            "description": "An evening of stories.",
            "venue": "The Hall",
            "location": "Nairobi",
            "delivery_mode": "IN_PERSON",
            "start_at": (now + timedelta(days=5)).isoformat(),
            "end_at": (now + timedelta(days=5, hours=2)).isoformat(),
            "timezone": "Africa/Nairobi",
            "status": "PUBLISHED",
        }
        payload.update(overrides)
        return self.client.post(
            "/api/v1/studio/events/", payload, content_type="application/json"
        )

    def create_ticket(self, event_id, name="Standard", price="500.00", quantity=5, limit=2, **extra):
        payload = {
            "name": name,
            "price": price,
            "currency": "KES",
            "quantity_available": quantity,
            "per_order_limit": limit,
            "is_active": True,
        }
        payload.update(extra)
        return self.client.post(
            f"/api/v1/studio/events/{event_id}/tickets/",
            payload,
            content_type="application/json",
        )

    def ticket_checkout(self, ticket_id, reader, quantity=1, terms_accepted=True):
        client = Client()
        client.force_login(reader)
        payload = {
            "ticket_type_id": ticket_id,
            "quantity": quantity,
            "holder_name": "Reader One",
            "holder_email": reader.email,
            "terms_accepted": terms_accepted,
        }
        captured = {}

        def fake_open(request, timeout):
            data = json.loads(request.data)
            captured["payload"] = data
            return FakePaystackResponse(data["reference"])

        with patch("apps.memberships.paystack._open_request", side_effect=fake_open):
            response = client.post(self.init_url, payload, content_type="application/json")
        return response, captured

    def test_event_create_required_fields_and_past_dates_rejected(self):
        self.client.force_login(self.owner)
        missing = self.client.post(
            "/api/v1/studio/events/", {"title": ""}, content_type="application/json"
        )
        self.assertEqual(missing.status_code, 400)
        past = self.create_event_via_studio(
            start_at=(timezone.now() - timedelta(days=2)).isoformat(),
            end_at=(timezone.now() - timedelta(days=1)).isoformat(),
        )
        self.assertEqual(past.status_code, 400)
        good = self.create_event_via_studio()
        self.assertEqual(good.status_code, 201, good.content)

    def test_paid_ticket_free_rsvp_limits_sold_out_checkin_and_toggle(self):
        event = self.create_event_via_studio().json()
        paid = self.create_ticket(event["id"], name="Standard", price="500.00", quantity=2, limit=2)
        free = self.create_ticket(event["id"], name="Free entry", price="0", quantity=5, limit=2)
        one_left = self.create_ticket(event["id"], name="Last seat", price="0", quantity=1, limit=1)
        self.assertEqual(paid.status_code, 201, paid.content)
        self.assertEqual(free.status_code, 201, free.content)
        self.assertEqual(one_left.status_code, 201, one_left.content)
        paid_id = paid.json()["id"]
        free_id = free.json()["id"]

        # Terms required server-side.
        no_terms, _ = self.ticket_checkout(paid_id, self.reader, terms_accepted=False)
        self.assertEqual(no_terms.status_code, 400)

        # Paid flow: reservation, webhook, issued ticket code.
        response, captured = self.ticket_checkout(paid_id, self.reader, 1)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "initialized")
        reference = response.json()["reference"]
        self.assertEqual(captured["payload"]["amount"], "50000")
        order = EventTicketOrder.objects.get(transaction_reference=reference)
        self.assertEqual(order.status, EventTicketOrder.Status.PENDING)
        self.assertIsNotNone(order.reservation_expires_at)
        webhook = self.post_webhook(reference)
        self.assertEqual(webhook.status_code, 200, webhook.content)
        order.refresh_from_db()
        self.assertEqual(order.status, EventTicketOrder.Status.SUCCESSFUL)
        ticket = IssuedTicket.objects.get(order=order)
        self.assertTrue(ticket.code)

        # Second webhook does not duplicate tickets.
        self.assertEqual(self.post_webhook(reference).status_code, 200)
        self.assertEqual(IssuedTicket.objects.filter(order=order).count(), 1)

        # My tickets still works.
        reader_client = Client()
        reader_client.force_login(self.reader)
        detail = reader_client.get(f"/api/v1/events/me/tickets/{order.pk}/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["event_title"], "Live reading")
        self.assertEqual(len(detail.json()["tickets"]), 1)

        # Check-in succeeds once, then shows already checked in.
        self.client.force_login(self.owner)
        checkin_url = f"/api/v1/studio/events/{event['id']}/check-in/"
        first = self.client.post(checkin_url, {"code": ticket.code}, content_type="application/json")
        self.assertEqual(first.status_code, 200, first.content)
        second = self.client.post(checkin_url, {"code": ticket.code}, content_type="application/json")
        self.assertEqual(second.status_code, 409)
        self.assertIn("Already checked in", second.json()["detail"])

        # Free RSVP skips Paystack entirely.
        with patch("apps.memberships.paystack._open_request") as open_request:
            free_response, _ = self.ticket_checkout(free_id, self.other, 2)
        self.assertEqual(free_response.status_code, 200, free_response.content)
        self.assertTrue(free_response.json()["free"])
        self.assertEqual(free_response.json()["status"], "successful")
        open_request.assert_not_called()
        self.assertFalse(
            PaymentTransaction.objects.filter(
                related_ticket_order__ticket_type_id=free_id
            ).exists()
        )
        self.assertEqual(IssuedTicket.objects.filter(ticket_type_id=free_id).count(), 2)

        # Per-person limit holds across orders: other already has 2 of 2.
        over_limit, _ = self.ticket_checkout(free_id, self.other, 1)
        self.assertEqual(over_limit.status_code, 400)
        self.assertIn("limit", over_limit.json()["detail"].lower())

        # Sold out for another reader when last seat is gone.
        seat = one_left.json()["id"]
        first_seat, _ = self.ticket_checkout(seat, self.reader, 1)
        self.assertEqual(first_seat.status_code, 200)
        second_seat, _ = self.ticket_checkout(seat, self.other, 1)
        self.assertEqual(second_seat.status_code, 409)
        self.assertIn("sold out", second_seat.json()["detail"].lower())

        # Events toggle off blocks new sales but My tickets still works.
        settings_obj = SiteSettings.load()
        settings_obj.events_enabled = False
        settings_obj.save()
        blocked, _ = self.ticket_checkout(paid_id, self.other, 1)
        self.assertEqual(blocked.status_code, 409)
        self.assertIn("Events are taking a break", blocked.json()["detail"])
        still = reader_client.get("/api/v1/events/me/tickets/")
        self.assertEqual(still.status_code, 200)
        settings_obj.events_enabled = True
        settings_obj.save()
