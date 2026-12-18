from rest_framework.permissions import BasePermission

from apps.accounts.permissions import is_publication_manager
from .models import has_active_membership


class IsCommunityMember(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if is_publication_manager(user):
            return True
        return has_active_membership(user)
