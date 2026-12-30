from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0013_contactmessage"),
    ]

    operations = [
        migrations.AddField(
            model_name="contactmessage",
            name="owner_note",
            field=models.TextField(blank=True, default=""),
        ),
    ]
