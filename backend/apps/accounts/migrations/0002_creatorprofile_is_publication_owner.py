from django.db import migrations, models


def designate_existing_publication_owner(apps, schema_editor):
    CreatorProfile = apps.get_model("accounts", "CreatorProfile")
    owner = (
        CreatorProfile.objects.filter(user__role="CREATOR")
        .order_by("created_at", "id")
        .first()
    )
    if owner:
        owner.is_publication_owner = True
        owner.save(update_fields=("is_publication_owner",))


def clear_publication_owner(apps, schema_editor):
    CreatorProfile = apps.get_model("accounts", "CreatorProfile")
    CreatorProfile.objects.update(is_publication_owner=False)


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="creatorprofile",
            name="is_publication_owner",
            field=models.BooleanField(default=False),
        ),
        migrations.AddConstraint(
            model_name="creatorprofile",
            constraint=models.UniqueConstraint(
                fields=("is_publication_owner",),
                condition=models.Q(is_publication_owner=True),
                name="unique_publication_owner",
            ),
        ),
        migrations.RunPython(
            designate_existing_publication_owner,
            clear_publication_owner,
        ),
    ]
