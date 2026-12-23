from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core import mail
from django.test import TestCase
from django.utils import timezone
from django.utils.module_loading import import_string

from apps.accounts.models import PublicationManager, User
from apps.core.models import Notification, SiteSettings
from apps.memberships.models import PaymentTransaction
from apps.products.models import (
    DeliveryArea,
    Order,
    PickupPoint,
    Product,
    ShopSettings,
)
from apps.products.shop_services import (
    OrderTransitionError,
    ShopError,
    checkout_cart,
    collect_order_by_code,
    process_verified_shop_order,
    transition_order,
)
from apps.products.shop_notifications import send_order_confirmation


class Part9ShopTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="p9-owner@example.com",
            password="Owner-pass-123!",
            username="p9_owner",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(user=self.owner, is_primary_owner=True, is_active=True)
        self.reader = User.objects.create_user(
            email="p9-reader@example.com",
            password="Reader-pass-123!",
            username="p9_reader",
            display_name="Reader",
            role=User.Role.READER,
        )
        SiteSettings.load()
        ShopSettings.objects.update_or_create(
            pk=1,
            defaults={
                "collection_address": "Old address, Nairobi",
                "collection_hours": "Mon-Fri 9-5",
                "delivery_enabled": True,
                "delivery_fee": Decimal("300"),
            },
        )
        self.point_a = PickupPoint.objects.create(name="CBD", address="Kenyatta Ave", hours="9-5")
        self.point_b = PickupPoint.objects.create(name="Westlands", address="Waiyaki Way", hours="10-6")
        self.product = Product.objects.create(
            name="Journal Tote",
            slug="p9-tote",
            price=Decimal("1500"),
            currency="KES",
            stock_quantity=20,
            status=Product.Status.PUBLISHED,
            published_at=timezone.now(),
        )
        self.product_all = Product.objects.create(
            name="Journal Cap",
            slug="p9-cap",
            price=Decimal("800"),
            currency="KES",
            stock_quantity=20,
            status=Product.Status.PUBLISHED,
            published_at=timezone.now(),
        )
        # Tote only available at CBD; cap available everywhere.
        self.product.pickup_points.add(self.point_a)

    def _checkout(self, items=None, customer=None, method="COLLECTION"):
        return checkout_cart(
            self.reader,
            items or [{"product_id": self.product.pk, "quantity": 1}],
            customer or {"full_name": "Buyer", "phone": "0712345678"},
            method,
        )

    def test_data_migration_is_idempotent_and_preserves_old_address(self):
        migration = import_string(
            "apps.products.migrations.0008_seed_first_pickup_point.seed_first_pickup_point"
        )
        from django.apps import apps

        PickupPoint.objects.all().delete()
        migration(apps, None)
        self.assertEqual(PickupPoint.objects.count(), 1)
        seeded = PickupPoint.objects.first()
        self.assertEqual(seeded.address, "Old address, Nairobi")
        self.assertEqual(seeded.hours, "Mon-Fri 9-5")
        first_id = seeded.pk
        migration(apps, None)
        self.assertEqual(PickupPoint.objects.count(), 1)
        self.assertEqual(PickupPoint.objects.first().pk, first_id)
        settings = ShopSettings.load()
        self.assertEqual(settings.collection_address, "Old address, Nairobi")

    def test_checkout_requires_valid_pickup_point_and_blocks_unavailable_items(self):
        with self.assertRaises(ShopError):
            self._checkout()
        with self.assertRaises(ShopError):
            self._checkout(customer={"full_name": "B", "phone": "0712345678", "pickup_point_id": 999999})
        with self.assertRaises(ShopError) as ctx:
            self._checkout(
                customer={"full_name": "B", "phone": "0712345678", "pickup_point_id": self.point_b.pk}
            )
        self.assertIn("not available for pickup at Westlands", str(ctx.exception))
        order, _payment, _sub, _ref = self._checkout(
            customer={"full_name": "B", "phone": "0712345678", "pickup_point_id": self.point_a.pk}
        )
        self.assertEqual(order.pickup_point_name, "CBD")
        self.assertEqual(order.pickup_point_address, "Kenyatta Ave")
        # Cap is available at Westlands.
        order2, *_ = self._checkout(
            items=[{"product_id": self.product_all.pk, "quantity": 1}],
            customer={"full_name": "B", "phone": "0712345678", "pickup_point_id": self.point_b.pk},
        )
        self.assertEqual(order2.pickup_point_name, "Westlands")

    def test_delivery_requires_valid_area_and_uses_area_fee(self):
        area = DeliveryArea.objects.create(name="Nairobi CBD", fee=Decimal("200"))
        with self.assertRaises(ShopError):
            self._checkout(method="DELIVERY", customer={"full_name": "B", "phone": "0712345678"})
        order, *_ = self._checkout(
            method="DELIVERY",
            customer={"full_name": "B", "phone": "0712345678", "delivery_area_id": area.pk},
        )
        self.assertEqual(order.delivery_area_name, "Nairobi CBD")
        self.assertEqual(order.delivery_fee, Decimal("200"))
        self.assertEqual(order.total, Decimal("1700"))
        # With no areas, the flat fee is used.
        area.is_active = False
        area.save()
        order2, *_ = self._checkout(method="DELIVERY", customer={"full_name": "B", "phone": "0712345678"})
        self.assertEqual(order2.delivery_fee, Decimal("300"))

    def test_snapshots_persist_after_point_and_area_edits(self):
        order, *_ = self._checkout(
            customer={"full_name": "B", "phone": "0712345678", "pickup_point_id": self.point_a.pk}
        )
        self.point_a.name = "Renamed point"
        self.point_a.address = "New address"
        self.point_a.save()
        order.refresh_from_db()
        self.assertEqual(order.pickup_point_name, "CBD")
        self.assertEqual(order.pickup_point_address, "Kenyatta Ave")

    def test_status_flow_notifications_emails_and_collect_by_code(self):
        order, payment, *_ = self._checkout(
            customer={"full_name": "B", "phone": "0712345678", "pickup_point_id": self.point_a.pk}
        )
        with patch("apps.products.shop_services.send_mail", return_value=1):
            payment.status = PaymentTransaction.Status.SUCCESSFUL
            payment.external_reference = payment.internal_reference
            payment.confirmed_at = timezone.now()
            payment.save(update_fields=["status", "external_reference", "confirmed_at", "updated_at"])
            order = process_verified_shop_order(order.payment_reference)
        self.assertEqual(order.status, Order.Status.PAID)
        mail.outbox.clear()
        transition_order(order.pk, "CONFIRMED")
        self.assertEqual(Notification.objects.filter(user=self.reader, kind="ORDER_CONFIRMED").count(), 1)
        self.assertEqual(len(mail.outbox), 1)
        mail.outbox.clear()
        transition_order(order.pk, "READY")
        self.assertEqual(Notification.objects.filter(user=self.reader, kind="ORDER_READY").count(), 1)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("CBD", mail.outbox[0].body)
        collected = collect_order_by_code(order.collection_code.lower())
        self.assertEqual(collected.status, Order.Status.COLLECTED)
        with self.assertRaises(Exception):
            collect_order_by_code(order.collection_code)
        paid_order = Order.objects.get(pk=order.pk)
        with self.assertRaises(OrderTransitionError):
            transition_order(paid_order.pk, "CONFIRMED")

    def test_owner_filters_by_pickup_point_and_collect_lookup_and_setup(self):
        order, *_ = self._checkout(
            customer={"full_name": "B", "phone": "0712345678", "pickup_point_id": self.point_a.pk}
        )
        self.client.force_login(self.owner)
        all_orders = self.client.get("/api/v1/shop/studio/orders/").json()
        self.assertEqual(len(all_orders), 1)
        by_point = self.client.get("/api/v1/shop/studio/orders/?pickup_point=CBD").json()
        self.assertEqual(len(by_point), 1)
        self.assertEqual(by_point[0]["pickup_point_name"], "CBD")
        none = self.client.get("/api/v1/shop/studio/orders/?pickup_point=Westlands").json()
        self.assertEqual(none, [])
        lookup = self.client.get(f"/api/v1/shop/studio/collect/lookup/?code={order.collection_code}")
        self.assertEqual(lookup.status_code, 200)
        self.assertEqual(lookup.json()["pickup_point_name"], "CBD")
        setup = self.client.get("/api/v1/shop/studio/setup/").json()
        self.assertTrue(setup["has_pickup_point"])
        self.assertTrue(setup["has_product"])
        self.assertTrue(setup["complete"])
        # Pickup point CRUD and public settings.
        created = self.client.post(
            "/api/v1/shop/studio/pickup-points/",
            data={"name": "Karen", "address": "Karen Rd", "hours": "9-4"},
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201)
        self.assertEqual(
            self.client.post(
                "/api/v1/shop/studio/pickup-points/",
                data={"name": "", "address": ""},
                content_type="application/json",
            ).status_code,
            400,
        )
        areas = self.client.post(
            "/api/v1/shop/studio/delivery-areas/",
            data={"name": "Nairobi CBD", "fee": "200"},
            content_type="application/json",
        )
        self.assertEqual(areas.status_code, 201)
        public = self.client.get("/api/v1/shop/settings/").json()
        self.assertEqual(len(public["pickup_points"]), 3)
        self.assertEqual(public["delivery_areas"][0]["name"], "Nairobi CBD")

    def test_owner_endpoints_require_manager(self):
        self.client.force_login(self.reader)
        for url in (
            "/api/v1/shop/studio/pickup-points/",
            "/api/v1/shop/studio/delivery-areas/",
            "/api/v1/shop/studio/setup/",
        ):
            self.assertEqual(self.client.get(url).status_code, 403, url)

    def test_ready_email_failure_never_blocks_status_change(self):
        order, *_ = self._checkout(
            customer={"full_name": "B", "phone": "0712345678", "pickup_point_id": self.point_a.pk}
        )
        order.status = Order.Status.CONFIRMED
        order.email = "buyer@example.test"
        order.save(update_fields=["status", "email"])
        with patch("apps.products.shop_notifications.send_mail", side_effect=RuntimeError("down")):
            updated = transition_order(order.pk, "READY")
        self.assertEqual(updated.status, Order.Status.READY)
        with patch("apps.products.shop_notifications.send_mail", side_effect=RuntimeError("down")):
            self.assertFalse(send_order_confirmation(updated))
