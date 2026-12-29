from rest_framework import serializers

from apps.accounts.permissions import is_publication_manager
from .models import (
    CommunityChannel,
    CommunityMessage,
    MessageReaction,
    MessageReport,
)


class CommunityChannelSerializer(serializers.ModelSerializer):
    unread_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = CommunityChannel
        fields = ("id", "slug", "name", "kind", "description", "emoji", "owner_only_post", "display_order", "is_archived", "unread_count")


class CommunityMessageSerializer(serializers.ModelSerializer):
    author = serializers.SerializerMethodField()
    body = serializers.SerializerMethodField()
    reply_to_body = serializers.SerializerMethodField()
    reactions = serializers.SerializerMethodField()
    is_pinned = serializers.BooleanField(source="pinned", read_only=True)
    is_own = serializers.SerializerMethodField()

    class Meta:
        model = CommunityMessage
        fields = (
            "id",
            "channel",
            "author",
            "body",
            "reply_to",
            "reply_to_body",
            "pinned",
            "is_pinned",
            "deleted_at",
            "reactions",
            "is_own",
            "created_at",
        )
        read_only_fields = fields

    def get_body(self, obj):
        if obj.deleted_at is not None:
            return "message removed"
        return obj.body

    def get_author(self, obj):
        if obj.author is None:
            return {
                "id": None,
                "username": "Deleted user",
                "display_name": "Deleted user",
                "is_creator": False,
            }
        return {
            "id": obj.author.id,
            "username": obj.author.username or obj.author.display_name,
            "display_name": obj.author.username or obj.author.display_name,
            "is_creator": is_publication_manager(obj.author),
        }

    def get_is_own(self, obj):
        request = self.context.get("request")
        if not request or not request.user.is_authenticated or obj.author_id is None:
            return False
        return obj.author_id == request.user.id

    def get_reply_to_body(self, obj):
        if obj.reply_to is None:
            return None
        if obj.reply_to.deleted_at is not None:
            return "message removed"
        return obj.reply_to.body[:120]

    def get_reactions(self, obj):
        request = self.context.get("request")
        user_id = (
            request.user.id
            if request and request.user.is_authenticated
            else None
        )
        grouped = {}
        for reaction in obj.reactions.all():
            entry = grouped.setdefault(
                reaction.emoji,
                {"emoji": reaction.emoji, "count": 0, "reacted": False},
            )
            entry["count"] += 1
            if user_id is not None and reaction.user_id == user_id:
                entry["reacted"] = True
        return list(grouped.values())


class CommunityMessageCreateSerializer(serializers.Serializer):
    body = serializers.CharField(min_length=1, max_length=1000, trim_whitespace=True)
    reply_to = serializers.IntegerField(required=False, allow_null=True)
    mentions = serializers.ListField(child=serializers.IntegerField(), required=False, allow_empty=True)


class ReactionSerializer(serializers.Serializer):
    emoji = serializers.CharField(max_length=16)


class ReportSerializer(serializers.Serializer):
        reason = serializers.CharField(max_length=500, required=False, allow_blank=True)
