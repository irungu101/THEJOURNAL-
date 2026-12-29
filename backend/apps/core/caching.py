"""Cache helpers: LocMem for public data and general limits, database cache for sensitive limits."""
from __future__ import annotations

import logging

from django.core.cache import InvalidCacheBackendError, cache, caches
from django.core.cache.backends.db import DatabaseCache
from django.core.cache.backends.locmem import LocMemCache

logger = logging.getLogger(__name__)

# Process-local store used only when the database cache cannot be reached.
_FALLBACK_STORE = LocMemCache("creator-platform-rate-limit-fallback", {"TIMEOUT": 3600})


class RateLimitCacheWithFallback:
    """Proxy a database cache and fall back to memory if it fails.

    A missing cache table or any database error must never break login,
    password reset or payment endpoints. One warning is logged.
    """

    def __init__(self, primary, fallback):
        self._primary = primary
        self._fallback = fallback
        self._degraded = False

    def _mark_degraded(self, exc):
        if not self._degraded:
            self._degraded = True
            logger.warning(
                "Rate-limit cache unavailable (%s); falling back to in-memory cache.",
                type(exc).__name__,
            )

    def __getattr__(self, name):
        primary_attr = getattr(self._primary, name)
        if not callable(primary_attr):
            return primary_attr

        def call(*args, **kwargs):
            if not self._degraded:
                try:
                    return primary_attr(*args, **kwargs)
                except Exception as exc:  # noqa: BLE001 - the cache must never raise
                    self._mark_degraded(exc)
            return getattr(self._fallback, name)(*args, **kwargs)

        return call


def get_rate_limit_cache():
    """Return the shared database-backed cache for sensitive rate limits.

    Test and local settings alias ``rate_limit`` to the same LocMem store as
    ``default``; production uses DatabaseCache so lockouts survive restarts.
    If the database cache is unreachable, a process-local cache is used.
    """
    try:
        selected = caches["rate_limit"]
    except InvalidCacheBackendError:
        return cache
    if isinstance(selected, DatabaseCache) and not isinstance(
        selected, RateLimitCacheWithFallback
    ):
        return RateLimitCacheWithFallback(selected, _FALLBACK_STORE)
    return selected
