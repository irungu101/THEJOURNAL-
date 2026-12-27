import re
from datetime import timedelta
from urllib.parse import urlparse

from django.contrib.auth import get_user_model
from django.db import models
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import (
    is_platform_owner,
    is_primary_publication_owner,
    is_publication_manager,
)
from .models import (
    THEME_PRESETS,
    CommunityMessage,
    CommunityChannel,
    CommunityMembershipState,
    CommunityModerationLog,
    CommunitySettings,
    MemberBadge,
    MessageReaction,
    MessageReport,
    has_active_membership,
)
from .permissions import IsCommunityMember
from .views import ensure_channels, get_or_create_state


def is_community_owner(user):
    return bool(is_platform_owner(user) or is_primary_publication_owner(user))


def is_community_staff(user):
    return bool(is_publication_manager(user))


def log_action(actor, action, *, target_user=None, target_message_id=None, reason="", detail=""):
    CommunityModerationLog.objects.create(
        actor=actor,
        action=action,
        target_user=target_user,
        target_message_id=target_message_id,
        reason=(reason or "")[:300],
        detail=(detail or "")[:1000],
    )


HEX_COLOUR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
APPEARANCE_DEFAULTS = {
    "background_color": "",
    "background_image_url": "",
    "overlay_opacity": 55,
    "background_position": "CENTER",
    "message_style": "BUBBLE",
}


def settings_payload(settings):
    preset = THEME_PRESETS.get(settings.theme_preset, THEME_PRESETS["LILAC"])
    accent = settings.custom_accent or preset["accent"]
    return {
        "name": settings.name,
        "tagline": settings.tagline,
        "welcome_message": settings.welcome_message,
        "emoji": settings.emoji,
        "theme_preset": settings.theme_preset,
        "theme": {
            "accent": accent,
            "background": preset["background"],
            "surface": preset["surface"],
            "text": preset["text"],
        },
        "appearance": {
            "background_color": settings.chat_background_color,
            "background_image_url": settings.chat_background_image_url,
            "overlay_opacity": settings.chat_overlay_opacity,
            "background_position": settings.chat_background_position,
            "message_style": settings.message_style,
        },
    }


def is_safe_https_url(value):
    if not value:
        return True
    if len(value) > 500 or any(char in value for char in " \t\r\n"):
        return False
    parsed = urlparse(value)
    return parsed.scheme == "https" and bool(parsed.netloc)


class CommunitySettingsView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        return Response(settings_payload(CommunitySettings.load()))

    def patch(self, request):
        if not request.user.is_authenticated:
            return Response({"detail": "Sign in to change community settings."}, status=403)
        if not is_community_owner(request.user):
            return Response({"detail": "Owner access required."}, status=403)
        settings = CommunitySettings.load()
        data = request.data
        if "name" in data:
            name = str(data["name"]).strip()
            if not name:
                return Response({"detail": "Community name cannot be empty."}, status=400)
            settings.name = name[:120]
        if "tagline" in data:
            settings.tagline = str(data["tagline"]).strip()[:200]
        if "banner_image_url" in data:
            return Response({"detail": "Banner images are not available."}, status=400)
        if "custom_accent" in data:
            return Response({"detail": "Custom accent colors are not available."}, status=400)
        if "welcome_message" in data:
            settings.welcome_message = str(data["welcome_message"]).strip()[:2000]
        if "emoji" in data:
            settings.emoji = str(data["emoji"]).strip()[:8]
        preset_key = str(data.get("theme_preset", settings.theme_preset)).upper()
        if preset_key not in THEME_PRESETS:
            return Response({"detail": "Choose one of the available themes."}, status=400)
        settings.theme_preset = preset_key

        appearance = data.get("appearance")
        if appearance is not None and not isinstance(appearance, dict):
            return Response({"detail": "Appearance settings are not valid."}, status=400)
        appearance = appearance or {}
        if data.get("reset_appearance"):
            appearance = dict(APPEARANCE_DEFAULTS)

        if "background_color" in appearance:
            colour = str(appearance["background_color"] or "").strip()
            if colour and not HEX_COLOUR_RE.match(colour):
                return Response(
                    {"detail": "Choose a background colour like #F6F2FB."}, status=400
                )
            settings.chat_background_color = colour.upper()
        if "background_image_url" in appearance:
            image_url = str(appearance["background_image_url"] or "").strip()
            if not is_safe_https_url(image_url):
                return Response(
                    {"detail": "Use a secure https:// image link or upload a photo."},
                    status=400,
                )
            settings.chat_background_image_url = image_url
        if "overlay_opacity" in appearance:
            try:
                opacity = int(appearance["overlay_opacity"])
            except (TypeError, ValueError):
                return Response(
                    {"detail": "Overlay strength must be a number from 0 to 100."}, status=400
                )
            if opacity < 0 or opacity > 100:
                return Response(
                    {"detail": "Overlay strength must be a number from 0 to 100."}, status=400
                )
            settings.chat_overlay_opacity = opacity
        if "background_position" in appearance:
            position = str(appearance["background_position"] or "").upper()
            if position not in ("TOP", "CENTER", "BOTTOM"):
                return Response(
                    {"detail": "Choose top, center or bottom for the image position."},
                    status=400,
                )
            settings.chat_background_position = position
        if "message_style" in appearance:
            style = str(appearance["message_style"] or "").upper()
            if style not in ("BUBBLE", "MINIMAL"):
                return Response({"detail": "Choose bubble or minimal messages."}, status=400)
            settings.message_style = style

        settings.save()
        log_action(request.user, "appearance_updated", detail=f"Community appearance ({settings.theme_preset})")
        return Response(settings_payload(settings))


def channel_payload(channel):
    return {
        "id": channel.id,
        "slug": channel.slug,
        "name": channel.name,
        "kind": channel.kind,
        "description": channel.description,
        "emoji": channel.emoji,
        "owner_only_post": channel.owner_only_post,
        "display_order": channel.display_order,
        "is_archived": channel.is_archived,
    }


class CommunityChannelManageView(APIView):
    permission_classes = (IsAuthenticated,)

    def _require_owner(self, request):
        return is_community_owner(request.user)

    def get(self, request, channel_id=None):
        if not self._require_owner(request):
            return Response({"detail": "Owner access required."}, status=403)
        if channel_id is not None:
            channel = CommunityChannel.objects.filter(pk=channel_id).exclude(kind=CommunityChannel.Kind.DIRECT).first()
            if channel is None:
                return Response({"detail": "Channel not found."}, status=404)
            return Response(channel_payload(channel))
        ensure_channels()
        channels = CommunityChannel.objects.exclude(kind=CommunityChannel.Kind.DIRECT).order_by("display_order", "name")
        return Response({"results": [channel_payload(channel) for channel in channels]})

    def post(self, request, channel_id=None):
        if not self._require_owner(request):
            return Response({"detail": "Owner access required."}, status=403)
        if channel_id is not None:
            return Response({"detail": "Channel details are edited with PATCH."}, status=405)
        name = str(request.data.get("name", "")).strip()
        if not name:
            return Response({"detail": "Channel name is required."}, status=400)
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:110] or "channel"
        base_slug = slug
        counter = 2
        while CommunityChannel.objects.filter(slug=slug).exists():
            slug = f"{base_slug}-{counter}"
            counter += 1
        channel = CommunityChannel.objects.create(
            slug=slug,
            name=name[:120],
            kind=CommunityChannel.Kind.GENERAL,
            description=str(request.data.get("description", "")).strip()[:2000],
            emoji=str(request.data.get("emoji", "")).strip()[:8],
            owner_only_post=bool(request.data.get("owner_only_post", False)),
            display_order=CommunityChannel.objects.count(),
        )
        log_action(request.user, "channel_created", detail=f"Channel {channel.name} ({channel.slug})")
        return Response(channel_payload(channel), status=status.HTTP_201_CREATED)

    def patch(self, request, channel_id):
        if not self._require_owner(request):
            return Response({"detail": "Owner access required."}, status=403)
        channel = CommunityChannel.objects.filter(pk=channel_id).exclude(kind=CommunityChannel.Kind.DIRECT).first()
        if channel is None:
            return Response({"detail": "Channel not found."}, status=404)
        data = request.data
        if "name" in data:
            name = str(data["name"]).strip()
            if not name:
                return Response({"detail": "Channel name cannot be empty."}, status=400)
            channel.name = name[:120]
        if "description" in data:
            channel.description = str(data["description"]).strip()[:2000]
        if "emoji" in data:
            channel.emoji = str(data["emoji"]).strip()[:8]
        if "owner_only_post" in data:
            channel.owner_only_post = bool(data["owner_only_post"])
        if "is_archived" in data:
            channel.is_archived = bool(data["is_archived"])
        if "display_order" in data:
            try:
                channel.display_order = max(0, int(data["display_order"]))
            except (TypeError, ValueError):
                return Response({"detail": "Enter a valid order number."}, status=400)
        if "slow_mode_seconds" in data:
            return Response({"detail": "Slow mode is not available."}, status=400)
        channel.save()
        log_action(request.user, "channel_updated", detail=f"Channel {channel.name} ({channel.slug})")
        return Response(channel_payload(channel))


class CommunityMemberSearchView(APIView):
    permission_classes = [IsCommunityMember]

    def get(self, request):
        from apps.core.query_params import clean_search

        query = clean_search(request, key="q", lower=True)
        if not query:
            return Response({"results": []})
        User = get_user_model()
        from apps.memberships.models import Membership

        now = timezone.now()
        reader_ids = Membership.objects.filter(
            status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
            period_end__gt=now,
        ).filter(
            models.Q(period_start__isnull=True) | models.Q(period_start__lte=now)
        ).values_list("reader_id", flat=True)
        candidates = User.objects.filter(
            models.Q(id__in=reader_ids)
            | models.Q(publication_manager__is_active=True)
            | models.Q(is_superuser=True, is_active=True)
            | models.Q(community_direct_threads__isnull=False)
        ).distinct()
        results = []
        for user in candidates:
            username = user.username or user.display_name
            name = user.display_name or username
            haystack = " ".join(filter(None, [username, name]))
            if query not in haystack.lower():
                continue
            state = CommunityMembershipState.objects.filter(user=user).first()
            if state and (state.removed or state.is_muted(now)):
                continue
            results.append(
                {"id": user.id, "username": username, "display_name": name}
            )
            if len(results) >= 8:
                break
        return Response({"results": results})


class CommunityAuditLogView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if not is_community_owner(request.user):
            return Response({"detail": "Owner access required."}, status=403)
        rows = CommunityModerationLog.objects.select_related("actor", "target_user")[:200]
        return Response(
            {
                "results": [
                    {
                        "id": row.id,
                        "actor": (row.actor.username or row.actor.display_name or "system") if row.actor else "system",
                        "action": row.action,
                        "target_user": (row.target_user.username or row.target_user.display_name) if row.target_user else None,
                        "target_user_id": row.target_user_id,
                        "target_message_id": row.target_message_id,
                        "reason": row.reason,
                        "detail": row.detail,
                        "created_at": row.created_at,
                    }
                    for row in rows
                ]
            }
        )


class CommunityInboxUnreadView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, slug):
        if not is_community_staff(request.user):
            return Response({"detail": "Moderator access required."}, status=403)
        channel = CommunityChannel.objects.filter(slug=slug, kind=CommunityChannel.Kind.DIRECT).first()
        if channel is None:
            return Response({"detail": "Conversation not found."}, status=404)
        last_other = channel.messages.exclude(author=request.user).order_by("-id").first()
        before_id = 0
        if last_other is not None:
            before_id = (
                channel.messages.filter(id__lt=last_other.id)
                .order_by("-id")
                .values_list("id", flat=True)
                .first()
                or 0
            )
        from .models import CommunityChannelReadState

        CommunityChannelReadState.objects.update_or_create(
            user=request.user,
            channel=channel,
            defaults={"last_read_message_id": before_id},
        )
        unread = channel.messages.filter(id__gt=before_id, deleted_at__isnull=True).exclude(author=request.user).count()
        return Response({"unread": True, "unread_count": unread})


class CommunityInboxResolveView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, slug):
        if not is_community_staff(request.user):
            return Response({"detail": "Moderator access required."}, status=403)
        channel = CommunityChannel.objects.filter(slug=slug, kind=CommunityChannel.Kind.DIRECT).first()
        if channel is None:
            return Response({"detail": "Conversation not found."}, status=404)
        channel.owner_resolved = not channel.owner_resolved
        channel.save(update_fields=["owner_resolved"])
        return Response({"resolved": channel.owner_resolved})



