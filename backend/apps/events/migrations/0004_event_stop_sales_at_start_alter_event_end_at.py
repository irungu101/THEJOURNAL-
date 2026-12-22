from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0003_tickettype_per_order_limit"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="stop_sales_at_start",
            field=models.BooleanField(default=False),
        ),
        migrations.AlterField(
            model_name="event",
            name="end_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
