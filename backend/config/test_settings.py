"""Local test settings: SQLite + locmem cache. Never used in production."""
import os

os.environ.setdefault("SECRET_KEY", "test-only-secret-key-not-for-production-use-0123456789")
os.environ.setdefault("DEBUG", "True")
os.environ["FRONTEND_URL"] = "http://localhost:5173"
os.environ["PAYSTACK_CALLBACK_URL"] = "http://localhost:5173/membership/payment/return"
os.environ.setdefault("ALLOWED_HOSTS", "testserver,localhost,127.0.0.1")
os.environ.setdefault("DATABASE_URL", "postgresql://test:test@localhost:5432/test")
os.environ.setdefault("EMAIL_BACKEND", "django.core.mail.backends.locmem.EmailBackend")

from .settings import *  # noqa: E402,F401,F403

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": ":memory:",
    }
}
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "test-cache",
    },
    # Same store as default so existing cache.clear() resets both.
    "rate_limit": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "test-cache",
    },
}
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
# Keep existing email tests synchronous so they see the outbox at once.
EMAIL_ON_COMMIT = False
PAYSTACK_PUBLIC_KEY = "pk_test_local"
PAYSTACK_SECRET_KEY = "sk_test_local"
PAYSTACK_BASE_URL = "https://api.paystack.co"
AUTH_PROGRESSIVE_DELAY_BASE = 0.0
# Existing moderation tests exercise the action paths directly; step-up gate
# itself is tested with override_settings(OWNER_STEP_UP_REQUIRED=True).
OWNER_STEP_UP_REQUIRED = False
