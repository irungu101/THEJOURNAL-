"""Owner-only account moderation: revoke passes and suspend accounts."""
from __future__ import annotations

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

BANNED_MESSAGE = (
    "This account has been suspended. Contact us if you think this is a mistake."
)


class ModerationError(ValueError):
    def __init__(self, message, status_code=400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _audit(actor, target, action, reason="", metadata=None):
    from .models import AccountModerationAuditLog

    return AccountModerationAuditLog.objects.create(
        actor=actor,
        target=target,
        target_email=target.email,
        action=action,
        reason=(reason or "")[:500],
        metadata=metadata or {},
    )


def _target_is_protected(actor, target) -> str | None:
    from .models import CreatorProfile, PublicationManager, User
    from .permissions import is_platform_owner, is_primary_publication_owner

    if target.pk == actor.pk:
        return "You cannot suspend your own account."
    if (
        is_platform_owner(target)
        or is_primary_publication_owner(target)
        or target.is_superuser
        or target.role != User.Role.READER
        or PublicationManager.objects.filter(user=target, is_active=True).exists()
        or CreatorProfile.objects.filter(
            user=target, is_publication_owner=True
        ).exists()
    ):
        return "Owner and staff accounts cannot be suspended. Demote staff first."
    return None


@transaction.atomic
def revoke_reader_membership(reader, actor, reason="", membership_id=None):
    from apps.core.notifications import notify
    from apps.memberships.models import Membership
    from apps.memberships.services import revoke_membership_entitlement

    now = timezone.now()
    candidates = Membership.objects.select_for_update().filter(
        reader=reader,
        status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
    )
    if membership_id not in (None, ""):
        try:
            membership_id = int(membership_id)
        except (TypeError, ValueError):
            raise ModerationError("Choose a valid membership pass.")
        candidates = candidates.filter(pk=membership_id)
    else:
        candidates = candidates.filter(
            Q(period_end__isnull=True) | Q(period_end__gt=now)
        )
    memberships = list(candidates.order_by("-period_end"))
    if not memberships:
        raise ModerationError("No active pass was found for this reader.", 404)
    reason_text = str(reason or "").strip()[:500]
    for membership in memberships:
        membership.status = Membership.Status.REVOKED
        membership.revoked_at = now
        membership.revoked_by = actor
        membership.revoke_reason = reason_text
        if membership.period_end is None or membership.period_end > now:
            membership.period_end = now
        membership.save(
            update_fields=(
                "status",
                "period_end",
                "revoked_at",
                "revoked_by",
                "revoke_reason",
                "updated_at",
            )
        )
        revoke_membership_entitlement(membership)
    notify(
        reader,
        "MEMBERSHIP_REVOKED",
        "Your membership pass has been revoked. You can contact us if you think this is a mistake.",
        "/membership",
    )
    _audit(
        actor,
        reader,
        "REVOKE_MEMBERSHIP",
        reason_text,
        {"membership_ids": [item.pk for item in memberships]},
    )
    return memberships


@transaction.atomic
def ban_account(target, actor, reason=""):
    from apps.community.models import CommunityMembershipState

    error = _target_is_protected(actor, target)
    if error:
        raise ModerationError(error)
    now = timezone.now()
    reason_text = str(reason or "").strip()[:500]
    target.banned_at = now
    target.banned_reason = reason_text
    target.banned_by = actor
    target.save(update_fields=("banned_at", "banned_reason", "banned_by", "updated_at"))
    CommunityMembershipState.objects.update_or_create(
        user=target, defaults={"removed": True}
    )
    _audit(actor, target, "BAN_ACCOUNT", reason_text, {})
    return target


@transaction.atomic
def unban_account(target, actor, reason=""):
    from apps.community.models import CommunityMembershipState

    if not target.banned_at:
        raise ModerationError("This account is not suspended.")
    target.banned_at = None
    target.banned_reason = ""
    target.banned_by = None
    target.save(update_fields=("banned_at", "banned_reason", "banned_by", "updated_at"))
    CommunityMembershipState.objects.filter(user=target).update(removed=False)
    _audit(actor, target, "UNBAN_ACCOUNT", str(reason or "").strip()[:500], {})
    return target
