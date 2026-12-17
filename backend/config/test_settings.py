import os

os.environ["SECRET_KEY"] = "test-only-secret-key"
os.environ["DATABASE_URL"] = (
    "postgresql://test@localhost/test?sslmode=require"
)
os.environ["DEBUG"] = "True"
os.environ["ALLOWED_HOSTS"] = "localhost,127.0.0.1,testserver"
os.environ["FRONTEND_URL"] = os.environ.get(
    "AUTH_TEST_FRONTEND_URL",
    "http://localhost:5173",
)

from .settings import *  # noqa: F403

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": os.environ.get("AUTH_TEST_DATABASE_PATH", ":memory:"),
    }
}
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SECURE = False
