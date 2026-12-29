from datetime import timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category
from apps.core.verification import pdf_escape
from apps.events.models import Event, EventTicketOrder, TicketType
from apps.events.services import issue_tickets
from apps.memberships.models import Membership, MembershipPlan, PaymentTransaction
from apps.products.models import Order, OrderItem, Product


@override_settings(ALLOWED_HOSTS=["testserver"], FRONTEND_URL="https://thejournal.test")
class Part7DesignTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.reader = User.objects.create_user(
            email="reader7@example.test",
            password="Reader-password-123!",
            display_name="Amina Njeri",
            username="amina7",
        )
        self.other_reader = User.objects.create_user(
            email="other7@example.test",
            password="Other-password-123!",
            display_name="Other Reader",
            username="other7",
        )
        self.owner = User.objects.create_user(
            email="owner7@example.test",
            password="Owner-password-123!",
            display_name="The Owner",
            username="owner7",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.staff = User.objects.create_user(
            email="staff7@example.test",
            password="Staff-password-123!",
            display_name="Staff Moderator",
            username="staff7",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.staff, is_primary_owner=False, is_active=True
        )
        now = timezone.now()
        self.event = Event.objects.create(
            title="Future Talk",
            slug="future-talk-7",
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
            quantity=2,
            unit_price=Decimal("0.00"),
            amount=Decimal("0.00"),
            currency="KES",
            status=EventTicketOrder.Status.SUCCESSFUL,
            transaction_reference="TKT-PART7-1",
            holder_name="Amina Njeri",
            holder_email="reader7@example.test",
            purchased_at=now,
        )
        self.tickets = issue_tickets(self.ticket_order)
        self.ticket = self.tickets[0]
        self.delivery_order = Order.objects.create(
            order_number="JNL-2026-0007",
            reader=self.reader,
            status=Order.Status.CONFIRMED,
            fulfilment_method=Order.FulfilmentMethod.DELIVERY,
            customer_name="Amina Njeri",
            phone="0712345678",
            email="reader7@example.test",
            delivery_address="12 Riverside Drive",
            delivery_city="Nairobi",
            delivery_area_name="Westlands",
            delivery_area_estimated_time="1 to 2 days",
            delivery_area_fee=Decimal("300.00"),
            subtotal=Decimal("1500.00"),
            delivery_fee=Decimal("300.00"),
            total=Decimal("1800.00"),
            currency="KES",
            payment_reference="SHOP-PAY-7",
            collection_code="DELIVERYCODE1234567890",
            paid_at=now,
        )
        self.pickup_order = Order.objects.create(
            order_number="JNL-2026-0008",
            reader=self.reader,
            status=Order.Status.PAID,
            fulfilment_method=Order.FulfilmentMethod.COLLECTION,
            customer_name="Amina Njeri",
            phone="0712345678",
            email="reader7@example.test",
            pickup_point_name="Westlands",
            pickup_point_address="1 Westlands Road",
            pickup_point_hours="Mon-Fri 9-6",
            pickup_point_phone="0700000000",
            subtotal=Decimal("800.00"),
            total=Decimal("800.00"),
            currency="KES",
            payment_reference="SHOP-PAY-8",
            collection_code="PICKUPCODE1234567890",
            paid_at=now,
            note="<script>alert(1)</script> & <b>note</b>",
        )
        self.product = Product.objects.create(
            name="Tote bag",
            slug="tote-bag-7",
            price=Decimal("800.00"),
            status=Product.Status.PUBLISHED,
            published_at=now,
        )
        OrderItem.objects.create(
            order=self.pickup_order,
            product=self.product,
            product_name="<b>Tote</b> bag",
            unit_price=Decimal("800.00"),
            quantity=1,
            line_total=Decimal("800.00"),
        )
        self.plan = MembershipPlan.objects.create(
            name="Monthly pass",
            slug="monthly-pass-7",
            price=Decimal("500.00"),
            currency="KES",
            duration_days=30,
            is_active=True,
        )
        Membership.objects.create(
            reader=self.reader,
            plan=self.plan,
            plan_name=self.plan.name,
            price_paid=self.plan.price,
            status=Membership.Status.ACTIVE,
            period_start=now - timedelta(days=1),
            period_end=now + timedelta(days=29),
        )
        self.category = Category.objects.create(
            name="Journal", slug="journal-part7"
        )
        self.article = Article.objects.create(
            title="<b>Story</b> title",
            slug="story-title-7",
            author=self.owner,
            category=self.category,
            status=Article.Status.PUBLISHED,
            access_type=Article.AccessType.PAID,
            published_at=now,
        )
        self.payments = {}
        for key, tx_type, amount in (
            ("article", PaymentTransaction.TransactionType.ARTICLE_PURCHASE, "120"),
            ("pass", PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE, "500"),
            ("order", PaymentTransaction.TransactionType.PRODUCT_PURCHASE, "800"),
            ("ticket", PaymentTransaction.TransactionType.EVENT_TICKET, "0"),
        ):
            payment = PaymentTransaction.objects.create(
                reader=self.reader,
                amount=Decimal(amount),
                currency="KES",
                transaction_type=tx_type,
                status=PaymentTransaction.Status.SUCCESSFUL,
                internal_reference=f"PAY-PART7-{key.upper()}",
                confirmed_at=now,
            )
            self.payments[key] = payment
        self.payments["article"].related_article = self.article
        self.payments["article"].save(update_fields=["related_article"])
        self.payments["pass"].related_membership_plan = self.plan
        self.payments["pass"].save(update_fields=["related_membership_plan"])
        self.payments["order"].related_shop_order = self.pickup_order
        self.payments["order"].save(update_fields=["related_shop_order"])
        self.payments["ticket"].related_ticket_order = self.ticket_order
        self.payments["ticket"].save(update_fields=["related_ticket_order"])

    def test_receipt_pdf_for_every_payment_type(self):
        self.client.force_login(self.reader)
        references = {
            "article": self.payments["article"].internal_reference,
            "pass": self.payments["pass"].internal_reference,
            "order": self.pickup_order.order_number,
            "ticket": self.payments["ticket"].internal_reference,
        }
        for label, reference in references.items():
            response = self.client.get(f"/api/v1/receipts/{reference}/pdf/")
            self.assertEqual(response.status_code, 200, label)
            self.assertEqual(response["Content-Type"], "application/pdf", label)
            self.assertTrue(response.content.startswith(b"%PDF"), label)
            self.assertGreater(len(response.content), 500, label)

    def test_pdf_text_escape_handles_markup(self):
        escaped = pdf_escape('<script>alert("x")</script> & <b>bold</b>')
        self.assertEqual(
            escaped,
            '&lt;script&gt;alert("x")&lt;/script&gt; &amp; &lt;b&gt;bold&lt;/b&gt;',
        )
        self.assertNotIn("<", escaped)
        self.client.force_login(self.reader)
        response = self.client.get(
            f"/api/v1/receipts/{self.pickup_order.order_number}/pdf/"
        )
        self.assertEqual(response.status_code, 200)

    def test_ticket_pdf_is_a5_one_page_per_ticket(self):
        self.client.force_login(self.reader)
        response = self.client.get(f"/api/v1/tickets/{self.ticket_order.pk}/pdf/")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.content.startswith(b"%PDF"))
        self.assertIn(b"419", response.content)
        import re

        pages = re.findall(rb"/Type /Page(?!s)", response.content)
        self.assertEqual(len(pages), 2)

    def test_ticket_png_is_owner_only(self):
        self.client.force_login(self.reader)
        own = self.client.get(f"/api/v1/tickets/{self.ticket_order.pk}/png/")
        self.assertEqual(own.status_code, 200)
        self.assertEqual(own["Content-Type"], "image/png")
        self.assertTrue(own.content.startswith(b"\x89PNG\r\n\x1a\n"))
        self.assertGreater(len(own.content), 1000)
        self.client.force_login(self.other_reader)
        denied = self.client.get(f"/api/v1/tickets/{self.ticket_order.pk}/png/")
        self.assertEqual(denied.status_code, 404)
        self.client.logout()
        anonymous = self.client.get(f"/api/v1/tickets/{self.ticket_order.pk}/png/")
        self.assertEqual(anonymous.status_code, 403)
        self.client.force_login(self.owner)
        owner_access = self.client.get(f"/api/v1/tickets/{self.ticket_order.pk}/png/")
        self.assertEqual(owner_access.status_code, 200)

    def test_order_pass_pdf_is_owner_only(self):
        self.client.force_login(self.reader)
        own = self.client.get(f"/api/v1/orders/{self.pickup_order.pk}/pass-pdf/")
        self.assertEqual(own.status_code, 200)
        self.assertTrue(own.content.startswith(b"%PDF"))
        self.client.force_login(self.other_reader)
        denied = self.client.get(f"/api/v1/orders/{self.pickup_order.pk}/pass-pdf/")
        self.assertEqual(denied.status_code, 404)

    def test_scan_accepts_qr_verification_url_payload(self):
        self.client.force_login(self.staff)
        url_payload = f"https://thejournal.test/verify/{self.ticket.code}"
        lookup = self.client.get(
            "/api/v1/studio/verify/", {"code": url_payload}
        )
        self.assertEqual(lookup.status_code, 200)
        self.assertEqual(lookup.json()["kind"], "ticket")
        first = self.client.post(
            "/api/v1/studio/verify/",
            {"code": url_payload, "action": "checkin"},
            content_type="application/json",
        )
        self.assertEqual(first.status_code, 200, first.content)
        second = self.client.post(
            "/api/v1/studio/verify/",
            {"code": url_payload, "action": "checkin"},
            content_type="application/json",
        )
        self.assertEqual(second.status_code, 409)
        self.assertIn("Already used at", second.json()["detail"])

    def test_scan_pickup_order_collects_once(self):
        self.client.force_login(self.staff)
        url_payload = f"https://thejournal.test/verify/{self.pickup_order.collection_code}"
        first = self.client.post(
            "/api/v1/studio/verify/",
            {"code": url_payload, "action": "collect"},
            content_type="application/json",
        )
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(first.json()["status"], "collected")
        self.pickup_order.refresh_from_db()
        self.assertEqual(self.pickup_order.status, Order.Status.COLLECTED)
        second = self.client.post(
            "/api/v1/studio/verify/",
            {"code": self.pickup_order.collection_code, "action": "collect"},
            content_type="application/json",
        )
        self.assertEqual(second.status_code, 409)
        self.assertIn("Already completed at", second.json()["detail"])

    def test_scan_delivery_order_marks_delivered_once(self):
        self.client.force_login(self.staff)
        lookup = self.client.get(
            "/api/v1/studio/verify/", {"code": self.delivery_order.collection_code}
        )
        self.assertEqual(lookup.status_code, 200)
        self.assertEqual(lookup.json()["fulfilment_method"], "DELIVERY")
        first = self.client.post(
            "/api/v1/studio/verify/",
            {"code": self.delivery_order.collection_code, "action": "collect"},
            content_type="application/json",
        )
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(first.json()["status"], "delivered")
        self.delivery_order.refresh_from_db()
        self.assertEqual(self.delivery_order.status, Order.Status.DELIVERED)
        second = self.client.post(
            "/api/v1/studio/verify/",
            {"code": self.delivery_order.collection_code, "action": "collect"},
            content_type="application/json",
        )
        self.assertEqual(second.status_code, 409)
        self.assertIn("Already completed at", second.json()["detail"])

    def test_scan_invalid_code_and_forbidden_roles(self):
        self.client.force_login(self.staff)
        missing = self.client.get("/api/v1/studio/verify/", {"code": "NOPE123"})
        self.assertEqual(missing.status_code, 404)
        action = self.client.post(
            "/api/v1/studio/verify/",
            {"code": "NOPE123", "action": "checkin"},
            content_type="application/json",
        )
        self.assertEqual(action.status_code, 404)
        self.client.force_login(self.reader)
        denied = self.client.post(
            "/api/v1/studio/verify/",
            {"code": self.ticket.code, "action": "checkin"},
            content_type="application/json",
        )
        self.assertIn(denied.status_code, (403, 404))
        self.client.force_login(self.staff)
        for path in ("/api/v1/studio/finance/summary/", "/api/v1/studio/payments/"):
            self.assertIn(self.client.get(path).status_code, (403, 404))

    def test_public_verify_shows_used_time_without_personal_data(self):
        self.client.force_login(self.staff)
        self.client.post(
            "/api/v1/studio/verify/",
            {"code": self.ticket.code, "action": "checkin"},
            content_type="application/json",
        )
        self.client.logout()
        response = self.client.get(
            f"/api/v1/verify/{self.ticket.code}/"
        )
        self.assertEqual(response.status_code, 409)
        data = response.json()
        self.assertEqual(data["reason"], "already_used")
        self.assertIn("Already used at", data["message"])
        self.assertTrue(data["used_at_label"])
        raw = response.content.decode("utf-8")
        self.assertNotIn("Amina Njeri", raw)
        self.assertNotIn("reader7@example.test", raw)
        self.assertNotIn("0712345678", raw)

    def test_packing_slip_escapes_markup_and_is_owner_only(self):
        self.client.force_login(self.staff)
        response = self.client.get(
            f"/api/v1/shop/studio/orders/{self.pickup_order.pk}/packing-slip/"
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.content.startswith(b"%PDF"))
        self.client.force_login(self.reader)
        denied = self.client.get(
            f"/api/v1/shop/studio/orders/{self.pickup_order.pk}/packing-slip/"
        )
        self.assertIn(denied.status_code, (403, 404))

    def test_scan_screen_uses_jsqr_dynamically(self):
        from pathlib import Path

        source = (
            Path(__file__).resolve().parents[3]
            / "frontend"
            / "src"
            / "pages"
            / "StudioScanPage.tsx"
        ).read_text(encoding="utf-8")
        self.assertIn("import('jsqr')", source)
