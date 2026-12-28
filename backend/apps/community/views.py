from django.db import IntegrityError, models
from django.db.models import Count, Exists, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from datetime import timedelta
from django.utils import timezone
from rest_framework import status
from rest_framework.generics import ListAPIView
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import is_publication_manager
from apps.core.query_params import clean_search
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
    existing = set(
        CommunityChannel.objects.filter(
            slug__in=("announcements", "general")
        ).values_list("slug", flat=True)
    )
    if "announcements" not in existing:
        CommunityChannel.objects.get_or_create(
            slug="announcements",
            defaults={"name": "Announcements", "kind": CommunityChannel.Kind.ANNOUNCEMENTS, "owner_only_post": True},
        )
    if "general" not in existing:
        CommunityChannel.objects.get_or_create(
            slug="general",
            defaults={"name": "General", "kind": CommunityChannel.Kind.GENERAL, "owner_only_post": False},
        )


def get_direct_channel(user):
    slug = f"direct-{user.id}"
    channel = CommunityChannel.objects.filter(slug=slug).first()
    if channel is not None:
        return channel
    try:
        return CommunityChannel.objects.create(
            slug=slug,
            name=f"Message the creator: {user.username or user.display_name or 'Reader'}",
            kind=CommunityChannel.Kind.DIRECT,
            owner_only_post=False,
        )
    except IntegrityError:
        return CommunityChannel.objects.get(slug=slug)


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
        is_manager = is_publication_manager(user)
        # IsCommunityMember already verified an active pass for non-managers.
        active_member = True
        last_read_subquery = CommunityChannelReadState.objects.filter(
            user=user, channel=OuterRef("pk")
        ).values("last_read_message_id")[:1]
        channels = (
            channel_queryset_for_user(user)
            .annotate(
                last_read_id=Coalesce(
                    Subquery(last_read_subquery, output_field=models.BigIntegerField()),
                    Value(0),
                )
            )
            .annotate(
                unread_count=Count(
                    "messages",
                    filter=Q(
                        messages__id__gt=models.F("last_read_id"),
                        messages__deleted_at__isnull=True,
                    ),
                )
            )
        )
        data = [CommunityChannelSerializer(channel).data for channel in channels]
        if active_member and not is_manager:
            direct = get_direct_channel(user)
            direct_payload = (
                CommunityChannel.objects.filter(pk=direct.pk)
                .annotate(
                    last_read_id=Coalesce(
                        Subquery(
                            last_read_subquery,
                            output_field=models.BigIntegerField(),
                        ),
                        Value(0),
                    )
                )
                .annotate(
                    unread_count=Count(
                        "messages",
                        filter=Q(
                            messages__id__gt=models.F("last_read_id"),
                            messages__deleted_at__isnull=True,
                        ),
                    )
                )
                .first()
            )
            data.append({"id": direct.id, "slug": direct.slug, "name": "Message the creator", "kind": direct.kind, "description": direct.description, "emoji": direct.emoji, "owner_only_post": False, "display_order": direct.display_order, "is_archived": False, "unread_count": direct_payload.unread_count if direct_payload else 0})
        return Response({"results": data})


class CommunityMessageListView(APIView):
    permission_classes = [IsCommunityMember]

    def get(self, request, slug):
        user = request.user
        from apps.memberships.models import Membership

        now = timezone.now()
        active_memberships = Membership.objects.filter(
            reader=user,
            status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
            period_end__gt=now,
        ).filter(Q(period_start__isnull=True) | Q(period_start__lte=now))
        channels = CommunityChannel.objects.annotate(
            _has_active_membership=Exists(active_memberships),
            _has_pinned=Exists(
                CommunityMessage.objects.filter(
                    channel=OuterRef("pk"), pinned=True, deleted_at__isnull=True
                )
            ),
        )
        if slug.startswith("direct-"):
            owner_id = slug.split("-", 1)[1]
            if str(user.id) != owner_id and not is_publication_manager(user):
                return Response({"detail": "You cannot view this conversation."}, status=403)
            channel = channels.filter(slug=slug).first()
            if channel is None:
                return Response({"detail": "Conversation not found."}, status=404)
        else:
            channel = channels.filter(slug=slug).first()
            if channel is None:
                ensure_channels()
                channel = channels.filter(slug=slug).first()
        if channel is None:
            return Response({"detail": "Channel not found."}, status=404)
        if not is_publication_manager(user):
            if not channel._has_active_membership or (
                channel.kind == CommunityChannel.Kind.DIRECT
                and channel.slug != f"direct-{user.id}"
            ):
                return Response({"detail": "Your pass has ended. Renew to rejoin the community."}, status=403)

        after = request.query_params.get("after")
        before = request.query_params.get("before")
        queryset = channel.messages.select_related(
            "author__publication_manager", "reply_to"
        ).prefetch_related("reactions")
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
            if channel._has_pinned:
                pinned = list(
                    channel.messages.filter(pinned=True, deleted_at__isnull=True)
                    .select_related("author__publication_manager", "reply_to")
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

        # Rate limit: 10 messages per minute.
        from apps.core.caching import get_rate_limit_cache

        cache = get_rate_limit_cache()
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

        is_new_private_thread = bool(
            channel.kind == CommunityChannel.Kind.DIRECT
            and not is_publication_manager(user)
            and not CommunityMessage.objects.filter(channel=channel, author=user).exists()
        )
        message = CommunityMessage.objects.create(
            channel=channel,
            author=user,
            body=body,
            reply_to=reply_to,
            direct_thread_user=user if channel.kind == CommunityChannel.Kind.DIRECT else None,
        )

        from apps.core.notifications import notify

        if is_new_private_thread:
            from apps.accounts.models import PublicationManager

            handle = user.username or user.display_name or 'A member'
            for manager in PublicationManager.objects.filter(is_active=True).select_related('user'):
                if manager.user_id == user.id:
                    continue
                notify(
                    manager.user,
                    'PRIVATE_MESSAGE',
                    f"@{handle} started a private conversation with you.",
                    f"/community?channel={channel.slug}&inbox=1",
                )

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
        if action in ("mute", "unmute", "remove", "readmit") and user_id:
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
                    "member_id": member.id if member else None,
                    "member_username": (member.username or member.display_name or "Reader") if member else "Reader",
                    "member_name": (member.display_name or member.username or "Reader") if member else "Reader",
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
        search = clean_search(request, lower=True)
        if search:
            data = [
                item
                for item in data
                if search in item["member_name"].lower()
                or search in item["member_username"].lower()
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

    def get(self, request, report_id=None):
        if not is_publication_manager(request.user):
            return Response({"detail": "Owner access required."}, status=403)
        reports = MessageReport.objects.filter(status=MessageReport.Status.OPEN).select_related("message", "reporter")
        data = [
            {
                "id": report.id,
                "message_id": report.message_id,
                "body": report.message.body,
                "reporter": report.reporter.username or report.reporter.display_name or "Reader",
                "reason": report.reason,
                "created_at": report.created_at,
            }
            for report in reports
        ]
        return Response({"results": data})

    def post(self, request, report_id=None):
        if not is_publication_manager(request.user):
            return Response({"detail": "Owner access required."}, status=403)
        if report_id is None:
            return Response({"detail": "Report not found."}, status=404)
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
        memberships = list(
            Membership.objects.filter(
                status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                period_start__lte=now,
                period_end__gt=now,
            ).select_related("reader")
        )
        states = {
            state.user_id: state
            for state in CommunityMembershipState.objects.filter(
                user_id__in=[membership.reader_id for membership in memberships]
            )
        }
        search = clean_search(request, lower=True)
        data = []
        for membership in memberships:
            user = membership.reader
            names = [(user.display_name or "").lower(), (user.username or "").lower()]
            if search and not any(search in value for value in names):
                continue
            state = states.get(user.id)
            data.append(
                {
                    "user_id": user.id,
                    "username": user.username,
                    "display_name": user.username or user.display_name or "Reader",
                    "pass_expires_at": membership.period_end,
                    "muted": bool(state and state.is_muted(now)),
                    "muted_until": state.muted_until if state and state.is_muted(now) else None,
                    "removed": bool(state and state.removed),
                }
            )
        return Response({"results": data})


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
                "muted": bool(state and state.is_muted(now)),
                "muted_until": state.muted_until if state and state.is_muted(now) else None,
                "removed": bool(state and state.removed),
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
