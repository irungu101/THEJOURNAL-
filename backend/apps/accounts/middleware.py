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


class MfaEnforcementMiddleware:
    """Owners and staff with two-factor on must verify it for each session."""

    EXEMPT_PREFIXES = (
        "/api/v1/auth/2fa/",
        "/api/v1/auth/login/",
        "/api/v1/auth/logout/",
        "/api/v1/auth/csrf/",
        "/api/v1/auth/me/",
        "/api/v1/auth/google/",
        "/api/v1/auth/password-reset/",
        "/api/v1/auth/register/",
        "/api/v1/auth/username-available/",
        "/api/v1/auth/owner-invitations/redeem/",
        "/api/v1/auth/manager-invitations/redeem/",
        "/api/health/",
    )

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path
        if path.startswith("/api/") and not path.startswith(self.EXEMPT_PREFIXES):
            user = getattr(request, "user", None)
            if (
                user is not None
                and user.is_authenticated
                and not getattr(user, "banned_at", None)
            ):
                from .twofa import is_two_factor_required, session_verified

                if is_two_factor_required(user) and not session_verified(request):
                    return JsonResponse(
                        {
                            "detail": "Enter your 6-digit authenticator code to continue.",
                            "code": "mfa_required",
                        },
                        status=403,
                    )
        return self.get_response(request)
