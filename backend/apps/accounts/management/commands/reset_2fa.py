"""Owner recovery: turn off two-factor authentication for one account."""

from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import User


class Command(BaseCommand):
    help = (
        "Reset two-factor authentication for an account so the owner can sign "
        "in and set it up again. Use only on the server console."
    )

    def add_arguments(self, parser):
        parser.add_argument("email", help="Email address of the account to reset")

    def handle(self, *args, **options):
        email = options["email"].strip().lower()
        user = User.objects.filter(email__iexact=email).first()
        if user is None:
            raise CommandError("No account matches that email address.")
        user.totp_secret = ""
        user.totp_enabled_at = None
        user.mfa_recovery_codes = ""
        user.save(
            update_fields=(
                "totp_secret",
                "totp_enabled_at",
                "mfa_recovery_codes",
                "updated_at",
            )
        )
        from apps.accounts.models import AccountModerationAuditLog

        AccountModerationAuditLog.objects.create(
            action="DISABLE_2FA",
            target=user,
            target_email=user.email,
            reason="Reset from the server console (reset_2fa).",
        )
        self.stdout.write(
            self.style.SUCCESS(
                "Two-factor authentication was reset. The account can sign in and set it up again."
            )
        )
