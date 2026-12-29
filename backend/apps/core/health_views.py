"""Readiness probe: checks the database with a short timeout. Never cached."""
from __future__ import annotations

import time

from django.db import connection
from django.http import JsonResponse
from django.views import View


class HealthReadyView(View):
    http_method_names = ["get", "head"]

    def get(self, request):
        started = time.perf_counter()
        healthy = True
        try:
            with connection.cursor() as cursor:
                if connection.vendor == "postgresql":
                    cursor.execute("SET statement_timeout = 2000")
                cursor.execute("SELECT 1")
                cursor.fetchone()
                if connection.vendor == "postgresql":
                    cursor.execute("SET statement_timeout = 0")
        except Exception:
            healthy = False
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        response = JsonResponse(
            {"status": "ok" if healthy else "unavailable", "elapsed_ms": elapsed_ms},
            status=200 if healthy else 503,
        )
        response["Cache-Control"] = "no-store, max-age=0, must-revalidate"
        response["Pragma"] = "no-cache"
        response["Expires"] = "0"
        return response
