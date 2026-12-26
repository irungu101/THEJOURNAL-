from decimal import Decimal

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0007_sitesettings_creator_name_creator_bio"),
    ]

    operations = [
        migrations.AddField(
            model_name="sitesettings",
            name="usd_rate_kes",
            field=models.DecimalField(
                decimal_places=2,
                default=Decimal("129.00"),
                help_text=(
                    "Update the rate when it changes. USD amounts are estimates "
                    "for visitors; payments are always charged in KES."
                ),
                max_digits=10,
            ),
        ),
        migrations.AddField(
            model_name="sitesettings",
            name="usd_markup_percent",
            field=models.DecimalField(
                decimal_places=2,
                default=Decimal("20.00"),
                help_text="Shown as an estimate only. Payments are always charged in KES.",
                max_digits=5,
            ),
        ),
        migrations.AddField(
            model_name="sitesettings",
            name="usd_display_enabled",
            field=models.BooleanField(default=True),
        ),
    ]
