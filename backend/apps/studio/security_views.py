"""Owner-only Studio security log."""
from __future__ import annotations

from django.db.models import Q
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import AccountModerationAuditLog
from apps.accounts.permissions import IsPublicationOwnerOrSuperuser
from apps.core.query_params import clean_search


class SecurityLogPagination(PageNumberPagination):
    page_size = 25
    page_size_query_param = None


class StudioSecurityLogView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        logs = AccountModerationAuditLog.objects.select_related("actor", "target")
        search = clean_search(request, strip_at=True)
        if search:
            logs = logs.filter(
                Q(actor__username__icontains=search)
                | Q(actor__email__icontains=search)
                | Q(target__username__icontains=search)
                | Q(target_email__icontains=search)
                | Q(reason__icontains=search)
            )
        action = (request.query_params.get("action") or "").strip().upper()
        valid_actions = {choice.value for choice in AccountModerationAuditLog.Action}
        if action:
            if action not in valid_actions:
                return Response({"detail": "Unknown action filter."}, status=400)
            logs = logs.filter(action=action)
        date_from = (request.query_params.get("date_from") or "").strip()
        date_to = (request.query_params.get("date_to") or "").strip()
        from datetime import date

        try:
            if date_from:
                logs = logs.filter(created_at__date__gte=date.fromisoformat(date_from))
            if date_to:
                logs = logs.filter(created_at__date__lte=date.fromisoformat(date_to))
        except ValueError:
            return Response({"detail": "Use YYYY-MM-DD dates."}, status=400)

        paginator = SecurityLogPagination()
        page = paginator.paginate_queryset(logs, request, view=self)
        results = [
            {
                "id": entry.id,
                "created_at": entry.created_at.isoformat(),
                "action": entry.action,
                "action_label": entry.get_action_display(),
                "actor_username": entry.actor.username if entry.actor else "",
                "target_username": (
                    entry.target.username if entry.target else ""
                ) or entry.target_email.split("@")[0],
                "reason": entry.reason,
            }
            for entry in page
        ]
        return paginator.get_paginated_response(results)
