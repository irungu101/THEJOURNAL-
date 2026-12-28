"""Gunicorn configuration for the single Render web service.

Command-line flags in the Render start command override these values.
"""
import os


def _positive_int(name, default):
    try:
        value = int(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default


worker_class = "gthread"
threads = _positive_int("WEB_THREADS", 4)
workers = _positive_int("WEB_CONCURRENCY", 1)
graceful_timeout = 30
keepalive = 5
max_requests = 1000
max_requests_jitter = 100
preload_app = False
loglevel = os.getenv("LOG_LEVEL", "info").lower()
accesslog = "-"
errorlog = "-"
