from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("memberships", "0007_seed_membership_plans"),
    ]

    operations = [
        migrations.AlterField(
            model_name="paymenttransaction",
            name="status",
            field=models.CharField(
                choices=[
                    ("PENDING", "Pending"),
                    ("SUCCESSFUL", "Successful"),
                    ("FAILED", "Failed"),
                    ("ABANDONED", "Abandoned"),
                    ("MISMATCH", "Amount mismatch"),
                    ("REFUNDED", "Refunded"),
                ],
                db_index=True,
                default="PENDING",
                max_length=10,
            ),
        ),
    ]
