"""Versioned server-side caching for public, non-personalised GET responses."""
from __future__ import annotations

import hashlib
import json
import logging
from urllib.parse import urlencode

from django.core.cache import cache
from django.http import HttpResponseNotModified
from rest_framework.response import Response

logger = logging.getLogger(__name__)

PUBLIC_CACHE_TTL = 45


def _version_key(group):
    return f"public-cache-version:{group}"


def get_cache_version(group):
    return int(cache.get(_version_key(group), 0) or 0)


def bump_public_cache_version(group):
    try:
        cache.set(
            _version_key(group),
            get_cache_version(group) + 1,
            timeout=None,
        )
    except Exception:
        logger.warning("Could not bump public cache version for %s", group)


def public_cache_key(group, request):
    query = getattr(request, "query_params", request.GET)
    pairs = []
    for key in sorted(query.keys()):
        for value in query.getlist(key):
            pairs.append((key, value))
    canonical = f"{request.path}?{urlencode(pairs)}"
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    return f"public:{group}:v{get_cache_version(group)}:{digest}"


def get_cached_public(group, request):
    try:
        return cache.get(public_cache_key(group, request))
    except Exception:
        logger.warning("Could not read public cache for %s", group)
        return None


def set_cached_public(group, request, data, timeout=PUBLIC_CACHE_TTL):
    try:
        cache.set(public_cache_key(group, request), data, timeout=timeout)
    except Exception:
        logger.warning("Could not write public cache for %s", group)


def _etag_for_data(data):
    payload = json.dumps(data, sort_keys=True, default=str, separators=(",", ":"))
    return '"' + hashlib.sha256(payload.encode("utf-8")).hexdigest() + '"'


def mark_public_response(request, response):
    """Add a deterministic ETag and ``Cache-Control: no-cache``; handle 304."""
    etag = _etag_for_data(response.data)
    if_none_match = request.META.get("HTTP_IF_NONE_MATCH", "")
    candidates = [item.strip() for item in if_none_match.split(",") if item.strip()]
    if "*" in candidates or etag in candidates:
        not_modified = HttpResponseNotModified()
        not_modified["ETag"] = etag
        not_modified["Cache-Control"] = "no-cache"
        not_modified._allow_public_no_cache = True
        return not_modified
    response["ETag"] = etag
    response["Cache-Control"] = "no-cache"
    response._allow_public_no_cache = True
    return response


class PublicCacheListMixin:
    """Cache a public list response keyed by path and ordered query params."""

    public_cache_group = None
    public_cache_timeout = PUBLIC_CACHE_TTL

    def list(self, request, *args, **kwargs):
        group = self.public_cache_group
        cached = get_cached_public(group, request)
        if cached is not None:
            return mark_public_response(request, Response(cached))
        response = super().list(request, *args, **kwargs)
        if response.status_code == 200:
            set_cached_public(
                group,
                request,
                response.data,
                timeout=self.public_cache_timeout,
            )
            return mark_public_response(request, response)
        return response


class PublicCacheRetrieveMixin:
    """Cache a public detail response without ever caching per-user data."""

    public_cache_group = None
    public_cache_timeout = PUBLIC_CACHE_TTL

    def retrieve(self, request, *args, **kwargs):
        group = self.public_cache_group
        cached = get_cached_public(group, request)
        if cached is not None:
            return mark_public_response(request, Response(cached))
        response = super().retrieve(request, *args, **kwargs)
        if response.status_code == 200:
            set_cached_public(
                group,
                request,
                response.data,
                timeout=self.public_cache_timeout,
            )
            return mark_public_response(request, response)
        return response
