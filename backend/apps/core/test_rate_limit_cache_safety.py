import importlib
from unittest import mock

from django.core.cache import caches
from django.db import connection
from django.test import TestCase, override_settings

from apps.core.caching import RateLimitCacheWithFallback, get_rate_limit_cache


class RateLimitCacheFallbackTests(TestCase):
    def test_database_cache_falls_back_to_memory_when_table_is_missing(self):
        caches_config = {
            "default": {
                "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
                "LOCATION": "fallback-default",
            },
            "rate_limit": {
                "BACKEND": "django.core.cache.backends.db.DatabaseCache",
                "LOCATION": "table_that_does_not_exist",
                "TIMEOUT": 3600,
            },
        }
        with override_settings(CACHES=caches_config):
            cache = get_rate_limit_cache()
            self.assertIsInstance(cache, RateLimitCacheWithFallback)
            with self.assertLogs("apps.core.caching", level="WARNING") as logs:
                cache.set("key", "value", 60)
                self.assertEqual(cache.get("key"), "value")
                self.assertTrue(cache.add("another", 1, 60))
            self.assertIn("in-memory cache", "\n".join(logs.output))

    def test_locmem_alias_is_returned_unchanged(self):
        self.assertIs(get_rate_limit_cache(), caches["rate_limit"])


class RateLimitCacheMigrationTests(TestCase):
    TABLE = "creator_platform_throttle_cache"

    def _migration(self):
        return importlib.import_module("apps.core.migrations.0011_rate_limit_cache_table")

    def _table_exists(self):
        with connection.cursor() as cursor:
            return self.TABLE in connection.introspection.table_names(cursor)

    def test_migration_creates_table_on_postgresql_and_is_idempotent(self):
        migration = self._migration()
        schema_editor = mock.MagicMock()
        fake_connection = mock.MagicMock()
        fake_connection.vendor = "postgresql"
        fake_connection.alias = "default"
        schema_editor.connection = fake_connection
        try:
            migration.create_rate_limit_cache_table(None, schema_editor)
            self.assertTrue(self._table_exists())
            migration.create_rate_limit_cache_table(None, schema_editor)
            self.assertTrue(self._table_exists())
        finally:
            with connection.cursor() as cursor:
                cursor.execute(f"DROP TABLE IF EXISTS {self.TABLE}")

    def test_migration_skips_non_postgresql_databases(self):
        migration = self._migration()
        schema_editor = mock.MagicMock()
        schema_editor.connection.vendor = "sqlite"
        with mock.patch.object(migration, "call_command") as mocked:
            migration.create_rate_limit_cache_table(None, schema_editor)
        mocked.assert_not_called()
