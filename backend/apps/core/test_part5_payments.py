"""Payments, secrets and logging redaction tests (Part 5)."""

import hashlib
import hmac
import importlib.util
import json
import logging
from pathlib import Path

from django.test import Client, TestCase, override_settings

from apps.core.logging_filters import RedactSecretsFilter, redact_text

ROOT = Path(__file__).resolve().parents[3]
PAYSTACK_SECRET = "sk" + "_test_" + "partfive" + "1234567890"  # synthetic, never real


def load_scan_module():
    path = ROOT / "scripts" / "scan_secrets.py"
    spec = importlib.util.spec_from_file_location("scan_secrets", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def sign(body: bytes, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), body, hashlib.sha512).hexdigest()


class Part5SecretsAndLoggingTests(TestCase):
    def test_log_filter_redacts_tokens_keys_and_database_urls(self):
        db_url = "postgres" + "ql://app:" + "hunter2pass" + "@db.example.supabase.co:5432/postgres"
        samples = [
            "Paystack rejected key " + PAYSTACK_SECRET,
            "webhook header " + "whsec_" + "abcdef1234567890",
            "Authorization: Bearer " + "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123def456",
            "connect failed for " + db_url,
            "SECRET_KEY=" + "supersecretvalue1234567890",
        ]
        record = logging.LogRecord("test", logging.ERROR, __file__, 1, " ".join(samples), (), None)
        asserted = RedactSecretsFilter().filter(record)
        self.assertTrue(asserted)
        message = record.getMessage()
        for forbidden in (
            "partfive" + "1234567890",
            "whsec_" + "abcdef1234567890",
            "hunter2pass",
            "eyJhbGciOiJIUzI1NiJ9",
            "supersecretvalue1234567890",
        ):
            self.assertNotIn(forbidden, message)
        self.assertIn("[REDACTED]", message)
        self.assertEqual(redact_text("nothing secret here"), "nothing secret here")

    def test_secret_scanner_reports_rules_without_values(self):
        module = load_scan_module()
        rules = module.scan_text("key " + PAYSTACK_SECRET)
        self.assertIn("paystack_secret", rules)
        self.assertNotIn(PAYSTACK_SECRET, " ".join(rules))
        self.assertEqual(
            module.scan_text("postgres" + "ql://u:p@localhost:5432/db"), []
        )
        self.assertEqual(module.scan_text("ordinary code line"), [])


@override_settings(PAYSTACK_SECRET_KEY=PAYSTACK_SECRET)
class Part5WebhookTests(TestCase):
    def post_webhook(self, body: bytes, signature=None):
        headers = {}
        if signature is not None:
            headers["HTTP_X_PAYSTACK_SIGNATURE"] = signature
        return Client().post(
            "/api/v1/payments/webhook/",
            body,
            content_type="application/json",
            **headers,
        )

    def test_missing_or_invalid_signature_is_rejected(self):
        body = json.dumps({"event": "charge.success", "data": {"reference": "PAY-NONE"}}).encode()
        self.assertEqual(self.post_webhook(body).status_code, 401)
        wrong = self.post_webhook(body, "0" * 128)
        self.assertEqual(wrong.status_code, 401)
        self.assertNotIn("PAY-NONE", wrong.content.decode())

    def test_oversized_webhook_body_is_rejected(self):
        response = self.post_webhook(b"{" + b" " * 1_048_600 + b"}", "0" * 128)
        self.assertEqual(response.status_code, 413)

    def test_replayed_webhook_is_ignored_idempotently(self):
        from decimal import Decimal

        from apps.accounts.models import User
        from apps.memberships.models import PaymentTransaction

        reader = User.objects.create_user(
            email="replay@example.test",
            password="Reader-password-123!",
            display_name="Replay",
            username="replayreader",
        )
        payment = PaymentTransaction.objects.create(
            reader=reader,
            amount=Decimal("1000.00"),
            currency="KES",
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="PAY-REPLAY-1",
            external_reference="PAY-REPLAY-1",
        )
        body = json.dumps(
            {
                "event": "charge.success",
                "data": {
                    "reference": "PAY-REPLAY-1",
                    "amount": 100000,
                    "currency": "KES",
                    "customer": {"email": "replay@example.test"},
                },
            }
        ).encode()
        signature = sign(body, PAYSTACK_SECRET)
        first = self.post_webhook(body, signature)
        second = self.post_webhook(body, signature)
        self.assertIn(first.status_code, (200, 202))
        self.assertIn(second.status_code, (200, 202))
        payment.refresh_from_db()
        self.assertEqual(payment.amount, Decimal("1000.00"))
        self.assertEqual(payment.status, PaymentTransaction.Status.SUCCESSFUL)
        self.assertEqual(
            PaymentTransaction.objects.filter(internal_reference="PAY-REPLAY-1").count(), 1
        )
