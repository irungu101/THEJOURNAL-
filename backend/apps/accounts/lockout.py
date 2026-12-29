"""Login and reset lockout helpers: per-IP and per-account counters.

After repeated failures the identifier is locked for 15 minutes. Counters live
in Django's cache (LocMem in development, database cache in production) so the
lock survives restarts in production.
"""

import hashlib
import time

from django.conf import settings

from apps.core.caching import get_rate_limit_cache

# Lockouts must survive a worker restart, so they use the shared rate limit
# cache (database cache in production).
cache = get_rate_limit_cache()

LOCKOUT_THRESHOLD = 8
LOCKOUT_SECONDS = 15 * 60
WINDOW_SECONDS = 15 * 60


def _key(scope, identifier):
    digest = hashlib.sha256(str(identifier).encode("utf-8")).hexdigest()[:32]
    return f"authlock:{scope}:{digest}"


def client_ip(request):
    meta = getattr(request, "META", {})
    return meta.get("REMOTE_ADDR") or "unknown"


def account_key(email):
    return "acct:" + str(email or "").strip().lower()


def ip_key(ip):
    return "ip:" + str(ip or "unknown")


def _entry(scope, identifier):
    entry = cache.get(_key(scope, identifier))
    if not isinstance(entry, dict):
        return None
    if time.time() - entry.get("first", 0) > WINDOW_SECONDS and not entry.get(
        "locked_until"
    ):
        return None
    return entry


def is_locked(scope, identifier):
    entry = _entry(scope, identifier)
    return bool(entry and entry.get("locked_until", 0) > time.time())


def lock_remaining(scope, identifier):
    entry = _entry(scope, identifier)
    if not entry:
        return 0
    return max(0, int(entry.get("locked_until", 0) - time.time()))


def failure_count(scope, identifier):
    entry = _entry(scope, identifier)
    return int(entry.get("count", 0)) if entry else 0


def register_failure(scope, identifier, limit=LOCKOUT_THRESHOLD):
    now = time.time()
    key = _key(scope, identifier)
    entry = _entry(scope, identifier) or {"count": 0, "first": now, "locked_until": 0}
    entry["count"] = int(entry.get("count", 0)) + 1
    if entry["count"] >= limit:
        entry["locked_until"] = now + LOCKOUT_SECONDS
    cache.set(key, entry, LOCKOUT_SECONDS + WINDOW_SECONDS)
    return entry["count"]


def clear_failures(scope, identifier):
    cache.delete(_key(scope, identifier))


def progressive_delay(attempts):
    base = float(getattr(settings, "AUTH_PROGRESSIVE_DELAY_BASE", 0.25) or 0)
    if base <= 0 or attempts < 3:
        return 0.0
    return min(base * (attempts - 2), 2.0)
