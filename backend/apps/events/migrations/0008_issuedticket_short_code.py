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
    IssuedTicket = apps.get_model("events", "IssuedTicket")
    existing = set(
        IssuedTicket.objects.exclude(short_code__isnull=True)
        .exclude(short_code="")
        .values_list("short_code", flat=True)
    )
    for ticket in IssuedTicket.objects.filter(short_code__isnull=True) | IssuedTicket.objects.filter(short_code=""):
        ticket.short_code = _new_code(existing)
        ticket.save(update_fields=["short_code"])


class Migration(migrations.Migration):
    dependencies = [
        ("events", "0007_event_event_status_published_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="issuedticket",
            name="short_code",
            field=models.CharField(
                blank=True, max_length=12, null=True, unique=True
            ),
        ),
        migrations.RunPython(backfill_short_codes, migrations.RunPython.noop),
    ]
