from unittest.mock import patch

from django.db import OperationalError
from django.test import SimpleTestCase
from django.urls import reverse


class HealthEndpointTests(SimpleTestCase):
    @patch("apps.core.views.connection")
    def test_health_reports_database_connection(self, mock_connection):
        cursor = mock_connection.cursor.return_value.__enter__.return_value

        response = self.client.get(reverse("api:health"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "status": "ok",
                "database": "connected",
                "api_version": "v1",
            },
        )
        mock_connection.cursor.assert_called_once_with()
        cursor.execute.assert_called_once_with("SELECT 1")
        cursor.fetchone.assert_called_once_with()

    @patch("apps.core.views.connection")
    def test_health_hides_database_error_details(self, mock_connection):
        mock_connection.cursor.side_effect = OperationalError(
            "private connection detail"
        )

        response = self.client.get(reverse("api:health"))

        self.assertEqual(response.status_code, 503)
        self.assertEqual(
            response.json(),
            {
                "status": "degraded",
                "database": "unavailable",
                "api_version": "v1",
            },
        )
        self.assertNotIn(b"private connection detail", response.content)
        mock_connection.cursor.assert_called_once_with()
