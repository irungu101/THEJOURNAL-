"""Best-effort transactional email helpers."""
from __future__ import annotations

import logging

from django.conf import settings
from django.db import transaction

logger = logging.getLogger(__name__)


def run_email_safely(send_callable, *, context=""):
    """Send on commit when enabled; log and swallow failures.

    Existing synchronous callers (and local tests) keep immediate feedback
    unless ``EMAIL_ON_COMMIT`` is enabled; it defaults to on outside DEBUG.
    """
    result = {"sent": True}
    defer = getattr(settings, "EMAIL_ON_COMMIT", not getattr(settings, "DEBUG", False))

    def _send():
        try:
            send_callable()
        except Exception:
            result["sent"] = False
            logger.warning("Email delivery failed (%s).", context)

    if defer:
        transaction.on_commit(_send)
        return True
    _send()
    return result["sent"]
