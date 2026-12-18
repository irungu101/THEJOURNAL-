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
        if after:
            queryset = queryset.filter(id__gt=after)
        elif before:
            queryset = queryset.filter(id__lt=before).order_by("-id")[:50]
            queryset = list(reversed(queryset))
        else:
            queryset = queryset.order_by("-id")[:50]
            queryset = list(reversed(queryset))

        if after:
            queryset = list(queryset.order_by("id"))

        serializer = CommunityMessageSerializer(queryset, many=True)
        return Response({"results": serializer.data, "count": len(serializer.data)})

    def post(self, request, slug):
        user = request.user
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

        message = CommunityMessage.objects.create(
            channel=channel,
            author=user,
            body=body,
            reply_to=reply_to,
            direct_thread_user=user if channel.kind == CommunityChannel.Kind.DIRECT else None,
        )
        return Response(CommunityMessageSerializer(message).data, status=status.HTTP_201_CREATED)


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

    def post(self, request, action, message_id=None, user_id=None):
        if not self._owner_required(request):
            return Response({"detail": "Owner access required."}, status=403)
        if action == "delete" and message_id:
            message = CommunityMessage.objects.filter(pk=message_id).first()
            if message is None:
                return Response({"detail": "Message not found."}, status=404)
            message.deleted_at = timezone.now()
            message.save(update_fields=["deleted_at"])
            return Response({"deleted": True})
        if action == "pin" and message_id:
            message = CommunityMessage.objects.filter(pk=message_id).first()
            if message is None:
                return Response({"detail": "Message not found."}, status=404)
            message.pinned = True
            message.save(update_fields=["pinned"])
            return Response({"pinned": True})
        if action == "unpin" and message_id:
            message = CommunityMessage.objects.filter(pk=message_id).first()
            if message is None:
                return Response({"detail": "Message not found."}, status=404)
            message.pinned = False
            message.save(update_fields=["pinned"])
            return Response({"unpinned": True})
        if action == "mute" and user_id:
            state = get_or_create_state_for_user_id(user_id)
            minutes = int(request.data.get("minutes", 60))
            state.muted_until = timezone.now() + timedelta(minutes=minutes)
            state.save(update_fields=["muted_until", "updated_at"])
            return Response({"muted": True})
        if action == "remove" and user_id:
            state = get_or_create_state_for_user_id(user_id)
            state.removed = True
            state.save(update_fields=["removed", "updated_at"])
            return Response({"removed": True})
        if action == "readmit" and user_id:
            state = get_or_create_state_for_user_id(user_id)
            state.removed = False
            state.muted_until = None
            state.save(update_fields=["removed", "muted_until", "updated_at"])
            return Response({"readmitted": True})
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
        data = []
        for channel in threads:
            last_message = channel.messages.order_by("-id").first()
            read_state = CommunityChannelReadState.objects.filter(user=request.user, channel=channel).first()
            last_read = read_state.last_read_message_id if read_state else 0
            unread = channel.messages.filter(id__gt=last_read, deleted_at__isnull=True).count()
            data.append(
                {
                    "channel_slug": channel.slug,
                    "member_email": channel.slug.replace("direct-", ""),
                    "last_message": last_message.body if last_message else "",
                    "unread_count": unread,
                }
            )
        data.sort(key=lambda item: item["unread_count"], reverse=True)
        return Response({"results": data})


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
            data.append(
                {
                    "user_id": user.id,
                    "email": user.email,
                    "display_name": user.display_name,
                    "pass_expires_at": membership.period_end,
                    "muted": bool(state and state.is_muted()),
                    "removed": bool(state and state.removed),
                }
            )
        return Response({"results": data})


class CommunityStatsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not is_publication_manager(request.user):
            return Response({"detail": "Owner access required."}, status=403)
        week_ago = timezone.now() - timedelta(days=7)
        return Response(
            {
                "active_members": CommunityMembershipState.objects.filter(removed=False).count(),
                                "messages_this_week": CommunityMessage.objects.filter(created_at__gte=week_ago).count(),
            }
        )
