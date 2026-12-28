from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from .models import (
    CreatorProfile,
    PublicationManager,
    PublicationManagerAuditLog,
    User,
)


def _is_primary_owner(user):
    return bool(
        user
        and user.is_authenticated
        and user.is_active
        and PublicationManager.objects.filter(
            user_id=user.pk,
            is_active=True,
            is_primary_owner=True,
        ).exists()
    )


def _require_active_actor(actor):
    if not actor or not actor.is_active:
        raise ValueError("An active authenticated grantor is required.")


def _require_owner_or_superuser(actor):
    _require_active_actor(actor)
    if not actor.is_superuser and not PublicationManager.objects.select_for_update().filter(
        user_id=actor.pk,
        is_active=True,
        is_primary_owner=True,
    ).exists():
        raise ValueError("Only the primary owner or a Django superuser may manage access.")


def _validate_manager_user(user, is_primary_owner=False):
    if not user.is_active:
        raise ValueError("The account must be active before manager access is granted.")
    if user.role not in (User.Role.CREATOR, User.Role.ADMIN) and not user.is_superuser:
        raise ValueError(
            "Active publication managers must be creators, administrators or superusers."
        )
    if (
        is_primary_owner
        and user.role != User.Role.CREATOR
        and not user.is_superuser
    ):
        raise ValueError("The primary publication owner must be a creator account.")


def _audit_manager(action, actor, manager, previous_owner=None, new_owner=None):
    PublicationManagerAuditLog.objects.create(
        action=action,
        actor=actor,
        manager=manager,
        previous_owner=previous_owner,
        new_owner=new_owner,
        target_email=manager.user.email,
    )


@transaction.atomic
def set_publication_manager(user, granted_by, is_primary_owner=False, is_active=True):
    """Bootstrap the owner or grant/reinstate a secondary manager."""
    _require_active_actor(granted_by)
    user = User.objects.select_for_update().get(pk=user.pk)
    _validate_manager_user(user, is_primary_owner=is_primary_owner)

    current_manager = PublicationManager.objects.select_for_update().filter(
        user=user
    ).first()
    if current_manager and current_manager.is_primary_owner:
        if not is_primary_owner:
            raise ValueError("The primary owner cannot be changed through manager provisioning.")

    if is_primary_owner:
        if not granted_by.is_superuser:
            raise ValueError("Only a Django superuser may bootstrap the first primary owner.")
        if PublicationManager.objects.select_for_update().filter(
            is_primary_owner=True
        ).exclude(pk=getattr(current_manager, "pk", None)).exists():
            raise ValueError(
                "A primary owner already exists; use the protected ownership transfer flow."
            )
    else:
        _require_owner_or_superuser(granted_by)

    previous_active = current_manager.is_active if current_manager else False
    was_primary = bool(
        current_manager
        and current_manager.is_primary_owner
        and current_manager.is_active
    )
    if current_manager:
        current_manager.is_primary_owner = is_primary_owner
        current_manager.is_active = is_active
        current_manager.granted_by = granted_by
        current_manager.revoked_by = None if is_active else granted_by
        current_manager.revoked_at = None if is_active else timezone.now()
        current_manager.save()
        manager = current_manager
        created = False
    else:
        manager = PublicationManager.objects.create(
            user=user,
            is_primary_owner=is_primary_owner,
            is_active=is_active,
            granted_by=granted_by,
            revoked_by=None if is_active else granted_by,
            revoked_at=None if is_active else timezone.now(),
        )
        created = True

    if is_primary_owner and not was_primary:
        PublicationManagerAuditLog.objects.create(
            action=PublicationManagerAuditLog.Action.OWNER_BOOTSTRAPPED,
            actor=granted_by,
            manager=manager,
            new_owner=user,
            target_email=user.email,
        )
    elif is_active and (created or not previous_active):
        _audit_manager(
            PublicationManagerAuditLog.Action.MANAGER_ACTIVATED,
            granted_by,
            manager,
        )
    elif not is_active and (created or previous_active):
        _audit_manager(
            PublicationManagerAuditLog.Action.MANAGER_REVOKED,
            granted_by,
            manager,
        )
    return manager, created


@transaction.atomic
def revoke_publication_manager(manager, revoked_by):
    _require_active_actor(revoked_by)
    manager = PublicationManager.objects.select_for_update().select_related("user").get(
        pk=manager.pk
    )
    if manager.is_primary_owner:
        raise ValueError("Transfer ownership before revoking the primary owner.")
    if not revoked_by.is_superuser and manager.user_id != revoked_by.pk:
        _require_owner_or_superuser(revoked_by)
    if not manager.is_active:
        return manager

    manager.is_active = False
    manager.revoked_by = revoked_by
    manager.revoked_at = timezone.now()
    manager.save(update_fields=("is_active", "revoked_by", "revoked_at", "updated_at"))
    _audit_manager(PublicationManagerAuditLog.Action.MANAGER_REVOKED, revoked_by, manager)
    return manager


def _transfer_primary_ownership(target, actor, *, recovery=False):
    _require_active_actor(actor)
    if recovery:
        if not actor.is_superuser:
            raise ValueError("Only a Django superuser may use ownership recovery.")

    current = PublicationManager.objects.select_for_update().filter(
        is_primary_owner=True
    ).first()
    if not recovery and (not current or current.user_id != actor.pk):
        raise ValueError("Only the current primary owner may transfer ownership.")

    target = PublicationManager.objects.select_for_update().select_related("user").get(
        pk=target.pk
    )
    if not target.is_active:
        raise ValueError("Ownership can only be transferred to an active manager.")
    if target.user.role != User.Role.CREATOR and not target.user.is_superuser:
        raise ValueError("The new primary owner must be a creator account.")

    if current and current.pk == target.pk:
        return target

    if current:
        PublicationManager.objects.filter(pk=current.pk).update(is_primary_owner=False)
        CreatorProfile.objects.filter(
            user_id=current.user_id, is_publication_owner=True
        ).update(is_publication_owner=False)

    target.is_primary_owner = True
    target.save(update_fields=("is_primary_owner", "updated_at"))
    CreatorProfile.objects.update_or_create(
        user=target.user,
        defaults={"is_publication_owner": True},
    )
    PublicationManagerAuditLog.objects.create(
        action=(
            PublicationManagerAuditLog.Action.OWNER_RECOVERED
            if recovery
            else PublicationManagerAuditLog.Action.OWNER_TRANSFERRED
        ),
        actor=actor,
        manager=target,
        previous_owner=current.user if current else None,
        new_owner=target.user,
        target_email=target.user.email,
    )
    return target


@transaction.atomic
def transfer_primary_ownership(target, initiated_by):
    return _transfer_primary_ownership(target, initiated_by)


@transaction.atomic
def recover_primary_ownership(target, recovered_by):
    return _transfer_primary_ownership(target, recovered_by, recovery=True)


def enforce_session_limit(user, session_key, limit=2):
    from django.contrib.sessions.models import Session

    from apps.core.caching import get_rate_limit_cache

    cache = get_rate_limit_cache()

    if not session_key:
        return
    cache_key = f"creator_platform:active_sessions:{user.pk}"
    active_keys = list(cache.get(cache_key, []))
    if session_key not in active_keys:
        active_keys.append(session_key)
    while len(active_keys) > limit:
        oldest = active_keys.pop(0)
        Session.objects.filter(session_key=oldest).delete()
    cache.set(cache_key, active_keys, timeout=None)
