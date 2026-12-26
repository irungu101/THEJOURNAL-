from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("memberships", "0013_paymenttransaction_last_verify_at_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="paymenttransaction",
            name="receipt_code",
            field=models.CharField(blank=True, max_length=64, null=True, unique=True),
        ),
    ]
