import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def migrate_primary_owner(apps, schema_editor):
    CreatorProfile = apps.get_model("accounts", "CreatorProfile")
    PublicationManager = apps.get_model("accounts", "PublicationManager")
    profile = (
        CreatorProfile.objects.filter(is_publication_owner=True)
        .select_related("user")
        .first()
    )
    if profile:
        PublicationManager.objects.update_or_create(
            user_id=profile.user_id,
            defaults={
                "is_primary_owner": True,
                "is_active": True,
                "granted_by_id": None,
            },
        )


def reverse_primary_owner(apps, schema_editor):
    PublicationManager = apps.get_model("accounts", "PublicationManager")
    PublicationManager.objects.all().delete()


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0002_creatorprofile_is_publication_owner"),
    ]

    operations = [
        migrations.CreateModel(
            name="PublicationManager",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("is_primary_owner", models.BooleanField(default=False)),
                ("is_active", models.BooleanField(default=True)),
                ("granted_at", models.DateTimeField(auto_now_add=True)),
                ("revoked_at", models.DateTimeField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("granted_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="publication_managers_granted", to=settings.AUTH_USER_MODEL)),
                ("revoked_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="publication_managers_revoked", to=settings.AUTH_USER_MODEL)),
                ("user", models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name="publication_manager", to=settings.AUTH_USER_MODEL)),
            ],
            options={
                "ordering": ("-is_primary_owner", "created_at"),
            },
        ),
        migrations.AddConstraint(
            model_name="publicationmanager",
            constraint=models.UniqueConstraint(
                fields=("is_primary_owner",),
                condition=models.Q(is_primary_owner=True),
                name="unique_publication_primary_owner",
            ),
        ),
        migrations.RunPython(migrate_primary_owner, reverse_primary_owner),
    ]
