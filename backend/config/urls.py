"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.2/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.http import HttpResponse
from django.urls import include, path, re_path

from apps.core.views import FrontendAppView, RobotsTxtView, SitemapView


def health(request):
    """Lightweight health check for Render and uptime monitors (no DB access)."""
    return HttpResponse("ok")


urlpatterns = [
    path("health", health, name="health"),
    path("health/", health),
    path("sitemap.xml", SitemapView.as_view(), name="sitemap"),
    path("robots.txt", RobotsTxtView.as_view(), name="robots"),
    path("admin/", admin.site.urls),
    path("api/v1/auth/", include("apps.accounts.urls")),
    path("api/v1/newsletter/", include("apps.studio.newsletter_urls")),
    path("api/v1/payments/", include("apps.memberships.payment_urls")),
    path("api/v1/memberships/", include("apps.memberships.urls")),
    path("api/v1/promotions/", include("apps.promotions.urls")),
    path("api/v1/events/", include("apps.events.urls")),
    path("api/v1/products/", include("apps.products.urls")),
    path("api/v1/studio/", include("apps.studio.urls")),
    path("api/v1/community/", include("apps.community.urls")),
    path("api/v1/", include("apps.articles.urls")),
    path("api/", include("apps.core.urls")),
    re_path(
        r"^(?!api/|admin/|static/|assets/|health|sitemap\.xml|robots\.txt).*$",
        FrontendAppView.as_view(),
        name="frontend-app",
    ),
]