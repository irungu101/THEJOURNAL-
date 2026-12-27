from rest_framework import permissions


def is_platform_owner(user):
    """Platform owner / developer administrator authority.

    A platform owner is an explicit, active Django superuser. Ordinary ADMIN
    and CREATOR roles do not have platform authority.
    """
    return bool(
        user
        and user.is_authenticated
        and user.is_active
        and user.is_superuser
    )


def _publication_manager_for(user):
    """Read the reverse one-to-one once per user instance."""
    if hasattr(user, "_publication_manager_cache"):
        return user._publication_manager_cache
    try:
        manager = user.publication_manager
    except Exception:
        manager = None
    user._publication_manager_cache = manager
    return manager


def is_publication_manager(user):
    if not user or not user.is_authenticated or not user.is_active:
        return False
    if is_platform_owner(user):
        return True
    # Active publication managers must be creators/admins/superusers.
    if getattr(user, "role", None) == "READER":
        return False
    manager = _publication_manager_for(user)
    return bool(manager and manager.is_active)


def is_primary_publication_owner(user):
    if not user or not user.is_authenticated or not user.is_active:
        return False
    if getattr(user, "role", None) == "READER":
        return False
    manager = _publication_manager_for(user)
    return bool(manager and manager.is_active and manager.is_primary_owner)


class IsPublicationManager(permissions.BasePermission):
    def has_permission(self, request, view):
        return is_publication_manager(request.user)


class IsPublicationOwnerOrSuperuser(permissions.BasePermission):
    def has_permission(self, request, view):
        user = request.user
        return bool(is_platform_owner(user) or is_primary_publication_owner(user))


class IsOwnerOrSelfRevokingManager(permissions.BasePermission):
    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated or not user.is_active:
            return False
        if is_platform_owner(user) or is_primary_publication_owner(user):
            return True
        if request.method != "PATCH" or request.data != {"is_active": False}:
            return False
        from .models import PublicationManager

        try:
            manager = PublicationManager.objects.get(pk=view.kwargs.get("pk"))
        except (PublicationManager.DoesNotExist, TypeError, ValueError):
            return False
        return bool(
            manager
            and manager.user_id == user.pk
            and manager.is_active
            and not manager.is_primary_owner
        )


class IsPlatformOwner(permissions.BasePermission):
    def has_permission(self, request, view):
        return is_platform_owner(request.user)


class IsDjangoSuperuser(IsPlatformOwner):
    """Backward-compatible alias for platform-owner permission."""


class IsAuthenticatedReader(permissions.BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_active)


class HasConfirmedUsername(permissions.BasePermission):
    message = "Choose your username to continue."

    def has_permission(self, request, view):
        user = request.user
        return not (
            user
            and user.is_authenticated
            and getattr(user, "needs_username_confirmation", False)
        )
