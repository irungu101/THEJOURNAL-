from django.http import JsonResponse

from .moderation import BANNED_MESSAGE


class BanEnforcementMiddleware:
    """Reject requests from suspended accounts immediately, even with old sessions."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        session = getattr(request, "session", None)
        user_id = session.get("_auth_user_id") if session is not None else None
        if user_id:
            from .models import User

            banned = (
                User.objects.filter(pk=user_id, banned_at__isnull=False)
                .values_list("banned_at", flat=True)
                .first()
            )
            if banned is not None:
                session.flush()
                if request.path.startswith("/api/"):
                    return JsonResponse({"detail": BANNED_MESSAGE}, status=403)
        return self.get_response(request)
