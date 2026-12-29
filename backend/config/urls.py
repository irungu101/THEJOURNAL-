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
import re

from django.conf import settings
from django.contrib import admin
from django.http import HttpResponse
from django.urls import include, path, re_path

from apps.core.client_errors import ClientErrorView
from apps.core.contact_views import ContactMessageView
from apps.core.health_views import HealthReadyView
from apps.core.settings_views import PublicSiteSettingsView
from apps.core.verification_views import (
    OrderPassPdfView,
    PublicVerifyView,
    ReceiptPdfView,
    TicketPdfView,
    TicketPngView,
    VerifyQrView,
)
from apps.core.views import (
    FrontendAppView,
    RobotsTxtView,
    SecurityTxtView,
    SitemapView,
)


def health(request):
    """Lightweight health check for Render and uptime monitors (no DB access)."""
    return HttpResponse("ok")


ADMIN_PATH = settings.ADMIN_URL_PATH
FRONTEND_EXCLUDE = (
    rf"(?!api/|{re.escape(ADMIN_PATH)}|static/|assets/|health|sitemap\.xml|robots\.txt)"
)

urlpatterns = [
    path("health", health, name="health"),
    path("health/", health),
    path("health/ready", HealthReadyView.as_view(), name="health-ready"),
    path("health/ready/", HealthReadyView.as_view()),
    path("sitemap.xml", SitemapView.as_view(), name="sitemap"),
    path("robots.txt", RobotsTxtView.as_view(), name="robots"),
    path(".well-known/security.txt", SecurityTxtView.as_view(), name="security-txt"),
    path(f"{ADMIN_PATH}/", admin.site.urls),
    path("api/v1/site/settings/", PublicSiteSettingsView.as_view(), name="site-settings"),
    path("api/v1/client-errors/", ClientErrorView.as_view(), name="client-errors"),
    path("api/v1/contact/", ContactMessageView.as_view(), name="contact-message"),
    path("api/v1/verify/<str:code>/qr/", VerifyQrView.as_view(), name="verify-qr"),
    path("api/v1/verify/<str:code>/", PublicVerifyView.as_view(), name="public-verify"),
    path("api/v1/receipts/<str:reference>/pdf/", ReceiptPdfView.as_view(), name="receipt-pdf"),
    path("api/v1/tickets/<int:pk>/pdf/", TicketPdfView.as_view(), name="ticket-pdf"),
    path("api/v1/tickets/<int:pk>/png/", TicketPngView.as_view(), name="ticket-png"),
    path("api/v1/orders/<int:pk>/pass-pdf/", OrderPassPdfView.as_view(), name="order-pass-pdf"),
    path("api/v1/auth/", include("apps.accounts.urls")),
    path("api/v1/newsletter/", include("apps.studio.newsletter_urls")),
    path("api/v1/payments/", include("apps.memberships.payment_urls")),
    path("api/v1/memberships/", include("apps.memberships.urls")),
    path("api/v1/promotions/", include("apps.promotions.urls")),
    path("api/v1/events/", include("apps.events.urls")),
    path("api/v1/products/", include("apps.products.urls")),
    path("api/v1/shop/", include("apps.products.shop_urls")),
    path("api/v1/studio/", include("apps.studio.urls")),
    path("api/v1/community/", include("apps.community.urls")),
    path("api/v1/notifications/", include("apps.core.notification_urls")),
    path("api/v1/rewards/", include("apps.rewards.urls")),
    path("api/v1/", include("apps.articles.urls")),
    path("api/", include("apps.core.urls")),
    re_path(
        rf"^{FRONTEND_EXCLUDE}.*$",
        FrontendAppView.as_view(),
        name="frontend-app",
    ),
]