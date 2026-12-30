from django.conf import settings
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationOwnerOrSuperuser

from .models import SiteSettings


def _turnstile_site_key():
    from apps.accounts.turnstile import turnstile_enabled, turnstile_site_key

    return turnstile_site_key() if turnstile_enabled() else ""


def public_settings_payload(settings_obj):
    return {
        "siteName": settings_obj.site_name,
        "tagline": settings_obj.tagline,
        "eventsEnabled": settings_obj.events_enabled,
        "shopEnabled": settings_obj.shop_enabled,
        "creatorName": settings_obj.creator_name,
        "creatorBio": settings_obj.creator_bio,
        "headline": settings_obj.homepage_headline,
        "paragraph": settings_obj.homepage_paragraph,
        "featuredSlug": settings_obj.homepage_featured_slug,
        "homepageCategories": settings_obj.homepage_categories or [],
        "selectedWork": settings_obj.selected_work or [],
        "seoTitle": settings_obj.seo_title,
        "seoDescription": settings_obj.seo_description,
        "seoImageUrl": settings_obj.seo_image_url,
        "usdRateKes": float(settings_obj.usd_rate_kes),
        "usdMarkupPercent": float(settings_obj.usd_markup_percent),
        "usdDisplayEnabled": settings_obj.usd_display_enabled,
        "turnstileSiteKey": _turnstile_site_key(),
        "googleEnabled": bool(
            settings.GOOGLE_OAUTH_CLIENT_ID
            and settings.GOOGLE_OAUTH_CLIENT_SECRET
            and settings.GOOGLE_OAUTH_REDIRECT_URI
        ),
        "announcement": {
            "active": settings_obj.announcement_is_active(),
            "text": settings_obj.announcement_text if settings_obj.announcement_is_active() else "",
            "link": settings_obj.announcement_link if settings_obj.announcement_is_active() else "",
        },
    }


class PublicSiteSettingsView(APIView):
    authentication_classes = []
    permission_classes = (AllowAny,)

    def get(self, request):
        response = Response(public_settings_payload(SiteSettings.load()))
        response["Cache-Control"] = "no-store, max-age=0, must-revalidate"
        response["Pragma"] = "no-cache"
        response["Expires"] = "0"
        return response


class SiteSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = SiteSettings
        fields = (
            "site_name",
            "tagline",
            "events_enabled",
            "shop_enabled",
            "announcement_text",
            "announcement_link",
            "announcement_enabled",
            "announcement_end_at",
            "studio_banner_url",
            "homepage_headline",
            "homepage_paragraph",
            "homepage_featured_slug",
            "homepage_categories",
            "selected_work",
            "seo_title",
            "seo_description",
            "seo_image_url",
            "creator_name",
            "creator_bio",
            "owner_notification_email",
            "usd_rate_kes",
            "usd_markup_percent",
            "usd_display_enabled",
            "require_staff_2fa",
            "updated_at",
        )
        read_only_fields = ("updated_at",)

    def validate_usd_rate_kes(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError(
                "Enter a USD rate greater than zero (KES per 1 USD)."
            )
        return value

    def validate_usd_markup_percent(self, value):
        if value is None or value < 0:
            raise serializers.ValidationError("Enter a markup of 0 or more.")
        return value

    def validate_announcement_text(self, value):
        value = (value or "").strip()
        if len(value) > 300:
            raise serializers.ValidationError("Keep the announcement under 300 characters.")
        return value

    def validate_announcement_link(self, value):
        value = (value or "").strip()
        if value and not (
            value.startswith("/")
            or value.startswith("https://")
            or value.startswith("http://")
        ):
            raise serializers.ValidationError("Use a site link or a full https:// link.")
        return value

    def validate_studio_banner_url(self, value):
        value = (value or "").strip()
        if value and not (
            value.startswith("/")
            or value.startswith("https://")
            or value.startswith("http://")
        ):
            raise serializers.ValidationError("Use a full https:// image link or upload a photo.")
        return value

    def validate_creator_name(self, value):
        value = (value or "").strip()
        if len(value) > 120:
            raise serializers.ValidationError("Keep the writer name under 120 characters.")
        return value

    def validate_creator_bio(self, value):
        value = (value or "").strip()
        if len(value) > 600:
            raise serializers.ValidationError("Keep the short bio under 600 characters.")
        return value

    def validate_site_name(self, value):
        value = (value or "").strip()
        if not value:
            raise serializers.ValidationError("Enter a site name.")
        return value

    def validate_selected_work(self, value):
        if value in (None, ""):
            return []
        if not isinstance(value, list):
            raise serializers.ValidationError("Selected work must be a list of items.")
        if len(value) > 6:
            raise serializers.ValidationError("Choose up to 6 selected work items.")
        cleaned = []
        for index, item in enumerate(value):
            if not isinstance(item, dict):
                raise serializers.ValidationError("Each selected work item needs a title and link.")
            title = str(item.get("title") or "").strip()[:120]
            url = str(item.get("url") or item.get("link") or "").strip()[:500]
            description = str(item.get("description") or "").strip()[:300]
            image_url = str(item.get("image_url") or item.get("imageUrl") or "").strip()[:500]
            if not title:
                raise serializers.ValidationError("Each selected work item needs a title.")
            if not url or not (
                url.startswith("/") or url.startswith("https://") or url.startswith("http://")
            ):
                raise serializers.ValidationError(
                    "Each selected work item needs a site link or a full https:// link."
                )
            if image_url and not (
                image_url.startswith("/")
                or image_url.startswith("https://")
                or image_url.startswith("http://")
            ):
                raise serializers.ValidationError(
                    "Use a full https:// image link or upload an image for selected work."
                )
            try:
                order = int(item.get("order", index))
            except (TypeError, ValueError):
                order = index
            cleaned.append(
                {
                    "title": title,
                    "description": description,
                    "url": url,
                    "image_url": image_url,
                    "order": order,
                    "active": bool(item.get("active", True)),
                }
            )
        cleaned.sort(key=lambda entry: entry["order"])
        return cleaned

    def validate_homepage_categories(self, value):
        if value in (None, ""):
            return []
        if not isinstance(value, list) or not all(isinstance(slug, str) for slug in value):
            raise serializers.ValidationError("Choose categories from the list.")
        slugs = [slug.strip() for slug in value if slug.strip()]
        if len(slugs) > 20:
            raise serializers.ValidationError("Choose up to 20 categories.")
        return list(dict.fromkeys(slugs))

    def validate_homepage_featured_slug(self, value):
        value = (value or "").strip()
        if not value:
            return ""
        from apps.articles.models import Article

        if not Article.objects.publicly_accessible().filter(slug=value).exists():
            raise serializers.ValidationError("Choose a published article or leave it on Latest.")
        return value

    def validate_seo_title(self, value):
        value = (value or "").strip()
        if len(value) > 200:
            raise serializers.ValidationError("Keep the default SEO title under 200 characters.")
        return value

    def validate_seo_description(self, value):
        value = (value or "").strip()
        if len(value) > 320:
            raise serializers.ValidationError("Keep the default SEO description under 320 characters.")
        return value

    def validate_seo_image_url(self, value):
        value = (value or "").strip()
        if value and not (
            value.startswith("/") or value.startswith("https://") or value.startswith("http://")
        ):
            raise serializers.ValidationError("Use a full https:// image link or upload an image.")
        return value

    def validate_owner_notification_email(self, value):
        value = (value or "").strip()
        if value and "@" not in value:
            raise serializers.ValidationError("Enter a valid email address.")
        return value


class StudioSiteSettingsView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        return Response(SiteSettingsSerializer(SiteSettings.load()).data)

    def patch(self, request):
        instance = SiteSettings.load()
        if "owner_notification_email" in request.data:
            requested = str(request.data.get("owner_notification_email") or "").strip()
            if requested != instance.owner_notification_email:
                from apps.accounts.step_up import check_step_up

                gate = check_step_up(request)
                if gate is not None:
                    return gate
        serializer = SiteSettingsSerializer(instance, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
