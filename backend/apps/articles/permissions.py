from rest_framework import permissions
from apps.accounts.permissions import is_publication_manager


class IsCreatorOrAdmin(permissions.BasePermission):
    def has_permission(self, request, view):
        return is_publication_manager(request.user)


class IsArticleAuthorOrAdmin(permissions.BasePermission):
    def has_object_permission(self, request, view, obj):
        if is_publication_manager(request.user):
            return True
        if request.user.role == request.user.Role.CREATOR and obj.author_id == request.user.id:
            return True
        return False


class IsCreatorOrReadOnly(permissions.BasePermission):
    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return True
        return (
            request.user
            and request.user.is_authenticated
            and (request.user.is_superuser or request.user.role in (request.user.Role.CREATOR, request.user.Role.ADMIN))
        )


class CanAccessArticleContent(permissions.BasePermission):
    def has_permission(self, request, view):
        return True

    def has_object_permission(self, request, view, obj):
        user = request.user if request.user and request.user.is_authenticated else None
        return obj.is_accessible_to(user)


class CanAccessArticleDiscussion(permissions.BasePermission):
    def has_object_permission(self, request, view, obj):
        user = request.user if request.user and request.user.is_authenticated else None
        return obj.has_full_content_access(user)


class IsReaderOrReadOnly(permissions.BasePermission):
    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return True
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and user.is_active
            and user.role == user.Role.READER
        )