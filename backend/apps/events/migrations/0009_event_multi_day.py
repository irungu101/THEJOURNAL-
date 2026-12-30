from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("events", "0008_issuedticket_short_code"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="multi_day",
            field=models.BooleanField(default=False),
        ),
    ]
