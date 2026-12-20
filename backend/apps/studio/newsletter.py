import hashlib
import logging
import secrets
import smtplib
from datetime import timedelta

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.db import transaction
from django.utils import timezone

from apps.accounts.onboarding import deliver_action_email

from .models import NewsletterActionToken, NewsletterSubscriber

logger = logging.getLogger(__name__)


class NewsletterActionError(ValueError):
    pass


def _create_token(subscriber, purpose, lifetime, *, replace_existing=False):
    raw_token = secrets.token_urlsafe(32)
    if replace_existing:
        NewsletterActionToken.objects.filter(
            subscriber=subscriber,
            purpose=purpose,
            consumed_at__isnull=True,
        ).update(consumed_at=timezone.now())
    token = NewsletterActionToken.objects.create(
        subscriber=subscriber,
        purpose=purpose,
        token_hash=hashlib.sha256(raw_token.encode("utf-8")).hexdigest(),
        expires_at=timezone.now() + lifetime,
    )
    return token, raw_token


def request_newsletter_subscription(email):
    email = email.strip().lower()
    with transaction.atomic():
        subscriber, created = NewsletterSubscriber.objects.get_or_create(
            email=email,
            defaults={"status": NewsletterSubscriber.Status.PENDING},
        )
        if not created and subscriber.status == NewsletterSubscriber.Status.UNSUBSCRIBED:
            subscriber.status = NewsletterSubscriber.Status.PENDING
            subscriber.requested_at = timezone.now()
            subscriber.confirmed_at = None
            subscriber.unsubscribed_at = None
            subscriber.save(
                update_fields=(
                    "status",
                    "requested_at",
                    "confirmed_at",
                    "unsubscribed_at",
                    "updated_at",
                )
            )
        token, raw_token = _create_token(
            subscriber,
            NewsletterActionToken.Purpose.CONFIRM_SUBSCRIPTION,
            timedelta(hours=24),
            replace_existing=True,
        )

    confirmation_url = (
        f"{settings.FRONTEND_URL}/newsletter/confirm#token={raw_token}"
    )
    try:
        deliver_action_email(
            email=subscriber.email,
            subject="Confirm your publication newsletter subscription",
            message=(
                "Confirm your request to receive publication updates by opening "
                "this secure, single-use link:\n\n"
                f"{confirmation_url}"
            ),
        )
    except (
        ImproperlyConfigured,
        OSError,
        RuntimeError,
        smtplib.SMTPException,
    ):
        NewsletterActionToken.objects.filter(pk=token.pk).update(
            consumed_at=timezone.now()
        )
        raise
    return subscriber


@transaction.atomic
def complete_newsletter_action(raw_token, purpose):
    if not isinstance(raw_token, str) or not raw_token:
        raise NewsletterActionError
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    token = (
        NewsletterActionToken.objects.select_for_update()
        .select_related("subscriber")
        .filter(
            token_hash=token_hash,
            purpose=purpose,
            consumed_at__isnull=True,
            expires_at__gt=timezone.now(),
        )
        .first()
    )
    if token is None:
        raise NewsletterActionError

    subscriber = NewsletterSubscriber.objects.select_for_update().get(
        pk=token.subscriber_id
    )
    now = timezone.now()
    if purpose == NewsletterActionToken.Purpose.CONFIRM_SUBSCRIPTION:
        if subscriber.status == NewsletterSubscriber.Status.UNSUBSCRIBED:
            raise NewsletterActionError
        subscriber.status = NewsletterSubscriber.Status.ACTIVE
        subscriber.confirmed_at = now
        subscriber.unsubscribed_at = None
        subscriber.save(
            update_fields=(
                "status",
                "confirmed_at",
                "unsubscribed_at",
                "updated_at",
            )
        )
    elif purpose == NewsletterActionToken.Purpose.UNSUBSCRIBE:
        subscriber.status = NewsletterSubscriber.Status.UNSUBSCRIBED
        subscriber.unsubscribed_at = now
        subscriber.save(
            update_fields=("status", "unsubscribed_at", "updated_at")
        )
        NewsletterActionToken.objects.filter(
            subscriber=subscriber,
            purpose=NewsletterActionToken.Purpose.CONFIRM_SUBSCRIPTION,
            consumed_at__isnull=True,
        ).update(consumed_at=now)
    else:
        raise NewsletterActionError

    token.consumed_at = now
    token.save(update_fields=("consumed_at",))
    return subscriber
