"""Cache helpers: LocMem for public data and general limits, database cache for sensitive limits."""
from __future__ import annotations

from django.core.cache import InvalidCacheBackendError, cache, caches


def get_rate_limit_cache():
    """Return the shared database-backed cache for sensitive rate limits.

    Test and local settings alias ``rate_limit`` to the same LocMem store as
    ``default``; production uses DatabaseCache so lockouts survive restarts.
    """
    try:
        return caches["rate_limit"]
    except InvalidCacheBackendError:
        return cache
