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

        from apps.core.models import SiteSettings
        from django.utils import timezone
        site_settings = SiteSettings.load()
        base = settings.FRONTEND_URL.rstrip("/")
        urls = [
            (f"{base}/", "1.0"),
            (f"{base}/articles", "0.9"),
            (f"{base}/membership", "0.7"),
            (f"{base}/offers", "0.6"),
            (f"{base}/about", "0.5"),
            (f"{base}/community", "0.4"),
        ]
        if site_settings.events_enabled:
            urls.append((f"{base}/events", "0.6"))
        if site_settings.shop_enabled:
            urls.append((f"{base}/products", "0.6"))
        articles = Article.objects.publicly_accessible().only("slug", "updated_at")
        lines = [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
        ]
        for loc, priority in urls:
            lines.append(f"<url><loc>{html.escape(loc)}</loc><priority>{priority}</priority></url>")
        for article in articles:
            loc = f"{base}/articles/{article.slug}"
            lastmod = article.updated_at.astimezone(dt_timezone.utc).strftime("%Y-%m-%d")
            lines.append(
                f"<url><loc>{html.escape(loc)}</loc><lastmod>{lastmod}</lastmod><priority>0.8</priority></url>"
            )
        if site_settings.shop_enabled:
            from apps.products.models import Product

            for product in Product.objects.filter(status=Product.Status.PUBLISHED).only(
                "slug", "name", "cover_image_url"
            ):
                loc = html.escape(f"{base}/products/{product.slug}")
                image = ""
                if product.cover_image_url:
                    image = (
                        "<image:image><image:loc>"
                        + html.escape(product.cover_image_url)
                        + "</image:loc></image:image>"
                    )
                lines.append(
                    f"<url><loc>{loc}</loc><priority>0.5</priority>{image}</url>"
                )
        if site_settings.events_enabled:
            from apps.events.models import Event

            for event in Event.objects.filter(
                status=Event.Status.PUBLISHED,
                start_at__gte=timezone.now(),
            ).only("slug"):
                loc = html.escape(f"{base}/events/{event.slug}")
                lines.append(f"<url><loc>{loc}</loc><priority>0.5</priority></url>")
        lines.append("</urlset>")
        return HttpResponse("\n".join(lines), content_type="application/xml")


class SecurityTxtView(View):
    def get(self, request):
        from datetime import timedelta
        from django.utils import timezone
        from apps.core.models import SiteSettings

        site_settings = SiteSettings.load()
        email = (
            (site_settings.owner_notification_email or "").strip()
            or (settings.DEFAULT_FROM_EMAIL or "").strip()
            or "security@example.com"
        )
        expires = (timezone.now() + timedelta(days=365)).strftime("%Y-%m-%dT%H:%M:%SZ")
        body = "\n".join(
            [
                f"Contact: mailto:{email}",
                "Preferred-Languages: en",
                "Canonical: " + settings.FRONTEND_URL.rstrip("/") + "/.well-known/security.txt",
                f"Expires: {expires}",
                "",
            ]
        )
        response = HttpResponse(body, content_type="text/plain; charset=utf-8")
        response["Cache-Control"] = "public, max-age=3600"
        return response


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
                "Disallow: /cart",
                "Disallow: /checkout",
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
PRODUCT_PATH_RE = re.compile(r"^/products/([^/]+)/?$")
EVENT_PATH_RE = re.compile(r"^/events/([^/]+)/?$")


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
    clean_path = path.rstrip("/") or "/"
    site_settings = None
    try:
        from apps.core.models import SiteSettings

        site_settings = SiteSettings.load()
    except Exception:
        site_settings = None
    seo_title = (getattr(site_settings, "seo_title", "") or "").strip()
    seo_description = (getattr(site_settings, "seo_description", "") or "").strip()
    seo_image = (getattr(site_settings, "seo_image_url", "") or "").strip()
    title, description = PAGE_META.get(
        clean_path,
        ("The Journal — A space for the in-between", "Thoughtful writing and good conversation, gathered in one place."),
    )
    if clean_path not in PAGE_META or clean_path == "/":
        if seo_title:
            title = seo_title
        if seo_description:
            description = seo_description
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
            image = _absolute_url(
                getattr(article, "seo_image_url", "") or article.featured_image_url, base
            )
            url = f"{base}/articles/{article.slug}"
    product_match = PRODUCT_PATH_RE.match(path)
    if product_match:
        try:
            from apps.core.models import SiteSettings
            from apps.products.models import Product

            product = None
            if SiteSettings.load().shop_enabled:
                product = Product.objects.filter(
                    status=Product.Status.PUBLISHED, slug=product_match.group(1)
                ).first()
        except Exception:
            product = None
        if product is not None:
            title = f"{product.name} — The Journal"
            description = (
                product.short_description or product.full_description or f"Buy {product.name} from The Journal."
            )[:200]
            image = _absolute_url(product.cover_image_url, base)
            url = f"{base}/products/{product.slug}"
    event_match = EVENT_PATH_RE.match(path)
    if event_match:
        try:
            from apps.core.models import SiteSettings
            from apps.events.models import Event

            event = None
            if SiteSettings.load().events_enabled:
                event = Event.objects.filter(
                    status=Event.Status.PUBLISHED, slug=event_match.group(1)
                ).first()
        except Exception:
            event = None
        if event is not None:
            title = f"{event.title} — The Journal"
            description = (event.description or f"{event.title} from The Journal.")[:200]
            image = _absolute_url(event.cover_image_url, base)
            url = f"{base}/events/{event.slug}"
    if not image and seo_image:
        image = _absolute_url(seo_image, base)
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
