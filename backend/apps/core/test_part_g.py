import json
import logging
import os
import sys
from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import AccountModerationAuditLog, User
from apps.accounts.turnstile import turnstile_enabled, verify_turnstile
from apps.community.models import CommunityChannel, CommunityMessage
from apps.core.logging_filters import redact_text
from apps.core.logging_json import JsonFormatter, RequestIdMiddleware
from apps.core.monitoring import init_sentry
from apps.events.models import Event, EventTicketOrder, IssuedTicket, TicketType
from apps.memberships.models import PaymentTransaction
from apps.products.models import Product, ProductOrder
from apps.rewards.models import RewardGrant


class PrivacyTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.reader = User.objects.create_user(
            email="g-reader@example.test",
            password="Reader-password-123!",
            display_name="G Reader",
            username="greader",
            role=User.Role.READER,
        )
        cls.other = User.objects.create_user(
            email="g-other@example.test",
            password="Other-password-123!",
            display_name="G Other",
            username="gother",
            role=User.Role.READER,
        )
        cls.owner = User.objects.create_superuser(
            email="g-owner@example.test",
            password="Owner-password-123!",
            display_name="G Owner",
            username="gowner",
        )
        product = Product.objects.create(
            name="G book",
            slug="g-book",
            price=Decimal("300"),
        )
        cls.product_order = ProductOrder.objects.create(
            reader=cls.reader,
            product=product,
            product_name=product.name,
            product_type=product.product_type,
            quantity=1,
            unit_price=Decimal("300"),
            amount=Decimal("300"),
            transaction_reference="G-PO-1",
            recipient_name="G Reader",
            phone="0712345678",
            address_line_1="1 G Road",
        )
        other_product_order = ProductOrder.objects.create(
            reader=cls.other,
            product=product,
            product_name=product.name,
            product_type=product.product_type,
            quantity=1,
            unit_price=Decimal("300"),
            amount=Decimal("300"),
            transaction_reference="G-PO-2",
            recipient_name="G Other",
        )
        cls.payment = PaymentTransaction.objects.create(
            reader=cls.reader,
            amount=Decimal("300"),
            transaction_type=PaymentTransaction.TransactionType.PRODUCT_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="G-PAY-1",
            metadata={"email": "g-reader@example.test"},
        )
        PaymentTransaction.objects.create(
            reader=cls.other,
            amount=Decimal("999"),
            transaction_type=PaymentTransaction.TransactionType.PRODUCT_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="G-PAY-OTHER",
        )
        cls.reward = RewardGrant.objects.create(
            user=cls.reader, kind=RewardGrant.Kind.ARTICLES, credits_granted=2
        )
        event = Event.objects.create(
            title="G event",
            slug="g-event",
            description="Event",
            venue="Nairobi",
            start_at=timezone.now() + timedelta(days=3),
            end_at=timezone.now() + timedelta(days=3, hours=2),
        )
        ticket_type = TicketType.objects.create(
            event=event, name="Standard", price=Decimal("500"), quantity_available=10
        )
        cls.ticket_order = EventTicketOrder.objects.create(
            reader=cls.reader,
            event=event,
            ticket_type=ticket_type,
            event_title=event.title,
            ticket_type_name=ticket_type.name,
            quantity=1,
            unit_price=Decimal("500"),
            amount=Decimal("500"),
            transaction_reference="G-TIX-1",
            holder_name="G Reader",
            holder_email="g-reader@example.test",
        )
        IssuedTicket.objects.create(
            order=cls.ticket_order,
            event=event,
            ticket_type=ticket_type,
            ticket_index=1,
            code="G-TIX-CODE-1",
            holder_name="G Reader",
        )
        cls.channel = CommunityChannel.objects.create(name="G channel", slug="g-channel")
        cls.message = CommunityMessage.objects.create(
            channel=cls.channel, author=cls.reader, body="Hello from reader"
        )
        CommunityMessage.objects.create(
            channel=cls.channel, author=cls.other, body="Hello from other"
        )

    def test_export_contains_only_the_users_own_data(self):
        client = Client()
        client.force_login(self.reader)
        response = client.get("/api/v1/auth/account/export/")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["profile"]["username"], "greader")
        self.assertEqual(data["profile"]["email"], "g-reader@example.test")
        self.assertNotIn("password", data["profile"])
        references = [item["transaction_reference"] for item in data["product_orders"]]
        self.assertEqual(references, ["G-PO-1"])
        payments = [item["internal_reference"] for item in data["payments"]]
        self.assertEqual(payments, ["G-PAY-1"])
        self.assertEqual(len(data["ticket_orders"]), 1)
        self.assertEqual(data["ticket_orders"][0]["tickets"][0]["code"], "G-TIX-CODE-1")
        self.assertEqual(len(data["rewards"]), 1)
        self.assertEqual(
            [item["body"] for item in data["community_messages"]],
            ["Hello from reader"],
        )
        self.assertNotIn("G Other", json.dumps(data))
        self.assertNotIn("G-PAY-OTHER", json.dumps(data))

    def test_export_requires_login(self):
        response = Client().get("/api/v1/auth/account/export/")
        self.assertIn(response.status_code, (401, 403))

    def test_delete_anonymises_and_keeps_financial_records(self):
        client = Client()
        client.force_login(self.reader)
        response = client.post(
            "/api/v1/auth/account/delete/",
            data=json.dumps({"password": "Reader-password-123!"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.reader.refresh_from_db()
        self.assertEqual(self.reader.username, f"deleted_{self.reader.id}")
        self.assertEqual(self.reader.email, f"deleted_{self.reader.id}@deleted.invalid")
        self.assertEqual(self.reader.display_name, "")
        self.assertEqual(self.reader.avatar_url, "")
        self.assertFalse(self.reader.is_active)
        self.assertFalse(self.reader.has_usable_password())

        self.product_order.refresh_from_db()
        self.assertEqual(self.product_order.recipient_name, "Deleted user")
        self.assertEqual(self.product_order.phone, "")
        self.assertEqual(self.product_order.address_line_1, "")
        self.assertEqual(self.product_order.amount, Decimal("300"))

        self.payment.refresh_from_db()
        self.assertEqual(self.payment.internal_reference, "G-PAY-1")
        self.assertEqual(self.payment.amount, Decimal("300"))
        self.assertEqual(self.payment.metadata, {})

        self.ticket_order.refresh_from_db()
        self.assertEqual(self.ticket_order.holder_name, "Deleted user")
        self.assertEqual(self.ticket_order.holder_email, f"deleted_{self.reader.id}@deleted.invalid")
        self.assertEqual(self.ticket_order.transaction_reference, "G-TIX-1")
        ticket = IssuedTicket.objects.get(order=self.ticket_order)
        self.assertEqual(ticket.holder_name, "Deleted user")

        self.message.refresh_from_db()
        self.assertIsNone(self.message.author_id)
        self.assertTrue(
            AccountModerationAuditLog.objects.filter(
                action=AccountModerationAuditLog.Action.ACCOUNT_DELETED,
                target=self.reader,
            ).exists()
        )

    def test_delete_requires_correct_password_and_owner_is_protected(self):
        client = Client()
        client.force_login(self.reader)
        bad = client.post(
            "/api/v1/auth/account/delete/",
            data=json.dumps({"password": "wrong"}),
            content_type="application/json",
        )
        self.assertEqual(bad.status_code, 400)
        self.reader.refresh_from_db()
        self.assertTrue(self.reader.is_active)

        client.force_login(self.owner)
        owner_response = client.post(
            "/api/v1/auth/account/delete/",
            data=json.dumps({"password": "Owner-password-123!"}),
            content_type="application/json",
        )
        self.assertEqual(owner_response.status_code, 400)
        self.owner.refresh_from_db()
        self.assertTrue(self.owner.is_active)


class LoggingTests(TestCase):
    def test_log_formatter_masks_emails_phones_secrets_and_has_request_id(self):
        from apps.core.logging_json import request_id_var

        record = logging.LogRecord(
            "test",
            logging.WARNING,
            __file__,
            1,
            "User reader@example.com phone 0712345678 key sk_live_abc123 token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcdef",
            (),
            None,
        )
        token = request_id_var.set("req-123")
        try:
            payload = json.loads(JsonFormatter().format(record))
        finally:
            request_id_var.reset(token)
        self.assertEqual(payload["request_id"], "req-123")
        text = json.dumps(payload)
        self.assertNotIn("reader@example.com", text)
        self.assertNotIn("0712345678", text)
        self.assertNotIn("sk_live_abc123", text)
        self.assertNotIn("eyJhbGciOiJIUzI1NiJ9", text)
        self.assertIn("[REDACTED_EMAIL]", text)
        self.assertIn("[REDACTED_PHONE]", text)
        self.assertIn("[REDACTED]", text)

    def test_redact_text_masks_emails_and_phone_numbers(self):
        value = redact_text("Email a@b.co and +254712345678 or 0712345678")
        self.assertNotIn("a@b.co", value)
        self.assertNotIn("712345678", value)

    def test_request_id_middleware_echoes_safe_header_and_generates_otherwise(self):
        from django.http import HttpResponse
        from django.test import RequestFactory

        middleware = RequestIdMiddleware(lambda request: HttpResponse("ok"))
        request = RequestFactory().get("/api/v1/site/settings/", HTTP_X_REQUEST_ID="client-id-1")
        response = middleware(request)
        self.assertEqual(response["X-Request-ID"], "client-id-1")

        request = RequestFactory().get("/api/v1/site/settings/", HTTP_X_REQUEST_ID="bad id with spaces")
        response = middleware(request)
        self.assertNotEqual(response["X-Request-ID"], "bad id with spaces")
        self.assertEqual(len(response["X-Request-ID"]), 32)

    def test_sentry_is_inert_when_dsn_is_unset(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("SENTRY_DSN", None)
            before = "sentry_sdk" in sys.modules
            self.assertFalse(init_sentry())
            self.assertEqual("sentry_sdk" in sys.modules, before)

    def test_turnstile_is_inert_when_unconfigured(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("TURNSTILE_SITE_KEY", None)
            os.environ.pop("TURNSTILE_SECRET_KEY", None)
            self.assertFalse(turnstile_enabled())
            self.assertTrue(verify_turnstile(None))
        response = Client().get("/api/v1/site/settings/")
        self.assertEqual(response.json().get("turnstileSiteKey"), "")


class TurnstileConfiguredTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user(
            email="g-login@example.test",
            password="Login-password-123!",
            display_name="G Login",
            username="glogin",
            role=User.Role.READER,
        )

    def test_signup_and_password_reset_require_token_when_configured(self):
        env = {"TURNSTILE_SITE_KEY": "site-key", "TURNSTILE_SECRET_KEY": "secret-key"}
        with mock.patch.dict(os.environ, env, clear=False):
            settings_response = Client().get("/api/v1/site/settings/")
            self.assertEqual(settings_response.json()["turnstileSiteKey"], "site-key")
            register = Client().post(
                "/api/v1/auth/register/",
                data=json.dumps(
                    {
                        "display_name": "New Reader",
                        "username": "newreader",
                        "email": "new-reader@example.test",
                        "password": "Reader-password-123!",
                        "password_confirmation": "Reader-password-123!",
                        "terms_accepted": True,
                    }
                ),
                content_type="application/json",
            )
            self.assertEqual(register.status_code, 400)
            reset = Client().post(
                "/api/v1/auth/password-reset/",
                data=json.dumps({"email": "g-login@example.test"}),
                content_type="application/json",
            )
            self.assertEqual(reset.status_code, 400)
            with mock.patch(
                "apps.accounts.turnstile._post_siteverify",
                return_value={"success": True},
            ):
                reset_ok = Client().post(
                    "/api/v1/auth/password-reset/",
                    data=json.dumps(
                        {"email": "g-login@example.test", "turnstile_token": "token-ok"}
                    ),
                    content_type="application/json",
                )
                self.assertEqual(reset_ok.status_code, 200)

    def test_login_requires_turnstile_after_three_failures(self):
        env = {"TURNSTILE_SITE_KEY": "site-key", "TURNSTILE_SECRET_KEY": "secret-key"}
        with mock.patch.dict(os.environ, env, clear=False):
            client = Client()
            for _ in range(3):
                client.post(
                    "/api/v1/auth/login/",
                    data=json.dumps({"email": "g-login@example.test", "password": "wrong"}),
                    content_type="application/json",
                )
            blocked = client.post(
                "/api/v1/auth/login/",
                data=json.dumps(
                    {"email": "g-login@example.test", "password": "Login-password-123!"}
                ),
                content_type="application/json",
            )
            self.assertEqual(blocked.status_code, 400)
            self.assertIn("security check", blocked.json()["detail"].lower())
            with mock.patch(
                "apps.accounts.turnstile._post_siteverify",
                return_value={"success": True},
            ):
                ok = client.post(
                    "/api/v1/auth/login/",
                    data=json.dumps(
                        {
                            "email": "g-login@example.test",
                            "password": "Login-password-123!",
                            "turnstile_token": "token-ok",
                        }
                    ),
                    content_type="application/json",
                )
                self.assertEqual(ok.status_code, 200)


class SecurityLogTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = User.objects.create_superuser(
            email="g-sec-owner@example.test",
            password="Owner-password-123!",
            display_name="Sec Owner",
            username="secowner",
        )
        cls.staff = User.objects.create_user(
            email="g-sec-staff@example.test",
            password="Staff-password-123!",
            display_name="Sec Staff",
            username="secstaff",
            role=User.Role.CREATOR,
        )
        cls.reader = User.objects.create_user(
            email="g-sec-reader@example.test",
            password="Reader-password-123!",
            display_name="Sec Reader",
            username="secreader",
            role=User.Role.READER,
        )
        AccountModerationAuditLog.objects.create(
            action=AccountModerationAuditLog.Action.BAN_ACCOUNT,
            actor=cls.owner,
            target=cls.reader,
            target_email=cls.reader.email,
            reason="Spam posts",
        )
        AccountModerationAuditLog.objects.create(
            action=AccountModerationAuditLog.Action.FAILED_LOGIN,
            target_email="hidden@example.test",
            reason="Wrong password",
        )

    def test_security_log_is_owner_only(self):
        self.assertIn(Client().get("/api/v1/studio/security-log/").status_code, (401, 403))
        staff = Client()
        staff.force_login(self.staff)
        self.assertEqual(staff.get("/api/v1/studio/security-log/").status_code, 403)
        owner = Client()
        owner.force_login(self.owner)
        self.assertEqual(owner.get("/api/v1/studio/security-log/").status_code, 200)

    def test_security_log_filters_and_paginates(self):
        client = Client()
        client.force_login(self.owner)
        data = client.get("/api/v1/studio/security-log/").json()
        self.assertEqual(data["count"], 2)
        filtered = client.get(
            "/api/v1/studio/security-log/", {"action": "BAN_ACCOUNT", "search": "secreader"}
        ).json()
        self.assertEqual(filtered["count"], 1)
        self.assertEqual(filtered["results"][0]["reason"], "Spam posts")
        self.assertEqual(filtered["results"][0]["target_username"], "secreader")
        invalid = client.get("/api/v1/studio/security-log/", {"action": "NOT_REAL"})
        self.assertEqual(invalid.status_code, 400)
        bad_date = client.get("/api/v1/studio/security-log/", {"date_from": "yesterday"})
        self.assertEqual(bad_date.status_code, 400)
