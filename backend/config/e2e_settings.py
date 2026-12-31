"""Local browser-test settings.

Runs the real Django app against a local SQLite file, with the built frontend
served by Django/WhiteNoise the same way production does. Never use this on
Render or with the live database.
"""
import os

os.environ.setdefault("SECRET_KEY", "e2e-local-secret-key-not-for-production-0123456789")
os.environ.setdefault("DEBUG", "True")
os.environ["FRONTEND_URL"] = os.getenv("E2E_FRONTEND_URL", "http://127.0.0.1:8000")
os.environ["PAYSTACK_CALLBACK_URL"] = (
    f"{os.environ['FRONTEND_URL']}/membership/payment/return"
)
os.environ.setdefault("ALLOWED_HOSTS", "127.0.0.1,localhost,testserver")
os.environ.setdefault("DATABASE_URL", "postgresql://e2e:e2e@localhost:5432/e2e_local")
os.environ.setdefault(
    "EMAIL_BACKEND", "django.core.mail.backends.locmem.EmailBackend"
)

from .settings import *  # noqa: E402,F401,F403

from django.db.backends.signals import connection_created  # noqa: E402

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": os.getenv("E2E_DB_PATH", str(BASE_DIR / "e2e.sqlite3")),
        # IMMEDIATE starts write transactions with a write lock, so a threaded
        # local server never fails on a read-then-write lock upgrade.
        "OPTIONS": {"timeout": 20, "transaction_mode": "IMMEDIATE"},
    }
}


def _enable_sqlite_wal(sender, connection, **kwargs):
    """Use WAL so the threaded local server does not hit 'database is locked'."""
    if connection.vendor != "sqlite":
        return
    with connection.cursor() as cursor:
        cursor.execute("PRAGMA journal_mode=WAL;")
        cursor.execute("PRAGMA synchronous=NORMAL;")
        cursor.execute("PRAGMA busy_timeout=20000;")


connection_created.connect(_enable_sqlite_wal)
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "e2e-cache",
    },
    # Same store as default so one clear() resets both caches.
    "rate_limit": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "e2e-cache",
    },
}
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
EMAIL_ON_COMMIT = False
PAYSTACK_PUBLIC_KEY = "pk_test_local"
PAYSTACK_SECRET_KEY = "sk_test_local"
AUTH_PROGRESSIVE_DELAY_BASE = 0.0
# The browser suite signs in many times from one local address; keep the real
# throttle code paths but give the local harness realistic headroom.
REST_FRAMEWORK = {
    **REST_FRAMEWORK,
    "DEFAULT_THROTTLE_RATES": {
        **REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"],
        "account_login": "10000/hour",
        "account_registration": "10000/hour",
        "account_sensitive": "10000/hour",
        "account_password_reset_request": "10000/hour",
        "account_password_reset_confirm": "10000/hour",
    },
}
