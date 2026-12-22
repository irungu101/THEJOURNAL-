from rest_framework.permissions import BasePermission

from apps.accounts.permissions import is_publication_manager
from .models import has_active_membership


class IsCommunityMember(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if getattr(user, "needs_username_confirmation", False):
            self.message = "Choose your username to join the community."
            return False
        if is_publication_manager(user):
            return True
        from .models import CommunityMembershipState

        state = CommunityMembershipState.objects.filter(user=user).first()
        if state and state.removed:
            return False
        return has_active_membership(user)
