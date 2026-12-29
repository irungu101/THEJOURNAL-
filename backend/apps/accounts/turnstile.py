"""Optional Cloudflare Turnstile verification. Inert when keys are not set."""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request

SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
SHORT_TIMEOUT = 3
LONG_TIMEOUT = 8


def turnstile_site_key() -> str:
    return os.getenv("TURNSTILE_SITE_KEY", "").strip()


def turnstile_secret_key() -> str:
    return os.getenv("TURNSTILE_SECRET_KEY", "").strip()


def turnstile_enabled() -> bool:
    return bool(turnstile_site_key() and turnstile_secret_key())


def _post_siteverify(payload: dict, timeout: int) -> dict:
    if not SITEVERIFY_URL.startswith("https://challenges.cloudflare.com/"):
        return {}
    data = urllib.parse.urlencode(payload).encode("utf-8")
    request = urllib.request.Request(
        SITEVERIFY_URL,
        data=data,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:  # nosec B310 - constant HTTPS URL checked above
        return json.loads(response.read().decode("utf-8"))


def verify_turnstile(token, remote_ip=None, timeout=SHORT_TIMEOUT) -> bool:
    """Return True when Turnstile is off or the token verifies successfully."""
    if not turnstile_enabled():
        return True
    if not token or not isinstance(token, str) or len(token) > 2048:
        return False
    payload = {
        "secret": turnstile_secret_key(),
        "response": token,
    }
    if remote_ip:
        payload["remoteip"] = remote_ip
    try:
        result = _post_siteverify(payload, timeout)
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return False
    return bool(isinstance(result, dict) and result.get("success") is True)
