import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone

from .models import AccountActionToken, PublicationManagerAuditLog
from .models import User


def create_action_token(
    *,
    purpose,
    email,
    display_name="",
    user=None,
    created_by=None,
    lifetime,
):
    raw_token = secrets.token_urlsafe(32)
    AccountActionToken.objects.filter(
        purpose=purpose,
        email__iexact=email,
        consumed_at__isnull=True,
    ).update(consumed_at=timezone.now())
    action_token = AccountActionToken.objects.create(
        email=email.strip().lower(),
        display_name=display_name,
        purpose=purpose,
        user=user,
        created_by=created_by,
        token_hash=hashlib.sha256(raw_token.encode("utf-8")).hexdigest(),
        expires_at=timezone.now() + lifetime,
    )
    return action_token, raw_token


def find_action_token(raw_token, purpose):
    if not isinstance(raw_token, str) or not raw_token:
        return None
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    action_token = AccountActionToken.objects.filter(
        purpose=purpose,
        token_hash=token_hash,
        consumed_at__isnull=True,
        expires_at__gt=timezone.now(),
    ).first()
    return action_token


def setup_url(raw_token, purpose="owner"):
    return (
        f"{settings.FRONTEND_URL}/setup-account"
        f"#purpose={purpose}&token={raw_token}"
    )


def password_reset_url(raw_token):
    return f"{settings.FRONTEND_URL}/reset-password#token={raw_token}"


def deliver_action_email(*, email, subject, message):
    if (
        settings.EMAIL_BACKEND == "django.core.mail.backends.smtp.EmailBackend"
        and not settings.EMAIL_HOST
    ):
        raise RuntimeError("Email delivery is not configured.")
    sent_count = send_mail(
        subject,
        message,
        settings.DEFAULT_FROM_EMAIL,
        [email],
        fail_silently=False,
    )
    if sent_count != 1:
        raise RuntimeError("The email backend did not accept the message.")


def audit_owner_invitation(actor, email):
    PublicationManagerAuditLog.objects.create(
        action=PublicationManagerAuditLog.Action.OWNER_INVITED,
        actor=actor,
        target_email=email,
    )


def create_manager_invitation(*, email, display_name, actor):
    if not actor or not actor.is_active or not actor.is_superuser:
        raise ValueError("A Django superuser is required to provision a manager.")
    email = email.strip().lower()
    user = User.objects.filter(email__iexact=email).first()
    if user:
        if user.role not in (User.Role.CREATOR, User.Role.ADMIN):
            raise ValueError("The existing account is not eligible for manager access.")
        manager = getattr(user, "publication_manager", None)
        if manager and manager.is_primary_owner:
            raise ValueError("The account is already the primary owner.")
        if user.is_active:
            from .services import set_publication_manager
            return set_publication_manager(user, actor, is_active=True)[0], None, False
        if user.has_usable_password():
            raise ValueError(
                "The existing inactive account has a password; activate it separately before provisioning."
            )
    else:
        user = User.objects.create_user(
            email=email,
            password=None,
            display_name=display_name,
            role=User.Role.CREATOR,
            is_active=False,
        )

    action_token, raw_token = create_action_token(
        purpose=AccountActionToken.Purpose.MANAGER_INVITATION,
        email=email,
        display_name=display_name,
        user=user,
        created_by=actor,
        lifetime=invitation_lifetime(),
    )
    PublicationManagerAuditLog.objects.create(
        action=PublicationManagerAuditLog.Action.MANAGER_INVITED,
        actor=actor,
        target_email=email,
    )
    return action_token, raw_token, True


def invitation_lifetime():
    return timedelta(seconds=settings.ACCOUNT_INVITATION_TIMEOUT)


def password_reset_lifetime():
    return timedelta(seconds=settings.PASSWORD_RESET_TIMEOUT)
