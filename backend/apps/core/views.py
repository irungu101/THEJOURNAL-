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


class SitemapView(View):
    """Public page and article-title listing. Never includes paid article bodies."""

    def get(self, request):
        from datetime import timezone as dt_timezone
        from apps.articles.models import Article

        base = settings.FRONTEND_URL.rstrip("/")
        urls = [
            (f"{base}/", "1.0"),
            (f"{base}/articles", "0.9"),
            (f"{base}/membership", "0.7"),
            (f"{base}/events", "0.6"),
            (f"{base}/products", "0.6"),
            (f"{base}/offers", "0.6"),
            (f"{base}/about", "0.5"),
            (f"{base}/community", "0.4"),
        ]
        articles = Article.objects.publicly_accessible().only("slug", "updated_at")
        lines = [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ]
        for loc, priority in urls:
            lines.append(f"<url><loc>{loc}</loc><priority>{priority}</priority></url>")
        for article in articles:
            loc = f"{base}/articles/{article.slug}"
            lastmod = article.updated_at.astimezone(dt_timezone.utc).strftime("%Y-%m-%d")
            lines.append(
                f"<url><loc>{loc}</loc><lastmod>{lastmod}</lastmod><priority>0.8</priority></url>"
            )
        lines.append("</urlset>")
        return HttpResponse("\n".join(lines), content_type="application/xml")


class RobotsTxtView(View):
    def get(self, request):
        base = settings.FRONTEND_URL.rstrip("/")
        body = "\n".join(
            [
                "User-agent: *",
                "Disallow: /studio",
                "Disallow: /community",
                "Disallow: /api/",
                "Disallow: /admin/",
                "Disallow: /account",
                "Allow: /",
                f"Sitemap: {base}/sitemap.xml",
                "",
            ]
        )
        return HttpResponse(body, content_type="text/plain")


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
