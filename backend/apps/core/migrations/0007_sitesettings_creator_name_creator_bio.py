from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0006_alter_notification_kind"),
    ]

    operations = [
        migrations.AddField(
            model_name="sitesettings",
            name="creator_name",
            field=models.CharField(blank=True, default="", max_length=120),
        ),
        migrations.AddField(
            model_name="sitesettings",
            name="creator_bio",
            field=models.CharField(blank=True, default="", max_length=600),
        ),
    ]
