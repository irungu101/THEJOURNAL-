from decimal import Decimal

from django.core.exceptions import ValidationError
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import PublicationManager, User
from apps.products.models import (
    DeliveryArea,
    Order,
    PickupPoint,
    Product,
    SavedCart,
    ShopSettings,
)
from apps.products.serializers import ProductWriteSerializer
from apps.products.shop_services import ShopError, checkout_cart

CUSTOMER = {"full_name": "Buyer Name", "phone": "0712345678"}


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class Part4FulfilmentTests(TestCase):
    def setUp(self):
        self.reader = User.objects.create_user(
            email="reader@example.com",
            password="Reader-password-123!",
            display_name="Reader",
        )
        self.other = User.objects.create_user(
            email="other@example.com",
            password="Reader-password-123!",
            display_name="Other",
        )
        self.owner = User.objects.create_user(
            email="owner@example.com",
            password="Owner-password-123!",
            display_name="Owner",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.shop = ShopSettings.load()
        self.shop.delivery_enabled = True
        self.shop.delivery_fee = Decimal("0")
        self.shop.free_delivery_threshold = None
        self.shop.minimum_order = None
        self.shop.save()
        self.point = PickupPoint.objects.create(
            name="Westlands",
            address="Waiyaki Way",
            phone="0711000000",
            hours="Mon-Fri 9-5",
        )
        self.cbd = PickupPoint.objects.create(name="CBD", address="Kenyatta Avenue")
        self.area = DeliveryArea.objects.create(
            name="Kilimani", fee=Decimal("250"), estimated_time="1 to 2 days"
        )
        self.product = Product.objects.create(
            name="Tote",
            slug="tote",
            price=Decimal("1000"),
            stock_quantity=20,
            status=Product.Status.PUBLISHED,
            published_at=timezone.now(),
        )

    def checkout(self, items=None, method=Order.FulfilmentMethod.COLLECTION, **customer):
        payload = {**CUSTOMER, **customer}
        return checkout_cart(
            self.reader,
            items or [{"product_id": self.product.pk, "quantity": 1}],
            payload,
            method,
        )

    # 4b: product fulfilment switches

    def test_product_with_pickup_and_delivery_off_cannot_publish(self):
        self.product.pickup_enabled = False
        self.product.delivery_enabled = False
        self.product.status = Product.Status.PUBLISHED
        with self.assertRaises(ValidationError) as caught:
            self.product.full_clean()
        self.assertIn("pickup_enabled", caught.exception.message_dict)

        serializer = ProductWriteSerializer(
            instance=self.product,
            data={"pickup_enabled": False, "delivery_enabled": False},
            partial=True,
        )
        self.assertFalse(serializer.is_valid())
        self.assertIn("pickup_enabled", serializer.errors)

    def test_draft_product_may_have_both_off(self):
        serializer = ProductWriteSerializer(
            data={
                "name": "Draft item",
                "price": "500",
                "stock_quantity": 3,
                "pickup_enabled": False,
                "delivery_enabled": False,
            }
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        product = serializer.save()
        self.assertFalse(product.pickup_enabled)
        self.assertFalse(product.delivery_enabled)

    def test_product_write_saves_fulfilment_switches_and_pickup_points(self):
        serializer = ProductWriteSerializer(
            data={
                "name": "Pickup zine",
                "price": "500",
                "stock_quantity": 3,
                "pickup_enabled": True,
                "delivery_enabled": False,
                "pickup_point_ids": [self.cbd.pk],
            }
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        product = serializer.save()
        self.assertTrue(product.pickup_enabled)
        self.assertFalse(product.delivery_enabled)
        self.assertEqual(list(product.pickup_points.values_list("pk", flat=True)), [self.cbd.pk])

    def test_pickup_only_product_blocks_delivery_but_allows_pickup(self):
        self.product.delivery_enabled = False
        self.product.save()
        with self.assertRaises(ShopError) as caught:
            self.checkout(
                method=Order.FulfilmentMethod.DELIVERY,
                delivery_area_id=self.area.pk,
            )
        self.assertIn("pickup only", str(caught.exception))
        order, _payment, _subs, _ref = self.checkout(pickup_point_id=self.point.pk)
        self.assertEqual(order.fulfilment_method, Order.FulfilmentMethod.COLLECTION)

    def test_delivery_only_product_blocks_pickup_but_allows_delivery(self):
        self.product.pickup_enabled = False
        self.product.save()
        with self.assertRaises(ShopError) as caught:
            self.checkout(pickup_point_id=self.point.pk)
        self.assertIn("cannot be collected", str(caught.exception))
        order, _payment, _subs, _ref = self.checkout(
            method=Order.FulfilmentMethod.DELIVERY, delivery_area_id=self.area.pk
        )
        self.assertEqual(order.fulfilment_method, Order.FulfilmentMethod.DELIVERY)

    def test_pickup_is_limited_to_linked_points(self):
        self.product.pickup_points.set([self.cbd])
        with self.assertRaises(ShopError) as caught:
            self.checkout(pickup_point_id=self.point.pk)
        self.assertIn("Westlands", str(caught.exception))
        order, _payment, _subs, _ref = self.checkout(pickup_point_id=self.cbd.pk)
        self.assertEqual(order.pickup_point_name, "CBD")

    # 4c/4d: fees, thresholds, snapshots

    def test_delivery_fee_by_area_and_snapshots_survive_edits(self):
        order, _payment, _subs, _ref = self.checkout(
            method=Order.FulfilmentMethod.DELIVERY,
            delivery_area_id=self.area.pk,
            pickup_point_id=None,
        )
        self.assertEqual(order.subtotal, Decimal("1000"))
        self.assertEqual(order.delivery_fee, Decimal("250"))
        self.assertEqual(order.total, Decimal("1250"))
        self.assertEqual(order.delivery_area_name, "Kilimani")
        self.assertEqual(order.delivery_area_fee, Decimal("250"))
        self.assertEqual(order.delivery_area_estimated_time, "1 to 2 days")

        self.area.name = "Kilimani Renamed"
        self.area.fee = Decimal("400")
        self.area.estimated_time = "3 to 5 days"
        self.area.save()
        order.refresh_from_db()
        self.assertEqual(order.delivery_area_name, "Kilimani")
        self.assertEqual(order.delivery_area_fee, Decimal("250"))
        self.assertEqual(order.delivery_area_estimated_time, "1 to 2 days")
        self.assertEqual(order.total, Decimal("1250"))

    def test_pickup_point_snapshot_keeps_phone_address_and_hours(self):
        order, _payment, _subs, _ref = self.checkout(pickup_point_id=self.point.pk)
        self.assertEqual(order.pickup_point_phone, "0711000000")
        self.point.name = "Changed"
        self.point.address = "New Address"
        self.point.phone = "0799999999"
        self.point.hours = "Closed"
        self.point.save()
        order.refresh_from_db()
        self.assertEqual(order.pickup_point_name, "Westlands")
        self.assertEqual(order.pickup_point_address, "Waiyaki Way")
        self.assertEqual(order.pickup_point_hours, "Mon-Fri 9-5")
        self.assertEqual(order.pickup_point_phone, "0711000000")

    def test_free_delivery_threshold_applies_to_delivery_only(self):
        self.shop.free_delivery_threshold = Decimal("1000")
        self.shop.save()
        order, _payment, _subs, _ref = self.checkout(
            method=Order.FulfilmentMethod.DELIVERY, delivery_area_id=self.area.pk
        )
        self.assertEqual(order.delivery_fee, Decimal("0"))
        self.assertEqual(order.total, Decimal("1000"))
        # Below the threshold the area fee still applies.
        self.shop.free_delivery_threshold = Decimal("5000")
        self.shop.save()
        order, _payment, _subs, _ref = self.checkout(
            method=Order.FulfilmentMethod.DELIVERY, delivery_area_id=self.area.pk
        )
        self.assertEqual(order.delivery_fee, Decimal("250"))
        self.assertEqual(order.total, Decimal("1250"))

    def test_minimum_order_blocks_small_carts(self):
        self.shop.minimum_order = Decimal("1500")
        self.shop.save()
        with self.assertRaises(ShopError) as caught:
            self.checkout(pickup_point_id=self.point.pk)
        self.assertIn("minimum order", str(caught.exception).lower())
        self.assertIn("500", str(caught.exception))
        order, _payment, _subs, _ref = self.checkout(
            items=[{"product_id": self.product.pk, "quantity": 2}],
            pickup_point_id=self.point.pk,
        )
        self.assertEqual(order.total, Decimal("2000"))

    def test_shop_settings_reject_fractional_or_negative_rules(self):
        client = APIClient()
        client.force_authenticate(self.owner)
        response = client.patch(
            "/api/v1/shop/studio/settings/",
            {"free_delivery_threshold": "1500.50"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        response = client.patch(
            "/api/v1/shop/studio/settings/",
            {"minimum_order": "-100"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        response = client.patch(
            "/api/v1/shop/studio/settings/",
            {"minimum_order": "1500", "free_delivery_threshold": "3000"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["minimum_order"], "1500.00")

    def test_pickup_point_and_delivery_area_details_validated_and_exposed(self):
        client = APIClient()
        client.force_authenticate(self.owner)
        bad = client.post(
            "/api/v1/shop/studio/pickup-points/",
            {"name": "Kiosk", "address": "Main St", "map_url": "javascript:alert(1)"},
            format="json",
        )
        self.assertEqual(bad.status_code, 400)
        good = client.post(
            "/api/v1/shop/studio/pickup-points/",
            {
                "name": "Kiosk",
                "address": "Main St",
                "phone": "0722000000",
                "map_url": "https://maps.example.com/kiosk",
            },
            format="json",
        )
        self.assertEqual(good.status_code, 201)
        self.assertEqual(good.data["phone"], "0722000000")
        area = client.post(
            "/api/v1/shop/studio/delivery-areas/",
            {"name": "Rongai", "fee": "300", "estimated_time": "1 to 2 days"},
            format="json",
        )
        self.assertEqual(area.status_code, 201)
        self.assertEqual(area.data["estimated_time"], "1 to 2 days")

        public = APIClient()
        response = public.get("/api/v1/shop/settings/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("free_delivery_threshold", response.data)
        self.assertIn("minimum_order", response.data)
        names = {point["name"]: point for point in response.data["pickup_points"]}
        self.assertEqual(names["Kiosk"]["phone"], "0722000000")
        self.assertTrue(names["Kiosk"]["map_url"].startswith("https://"))
        areas = {row["name"]: row for row in response.data["delivery_areas"]}
        self.assertEqual(areas["Rongai"]["estimated_time"], "1 to 2 days")

    # 4e: saved cart

    def test_saved_cart_round_trip_and_sanitising(self):
        client = APIClient()
        client.force_authenticate(self.reader)
        payload = {
            "items": [
                {"productId": self.product.pk, "name": "Tote", "price": 1000, "quantity": 2},
                {"productId": self.product.pk, "name": "Tote", "price": 1000, "quantity": 1},
                {"productId": self.product.pk, "name": "Tote", "price": 1000, "variantId": 9, "quantity": 50},
                {"productId": "x", "name": "Broken", "price": 1, "quantity": 1},
                {"productId": 999, "name": "", "price": 1, "quantity": 1},
            ]
        }
        response = client.put("/api/v1/shop/me/cart/", payload, format="json")
        self.assertEqual(response.status_code, 200)
        items = response.json()["items"]
        self.assertEqual(len(items), 2)
        self.assertEqual(items[0]["quantity"], 2)
        self.assertEqual(items[1]["variantId"], 9)
        self.assertEqual(items[1]["quantity"], 20)

        stored = SavedCart.objects.get(reader=self.reader)
        self.assertEqual(len(stored.items), 2)

        # Another reader does not see this cart.
        other = APIClient()
        other.force_authenticate(self.other)
        self.assertEqual(other.get("/api/v1/shop/me/cart/").json()["items"], [])

        # Signed-out callers cannot read or write a cart.
        anonymous = APIClient()
        self.assertIn(anonymous.get("/api/v1/shop/me/cart/").status_code, (401, 403))
        self.assertIn(anonymous.put("/api/v1/shop/me/cart/", {"items": []}, format="json").status_code, (401, 403))

    def test_saved_cart_limits_and_validation(self):
        client = APIClient()
        client.force_authenticate(self.reader)
        self.assertEqual(
            client.put("/api/v1/shop/me/cart/", {"items": "nope"}, format="json").status_code,
            400,
        )
        too_many = [
            {"productId": index + 1, "name": f"Item {index}", "price": 10, "quantity": 1}
            for index in range(51)
        ]
        self.assertEqual(
            client.put("/api/v1/shop/me/cart/", {"items": too_many}, format="json").status_code,
            400,
        )
        self.assertEqual(client.put("/api/v1/shop/me/cart/", {"items": []}, format="json").status_code, 200)
        self.assertEqual(client.get("/api/v1/shop/me/cart/").json()["items"], [])
