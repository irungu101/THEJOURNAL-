import json
import logging

from django.core.cache import cache
from django.test import Client, TestCase

from apps.core.client_errors import MAX_BODY_BYTES
from apps.core.logging_filters import redact_text


class ClientErrorEndpointTests(TestCase):
    def setUp(self):
        cache.clear()

    def post(self, payload, raw=None):
        body = raw if raw is not None else json.dumps(payload)
        return Client().post(
            "/api/v1/client-errors/",
            data=body,
            content_type="application/json",
        )

    def test_anonymous_report_writes_one_masked_structured_log_line(self):
        with self.assertLogs("apps.client_errors", level=logging.WARNING) as captured:
            response = self.post(
                {
                    "message": "Unhandled error for reader@example.test phone 0712345678",
                    "source": "app.js",
                    "line": 12,
                    "column": 4,
                    "stack": "Error: token sk_live_secret123 at reader@example.test",
                    "path": "/articles",
                    "extra": "ignored",
                }
            )
        self.assertEqual(response.status_code, 204)
        self.assertEqual(len(captured.output), 1)
        line = captured.output[0]
        self.assertIn("client_error", line)
        self.assertNotIn("reader@example.test", line)
        self.assertNotIn("0712345678", line)
        self.assertNotIn("sk_live_secret123", line)
        self.assertNotIn("extra", line)

    def test_rejects_oversized_bodies(self):
        payload = {"message": "x" * (MAX_BODY_BYTES + 10)}
        response = self.post(payload)
        self.assertEqual(response.status_code, 413)

    def test_rate_limits_reports_per_ip(self):
        for _ in range(5):
            self.assertEqual(self.post({"message": "A small error"}).status_code, 204)
        blocked = self.post({"message": "A small error"})
        self.assertEqual(blocked.status_code, 429)
        self.assertEqual(blocked.headers.get("Retry-After"), "60")

    def test_requires_a_message_and_valid_json(self):
        self.assertEqual(self.post({}).status_code, 400)
        self.assertEqual(self.post(None, raw="{not json").status_code, 400)

    def test_redaction_masks_emails_and_phone_numbers(self):
        text = redact_text("mail a@b.co phone +254712345678")
        self.assertNotIn("a@b.co", text)
        self.assertNotIn("712345678", text)
