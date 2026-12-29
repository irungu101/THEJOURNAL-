"""Injection, XSS, CSV, upload and CSRF regression tests (Part 4)."""

import re
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

from django.core.cache import cache
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.models import PublicationManager, User
from apps.articles.models import Article, Category
from apps.community.models import CommunityChannel, CommunityMessage
from apps.community.views import ensure_channels
from apps.core.security.sanitize import SafeCsvWriter, csv_safe, sanitize_html
from apps.core.storage import sniff_image_type, strip_image_metadata
from apps.memberships.models import Membership, MembershipPlan, PaymentTransaction

XSS_CORPUS = [
    "<script>alert('xss')</script>",
    "<img src=x onerror=alert(1)>",
    "<svg onload=alert(1)>",
    "<a href=\"javascript:alert(1)\">click</a>",
    "<iframe src=\"https://evil.example\"></iframe>",
    "<div style=\"background:url(javascript:alert(1))\">styled</div>",
    "<object data=\"evil.swf\"></object>",
    "\"><script>alert(document.cookie)</script>",
    "<body onload=alert(1)>",
    "<style>body{background:url(javascript:alert(1))}</style>",
]

FRONTEND_SRC = Path(__file__).resolve().parents[3] / "frontend" / "src"
BACKEND_APPS = Path(__file__).resolve().parents[2] / "apps"


@override_settings(ALLOWED_HOSTS=["testserver"], FRONTEND_URL="https://thejournal.test")
class Part4InjectionTests(TestCase):
    def setUp(self):
        cache.clear()
        ensure_channels()
        self.owner = User.objects.create_user(
            email="owner@example.test",
            password="Owner-password-123!",
            display_name="Owner",
            username="ownerfour",
            role=User.Role.CREATOR,
        )
        PublicationManager.objects.create(
            user=self.owner, is_primary_owner=True, is_active=True
        )
        self.reader = User.objects.create_user(
            email="reader@example.test",
            password="Reader-password-123!",
            display_name="Reader",
            username="readerfour",
        )
        category = Category.objects.create(name="Essays", slug="essays", is_active=True)
        self.article = Article.objects.create(
            title="Free story",
            slug="free-story",
            content=[{"type": "paragraph", "text": "Body text."}],
            author=self.owner,
            category=category,
            status=Article.Status.PUBLISHED,
            published_at=timezone.now(),
        )

    # ---- HTML sanitising --------------------------------------------------

    def test_sanitize_html_removes_scripts_handlers_and_unsafe_urls(self):
        for payload in XSS_CORPUS:
            cleaned = sanitize_html(payload)
            lowered = cleaned.lower()
            self.assertNotIn("<script", lowered, payload)
            self.assertNotIn("<iframe", lowered, payload)
            self.assertNotIn("<object", lowered, payload)
            self.assertNotIn("<svg", lowered, payload)
            self.assertNotIn("<style", lowered, payload)
            self.assertNotIn("onerror", lowered, payload)
            self.assertNotIn("onload", lowered, payload)
            self.assertNotIn("javascript:", lowered, payload)
        cleaned = sanitize_html(
            '<p>Hello <strong>world</strong> <a href="https://example.test" onclick="x()">link</a></p>'
            '<img src="http://insecure.test/a.png" alt="a">'
            '<img src="https://cdn.test/b.png" alt="b">'
        )
        self.assertIn("<strong>world</strong>", cleaned)
        self.assertIn('rel="noopener noreferrer nofollow"', cleaned)
        self.assertNotIn("onclick", cleaned)
        self.assertNotIn("http://insecure.test", cleaned)
        self.assertIn("https://cdn.test/b.png", cleaned)

    # ---- Stored payloads stay inert --------------------------------------

    def test_xss_payloads_are_stored_as_plain_data(self):
        self.client.force_login(self.owner)
        payload = XSS_CORPUS[0]
        response = self.client.post(
            "/api/v1/creator/articles/",
            {
                "title": f"Safe title {payload}",
                "content": [{"type": "paragraph", "text": payload}],
                "category": "essays",
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertTrue(response["Content-Type"].startswith("application/json"))
        article = Article.objects.get(pk=response.json()["id"])
        # The payload is never interpreted server-side; it stays a string value.
        self.assertIsInstance(article.content, list)
        self.assertEqual(article.content[0]["text"], payload)

        self.client.force_login(self.reader)
        comment = self.client.post(
            f"/api/v1/articles/{self.article.slug}/comments/",
            {"content": payload},
            content_type="application/json",
        )
        self.assertIn(comment.status_code, (201, 200), comment.content)
        listed = self.client.get(f"/api/v1/articles/{self.article.slug}/comments/")
        self.assertIn("application/json", listed["Content-Type"])
        self.assertIsInstance(listed.json(), (dict, list))

        self.client.patch(
            "/api/v1/auth/me/",
            {"display_name": payload[:100]},
            content_type="application/json",
        )
        self.reader.refresh_from_db()
        self.assertEqual(self.reader.display_name, payload[:100])

    def test_source_tree_has_no_dangerous_render_patterns(self):
        frontend_pattern = re.compile(
            r"dangerouslySetInnerHTML|innerHTML\s*=|document\.write\(|\beval\(|new Function\("
        )
        findings = []
        for path in FRONTEND_SRC.rglob("*"):
            if path.suffix not in (".ts", ".tsx") or ".test." in path.name:
                continue
            text = path.read_text(encoding="utf-8")
            if frontend_pattern.search(text):
                findings.append(str(path.relative_to(FRONTEND_SRC)))
        self.assertEqual(findings, [])

        backend_pattern = re.compile(
            r"mark_safe\(|\|\s*safe\b|RawSQL|\.raw\(|\.extra\(|cursor\.execute\("
        )
        allowed_sql = {
            "core/db_security.py",
            "core/health_views.py",
            "core/migrations/0004_supabase_row_level_security.py",
            "core/views.py",
        }
        findings = []
        for path in BACKEND_APPS.rglob("*.py"):
            if "test" in path.name or "migrations" in path.parts:
                continue
            text = path.read_text(encoding="utf-8")
            if backend_pattern.search(text) and path.relative_to(BACKEND_APPS).as_posix() not in allowed_sql:
                findings.append(str(path.relative_to(BACKEND_APPS)))
        self.assertEqual(findings, [])

    # ---- CSV formula injection -------------------------------------------

    def test_csv_formula_cells_are_neutralised(self):
        self.assertEqual(csv_safe("=SUM(A1)"), "'=SUM(A1)")
        self.assertEqual(csv_safe("+1+1"), "'+1+1")
        self.assertEqual(csv_safe("-2"), "'-2")
        self.assertEqual(csv_safe("@cmd"), "'@cmd")
        self.assertEqual(csv_safe("\tcmd"), "'\tcmd")
        self.assertEqual(csv_safe("plain"), "plain")
        self.assertEqual(csv_safe(12), "12")

        import csv
        from io import StringIO

        buffer = StringIO()
        writer = SafeCsvWriter(csv.writer(buffer))
        writer.writerow(["=HYPERLINK(\"http://evil\")", "ok"])
        self.assertIn("'=HYPERLINK", buffer.getvalue())

    def test_payments_export_neutralises_payload_from_reader_name(self):
        reader = User.objects.create_user(
            email="formula@example.test",
            password="Reader-password-123!",
            display_name="=cmd|' /C calc'!A0",
            username="formulareader",
        )
        PaymentTransaction.objects.create(
            reader=reader,
            amount=Decimal("500.00"),
            currency="KES",
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            status=PaymentTransaction.Status.SUCCESSFUL,
            internal_reference="PAY-FORMULA-1",
            confirmed_at=timezone.now(),
        )
        self.client.force_login(self.owner)
        response = self.client.get("/api/v1/studio/payments/export/")
        self.assertEqual(response.status_code, 200)
        body = response.content.decode()
        self.assertIn("'=cmd", body)
        self.assertNotIn(",=cmd", body)

    # ---- Uploads ----------------------------------------------------------

    def test_upload_validator_rejects_renamed_non_image_and_strips_exif(self):
        self.assertIsNone(sniff_image_type(b"not an image at all"))
        self.assertIsNone(sniff_image_type(b"RIFF\x00\x00\x00\x00AVI "))
        self.assertEqual(sniff_image_type(b"\xff\xd8\xff" + b"\x00" * 10), "image/jpeg")
        self.assertEqual(sniff_image_type(b"\x89PNG\r\n\x1a\n" + b"\x00" * 4), "image/png")
        self.assertEqual(sniff_image_type(b"RIFF\x00\x00\x00\x00WEBP"), "image/webp")

        # Minimal JPEG with an APP1 EXIF segment (GPS marker text inside).
        exif_payload = b"Exif\x00\x00" + b"GPSLatitude=1.2345"
        app1 = b"\xff\xe1" + (len(exif_payload) + 2).to_bytes(2, "big") + exif_payload
        jpeg = b"\xff\xd8" + b"\xff\xe0\x00\x04ab" + app1 + b"\xff\xda\x00\x02" + b"SCAN"
        cleaned = strip_image_metadata(jpeg, "image/jpeg")
        self.assertNotIn(b"GPSLatitude", cleaned)
        self.assertTrue(cleaned.startswith(b"\xff\xd8"))
        self.assertIn(b"SCAN", cleaned)

        # Minimal PNG with an eXIf chunk.
        import struct
        import zlib

        def chunk(kind, data):
            return (
                struct.pack(">I", len(data))
                + kind
                + data
                + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
            )

        png = (
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", b"\x00" * 13)
            + chunk(b"eXIf", b"GPSLatitude=1.2345")
            + chunk(b"IEND", b"")
        )
        cleaned_png = strip_image_metadata(png, "image/png")
        self.assertNotIn(b"eXIf", cleaned_png)
        self.assertNotIn(b"GPSLatitude", cleaned_png)
        self.assertIn(b"IHDR", cleaned_png)

    # ---- CSRF, CORS and webhook ------------------------------------------

    def test_session_post_requires_csrf_and_webhook_requires_signature(self):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.reader)
        blocked = client.post(
            "/api/v1/auth/username/",
            {"username": "newusername"},
            content_type="application/json",
        )
        self.assertEqual(blocked.status_code, 403)
        webhook = Client().post(
            "/api/v1/payments/webhook/",
            "{}",
            content_type="application/json",
        )
        self.assertIn(webhook.status_code, (401, 403))
        self.assertNotEqual(webhook.status_code, 200)

    def test_cors_and_csrf_origins_have_no_wildcard(self):
        from django.conf import settings

        self.assertNotIn("*", settings.CORS_ALLOWED_ORIGINS)
        self.assertNotIn("*", settings.CSRF_TRUSTED_ORIGINS)
        self.assertNotIn("*", settings.ALLOWED_HOSTS)
        for origin in settings.CORS_ALLOWED_ORIGINS:
            self.assertTrue(origin.startswith("http://") or origin.startswith("https://"))
