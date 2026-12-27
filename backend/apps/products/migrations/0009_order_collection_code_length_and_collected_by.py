import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("products", "0008_seed_first_pickup_point"),
    ]

    operations = [
        migrations.AlterField(
            model_name="order",
            name="collection_code",
            field=models.CharField(max_length=64, unique=True),
        ),
        migrations.AddField(
            model_name="order",
            name="collected_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="collected_shop_orders",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
    ]
