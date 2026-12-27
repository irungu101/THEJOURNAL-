"""Short-lived owner step-up: re-enter the password for sensitive changes."""
from __future__ import annotations

import time

from django.conf import settings
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import IsPublicationOwnerOrSuperuser

SESSION_KEY = "owner_step_up_at"
TTL_SECONDS = 600


def mark_step_up(request) -> None:
    request.session[SESSION_KEY] = time.time()
    request.session.modified = True


def step_up_is_fresh(request) -> bool:
    if not getattr(request.user, "is_authenticated", False):
        return False
    stamp = request.session.get(SESSION_KEY)
    try:
        stamp = float(stamp)
    except (TypeError, ValueError):
        return False
    return (time.time() - stamp) <= TTL_SECONDS


def check_step_up(request):
    """Return a 403 Response when step-up is required, else None."""
    if not getattr(settings, "OWNER_STEP_UP_REQUIRED", True):
        return None
    if step_up_is_fresh(request):
        return None
    password = ""
    data = getattr(request, "data", None)
    if data is not None and hasattr(data, "get"):
        password = str(data.get("current_password") or data.get("password") or "")
    if password and request.user.check_password(password):
        mark_step_up(request)
        return None
    return Response(
        {
            "detail": "Enter your password to confirm this change.",
            "step_up_required": True,
        },
        status=403,
    )


class OwnerStepUpView(APIView):
    permission_classes = (IsAuthenticated, IsPublicationOwnerOrSuperuser)

    def post(self, request):
        password = str(request.data.get("password") or request.data.get("current_password") or "")
        if not password or not request.user.check_password(password):
            return Response(
                {"detail": "That password is not correct.", "step_up_required": True},
                status=400,
            )
        mark_step_up(request)
        return Response({"ok": True, "expires_in": TTL_SECONDS})
