from django.db import models
from django.db.models import Count
from datetime import timedelta
from django.utils import timezone
from rest_framework import status
from rest_framework.generics import ListAPIView
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import is_publication_manager
from .models import (
    CommunityChannel,
    CommunityMessage,
    CommunityMembershipState,
    CommunityChannelReadState,
    MessageReaction,
    MessageReport,
    has_active_membership,
)
from .permissions import IsCommunityMember
from .serializers import (
    CommunityChannelSerializer,
    CommunityMessageSerializer,
    CommunityMessageCreateSerializer,
    ReactionSerializer,
    ReportSerializer,
)


def get_or_create_state(user):
    state, _ = CommunityMembershipState.objects.get_or_create(user=user)
    return state


def ensure_channels():
    CommunityChannel.objects.get_or_create(
        slug="announcements",
        defaults={"name": "Announcements", "kind": CommunityChannel.Kind.ANNOUNCEMENTS, "owner_only_post": True},
    )
    CommunityChannel.objects.get_or_create(
        slug="general",
        defaults={"name": "General", "kind": CommunityChannel.Kind.GENERAL, "owner_only_post": False},
    )


def get_direct_channel(user):
    slug = f"direct-{user.id}"
    channel, _ = CommunityChannel.objects.get_or_create(
        slug=slug,
        defaults={"name": f"Message the creator: {user.display_name or user.email}", "kind": CommunityChannel.Kind.DIRECT, "owner_only_post": False},
    )
    return channel


def channel_queryset_for_user(user):
    ensure_channels()
    channels = CommunityChannel.objects.filter(
        kind__in=(CommunityChannel.Kind.ANNOUNCEMENTS, CommunityChannel.Kind.GENERAL)
    )
    if is_publication_manager(user):
        channels = CommunityChannel.objects.all()
    return channels


def is_channel_allowed(user, channel):
    if is_publication_manager(user):
        return True
    if not has_active_membership(user):
        return False
    if channel.kind == CommunityChannel.Kind.DIRECT:
        return channel.slug == f"direct-{user.id}"
    return True


class CommunityChannelListView(APIView):
    permission_classes = [IsCommunityMember]

    def get(self, request):
        user = request.user
        channels = channel_queryset_for_user(user)
        data = []
        for channel in channels:
            read_state = CommunityChannelReadState.objects.filter(user=user, channel=channel).first()
            last_read = read_state.last_read_message_id if read_state else 0
            unread = channel.messages.filter(id__gt=last_read, deleted_at__isnull=True).count()
            serializer = CommunityChannelSerializer(channel)
            payload = serializer.data
            payload["unread_count"] = unread
            data.append(payload)
        if has_active_membership(user) and not is_publication_manager(user):
            direct = get_direct_channel(user)
            read_state = CommunityChannelReadState.objects.filter(user=user, channel=direct).first()
            last_read = read_state.last_read_message_id if read_state else 0
            unread = direct.messages.filter(id__gt=last_read, deleted_at__isnull=True).count()
            data.append({"id": direct.id, "slug": direct.slug, "name": "Message the creator", "kind": direct.kind, "owner_only_post": False, "unread_count": unread})
        return Response({"results": data})


class CommunityMessageListView(APIView):
    permission_classes = [IsCommunityMember]

    def get(self, request, slug):
        user = request.user
        ensure_channels()
        if slug.startswith("direct-"):
            owner_id = slug.split("-", 1)[1]
            if str(user.id) != owner_id and not is_publication_manager(user):
                return Response({"detail": "You cannot view this conversation."}, status=403)
            channel = CommunityChannel.objects.filter(slug=slug).first()
            if channel is None:
                return Response({"detail": "Conversation not found."}, status=404)
        else:
            channel = CommunityChannel.objects.filter(slug=slug).first()
        if channel is None:
            return Response({"detail": "Channel not found."}, status=404)
        if not is_channel_allowed(user, channel):
            return Response({"detail": "Your pass has ended. Renew to rejoin the community."}, status=403)

        after = request.query_params.get("after")
        before = request.query_params.get("before")
        queryset = channel.messages.select_related("author", "reply_to").prefetch_related("reactions")
        has_more = False
        pinned = []
        if after:
            try:
                after_id = int(after)
            except (TypeError, ValueError):
                return Response({"detail": "Invalid cursor."}, status=400)
            messages = list(queryset.filter(id__gt=after_id).order_by("id")[:100])
        elif before:
            try:
                before_id = int(before)
            except (TypeError, ValueError):
                return Response({"detail": "Invalid cursor."}, status=400)
            older = list(queryset.filter(id__lt=before_id).order_by("-id")[:51])
            has_more = len(older) > 50
            messages = list(reversed(older[:50]))
        else:
            latest = list(queryset.order_by("-id")[:51])
            has_more = len(latest) > 50
            messages = list(reversed(latest[:50]))
            pinned = list(
                channel.messages.filter(pinned=True, deleted_at__isnull=True)
                .select_related("author", "reply_to")
                .prefetch_related("reactions")
                .order_by("-id")[:10]
            )

        context = {"request": request}
        return Response(
            {
                "results": CommunityMessageSerializer(messages, many=True, context=context).data,
                "pinned": CommunityMessageSerializer(pinned, many=True, context=context).data,
                "count": len(messages),
                "has_more": has_more,
            }
        )

    def post(self, request, slug):
        user = request.user
        ensure_channels()
        state = get_or_create_state(user)
        if is_publication_manager(user):
            pass
        else:
            if not has_active_membership(user):
                return Response({"detail": "Your pass has ended. Renew to rejoin the community."}, status=403)
            if state.is_muted():
                return Response({"detail": "You are currently muted in the community."}, status=403)
            if state.removed:
                return Response({"detail": "You have been removed from the community."}, status=403)

        if slug.startswith("direct-"):
            owner_id = slug.split("-", 1)[1]
            if str(user.id) != owner_id and not is_publication_manager(user):
                return Response({"detail": "You cannot post here."}, status=403)
            channel = CommunityChannel.objects.filter(slug=slug).first()
            if channel is None and str(user.id) == owner_id:
                channel = get_direct_channel(user)
            if channel is None:
                return Response({"detail": "Conversation not found."}, status=404)
        else:
            channel = CommunityChannel.objects.filter(slug=slug).first()
        if channel is None:
            return Response({"detail": "Channel not found."}, status=404)
        if not is_channel_allowed(user, channel):
            return Response({"detail": "Your pass has ended. Renew to rejoin the community."}, status=403)

        if channel.owner_only_post and not is_publication_manager(user):
            return Response({"detail": "Only the creator can post in this channel."}, status=403)

        serializer = CommunityMessageCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        body = serializer.validated_data["body"]
        if not body.strip():
            return Response({"detail": "Message cannot be empty."}, status=400)
        if len(body) > 1000:
            return Response({"detail": "Message is too long."}, status=400)

        # Slow mode: seconds between a member's messages, enforced on the server.
        if channel.slow_mode_seconds and not is_publication_manager(user):
            last = CommunityMessage.objects.filter(channel=channel, author=user).order_by("-created_at").first()
            if last is not None:
                elapsed = (timezone.now() - last.created_at).total_seconds()
                if elapsed < channel.slow_mode_seconds:
                    wait = max(1, int(channel.slow_mode_seconds - elapsed))
                    return Response(
                        {"detail": f"Slow mode is on. Please wait {wait} seconds before posting again."},
                        status=429,
                    )

        # Rate limit: 10 messages per minute.
        from django.core.cache import cache

        minute_bucket = timezone.now().replace(second=0, microsecond=0).timestamp()
        rate_key = f"community_rate:{user.id}:{int(minute_bucket)}"
        count = cache.get(rate_key, 0)
        if count >= 10:
            return Response({"detail": "Slow down. Please wait a moment before posting again."}, status=429)
        cache.set(rate_key, count + 1, timeout=60)

        # Duplicate within 30 seconds.
        duplicate_key = f"community_duplicate:{user.id}"
        last_text = cache.get(duplicate_key)
        if last_text == body:
            return Response({"detail": "Please avoid posting the same message repeatedly."}, status=400)
        cache.set(duplicate_key, body, timeout=30)

        reply_to = None
        reply_id = serializer.validated_data.get("reply_to")
        if reply_id:
            try:
                reply_to = CommunityMessage.objects.get(pk=reply_id, channel=channel)
            except CommunityMessage.DoesNotExist:
                reply_to = None

        if "@everyone" in body:
            if not is_publication_manager(user):
                return Response(
                    {"detail": "Only the owner and moderators can use @everyone."}, status=403
                )
            day_key = f"community_everyone:{user.id}:{timezone.now().date().isoformat()}"
            everyone_count = cache.get(day_key, 0)
            if everyone_count >= 3:
                return Response(
                    {"detail": "You have used @everyone three times today. Try again tomorrow."},
                    status=429,
                )
            cache.set(day_key, everyone_count + 1, timeout=86400)

        message = CommunityMessage.objects.create(
            channel=channel,
            author=user,
            body=body,
            reply_to=reply_to,
            direct_thread_user=user if channel.kind == CommunityChannel.Kind.DIRECT else None,
        )

        from apps.core.notifications import notify

        if reply_to is not None and reply_to.author_id and reply_to.author_id != user.id:
            notify(
                reply_to.author,
                "REPLIED",
                f"@{user.username or user.display_name or 'someone'} replied to your message in #{channel.name}.",
                f"/community?channel={channel.slug}",
            )
        mention_ids = serializer.validated_data.get("mentions") or []
        if mention_ids:
            mention_bucket = f"community_mention_rate:{user.id}:{int(timezone.now().timestamp() // 60)}"
            sent_mentions = cache.get(mention_bucket, 0)
            if sent_mentions >= 10:
                return Response(
                    {"detail": "You are mentioning too many people. Please slow down."}, status=429
                )
            cache.set(mention_bucket, sent_mentions + len(mention_ids), timeout=120)
            from django.contrib.auth import get_user_model

            MentionUser = get_user_model()
            for mentioned_id in mention_ids[:15]:
                if mentioned_id == user.id:
                    continue
                mentioned = MentionUser.objects.filter(pk=mentioned_id).first()
                if mentioned is None:
                    continue
                entitled = is_publication_manager(mentioned) or has_active_membership(mentioned)
                if not entitled:
                    continue
                mention_state = CommunityMembershipState.objects.filter(user=mentioned).first()
                if mention_state and (mention_state.removed or mention_state.is_muted()):
                    continue
                notify(
                    mentioned,
                    "MENTIONED",
                    f"@{user.username or user.display_name or 'someone'} mentioned you in #{channel.name}.",
                    f"/community?channel={channel.slug}",
                )
        return Response(
            CommunityMessageSerializer(message, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class CommunityReadView(APIView):
    permission_classes = [IsCommunityMember]

    def post(self, request, slug):
        channel = CommunityChannel.objects.filter(slug=slug).first()
        if channel is None:
            return Response({"detail": "Channel not found."}, status=404)
        if not is_channel_allowed(request.user, channel):
            return Response({"detail": "Access denied."}, status=403)
        last_id = request.data.get("last_message_id")
        if last_id is None:
            last_message = channel.messages.order_by("-id").first()
            last_id = last_message.id if last_message else 0
        state, _ = CommunityChannelReadState.objects.update_or_create(
            user=request.user,
            channel=channel,
            defaults={"last_read_message_id": last_id},
        )
        return Response({"last_read_message_id": state.last_read_message_id})


class CommunityGuidelinesAcceptView(APIView):
    permission_classes = [IsCommunityMember]

    def post(self, request):
        state = get_or_create_state(request.user)
        state.guidelines_accepted_at = timezone.now()
        state.save(update_fields=["guidelines_accepted_at", "updated_at"])
        return Response({"accepted": True})


class CommunityReactionView(APIView):
    permission_classes = [IsCommunityMember]

    def post(self, request, message_id):
        message = CommunityMessage.objects.filter(pk=message_id).first()
        if message is None or message.deleted_at is not None:
            return Response({"detail": "Message not found."}, status=404)
        if not is_channel_allowed(request.user, message.channel):
            return Response({"detail": "Access denied."}, status=403)
        serializer = ReactionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        emoji = serializer.validated_data["emoji"]
        if emoji not in ("👍", "❤️", "👏", "😂"):
            return Response({"detail": "Unsupported reaction."}, status=400)
        reaction, created = MessageReaction.objects.get_or_create(
            message=message, user=request.user, emoji=emoji
        )
        if not created:
            reaction.delete()
            return Response({"removed": True})
        return Response({"added": True})


class CommunityReportView(APIView):
    permission_classes = [IsCommunityMember]

    def post(self, request, message_id):
        message = CommunityMessage.objects.filter(pk=message_id).first()
        if message is None:
            return Response({"detail": "Message not found."}, status=404)
        if not is_channel_allowed(request.user, message.channel):
            return Response({"detail": "Access denied."}, status=403)
        serializer = ReportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        report = MessageReport.objects.create(
            message=message,
            reporter=request.user,
            reason=serializer.validated_data.get("reason", ""),
        )
        return Response({"id": report.id}, status=status.HTTP_201_CREATED)


class CommunityModerationView(APIView):
    permission_classes = [IsAuthenticated]

    def _owner_required(self, request):
        return is_publication_manager(request.user)

    def _can_act_on(self, actor, target):
        from apps.accounts.permissions import is_primary_publication_owner, is_platform_owner

        if is_platform_owner(actor) or is_primary_publication_owner(actor):
            return True
        if target is None:
            return True
        if is_platform_owner(target) or is_publication_manager(target):
            return False
        return True

    def _audit(self, request, action, *, target_user=None, target_message_id=None, detail=""):
        from .extended_views import log_action

        log_action(
            request.user,
            action,
            target_user=target_user,
            target_message_id=target_message_id,
            reason=str(request.data.get("reason", ""))[:300],
            detail=detail,
        )

    def post(self, request, action, message_id=None, user_id=None):
        if not self._owner_required(request):
            return Response({"detail": "Moderator access required."}, status=403)
        from django.contrib.auth import get_user_model

        User = get_user_model()
        if action == "delete" and message_id:
            message = CommunityMessage.objects.filter(pk=message_id).first()
            if message is None:
                return Response({"detail": "Message not found."}, status=404)
            if message.author_id and not self._can_act_on(request.user, message.author):
                return Response(
                    {"detail": "Moderators cannot act on the owner or other moderators."}, status=403
                )
            message.deleted_at = timezone.now()
            message.save(update_fields=["deleted_at"])
            self._audit(
                request,
                "message_deleted",
                target_user=message.author,
                target_message_id=message.id,
                detail=message.body[:1000],
            )
            return Response({"deleted": True})
        if action in ("pin", "unpin") and message_id:
            message = CommunityMessage.objects.filter(pk=message_id).first()
            if message is None:
                return Response({"detail": "Message not found."}, status=404)
            message.pinned = action == "pin"
            message.save(update_fields=["pinned"])
            self._audit(
                request,
                "message_pinned" if action == "pin" else "message_unpinned",
                target_user=message.author,
                target_message_id=message.id,
            )
            return Response({"pinned": message.pinned})
        if action in ("mute", "unmute", "remove", "readmit", "warn") and user_id:
            target = User.objects.filter(pk=user_id).first()
            if target is None:
                return Response({"detail": "Member not found."}, status=404)
            if not self._can_act_on(request.user, target):
                return Response(
                    {"detail": "Moderators cannot act on the owner or other moderators."}, status=403
                )
            state = get_or_create_state(target)
            if action == "mute":
                try:
                    minutes = int(request.data.get("minutes", 60))
                except (TypeError, ValueError):
                    return Response({"detail": "Enter a valid number of minutes."}, status=400)
                if minutes < 1 or minutes > 525600:
                    return Response({"detail": "Mute duration must be between 1 minute and 1 year."}, status=400)
                state.muted_until = timezone.now() + timedelta(minutes=minutes)
                state.save(update_fields=["muted_until", "updated_at"])
                from apps.core.notifications import notify

                notify(
                    target,
                    "MODERATION",
                    f"You are muted in the community for {minutes} minute{'s' if minutes != 1 else ''}.",
                    "/community",
                )
                self._audit(request, "member_muted", target_user=target, detail=f"{minutes} minutes")
                return Response({"muted": True, "muted_until": state.muted_until})
            if action == "unmute":
                state.muted_until = None
                state.save(update_fields=["muted_until", "updated_at"])
                self._audit(request, "member_unmuted", target_user=target)
                return Response({"unmuted": True})
            if action == "remove":
                state.removed = True
                state.save(update_fields=["removed", "updated_at"])
                from apps.core.notifications import notify

                notify(target, "MODERATION", "You have been removed from the community.", "/community")
                self._audit(request, "member_removed", target_user=target)
                return Response({"removed": True})
            if action == "readmit":
                state.removed = False
                state.muted_until = None
                state.save(update_fields=["removed", "muted_until", "updated_at"])
                self._audit(request, "member_readmitted", target_user=target)
                return Response({"readmitted": True})
            if action == "warn":
                reason = str(request.data.get("reason", "")).strip()
                if not reason:
                    return Response({"detail": "Add a short reason for the warning."}, status=400)
                from .models import CommunityWarning
                from apps.core.notifications import notify

                CommunityWarning.objects.create(user=target, issued_by=request.user, reason=reason[:500])
                notify(target, "MODERATION", "A moderator sent you a friendly reminder about the community guidelines.", "/community")
                self._audit(request, "member_warned", target_user=target, detail=reason[:1000])
                return Response({"warned": True})
        return Response({"detail": "Unsupported action."}, status=400)


def get_or_create_state_for_user_id(user_id):
    from django.contrib.auth import get_user_model

    User = get_user_model()
    user = User.objects.get(pk=user_id)
    return get_or_create_state(user)


class CommunityOwnerInboxView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not is_publication_manager(request.user):
            return Response({"detail": "Owner access required."}, status=403)
        threads = CommunityChannel.objects.filter(kind=CommunityChannel.Kind.DIRECT).order_by("-created_at")
        from django.contrib.auth import get_user_model

        User = get_user_model()
        data = []
        for channel in threads:
            last_message = channel.messages.order_by("-id").first()
            read_state = CommunityChannelReadState.objects.filter(user=request.user, channel=channel).first()
            last_read = read_state.last_read_message_id if read_state else 0
            unread = channel.messages.filter(id__gt=last_read, deleted_at__isnull=True).exclude(author=request.user).count()
            member_id = channel.slug.replace("direct-", "")
            member = User.objects.filter(pk=member_id).first() if member_id.isdigit() else None
            data.append(
                {
                    "channel_slug": channel.slug,
                    "member_email": member.email if member else member_id,
                    "member_name": (member.display_name or member.email) if member else member_id,
                    "last_message": (
                        "message removed"
                        if last_message and last_message.deleted_at
                        else (last_message.body if last_message else "")
                    ),
                    "last_message_id": last_message.id if last_message else 0,
                    "last_message_at": last_message.created_at if last_message else channel.created_at,
                    "unread_count": unread,
                }
            )
        data.sort(key=lambda item: item["last_message_id"], reverse=True)
        search = request.query_params.get("search", "").strip().lower()
        if search:
            data = [
                item
                for item in data
                if search in item["member_name"].lower()
                or search in item["member_email"].lower()
                or search in (item["last_message"] or "").lower()
            ]
        resolved_by_slug = {
            channel.slug: channel.owner_resolved
            for channel in CommunityChannel.objects.filter(kind=CommunityChannel.Kind.DIRECT)
        }
        for item in data:
            item["resolved"] = bool(resolved_by_slug.get(item["channel_slug"], False))
        return Response(
            {
                "results": data,
                "unread_threads": sum(1 for item in data if item["unread_count"] > 0),
            }
        )


class CommunityReportsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not is_publication_manager(request.user):
            return Response({"detail": "Owner access required."}, status=403)
        reports = MessageReport.objects.filter(status=MessageReport.Status.OPEN).select_related("message", "reporter")
        data = [
            {
                "id": report.id,
                "message_id": report.message_id,
                "body": report.message.body,
                "reporter": report.reporter.email,
                "reason": report.reason,
                "created_at": report.created_at,
            }
            for report in reports
        ]
        return Response({"results": data})

    def post(self, request, report_id):
        if not is_publication_manager(request.user):
            return Response({"detail": "Owner access required."}, status=403)
        report = MessageReport.objects.filter(pk=report_id).first()
        if report is None:
            return Response({"detail": "Report not found."}, status=404)
        action = request.data.get("action", "dismiss")
        if action == "dismiss":
            report.status = MessageReport.Status.DISMISSED
        elif action == "act":
            report.status = MessageReport.Status.ACTED
            report.message.deleted_at = timezone.now()
            report.message.save(update_fields=["deleted_at"])
        report.save(update_fields=["status"])
        return Response({"status": report.status})


class CommunityMembersView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not is_publication_manager(request.user):
            return Response({"detail": "Owner access required."}, status=403)
        from apps.memberships.models import Membership

        now = timezone.now()
        memberships = Membership.objects.filter(
            status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
            period_start__lte=now,
            period_end__gt=now,
        ).select_related("reader")
        search = request.query_params.get("search", "").strip().lower()
        data = []
        for membership in memberships:
            user = membership.reader
            if search and search not in user.email.lower() and search not in (user.display_name or "").lower():
                continue
            state = CommunityMembershipState.objects.filter(user=user).first()
            from .extended_views import member_activity_payload

            activity = member_activity_payload(user, now)
            data.append(
                {
                    "user_id": user.id,
                    "email": user.email,
                    "display_name": user.display_name,
                    "pass_expires_at": membership.period_end,
                    "muted": bool(state and state.is_muted(now)),
                    "muted_until": state.muted_until if state and state.is_muted(now) else None,
                    "removed": bool(state and state.removed),
                    **activity,
                }
            )
        return Response({"results": data})


class CommunityStatsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not is_publication_manager(request.user):
            return Response({"detail": "Owner access required."}, status=403)
        from apps.memberships.models import Membership

        week_ago = timezone.now() - timedelta(days=7)
        now = timezone.now()
        active_members = Membership.objects.filter(
            status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
            period_end__gt=now,
        ).filter(
            models.Q(period_start__isnull=True) | models.Q(period_start__lte=now)
        ).values("reader_id").distinct().count()
        active_this_week = (
            CommunityMessage.objects.filter(created_at__gte=week_ago, deleted_at__isnull=True)
            .exclude(author__isnull=True)
            .values("author_id")
            .annotate(total=Count("id"))
            .order_by("-total")[:10]
        )
        from django.contrib.auth import get_user_model

        User = get_user_model()
        names = {
            user.id: (user.display_name or user.email)
            for user in User.objects.filter(id__in=[row["author_id"] for row in active_this_week])
        }
        return Response(
            {
                "active_members": active_members,
                "active_members_this_week": len({row["author_id"] for row in active_this_week}),
                "messages_this_week": CommunityMessage.objects.filter(
                    created_at__gte=week_ago, deleted_at__isnull=True
                ).count(),
                "most_active_members": [
                    {"user_id": row["author_id"], "display_name": names.get(row["author_id"], ""), "messages": row["total"]}
                    for row in active_this_week
                ],
                "reports_open": MessageReport.objects.filter(
                    status=MessageReport.Status.OPEN
                ).count(),
                "new_members_this_week": Membership.objects.filter(
                    created_at__gte=week_ago,
                    status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                ).values("reader_id").distinct().count(),
            }
        )


class CommunityStatusView(APIView):
    """Membership and community state for the signed-in reader."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from apps.memberships.models import Membership

        user = request.user
        manager = is_publication_manager(user)
        now = timezone.now()
        membership = (
            Membership.objects.filter(
                reader=user,
                status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                period_end__gt=now,
            )
            .filter(models.Q(period_start__isnull=True) | models.Q(period_start__lte=now))
            .order_by("-period_end")
            .first()
        )
        state = CommunityMembershipState.objects.filter(user=user).first()
        member = manager or membership is not None
        lock_reason = ""
        if not member:
            has_any_pass = Membership.objects.filter(
                reader=user,
                status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                period_end__lte=now,
            ).exists()
            lock_reason = "expired" if has_any_pass else "no_pass"
        elif state and state.removed and not manager:
            lock_reason = "removed"
        elif state and state.is_muted(now) and not manager:
            lock_reason = "muted"
        return Response(
            {
                "is_member": member,
                "is_manager": manager,
                "lock_reason": lock_reason,
                "pass_expires_at": membership.period_end if membership else None,
                "pass_is_complimentary": bool(membership.is_complimentary) if membership else False,
                "guidelines_accepted": bool(state and state.guidelines_accepted_at),
                "muted": bool(state and state.is_muted(now)),
                "muted_until": state.muted_until if state and state.is_muted(now) else None,
                "removed": bool(state and state.removed),
                "warnings": [
                    {"reason": warning.reason, "created_at": warning.created_at}
                    for warning in user.community_warnings.all()[:5]
                ],
            }
        )


class CommunityMessageDeleteView(APIView):
    """Members may delete only their own messages; owners may delete any."""

    permission_classes = [IsCommunityMember]

    def post(self, request, message_id):
        message = CommunityMessage.objects.filter(pk=message_id).first()
        if message is None or message.deleted_at is not None:
            return Response({"detail": "Message not found."}, status=404)
        if not is_channel_allowed(request.user, message.channel):
            return Response({"detail": "Access denied."}, status=403)
        if message.author_id != request.user.id and not is_publication_manager(request.user):
            return Response(
                {"detail": "You can only delete your own messages."},
                status=403,
            )
        message.deleted_at = timezone.now()
        message.save(update_fields=["deleted_at"])
        return Response({"deleted": True})
