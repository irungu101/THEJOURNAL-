import os

from .test_settings import *  # noqa: F403

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ.get("TASK41_DB_NAME", "creator_task41"),
        "USER": os.environ.get("TASK41_DB_USER", "postgres"),
        "PASSWORD": os.environ.get("TASK41_DB_PASSWORD", ""),
        "HOST": os.environ.get("TASK41_DB_HOST", "127.0.0.1"),
        "PORT": os.environ.get("TASK41_DB_PORT", "55432"),
        "OPTIONS": {"sslmode": "disable"},
    }
}
