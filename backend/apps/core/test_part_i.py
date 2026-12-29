from unittest import mock

from django.db import DatabaseError
from django.test import Client, TestCase
from django.test.utils import CaptureQueriesContext
from django.db import connection


class HealthTests(TestCase):
    def test_health_stays_database_free(self):
        with CaptureQueriesContext(connection) as queries:
            response = Client().get("/health/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b"ok")
        self.assertEqual(len(queries), 0)

    def test_ready_returns_200_with_elapsed_ms_and_is_never_cached(self):
        response = Client().get("/health/ready")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["status"], "ok")
        self.assertIsInstance(data["elapsed_ms"], int)
        self.assertIn("no-store", response["Cache-Control"])
        self.assertEqual(Client().get("/health/ready/").status_code, 200)

    def test_ready_returns_503_without_leaking_error_details(self):
        class BrokenCursor:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def execute(self, *args, **kwargs):
                raise DatabaseError("password=secret host=internal-db")

            def fetchone(self):
                return None

        with mock.patch("apps.core.health_views.connection.cursor", return_value=BrokenCursor()):
            response = Client().get("/health/ready")
        self.assertEqual(response.status_code, 503)
        data = response.json()
        self.assertEqual(data["status"], "unavailable")
        self.assertNotIn("secret", response.content.decode())
        self.assertNotIn("internal-db", response.content.decode())
        self.assertEqual(set(data.keys()), {"status", "elapsed_ms"})
