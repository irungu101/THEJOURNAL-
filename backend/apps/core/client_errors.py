"""Anonymous client error reporting: one structured log line, rate limited."""
from __future__ import annotations

import json
import logging

from django.core.cache import cache
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .logging_filters import redact_text

logger = logging.getLogger("apps.client_errors")

MAX_BODY_BYTES = 4096
MAX_REPORTS_PER_WINDOW = 5
WINDOW_SECONDS = 60


def _client_key(request) -> str:
    ip = (request.META.get("REMOTE_ADDR") or "unknown").strip()
    return f"client-error:{ip}"


def _clean(value, limit: int) -> str:
    if not isinstance(value, str):
        return ""
    text = " ".join(value.split())[:limit]
    return redact_text(text)


class ClientErrorView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)

    def post(self, request):
        cache_key = _client_key(request)
        count = int(cache.get(cache_key, 0) or 0)
        if count >= MAX_REPORTS_PER_WINDOW:
            return Response(
                {"detail": "Too many error reports. Please wait a moment."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
                headers={"Retry-After": str(WINDOW_SECONDS)},
            )
        raw = request.body or b""
        if len(raw) > MAX_BODY_BYTES:
            return Response(
                {"detail": "The error report is too large."},
                status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            )
        try:
            payload = json.loads(raw.decode("utf-8") or "{}")
        except (UnicodeDecodeError, ValueError):
            return Response(
                {"detail": "The error report could not be read."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not isinstance(payload, dict):
            return Response(
                {"detail": "The error report could not be read."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        message = _clean(payload.get("message"), 300)
        if not message:
            return Response(
                {"detail": "An error message is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        report = {
            "message": message,
            "source": _clean(payload.get("source"), 120),
            "line": _clean(str(payload.get("line", "")), 12),
            "column": _clean(str(payload.get("column", "")), 12),
            "path": _clean(payload.get("path"), 160),
            "stack": _clean(payload.get("stack"), 800),
        }
        logger.warning("client_error %s", json.dumps(report, ensure_ascii=False))
        cache.set(cache_key, count + 1, WINDOW_SECONDS)
        return Response(status=status.HTTP_204_NO_CONTENT)
