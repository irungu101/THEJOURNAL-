import os

from django.conf import settings
from django.db import DatabaseError, connection
from django.http import FileResponse, HttpResponse, HttpResponseNotFound
from django.views import View
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView


class HealthView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        except DatabaseError:
            return Response(
                {
                    "status": "degraded",
                    "database": "unavailable",
                    "api_version": "v1",
                },
                status=503,
            )

        return Response(
            {
                "status": "ok",
                "database": "connected",
                "api_version": "v1",
            }
        )


class FrontendAppView(View):
    """Serve the compiled React application and its SPA fallback."""

    def get(self, request, *args, **kwargs):
        index_path = settings.FRONTEND_DIST_DIR / "index.html"
        if not index_path.is_file():
            return HttpResponseNotFound("Frontend build is not available.")

        response = FileResponse(
            index_path.open("rb"),
            content_type="text/html; charset=utf-8",
        )
        response["Cache-Control"] = "no-cache, no-store, must-revalidate"
        return response

    def head(self, request, *args, **kwargs):
        return self.get(request, *args, **kwargs)
