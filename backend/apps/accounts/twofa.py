"""TOTP two-factor authentication helpers for owner and staff accounts."""

import hashlib
import json
import secrets
import time

import pyotp
import segno
from apps.core.caching import get_rate_limit_cache

cache = get_rate_limit_cache()

ISSUER_NAME = "The Journal"
RECOVERY_CODE_COUNT = 10


def generate_secret():
    return pyotp.random_base32()


def provisioning_uri(user, secret):
    return pyotp.TOTP(secret).provisioning_uri(
        name=user.email or user.username or "account",
        issuer_name=ISSUER_NAME,
    )


def qr_data_uri(uri):
    return segno.make(uri, error="m").png_data_uri(scale=5)


def verify_totp(secret, code):
    if not secret or not isinstance(code, str):
        return False
    cleaned = "".join(char for char in code if char.isdigit())
    if len(cleaned) != 6:
        return False
    try:
        return bool(pyotp.TOTP(secret).verify(cleaned, valid_window=1))
    except Exception:
        return False


def _hash_recovery_code(code):
    cleaned = normalize_recovery_code(code)
    return hashlib.sha256(cleaned.encode("utf-8")).hexdigest()


def normalize_recovery_code(code):
    return "".join(char for char in str(code or "").lower() if char.isalnum())


def generate_recovery_codes():
    """Return (plain_codes, hashed_json). Plain codes are shown once."""
    plain = []
    for _ in range(RECOVERY_CODE_COUNT):
        raw = secrets.token_hex(4).upper()
        plain.append(f"{raw[:4]}-{raw[4:]}")
    hashed = json.dumps([_hash_recovery_code(code) for code in plain])
    return plain, hashed


def recovery_codes_remaining(user):
    try:
        return len(json.loads(user.mfa_recovery_codes or "[]"))
    except (TypeError, ValueError):
        return 0


def use_recovery_code(user, code):
    cleaned_hash = _hash_recovery_code(code)
    try:
        hashes = json.loads(user.mfa_recovery_codes or "[]")
    except (TypeError, ValueError):
        hashes = []
    if cleaned_hash not in hashes:
        return False
    hashes = [item for item in hashes if item != cleaned_hash]
    user.mfa_recovery_codes = json.dumps(hashes)
    user.save(update_fields=("mfa_recovery_codes", "updated_at"))
    return True


def is_two_factor_required(user):
    if not user or not getattr(user, "is_authenticated", False):
        return False
    from apps.core.models import SiteSettings

    from .permissions import is_publication_manager

    if not is_publication_manager(user):
        return False
    if getattr(user, "totp_enabled_at", None):
        return True
    try:
        return bool(SiteSettings.load().require_staff_2fa)
    except Exception:
        return False


def session_verified(request):
    session = getattr(request, "session", None)
    user = getattr(request, "user", None)
    if session is None or user is None or not user.is_authenticated:
        return False
    return bool(
        session.get("mfa_verified") is True and session.get("mfa_user_id") == user.pk
    )


def mark_session_verified(request):
    request.session["mfa_verified"] = True
    request.session["mfa_user_id"] = request.user.pk


def clear_session_verified(request):
    request.session.pop("mfa_verified", None)
    request.session.pop("mfa_user_id", None)


def record_mfa_audit(action, user, actor=None, detail=""):
    from .models import AccountModerationAuditLog

    AccountModerationAuditLog.objects.create(
        action=action,
        actor=actor or user,
        target=user,
        target_email=user.email,
        reason=detail[:500],
    )


def rate_limited(user):
    key = f"twofa:fail:{user.pk}"
    return int(cache.get(key) or 0)


def register_verification_failure(user):
    key = f"twofa:fail:{user.pk}"
    count = rate_limited(user) + 1
    if count >= 8:
        cache.set(key, count, 15 * 60)
        cache.set(f"twofa:lock:{user.pk}", time.time() + 15 * 60, 15 * 60)
    else:
        cache.set(key, count, 15 * 60)
    return count


def verification_locked(user):
    until = cache.get(f"twofa:lock:{user.pk}")
    return bool(until and until > time.time())


def clear_verification_failures(user):
    cache.delete(f"twofa:fail:{user.pk}")
    cache.delete(f"twofa:lock:{user.pk}")
