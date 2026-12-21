import re

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def backfill_usernames(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    reserved = {
        "admin", "administrator", "owner", "staff", "support", "creator",
        "moderator", "mod", "journal", "thejournal", "official", "system",
        "root", "superuser", "editor", "help", "rewards", "payments", "shop",
        "community", "events", "studio", "membership", "member", "everyone",
        "here", "channel", "me", "you", "null", "undefined",
    }

    def sanitize(value):
        cleaned = re.sub(r"[^A-Za-z0-9_]+", "", str(value or ""))[:16]
        if not cleaned or not cleaned[0].isalpha():
            cleaned = f"member{cleaned}" if cleaned else "member"
        return cleaned[:16]

    used = set(
        User.objects.exclude(username_normalized__isnull=True)
        .values_list("username_normalized", flat=True)
    )
    for user in User.objects.all().order_by("pk"):
        current = (user.username or "").strip()
        normalized = current.lower()
        if current and normalized not in used:
            user.username = current
            user.username_normalized = normalized
            used.add(normalized)
            fields = ["username", "username_normalized"]
            if not user.username_changed_at:
                user.needs_username_confirmation = True
                fields.append("needs_username_confirmation")
            user.save(update_fields=fields)
            continue
        base = sanitize(user.display_name or (user.email or "").split("@")[0] or "member")
        candidate = base
        suffix = 1
        while candidate.lower() in reserved or candidate.lower() in used or len(candidate) < 3:
            suffix += 1
            tail = str(suffix)
            candidate = f"{base[: 20 - len(tail)]}{tail}"
        user.username = candidate
        user.username_normalized = candidate.lower()
        user.needs_username_confirmation = True
        user.save(
            update_fields=[
                "username",
                "username_normalized",
                "needs_username_confirmation",
            ]
        )
        used.add(candidate.lower())


def noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0006_publicationmanager_can_moderate_community"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="username",
            field=models.CharField(blank=True, default="", max_length=20),
        ),
        migrations.AddField(
            model_name="user",
            name="username_normalized",
            field=models.CharField(blank=True, editable=False, max_length=20, null=True),
        ),
        migrations.AddField(
            model_name="user",
            name="needs_username_confirmation",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="user",
            name="username_changed_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.CreateModel(
            name="UsernameAuditLog",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("old_username", models.CharField(blank=True, max_length=20)),
                ("new_username", models.CharField(blank=True, max_length=20)),
                ("reason", models.CharField(blank=True, max_length=255)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("actor", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="username_audits_made", to=settings.AUTH_USER_MODEL)),
                ("user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="username_audit_logs", to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("-created_at", "-id")},
        ),
        migrations.AddConstraint(
            model_name="user",
            constraint=models.UniqueConstraint(
                fields=("username_normalized",),
                name="accounts_user_username_normalized_uniq",
            ),
        ),
        migrations.RunPython(backfill_usernames, noop),
    ]
