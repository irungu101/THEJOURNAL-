"""Verification audit: existing users must confirm a username before gated actions."""
from decimal import Decimal
from django.test import override_settings
from django.utils import timezone

from apps.products.models import Product
from .test_journeys_commerce import PAYSTACK_TEST, CommerceBase


@override_settings(**PAYSTACK_TEST)
class AuditUsernameGateTests(CommerceBase):
    def test_gate_blocks_community_checkout_and_rewards_but_not_reading(self):
        self.reader.needs_username_confirmation = True
        self.reader.save(update_fields=("needs_username_confirmation",))
        self.client.force_login(self.reader)

        detail = self.client.get("/api/v1/articles/paid-story/")
        self.assertEqual(detail.status_code, 200)
        preview = detail.json()
        self.assertFalse(preview["has_full_content_access"])
        self.assertNotIn("Secret paid ending.", str(preview["content"]))

        community = self.client.get("/api/v1/community/channels/")
        self.assertEqual(community.status_code, 403)
        self.assertIn("username", community.json()["detail"].lower())

        rewards = self.client.get("/api/v1/rewards/me/")
        self.assertEqual(rewards.status_code, 403)
        self.assertIn("username", rewards.json()["detail"].lower())

        product = Product.objects.create(
            name="Gate Tote",
            slug="gate-tote",
            product_type=Product.ProductType.PHYSICAL,
            price=Decimal("800.00"),
            currency="KES",
            stock_quantity=2,
            status=Product.Status.PUBLISHED,
            published_at=timezone.now(),
        )
        checkout_payload = {
            "items": [{"product_id": product.pk, "quantity": 1}],
            "customer": {"full_name": "Reader One", "phone": "0712345678"},
            "fulfilment_method": "COLLECTION",
        }
        blocked, _ = self.init_payment("/api/v1/payments/shop/initialize/", checkout_payload)
        self.assertEqual(blocked.status_code, 403)
        self.assertIn("username", blocked.json()["detail"].lower())

        chosen = self.client.post(
            "/api/v1/auth/username/",
            {"username": "reader_audit", "terms_accepted": True},
            content_type="application/json",
        )
        self.assertEqual(chosen.status_code, 200, chosen.content)
        self.reader.refresh_from_db()
        self.assertFalse(self.reader.needs_username_confirmation)
        self.assertEqual(self.reader.username, "reader_audit")

        self.assertEqual(self.client.get("/api/v1/rewards/me/").status_code, 200)
        allowed, _ = self.init_payment("/api/v1/payments/shop/initialize/", checkout_payload)
        self.assertEqual(allowed.status_code, 200, allowed.content)
        self.assertEqual(self.client.get("/api/v1/articles/paid-story/").status_code, 200)
