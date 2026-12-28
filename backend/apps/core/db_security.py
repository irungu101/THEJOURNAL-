"""Lock down the Supabase public schema after migrations.

Django connects as the table owner, so enabling row level security with no
policies does not affect Django queries. It does make the Supabase public REST
API default-deny. Privileges are also revoked from the ``anon`` and
``authenticated`` roles when those roles exist. The guard never raises: a
failed lockdown is logged and migrations still succeed.
"""
from __future__ import annotations

import logging

from django.db.backends.signals import connection_created
from django.db.models.signals import post_migrate

logger = logging.getLogger(__name__)

STATEMENT_TIMEOUT_MS = 15000
LOCK_TIMEOUT_MS = 5000


def configure_postgres_session(sender, connection, **kwargs):
    """Cap slow statements and lock waits on PostgreSQL. Never fatal."""
    if getattr(connection, "vendor", "") != "postgresql":
        return
    for sql in (
        f"SET statement_timeout = {STATEMENT_TIMEOUT_MS}",
        f"SET lock_timeout = {LOCK_TIMEOUT_MS}",
    ):
        try:
            with connection.cursor() as cursor:
                cursor.execute(sql)
        except Exception:
            logger.warning("Could not apply PostgreSQL session setting: %s", sql)
            break

# Idempotent: ENABLE ROW LEVEL SECURITY and REVOKE can run many times.
# No FORCE ROW LEVEL SECURITY: the table owner (Django) keeps full access.
LOCKDOWN_SQL = """
DO $$
DECLARE
    item record;
BEGIN
    FOR item IN
        SELECT c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    LOOP
        EXECUTE format(
            'ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',
            item.relname
        );
    END LOOP;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
       AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated';
        EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated';
        EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated';
        EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated';
        EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated';
        EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated';
    END IF;
END
$$;
"""


def enforce_public_schema_lockdown(connection) -> bool:
    """Apply the lockdown on PostgreSQL. Returns True when SQL was run."""
    try:
        if getattr(connection, "vendor", "") != "postgresql":
            return False
        with connection.cursor() as cursor:
            cursor.execute(LOCKDOWN_SQL)
        return True
    except Exception:
        logger.warning(
            "Database security lockdown skipped after migrate; run the SQL by hand if needed.",
            exc_info=True,
        )
        return False


def lockdown_after_migrate(sender, using="default", **kwargs):
    from django.db import connections

    enforce_public_schema_lockdown(connections[using])


def connect_signals(app_config):
    post_migrate.connect(
        lockdown_after_migrate,
        sender=app_config,
        dispatch_uid="core_public_schema_lockdown",
    )
    connection_created.connect(
        configure_postgres_session,
        dispatch_uid="core_postgres_session_timeouts",
    )
