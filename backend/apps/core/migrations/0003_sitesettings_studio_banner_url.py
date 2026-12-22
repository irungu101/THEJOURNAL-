from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0002_notification"),
    ]

    operations = [
        migrations.AddField(
            model_name="sitesettings",
            name="studio_banner_url",
            field=models.CharField(blank=True, default="", max_length=500),
        ),
    ]
