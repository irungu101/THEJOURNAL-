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
        "selectedWork": settings_obj.selected_work or [],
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
            "selected_work",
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
