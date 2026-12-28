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
    emoji = models.CharField(max_length=8, blank=True, default="")
    slow_mode_seconds = models.PositiveIntegerField(default=0)
    display_order = models.PositiveIntegerField(default=0)
    is_archived = models.BooleanField(default=False, db_index=True)
    owner_resolved = models.BooleanField(default=False)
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
            models.Index(fields=("author", "created_at"), name="msg_author_created"),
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
        indexes = [
            models.Index(fields=("status", "created_at"), name="report_status_created"),
        ]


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


class CommunitySettings(models.Model):
    """Single-row community appearance and welcome settings (owner only)."""

    class ThemePreset(models.TextChoices):
        LILAC = "LILAC", "Lilac"
        FOREST = "FOREST", "Forest"
        OCEAN = "OCEAN", "Ocean"
        SUNSET = "SUNSET", "Sunset"
        MIDNIGHT = "MIDNIGHT", "Midnight"

    name = models.CharField(max_length=120, default="The Community")
    tagline = models.CharField(max_length=200, default="A quiet corner for readers")
    welcome_message = models.TextField(blank=True, default="Welcome. Be kind, share thoughtfully, and enjoy the conversation.")
    banner_image_url = models.CharField(max_length=500, blank=True, default="")
    emoji = models.CharField(max_length=8, blank=True, default="\U0001F4AC")
    theme_preset = models.CharField(max_length=20, choices=ThemePreset.choices, default=ThemePreset.LILAC)
    custom_accent = models.CharField(max_length=7, blank=True, default="")
    chat_background_color = models.CharField(max_length=7, blank=True, default="")
    chat_background_image_url = models.CharField(max_length=500, blank=True, default="")
    chat_overlay_opacity = models.PositiveSmallIntegerField(default=55)
    chat_background_position = models.CharField(
        max_length=10,
        choices=(('TOP', 'Top'), ('CENTER', 'Center'), ('BOTTOM', 'Bottom')),
        default='CENTER',
    )
    message_style = models.CharField(
        max_length=10,
        choices=(('BUBBLE', 'Bubble'), ('MINIMAL', 'Minimal')),
        default='BUBBLE',
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "community settings"

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        obj, _created = cls.objects.get_or_create(pk=1)
        return obj


THEME_PRESETS = {
    "LILAC": {"accent": "#6D4AA6", "background": "#F6F2FB", "surface": "#FFFFFF", "text": "#2D1B45"},
    "FOREST": {"accent": "#2F6B4F", "background": "#F1F7F2", "surface": "#FFFFFF", "text": "#1C3A2A"},
    "OCEAN": {"accent": "#1F5F8B", "background": "#F0F6FA", "surface": "#FFFFFF", "text": "#16344A"},
    "SUNSET": {"accent": "#B5523B", "background": "#FBF3EF", "surface": "#FFFFFF", "text": "#4A2318"},
    "MIDNIGHT": {"accent": "#8C7AE6", "background": "#17142A", "surface": "#221E3A", "text": "#F2EEFF"},
}


def _relative_luminance(hex_color):
    hex_color = hex_color.lstrip("#")
    red, green, blue = (int(hex_color[i : i + 2], 16) / 255 for i in (0, 2, 4))

    def channel(value):
        return value / 12.92 if value <= 0.03928 else ((value + 0.055) / 1.055) ** 2.4

    return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)


def contrast_ratio(foreground, background):
    light = _relative_luminance(foreground)
    dark = _relative_luminance(background)
    lighter, darker = max(light, dark), min(light, dark)
    return round((lighter + 0.05) / (darker + 0.05), 2)


class CommunityPoll(models.Model):
    channel = models.ForeignKey(
        CommunityChannel, on_delete=models.CASCADE, related_name="polls"
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="community_polls"
    )
    question = models.CharField(max_length=200)
    closes_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("channel", "created_at"), name="poll_channel_created"),
        ]

    def is_closed(self, at=None):
        at = at or timezone.now()
        return self.closes_at is not None and self.closes_at <= at


class CommunityPollOption(models.Model):
    poll = models.ForeignKey(CommunityPoll, on_delete=models.CASCADE, related_name="options")
    text = models.CharField(max_length=120)
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ("position", "id")


class CommunityPollVote(models.Model):
    poll = models.ForeignKey(CommunityPoll, on_delete=models.CASCADE, related_name="votes")
    option = models.ForeignKey(CommunityPollOption, on_delete=models.CASCADE, related_name="votes")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="community_poll_votes")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("poll", "user"), name="unique_poll_vote_per_member")
        ]


class CommunityModerationLog(models.Model):
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="community_moderation_actions"
    )
    action = models.CharField(max_length=40)
    target_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="community_moderation_received"
    )
    target_message_id = models.PositiveBigIntegerField(null=True, blank=True)
    reason = models.CharField(max_length=300, blank=True, default="")
    detail = models.CharField(max_length=1000, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at", "-id")


class CommunityWarning(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="community_warnings")
    issued_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="community_warnings_issued"
    )
    reason = models.CharField(max_length=500)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("user", "created_at"), name="warn_user_created"),
        ]


class MemberBadge(models.Model):
    class Kind(models.TextChoices):
        CREATOR = "CREATOR", "Creator"
        MODERATOR = "MODERATOR", "Moderator"
        TOP_READER = "TOP_READER", "Top reader"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="community_badges")
    badge = models.CharField(max_length=20, choices=Kind.choices)
    awarded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="community_badges_awarded"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("user", "badge"), name="unique_member_badge")
        ]


class CommunityHouseRules(models.Model):
    body = models.TextField(default="Be kind. No spam. Respect privacy. Share what you love.")
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="house_rules_updates"
    )
    updated_at = models.DateTimeField(auto_now=True)

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        obj, _created = cls.objects.get_or_create(pk=1)
        return obj
