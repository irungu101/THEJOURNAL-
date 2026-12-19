import html
import os
import re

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


PAGE_META = {
    "/": (
        "The Journal — A space for the in-between",
        "Thoughtful writing and good conversation, gathered in one place.",
    ),
    "/articles": ("Articles — The Journal", "Read the latest stories and essays from The Journal."),
    "/membership": (
        "Membership — The Journal",
        "Get a one-time membership pass for every paid story and the members' community.",
    ),
    "/community": (
        "Community — The Journal",
        "A members-only space to talk with the writer and other readers.",
    ),
    "/events": ("Events — The Journal", "Events and gatherings from The Journal."),
    "/products": ("Products — The Journal", "Books and products from The Journal."),
    "/offers": ("Offers — The Journal", "Current offers from The Journal."),
    "/about": ("About — The Journal", "About The Journal and the writer behind it."),
}

ARTICLE_PATH_RE = re.compile(r"^/articles/([^/]+)/?$")


def _absolute_url(value, base):
    if not value:
        return ""
    if value.startswith("http://") or value.startswith("https://"):
        return value
    if value.startswith("/"):
        return f"{base}{value}"
    return ""


def _page_meta(request):
    """Title and description for server-rendered head tags.

    For articles only public metadata is used: title, cover image and excerpt.
    The paid body is never read or rendered here.
    """
    base = settings.FRONTEND_URL.rstrip("/")
    path = request.path or "/"
    title, description = PAGE_META.get(
        path.rstrip("/") or "/",
        ("The Journal — A space for the in-between", "Thoughtful writing and good conversation, gathered in one place."),
    )
    image = ""
    url = f"{base}{path}"
    match = ARTICLE_PATH_RE.match(path)
    if match:
        try:
            from apps.articles.models import Article

            slug = match.group(1)
            article = Article.objects.published().filter(slug=slug).first()
        except Exception:
            article = None
        if article is not None:
            title = article.seo_title or article.title
            summary = (article.seo_description or article.subtitle or "").strip()
            description = summary[:200] or f"Read {article.title} in The Journal."
            image = _absolute_url(article.featured_image_url, base)
            url = f"{base}/articles/{article.slug}"
    return title, description, image, url


def _render_index_html(template, request):
    title, description, image, url = _page_meta(request)
    safe_title = html.escape(title, quote=True)
    safe_description = html.escape(description, quote=True)
    safe_url = html.escape(url, quote=True)
    rendered = template.replace(
        "<title>The Journal — A space for the in-between</title>",
        f"<title>{safe_title}</title>",
    )
    rendered = rendered.replace(
        'content="Thoughtful writing and good conversation, gathered in one place."',
        f'content="{safe_description}"',
        1,
    )
    tags = [
        f'<meta property="og:title" content="{safe_title}" />',
        f'<meta property="og:description" content="{safe_description}" />',
        f'<meta property="og:url" content="{safe_url}" />',
        '<meta property="og:type" content="article" />',
        f'<meta name="twitter:title" content="{safe_title}" />',
        f'<meta name="twitter:description" content="{safe_description}" />',
    ]
    if image:
        safe_image = html.escape(image, quote=True)
        tags.append(f'<meta property="og:image" content="{safe_image}" />')
        tags.append('<meta name="twitter:card" content="summary_large_image" />')
        tags.append(f'<meta name="twitter:image" content="{safe_image}" />')
    else:
        tags.append('<meta name="twitter:card" content="summary" />')
    if "</head>" in rendered:
        rendered = rendered.replace("</head>", "    " + "\n    ".join(tags) + "\n  </head>", 1)
    return rendered


class FrontendAppView(View):
    """Serve the compiled React application and its SPA fallback."""

    def get(self, request, *args, **kwargs):
        index_path = settings.FRONTEND_DIST_DIR / "index.html"
        if not index_path.is_file():
            return HttpResponseNotFound("Frontend build is not available.")

        template = index_path.read_text(encoding="utf-8")
        rendered = _render_index_html(template, request)
        response = HttpResponse(rendered, content_type="text/html; charset=utf-8")
        response["Cache-Control"] = "no-cache, no-store, must-revalidate"
        return response

    def head(self, request, *args, **kwargs):
        return self.get(request, *args, **kwargs)
