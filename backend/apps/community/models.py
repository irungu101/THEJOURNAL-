from django.conf import settings
from django.db import models
from django.utils import timezone


class CommunityChannel(models.Model):
    class Kind(models.TextChoices):
        ANNOUNCEMENTS = "announcements", "Announcements"
        GENERAL = "general", "General"
        DIRECT = "direct", "Direct"

    slug = models.SlugField(max_length=120, unique=True)
    name = models.CharField(max_length=120)
    kind = models.CharField(max_length=20, choices=Kind.choices, db_index=True)
    description = models.TextField(blank=True)
    owner_only_post = models.BooleanField(default=False)
    display_order = models.PositiveIntegerField(default=0)
    is_archived = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("display_order", "name")

    def __str__(self):
        return self.name


class CommunityMessage(models.Model):
    channel = models.ForeignKey(
        CommunityChannel,
        on_delete=models.CASCADE,
        related_name="messages",
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="community_messages",
    )
    body = models.TextField(max_length=1000)
    reply_to = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="replies",
    )
    direct_thread_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="community_direct_threads",
    )
    pinned = models.BooleanField(default=False, db_index=True)
    is_house_rules = models.BooleanField(default=False, db_index=True)
    deleted_at = models.DateTimeField(null=True, blank=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("created_at", "id")
        indexes = [
            models.Index(fields=("channel", "id")),
            models.Index(fields=("channel", "created_at")),
        ]

    @property
    def is_deleted(self):
        return self.deleted_at is not None

    def __str__(self):
        return f"{self.channel}: {self.body[:40]}"


class MessageReaction(models.Model):
    message = models.ForeignKey(
        CommunityMessage,
        on_delete=models.CASCADE,
        related_name="reactions",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="community_reactions",
    )
    emoji = models.CharField(max_length=16)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("message", "user", "emoji"),
                name="unique_message_reaction",
            )
        ]


class CommunityChannelReadState(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="community_read_states",
    )
    channel = models.ForeignKey(
        CommunityChannel,
        on_delete=models.CASCADE,
        related_name="read_states",
    )
    last_read_message_id = models.PositiveBigIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("user", "channel"),
                name="unique_channel_read_state",
            )
        ]


class CommunityMembershipState(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="community_state",
    )
    guidelines_accepted_at = models.DateTimeField(null=True, blank=True)
    muted_until = models.DateTimeField(null=True, blank=True)
    removed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def is_muted(self, at=None):
        at = at or timezone.now()
        return self.muted_until is not None and self.muted_until > at

    def __str__(self):
        return f"Community state for {self.user}"


class MessageReport(models.Model):
    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        DISMISSED = "DISMISSED", "Dismissed"
        ACTED = "ACTED", "Acted"

    message = models.ForeignKey(
        CommunityMessage,
        on_delete=models.CASCADE,
        related_name="reports",
    )
    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="community_reports",
    )
    reason = models.CharField(max_length=500, blank=True)
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.OPEN,
        db_index=True,
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at",)


def has_active_membership(user):
    if user is None or not getattr(user, "is_authenticated", False):
        return False
    from apps.memberships.models import Membership

    now = timezone.now()
    return Membership.objects.filter(
        reader=user,
        status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
        period_end__gt=now,
    ).filter(
        models.Q(period_start__isnull=True) | models.Q(period_start__lte=now)
    ).exists()
