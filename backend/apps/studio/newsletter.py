import hashlib
import logging
import secrets
import smtplib
from datetime import timedelta

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.accounts.onboarding import deliver_action_email

from .models import (
    NewsletterActionToken,
    NewsletterCampaign,
    NewsletterDelivery,
    NewsletterDraft,
    NewsletterSubscriber,
)

logger = logging.getLogger(__name__)


class NewsletterActionError(ValueError):
    pass


class NewsletterCampaignError(ValueError):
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


@transaction.atomic
def _create_campaign(draft_id, actor):
    try:
        draft = NewsletterDraft.objects.select_for_update().get(pk=draft_id)
    except NewsletterDraft.DoesNotExist as exc:
        raise NewsletterCampaignError("Newsletter draft was not found.") from exc
    if draft.status != NewsletterDraft.Status.DRAFT:
        raise NewsletterCampaignError("Only a draft can be sent.")
    if NewsletterCampaign.objects.filter(draft=draft).exists():
        raise NewsletterCampaignError("This draft has already been sent.")

    subscribers = list(
        NewsletterSubscriber.objects.filter(
            status=NewsletterSubscriber.Status.ACTIVE
        ).order_by("pk")
    )
    if not subscribers:
        raise NewsletterCampaignError(
            "There are no confirmed subscribers to receive this newsletter."
        )

    try:
        campaign = NewsletterCampaign.objects.create(
            draft=draft,
            created_by=actor,
            status=NewsletterCampaign.Status.SENDING,
            recipient_count=len(subscribers),
        )
    except IntegrityError as exc:
        raise NewsletterCampaignError(
            "This draft has already been sent or is being sent."
        ) from exc
    NewsletterDelivery.objects.bulk_create(
        [
            NewsletterDelivery(campaign=campaign, subscriber=subscriber)
            for subscriber in subscribers
        ]
    )
    return campaign


def send_newsletter_campaign(draft_id, actor):
    campaign = _create_campaign(draft_id, actor)
    draft = campaign.draft
    deliveries = list(
        campaign.deliveries.select_related("subscriber").order_by("pk")
    )

    for delivery in deliveries:
        _, raw_token = _create_token(
            delivery.subscriber,
            NewsletterActionToken.Purpose.UNSUBSCRIBE,
            timedelta(days=3650),
        )
        unsubscribe_url = (
            f"{settings.FRONTEND_URL}/newsletter/unsubscribe#token={raw_token}"
        )
        message = (
            f"{draft.body_text.rstrip()}\n\n"
            "To stop receiving these messages, use this unsubscribe link:\n"
            f"{unsubscribe_url}\n"
        )
        try:
            deliver_action_email(
                email=delivery.subscriber.email,
                subject=draft.subject,
                message=message,
            )
        except (
            ImproperlyConfigured,
            OSError,
            RuntimeError,
            smtplib.SMTPException,
        ):
            logger.exception(
                "Newsletter delivery failed for campaign %s and subscriber %s.",
                campaign.pk,
                delivery.subscriber_id,
            )
            delivery.status = NewsletterDelivery.Status.FAILED
            delivery.failure_reason = "The email provider did not accept the message."
            delivery.save(update_fields=("status", "failure_reason"))
        else:
            delivery.status = NewsletterDelivery.Status.ACCEPTED
            delivery.accepted_at = timezone.now()
            delivery.save(update_fields=("status", "accepted_at"))

    campaign.accepted_count = campaign.deliveries.filter(
        status=NewsletterDelivery.Status.ACCEPTED
    ).count()
    campaign.failed_count = campaign.deliveries.filter(
        status=NewsletterDelivery.Status.FAILED
    ).count()
    if campaign.failed_count == 0:
        campaign.status = NewsletterCampaign.Status.SENT
    elif campaign.accepted_count:
        campaign.status = NewsletterCampaign.Status.PARTIAL
    else:
        campaign.status = NewsletterCampaign.Status.FAILED
    campaign.completed_at = timezone.now()
    campaign.save(
        update_fields=(
            "accepted_count",
            "failed_count",
            "status",
            "completed_at",
        )
    )
    return campaign
