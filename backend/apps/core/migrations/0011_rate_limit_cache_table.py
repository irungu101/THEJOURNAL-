"""Create the rate-limit database cache table on PostgreSQL (safe to run twice)."""
from django.conf import settings
from django.core.management import call_command
from django.db import migrations

DEFAULT_TABLE_NAME = "creator_platform_throttle_cache"


def create_rate_limit_cache_table(apps, schema_editor):
    connection = schema_editor.connection
    if connection.vendor != "postgresql":
        return
    table_name = getattr(settings, "RATE_LIMIT_CACHE_LOCATION", DEFAULT_TABLE_NAME)
    # createcachetable skips the table when it already exists.
    call_command("createcachetable", table_name, database=connection.alias)


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0010_alter_notification_kind"),
    ]

    operations = [
        migrations.RunPython(create_rate_limit_cache_table, migrations.RunPython.noop),
    ]
