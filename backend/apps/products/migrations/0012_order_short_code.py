import secrets

from django.db import migrations, models

ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"
LENGTH = 10


def _new_code(existing):
    for _attempt in range(50):
        code = "".join(secrets.choice(ALPHABET) for _ in range(LENGTH))
        if code not in existing:
            existing.add(code)
            return code
    raise RuntimeError("Could not create a unique short code.")


def backfill_short_codes(apps, schema_editor):
    Order = apps.get_model("products", "Order")
    existing = set(
        Order.objects.exclude(short_code__isnull=True)
        .exclude(short_code="")
        .values_list("short_code", flat=True)
    )
    for order in Order.objects.filter(short_code__isnull=True) | Order.objects.filter(short_code=""):
        order.short_code = _new_code(existing)
        order.save(update_fields=["short_code"])


class Migration(migrations.Migration):
    dependencies = [
        ("products", "0011_order_order_status_created_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="order",
            name="short_code",
            field=models.CharField(
                blank=True, max_length=12, null=True, unique=True
            ),
        ),
        migrations.RunPython(backfill_short_codes, migrations.RunPython.noop),
    ]
