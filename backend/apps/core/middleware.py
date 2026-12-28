"""Delivery headers, static caching/compression and security headers."""
from __future__ import annotations

import gzip
import logging
import threading
from pathlib import Path

from django.conf import settings
from django.db import InterfaceError, OperationalError
from django.http import HttpResponse, JsonResponse

logger = logging.getLogger(__name__)

try:  # Optional brotli support (installed through whitenoise[brotli]).
    import brotli
except Exception:  # pragma: no cover - fallback to gzip
    brotli = None

COMPRESSIBLE_TYPES = {
    "application/javascript",
    "application/json",
    "application/manifest+json",
    "application/xml",
    "image/svg+xml",
    "text/css",
    "text/html",
    "text/javascript",
    "text/plain",
    "text/xml",
}


class ServiceUnavailableMiddleware:
    """Turn database overload/outage errors into a calm retryable 503."""

    RETRY_AFTER_SECONDS = 5

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        try:
            return self.get_response(request)
        except (OperationalError, InterfaceError):
            logger.exception("Database unavailable while handling %s", request.path)
            response = JsonResponse(
                {
                    "detail": (
                        "The service is busy right now. Please try again in a "
                        "moment. Your work was saved where possible."
                    ),
                    "retry_after": self.RETRY_AFTER_SECONDS,
                },
                status=503,
            )
            response["Retry-After"] = str(self.RETRY_AFTER_SECONDS)
            return response


class DeliverySecurityMiddleware:
    """Add caching, compression and security headers to every response."""

    MAX_ASSET_ENTRIES = 48

    def __init__(self, get_response):
        self.get_response = get_response
        self._asset_cache = {}
        # Threaded workers (gthread) share this dict across threads.
        self._asset_cache_lock = threading.Lock()

    def _cache_get(self, key):
        with self._asset_cache_lock:
            return self._asset_cache.get(key)

    def _cache_put(self, key, value):
        with self._asset_cache_lock:
            while len(self._asset_cache) >= self.MAX_ASSET_ENTRIES:
                self._asset_cache.pop(next(iter(self._asset_cache)))
            self._asset_cache[key] = value

    def __call__(self, request):
        response = self.get_response(request)
        response = self._compress(request, response)
        self._headers(request, response)
        return response

    def _asset_body(self, request, response):
        if not response.streaming:
            return response.content, None
        if not request.path.startswith("/assets/"):
            return None, None
        path = (Path(settings.FRONTEND_DIST_DIR) / request.path.lstrip("/")).resolve()
        try:
            path.relative_to(Path(settings.FRONTEND_DIST_DIR).resolve())
        except ValueError:
            return None, None
        try:
            stat = path.stat()
        except OSError:
            return None, None
        key = (str(path), stat.st_mtime_ns)
        cached = self._cache_get(key)
        if cached is None:
            cached = b"".join(response.streaming_content)
            response.close()
            self._cache_put(key, cached)
        return cached, response

    def _compress(self, request, response):
        if response.has_header("Content-Encoding"):
            return response
        if response.status_code not in (200, 201):
            return response
        content_type = response.get("Content-Type", "").split(";")[0].strip().lower()
        if content_type not in COMPRESSIBLE_TYPES:
            return response
        accepted = request.META.get("HTTP_ACCEPT_ENCODING", "")
        encoding = "br" if ("br" in accepted and brotli is not None) else (
            "gzip" if "gzip" in accepted else ""
        )
        if not encoding:
            return response
        if response.streaming:
            path = (Path(settings.FRONTEND_DIST_DIR) / request.path.lstrip("/")).resolve()
            try:
                path.relative_to(Path(settings.FRONTEND_DIST_DIR).resolve())
            except ValueError:
                return response
            if not request.path.startswith("/assets/"):
                return response
            try:
                stat = path.stat()
            except OSError:
                return response
            cache_key = (str(path), stat.st_mtime_ns, encoding)
            compressed = self._cache_get(cache_key)
            if compressed is None:
                body = b"".join(response.streaming_content)
                response.close()
                if len(body) < 500:
                    return HttpResponse(
                        body,
                        status=response.status_code,
                        content_type=response.get("Content-Type"),
                    )
                compressed = (
                    brotli.compress(body) if encoding == "br" else gzip.compress(body)
                )
                self._cache_put(cache_key, compressed)
            new_response = HttpResponse(
                compressed,
                status=response.status_code,
                content_type=response.get("Content-Type"),
            )
            for header, value in response.items():
                if header.lower() not in (
                    "content-length",
                    "content-encoding",
                    "transfer-encoding",
                ):
                    new_response[header] = value
            new_response["Content-Encoding"] = encoding
            new_response["Content-Length"] = str(len(compressed))
            new_response["Vary"] = "Accept-Encoding"
            return new_response
        body = response.content
        if len(body) < 500:
            return response
        compressed = brotli.compress(body) if encoding == "br" else gzip.compress(body)
        response.content = compressed
        response["Content-Encoding"] = encoding
        response["Content-Length"] = str(len(compressed))
        response["Vary"] = "Accept-Encoding"
        return response

    def _headers(self, request, response):
        response["X-Content-Type-Options"] = "nosniff"
        response["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response["Permissions-Policy"] = (
            "camera=(self), microphone=(), geolocation=(), payment=(self)"
        )
        response["Cross-Origin-Opener-Policy"] = "same-origin-allow-popups"
        response["X-Frame-Options"] = "DENY"
        csp = getattr(settings, "CONTENT_SECURITY_POLICY", "")
        if csp:
            if getattr(settings, "CSP_ENFORCE", False):
                response["Content-Security-Policy"] = csp
                if "Content-Security-Policy-Report-Only" in response:
                    del response["Content-Security-Policy-Report-Only"]
            else:
                response["Content-Security-Policy-Report-Only"] = csp
                if "Content-Security-Policy" in response:
                    del response["Content-Security-Policy"]

        path = request.path or "/"
        if path.startswith("/assets/") and response.status_code == 200:
            response["Cache-Control"] = "public, max-age=31536000, immutable"
        elif path.startswith("/api/") and getattr(
            response, "_allow_public_no_cache", False
        ):
            # Public, non-personal JSON may be stored by the browser, but it
            # must be revalidated with the ETag before each reuse.
            response["Cache-Control"] = "no-cache"
            response["Pragma"] = "no-cache"
            response["Expires"] = "0"
        elif path.startswith("/api/"):
            response["Cache-Control"] = "no-store, max-age=0, must-revalidate"
            response["Pragma"] = "no-cache"
            response["Expires"] = "0"
        elif response.get("Content-Type", "").startswith("text/html"):
            response["Cache-Control"] = "no-cache, no-store, must-revalidate"
