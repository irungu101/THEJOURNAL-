"""Close the Supabase PostgREST/Realtime path to application tables.

Django connects as the table owner (postgres) and does not use Supabase Auth
or the anon/authenticated roles. Turning on row level security with no
policies, and revoking anon/authenticated privileges, makes the public schema
default-deny if the project's anon key is ever used against PostgREST.
"""

from django.db import migrations


def enable_row_level_security(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            """
            DO $$
            DECLARE
                item record;
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
                   OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                    RETURN;
                END IF;

                FOR item IN
                    SELECT c.relname
                    FROM pg_class c
                    JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
                LOOP
                    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', item.relname);
                    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', item.relname);
                END LOOP;

                FOR item IN
                    SELECT c.relname
                    FROM pg_class c
                    JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public' AND c.relkind = 'S'
                LOOP
                    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM anon, authenticated', item.relname);
                END LOOP;

                EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public '
                        'REVOKE ALL ON TABLES FROM anon, authenticated';
                EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public '
                        'REVOKE ALL ON SEQUENCES FROM anon, authenticated';

                IF pg_has_role(current_user, 'supabase_admin', 'MEMBER')
                   OR (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
                    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public '
                            'REVOKE ALL ON TABLES FROM anon, authenticated';
                    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public '
                            'REVOKE ALL ON SEQUENCES FROM anon, authenticated';
                END IF;
            END $$;
            """
        )


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0003_sitesettings_studio_banner_url"),
    ]

    operations = [
        migrations.RunPython(enable_row_level_security, migrations.RunPython.noop),
    ]
