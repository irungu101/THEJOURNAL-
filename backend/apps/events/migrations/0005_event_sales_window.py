from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("events", "0004_event_stop_sales_at_start_alter_event_end_at"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="sales_start_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="event",
            name="sales_end_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
