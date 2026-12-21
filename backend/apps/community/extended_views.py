import re
from datetime import timedelta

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
    CommunityHouseRules,
    CommunityMembershipState,
    CommunityModerationLog,
    CommunityPoll,
    CommunityPollOption,
    CommunityPollVote,
    CommunitySettings,
    CommunityWarning,
    MemberBadge,
    MessageReaction,
    MessageReport,
    contrast_ratio,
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


def settings_payload(settings):
    preset = THEME_PRESETS.get(settings.theme_preset, THEME_PRESETS["LILAC"])
    accent = settings.custom_accent or preset["accent"]
    return {
        "name": settings.name,
        "tagline": settings.tagline,
        "welcome_message": settings.welcome_message,
        "banner_image_url": settings.banner_image_url,
        "emoji": settings.emoji,
        "theme_preset": settings.theme_preset,
        "custom_accent": settings.custom_accent,
        "theme": {
            "accent": accent,
            "background": preset["background"],
            "surface": preset["surface"],
            "text": preset["text"],
        },
    }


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
        if "welcome_message" in data:
            settings.welcome_message = str(data["welcome_message"]).strip()[:2000]
        if "banner_image_url" in data:
            settings.banner_image_url = str(data["banner_image_url"]).strip()[:500]
        if "emoji" in data:
            settings.emoji = str(data["emoji"]).strip()[:8]
        preset_key = str(data.get("theme_preset", settings.theme_preset)).upper()
        if preset_key not in THEME_PRESETS:
            return Response({"detail": "Choose one of the available themes."}, status=400)
        settings.theme_preset = preset_key
        if "custom_accent" in data:
            custom = str(data["custom_accent"] or "").strip()
            if custom:
                if not re.fullmatch(r"#[0-9A-Fa-f]{6}", custom):
                    return Response({"detail": "Enter a custom color like #6D4AA6."}, status=400)
                preset = THEME_PRESETS[preset_key]
                ratio_bg = contrast_ratio(custom, preset["background"])
                ratio_surface = contrast_ratio(custom, preset["surface"])
                if min(ratio_bg, ratio_surface) < 4.5:
                    suggestion = preset["accent"]
                    return Response(
                        {
                            "detail": (
                                f"That color is hard to read on the {preset_key.title()} theme "
                                f"(contrast {min(ratio_bg, ratio_surface)}:1, needs at least 4.5:1). "
                                f"Try {suggestion} instead."
                            ),
                            "suggested_accent": suggestion,
                        },
                        status=400,
                    )
                settings.custom_accent = custom.upper()
            else:
                settings.custom_accent = ""
        settings.save()
        return Response(settings_payload(settings))


class CommunityHouseRulesView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        return Response({"body": CommunityHouseRules.load().body, "updated_at": CommunityHouseRules.load().updated_at})

    def patch(self, request):
        if not request.user.is_authenticated:
            return Response({"detail": "Sign in to edit house rules."}, status=403)
        if not is_community_owner(request.user):
            return Response({"detail": "Owner access required."}, status=403)
        body = str(request.data.get("body", "")).strip()
        if not body:
            return Response({"detail": "House rules cannot be empty."}, status=400)
        rules = CommunityHouseRules.load()
        rules.body = body[:2000]
        rules.updated_by = request.user
        rules.save()
        return Response({"body": rules.body, "updated_at": rules.updated_at})


def channel_payload(channel):
    return {
        "id": channel.id,
        "slug": channel.slug,
        "name": channel.name,
        "kind": channel.kind,
        "description": channel.description,
        "emoji": channel.emoji,
        "owner_only_post": channel.owner_only_post,
        "slow_mode_seconds": channel.slow_mode_seconds,
        "display_order": channel.display_order,
        "is_archived": channel.is_archived,
    }


class CommunityChannelManageView(APIView):
    permission_classes = (IsAuthenticated,)

    def _require_owner(self, request):
        return is_community_owner(request.user)

    def get(self, request):
        if not self._require_owner(request):
            return Response({"detail": "Owner access required."}, status=403)
        ensure_channels()
        channels = CommunityChannel.objects.exclude(kind=CommunityChannel.Kind.DIRECT).order_by("display_order", "name")
        return Response({"results": [channel_payload(channel) for channel in channels]})

    def post(self, request):
        if not self._require_owner(request):
            return Response({"detail": "Owner access required."}, status=403)
        name = str(request.data.get("name", "")).strip()
        if not name:
            return Response({"detail": "Channel name is required."}, status=400)
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:110] or "channel"
        base_slug = slug
        counter = 2
        while CommunityChannel.objects.filter(slug=slug).exists():
            slug = f"{base_slug}-{counter}"
            counter += 1
        slow_mode = self._slow_mode(request.data.get("slow_mode_seconds", 0))
        channel = CommunityChannel.objects.create(
            slug=slug,
            name=name[:120],
            kind=CommunityChannel.Kind.GENERAL,
            description=str(request.data.get("description", "")).strip()[:2000],
            emoji=str(request.data.get("emoji", "")).strip()[:8],
            owner_only_post=bool(request.data.get("owner_only_post", False)),
            slow_mode_seconds=slow_mode,
            display_order=CommunityChannel.objects.count(),
        )
        log_action(request.user, "channel_created", detail=f"Channel {channel.name} ({channel.slug})")
        return Response(channel_payload(channel), status=status.HTTP_201_CREATED)

    def _slow_mode(self, value):
        try:
            seconds = int(value or 0)
        except (TypeError, ValueError):
            return None
        if seconds < 0 or seconds > 3600:
            return None
        return seconds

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
            slow_mode = self._slow_mode(data["slow_mode_seconds"])
            if slow_mode is None:
                return Response({"detail": "Slow mode must be between 0 and 3600 seconds."}, status=400)
            channel.slow_mode_seconds = slow_mode
        channel.save()
        log_action(request.user, "channel_updated", detail=f"Channel {channel.name} ({channel.slug})")
        return Response(channel_payload(channel))


class CommunityMemberSearchView(APIView):
    permission_classes = [IsCommunityMember]

    def get(self, request):
        query = request.query_params.get("q", "").strip().lower()[:60]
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


def poll_payload(poll, user):
    now = timezone.now()
    closed = poll.is_closed(now)
    vote = CommunityPollVote.objects.filter(poll=poll, user=user).first()
    show_results = closed or vote is not None or is_community_staff(user)
    options = []
    total_votes = 0
    for option in poll.options.all():
        count = CommunityPollVote.objects.filter(option=option).count()
        total_votes += count
        item = {"id": option.id, "text": option.text}
        if show_results:
            item["votes"] = count
        options.append(item)
    return {
        "id": poll.id,
        "channel": poll.channel_id,
        "question": poll.question,
        "closes_at": poll.closes_at,
        "closed": closed,
        "has_voted": vote is not None,
        "voted_option_id": vote.option_id if vote else None,
        "show_results": show_results,
        "total_votes": total_votes if show_results else None,
        "options": options,
        "created_at": poll.created_at,
    }


class CommunityPollView(APIView):
    permission_classes = [IsCommunityMember]

    def get(self, request, slug):
        channel = CommunityChannel.objects.filter(slug=slug).first()
        if channel is None:
            return Response({"detail": "Channel not found."}, status=404)
        polls = CommunityPoll.objects.filter(channel=channel).prefetch_related("options")[:10]
        return Response({"results": [poll_payload(poll, request.user) for poll in polls]})

    def post(self, request, slug):
        if not is_community_staff(request.user):
            return Response({"detail": "Only the owner and moderators can create polls."}, status=403)
        channel = CommunityChannel.objects.filter(slug=slug).first()
        if channel is None:
            return Response({"detail": "Channel not found."}, status=404)
        question = str(request.data.get("question", "")).strip()
        if not question:
            return Response({"detail": "Enter a poll question."}, status=400)
        raw_options = request.data.get("options", [])
        if not isinstance(raw_options, list):
            return Response({"detail": "Provide poll options."}, status=400)
        options = [str(option).strip() for option in raw_options if str(option).strip()]
        if len(options) < 2:
            return Response({"detail": "Add at least two options."}, status=400)
        if len(options) > 5:
            return Response({"detail": "A poll can have up to five options."}, status=400)
        closes_at = None
        raw_close = request.data.get("closes_at")
        if raw_close:
            from django.utils.dateparse import parse_datetime

            closes_at = parse_datetime(str(raw_close))
            if closes_at is None:
                return Response({"detail": "Enter a valid closing time."}, status=400)
            if timezone.is_naive(closes_at):
                closes_at = timezone.make_aware(closes_at, timezone.utc)
            if closes_at <= timezone.now():
                return Response({"detail": "The closing time must be in the future."}, status=400)
        poll = CommunityPoll.objects.create(
            channel=channel, created_by=request.user, question=question[:200], closes_at=closes_at
        )
        for position, text in enumerate(options):
            CommunityPollOption.objects.create(poll=poll, text=text[:120], position=position)
        return Response(poll_payload(poll, request.user), status=status.HTTP_201_CREATED)


class CommunityPollVoteView(APIView):
    permission_classes = [IsCommunityMember]

    def post(self, request, poll_id):
        poll = CommunityPoll.objects.filter(pk=poll_id).select_related("channel").first()
        if poll is None:
            return Response({"detail": "Poll not found."}, status=404)
        if poll.is_closed():
            return Response({"detail": "This poll has closed."}, status=400)
        option_id = request.data.get("option_id")
        option = poll.options.filter(pk=option_id).first()
        if option is None:
            return Response({"detail": "Choose one of the poll options."}, status=400)
        if CommunityPollVote.objects.filter(poll=poll, user=request.user).exists():
            return Response({"detail": "You have already voted in this poll."}, status=400)
        CommunityPollVote.objects.create(poll=poll, option=option, user=request.user)
        return Response(poll_payload(poll, request.user), status=status.HTTP_201_CREATED)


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
                        "actor": row.actor.email if row.actor else "system",
                        "action": row.action,
                        "target_user": row.target_user.email if row.target_user else None,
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


class CommunityWarningsView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if not is_community_staff(request.user):
            return Response({"detail": "Moderator access required."}, status=403)
        warnings = CommunityWarning.objects.select_related("user", "issued_by")
        user_id = request.query_params.get("user")
        if user_id:
            warnings = warnings.filter(user_id=user_id)
        return Response(
            {
                "results": [
                    {
                        "id": warning.id,
                        "user_id": warning.user_id,
                        "user_email": warning.user.email,
                        "reason": warning.reason,
                        "issued_by": warning.issued_by.email if warning.issued_by else None,
                        "created_at": warning.created_at,
                    }
                    for warning in warnings[:200]
                ]
            }
        )


class CommunityBadgeView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        if not is_community_owner(request.user):
            return Response({"detail": "Owner access required."}, status=403)
        User = get_user_model()
        user = User.objects.filter(pk=request.data.get("user_id")).first()
        if user is None:
            return Response({"detail": "Member not found."}, status=404)
        badge = str(request.data.get("badge", MemberBadge.Kind.TOP_READER)).upper()
        if badge != MemberBadge.Kind.TOP_READER:
            return Response({"detail": "Only the Top reader badge can be awarded."}, status=400)
        _, created = MemberBadge.objects.get_or_create(
            user=user, badge=MemberBadge.Kind.TOP_READER, defaults={"awarded_by": request.user}
        )
        if created:
            from apps.core.notifications import notify

            notify(user, "REWARD_RECEIVED", "You were awarded the Top reader badge.", "/community")
            log_action(request.user, "badge_awarded", target_user=user, detail="Top reader badge")
        return Response({"awarded": True, "created": created}, status=201 if created else 200)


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


def member_activity_payload(user, now):
    week_ago = now - timedelta(days=7)
    last_message = CommunityMessage.objects.filter(author=user, deleted_at__isnull=True).order_by("-created_at").first()
    messages_this_week = CommunityMessage.objects.filter(
        author=user, created_at__gte=week_ago, deleted_at__isnull=True
    ).count()
    reactions_received = MessageReaction.objects.filter(
        message__author=user, created_at__gte=week_ago, message__deleted_at__isnull=True
    ).count()
    badges = list(MemberBadge.objects.filter(user=user).values_list("badge", flat=True))
    if is_community_owner(user):
        badges.append(MemberBadge.Kind.CREATOR)
    elif is_community_staff(user):
        badges.append(MemberBadge.Kind.MODERATOR)
    return {
        "messages_this_week": messages_this_week,
        "reactions_received": reactions_received,
        "last_active_at": last_message.created_at if last_message else None,
        "recently_active": bool(last_message and last_message.created_at >= week_ago),
        "badges": sorted(set(badges)),
    }
