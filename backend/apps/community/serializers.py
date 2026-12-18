from rest_framework import serializers

from apps.accounts.serializers import UserProfileSerializer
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
        fields = ("id", "slug", "name", "kind", "owner_only_post", "unread_count")


class CommunityMessageSerializer(serializers.ModelSerializer):
    author = serializers.SerializerMethodField()
    reply_to_body = serializers.SerializerMethodField()
    reactions = serializers.SerializerMethodField()
    is_pinned = serializers.BooleanField(source="pinned", read_only=True)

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
            "created_at",
        )
        read_only_fields = fields

    def get_author(self, obj):
        if obj.author is None:
            return None
        return {
            "id": obj.author.id,
            "email": obj.author.email,
            "display_name": obj.author.display_name or obj.author.email,
            "is_creator": bool(getattr(obj.author, "role", "") == "CREATOR"),
        }

    def get_reply_to_body(self, obj):
        if obj.reply_to is None:
            return None
        if obj.reply_to.deleted_at is not None:
            return "message removed"
        return obj.reply_to.body[:120]

    def get_reactions(self, obj):
        grouped = {}
        for reaction in obj.reactions.all():
            grouped.setdefault(reaction.emoji, 0)
            grouped[reaction.emoji] += 1
        return [{"emoji": emoji, "count": count} for emoji, count in grouped.items()]


class CommunityMessageCreateSerializer(serializers.Serializer):
    body = serializers.CharField(min_length=1, max_length=1000, trim_whitespace=True)
    reply_to = serializers.IntegerField(required=False, allow_null=True)


class ReactionSerializer(serializers.Serializer):
    emoji = serializers.CharField(max_length=16)


class ReportSerializer(serializers.Serializer):
        reason = serializers.CharField(max_length=500, required=False, allow_blank=True)
