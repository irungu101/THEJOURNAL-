from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("community", "0003_communitysettings_communitychannel_emoji_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="communitysettings",
            name="chat_background_color",
            field=models.CharField(blank=True, default="", max_length=7),
        ),
        migrations.AddField(
            model_name="communitysettings",
            name="chat_background_image_url",
            field=models.CharField(blank=True, default="", max_length=500),
        ),
        migrations.AddField(
            model_name="communitysettings",
            name="chat_overlay_opacity",
            field=models.PositiveSmallIntegerField(default=55),
        ),
        migrations.AddField(
            model_name="communitysettings",
            name="chat_background_position",
            field=models.CharField(
                choices=[("TOP", "Top"), ("CENTER", "Center"), ("BOTTOM", "Bottom")],
                default="CENTER",
                max_length=10,
            ),
        ),
        migrations.AddField(
            model_name="communitysettings",
            name="message_style",
            field=models.CharField(
                choices=[("BUBBLE", "Bubble"), ("MINIMAL", "Minimal")],
                default="BUBBLE",
                max_length=10,
            ),
        ),
    ]
