import smtplib

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.accounts.models import AccountActionToken, User
from apps.accounts.onboarding import (
    create_manager_invitation,
    deliver_action_email,
    setup_url,
)


class Command(BaseCommand):
    help = "Provision an existing manager account or invite a new secondary manager."

    def add_arguments(self, parser):
        parser.add_argument("--email", required=True)
        parser.add_argument("--actor-email", required=True)
        parser.add_argument("--display-name", default="")

    def handle(self, *args, **options):
        actor = User.objects.filter(
            email__iexact=options["actor_email"].strip(),
            is_active=True,
            is_superuser=True,
        ).first()
        if not actor:
            raise CommandError("--actor-email must identify an active Django superuser.")

        try:
            result, raw_token, invitation_created = create_manager_invitation(
                email=options["email"],
                display_name=options["display_name"].strip(),
                actor=actor,
            )
        except ValueError as exc:
            raise CommandError(str(exc)) from exc

        if not invitation_created:
            self.stdout.write(
                self.style.SUCCESS(
                    f"Secondary manager access is active for user id {result.user_id}."
                )
            )
            return

        url = setup_url(raw_token, purpose="manager")
        try:
            deliver_action_email(
                email=result.email,
                subject="Set up your publication manager account",
                message=f"Use this secure, single-use link to create your account:\n\n{url}",
            )
        except (ImproperlyConfigured, OSError, RuntimeError, smtplib.SMTPException) as exc:
            AccountActionToken.objects.filter(pk=result.pk).update(
                consumed_at=timezone.now()
            )
            raise CommandError("The manager invitation email could not be delivered.") from exc

        self.stdout.write(self.style.SUCCESS("Secondary-manager invitation sent."))
        if settings.DEBUG:
            self.stdout.write(f"Development setup link: {url}")
