"""Scoped rate throttle that keeps sensitive limits in the database cache."""
from __future__ import annotations

from rest_framework.throttling import ScopedRateThrottle as DRFScopedRateThrottle

from .caching import get_rate_limit_cache

SENSITIVE_SCOPES = frozenset(
    {
        "account_login",
        "account_registration",
        "account_sensitive",
        "account_invitation_redeem",
        "account_password_reset_request",
        "account_password_reset_confirm",
        "account_google",
        "payment_initialize",
        "studio_payment_reverify",
    }
)


class ScopedRateThrottle(DRFScopedRateThrottle):
    """Use the database cache only for login, reset, payment and account limits."""

    def cache_for_scope(self, scope):
        if scope in SENSITIVE_SCOPES:
            return get_rate_limit_cache()
        from django.core.cache import cache

        return cache

    def allow_request(self, request, view):
        scope = getattr(view, self.scope_attr, None)
        self.cache = self.cache_for_scope(scope)
        return super().allow_request(request, view)
