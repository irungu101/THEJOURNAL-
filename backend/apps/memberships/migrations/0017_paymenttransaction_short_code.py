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


def _new_receipt_token(existing):
    for _attempt in range(50):
        token = secrets.token_urlsafe(18)
        if token not in existing:
            existing.add(token)
            return token
    raise RuntimeError("Could not create a unique receipt code.")


def backfill_short_codes(apps, schema_editor):
    PaymentTransaction = apps.get_model("memberships", "PaymentTransaction")
    short_codes = set(
        PaymentTransaction.objects.exclude(short_code__isnull=True)
        .exclude(short_code="")
        .values_list("short_code", flat=True)
    )
    receipt_codes = set(
        PaymentTransaction.objects.exclude(receipt_code__isnull=True)
        .exclude(receipt_code="")
        .values_list("receipt_code", flat=True)
    )
    successful = PaymentTransaction.objects.filter(status="SUCCESSFUL")
    for payment in successful.filter(short_code__isnull=True):
        payment.short_code = _new_code(short_codes)
        fields = ["short_code"]
        if not payment.receipt_code:
            payment.receipt_code = _new_receipt_token(receipt_codes)
            fields.append("receipt_code")
        payment.save(update_fields=fields)
    for payment in successful.filter(short_code=""):
        payment.short_code = _new_code(short_codes)
        fields = ["short_code"]
        if not payment.receipt_code:
            payment.receipt_code = _new_receipt_token(receipt_codes)
            fields.append("receipt_code")
        payment.save(update_fields=fields)


class Migration(migrations.Migration):
    dependencies = [
        ("memberships", "0016_articlepurchase_ap_reader_created_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="paymenttransaction",
            name="short_code",
            field=models.CharField(
                blank=True, max_length=12, null=True, unique=True
            ),
        ),
        migrations.RunPython(backfill_short_codes, migrations.RunPython.noop),
    ]
