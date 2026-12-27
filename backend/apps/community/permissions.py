from django.db import models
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

        from django.utils import timezone

        from apps.memberships.models import Membership
        from .models import CommunityMembershipState

        now = timezone.now()
        removed_ids = CommunityMembershipState.objects.filter(
            removed=True
        ).values("user_id")
        return (
            Membership.objects.filter(
                reader=user,
                status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                period_end__gt=now,
            )
            .filter(
                models.Q(period_start__isnull=True)
                | models.Q(period_start__lte=now)
            )
            .exclude(reader_id__in=removed_ids)
            .exists()
        )
