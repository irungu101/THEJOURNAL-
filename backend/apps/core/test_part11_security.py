import os
from unittest.mock import patch
from urllib.error import URLError

from django.test import SimpleTestCase
from urllib.request import Request

from apps.accounts.views import _open_google_https
from apps.core.storage import _open_storage_https, storage_config


class OutboundHttpsHelperTests(SimpleTestCase):
    def test_google_helper_only_allows_fixed_https_endpoint(self):
        with self.assertRaises(URLError):
            _open_google_https("http://oauth2.googleapis.com/tokeninfo?id_token=x")
        with self.assertRaises(URLError):
            _open_google_https("https://evil.example/tokeninfo?id_token=x")
        with self.assertRaises(URLError):
            _open_google_https("https://oauth2.googleapis.com:8443/tokeninfo?id_token=x")

    def test_storage_helper_rejects_non_https_and_other_hosts(self):
        with self.assertRaises(URLError):
            _open_storage_https(Request("http://example.supabase.co/storage/v1/object/a"))
        with self.assertRaises(URLError):
            _open_storage_https(Request("https://evil.example/storage/v1/object/a"))
        with self.assertRaises(URLError):
            _open_storage_https(Request("https://user:pass@example.supabase.co/storage/v1/object/a"))

    def test_storage_config_requires_https(self):
        with patch.dict(
            os.environ,
            {
                "SUPABASE_URL": "http://example.supabase.co",
                "SUPABASE_SERVICE_KEY": "secret-key-value",
                "SUPABASE_STORAGE_BUCKET": "images",
            },
            clear=False,
        ):
            self.assertIsNone(storage_config())

    def test_storage_config_accepts_https_supabase_host(self):
        with patch.dict(
            os.environ,
            {
                "SUPABASE_URL": "https://example.supabase.co",
                "SUPABASE_SERVICE_KEY": "secret-key-value",
                "SUPABASE_STORAGE_BUCKET": "images",
            },
            clear=False,
        ):
            self.assertEqual(
                storage_config(),
                ("https://example.supabase.co", "secret-key-value", "images"),
            )
