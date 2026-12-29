"""Optional Sentry error reporting. Inert unless SENTRY_DSN is set."""
from __future__ import annotations

import os

from .logging_filters import redact_text


def _scrub(value):
    if isinstance(value, str):
        return redact_text(value)
    if isinstance(value, dict):
        return {key: _scrub(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_scrub(item) for item in value]
    if isinstance(value, tuple):
        return tuple(_scrub(item) for item in value)
    return value


def before_send(event, hint):
    """Remove personal data and secrets from an event before it leaves the process."""
    scrubbed = _scrub(event)
    if isinstance(scrubbed, dict):
        request = scrubbed.get("request")
        if isinstance(request, dict):
            request.pop("headers", None)
            request.pop("cookies", None)
            request.pop("data", None)
            request.pop("query_string", None)
        scrubbed.pop("user", None)
        scrubbed.pop("extra", None)
    return scrubbed


def init_sentry():
    """Initialise Sentry only when SENTRY_DSN is set; never import sentry_sdk otherwise."""
    dsn = os.getenv("SENTRY_DSN", "").strip()
    if not dsn:
        return False
    try:
        import sentry_sdk
    except ImportError:
        return False
    sentry_sdk.init(
        dsn=dsn,
        send_default_pii=False,
        before_send=before_send,
    )
    return True
