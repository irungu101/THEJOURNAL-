import smtplib

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import (
    AccountActionToken,
    PublicationManager,
    User,
)
from apps.accounts.onboarding import (
    audit_owner_invitation,
    create_action_token,
    deliver_action_email,
    invitation_lifetime,
    setup_url,
)


class Command(BaseCommand):
    help = "Send a secure one-time invitation to establish the first publication owner."

    def add_arguments(self, parser):
        parser.add_argument("--email", required=True)
        parser.add_argument("--display-name", required=True)
        parser.add_argument("--actor-email", required=True)

    def handle(self, *args, **options):
        email = options["email"].strip().lower()
        display_name = options["display_name"].strip()
        actor = User.objects.filter(
            email__iexact=options["actor_email"].strip(),
            is_active=True,
            is_superuser=True,
        ).first()
        if not actor:
            raise CommandError("--actor-email must identify an active Django superuser.")
        if not display_name:
            raise CommandError("--display-name cannot be empty.")
        if User.objects.filter(email__iexact=email).exists():
            raise CommandError("An account with that email already exists.")

        with transaction.atomic():
            if PublicationManager.objects.select_for_update().filter(
                is_primary_owner=True
            ).exists():
                raise CommandError("A primary owner already exists.")
            action_token, raw_token = create_action_token(
                purpose=AccountActionToken.Purpose.OWNER_INVITATION,
                email=email,
                display_name=display_name,
                created_by=actor,
                lifetime=invitation_lifetime(),
            )
            audit_owner_invitation(actor, email)

        url = setup_url(raw_token)
        try:
            deliver_action_email(
                email=email,
                subject="Set up your publication owner account",
                message=f"Use this secure, single-use link to create your account:\n\n{url}",
            )
        except (ImproperlyConfigured, OSError, RuntimeError, smtplib.SMTPException) as exc:
            AccountActionToken.objects.filter(pk=action_token.pk).update(
                consumed_at=timezone.now()
            )
            raise CommandError("The invitation email could not be delivered.") from exc

        self.stdout.write(self.style.SUCCESS("Owner invitation sent."))
        if settings.DEBUG:
            self.stdout.write(f"Development setup link: {url}")
