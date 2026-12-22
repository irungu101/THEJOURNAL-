from unittest.mock import MagicMock, patch

from django.apps import apps
from django.db.models.signals import post_migrate
from django.test import SimpleTestCase

from apps.core import db_security


class DatabaseLockdownTests(SimpleTestCase):
    def test_noop_on_non_postgresql(self):
        connection = MagicMock()
        connection.vendor = "sqlite"
        ran = db_security.enforce_public_schema_lockdown(connection)
        self.assertFalse(ran)
        connection.cursor.assert_not_called()

    def test_runs_lockdown_sql_on_postgresql(self):
        connection = MagicMock()
        connection.vendor = "postgresql"
        ran = db_security.enforce_public_schema_lockdown(connection)
        self.assertTrue(ran)
        cursor = connection.cursor.return_value.__enter__.return_value
        cursor.execute.assert_called_once()
        sql = cursor.execute.call_args.args[0]
        self.assertIn("ENABLE ROW LEVEL SECURITY", sql)
        self.assertNotIn("FORCE ROW LEVEL SECURITY", sql)
        self.assertIn("pg_roles", sql)
        self.assertIn("anon", sql)
        self.assertIn("authenticated", sql)
        self.assertIn("ALL TABLES IN SCHEMA public", sql)
        self.assertIn("ALL SEQUENCES IN SCHEMA public", sql)
        self.assertIn("ALL FUNCTIONS IN SCHEMA public", sql)
        self.assertIn("ALTER DEFAULT PRIVILEGES", sql)
        self.assertIn("REVOKE", sql)

    def test_database_error_never_raises(self):
        connection = MagicMock()
        connection.vendor = "postgresql"
        connection.cursor.return_value.__enter__.return_value.execute.side_effect = RuntimeError(
            "permission denied"
        )
        with patch.object(db_security.logger, "warning") as warning:
            ran = db_security.enforce_public_schema_lockdown(connection)
        self.assertFalse(ran)
        warning.assert_called_once()

    def test_cursor_open_error_never_raises(self):
        connection = MagicMock()
        connection.vendor = "postgresql"
        connection.cursor.side_effect = RuntimeError("connection lost")
        with patch.object(db_security.logger, "warning"):
            self.assertFalse(db_security.enforce_public_schema_lockdown(connection))

    def test_post_migrate_receiver_is_connected_for_core(self):
        core_config = apps.get_app_config("core")
        self.assertEqual(core_config.name, "apps.core")
        uids = [entry[0][0] for entry in post_migrate.receivers if isinstance(entry[0], tuple)]
        self.assertIn("core_public_schema_lockdown", uids)

    def test_receiver_delegates_with_connection(self):
        connection = MagicMock()
        with patch.object(db_security, "enforce_public_schema_lockdown") as enforce, patch(
            "django.db.connections",
            {"default": connection},
        ):
            db_security.lockdown_after_migrate(sender=None, using="default")
        enforce.assert_called_once_with(connection)
