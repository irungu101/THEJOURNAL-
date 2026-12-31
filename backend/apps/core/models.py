from decimal import Decimal

from django.db import models


class SiteSettings(models.Model):
    """Single-row public site settings owned by the publication owner."""

    site_name = models.CharField(max_length=120, default="The Journal")
    tagline = models.CharField(max_length=200, default="A space for the in-between")
    events_enabled = models.BooleanField(default=True)
    shop_enabled = models.BooleanField(default=True)
    announcement_text = models.CharField(max_length=300, blank=True, default="")
    announcement_link = models.CharField(max_length=500, blank=True, default="")
    announcement_enabled = models.BooleanField(default=False)
    announcement_end_at = models.DateTimeField(null=True, blank=True)
    studio_banner_url = models.CharField(max_length=500, blank=True, default="")
    creator_name = models.CharField(max_length=120, blank=True, default="")
    creator_bio = models.CharField(max_length=600, blank=True, default="")
    homepage_headline = models.CharField(max_length=200, blank=True, default="")
    homepage_paragraph = models.TextField(blank=True, default="")
    homepage_featured_slug = models.CharField(max_length=255, blank=True, default="")
    homepage_categories = models.JSONField(default=list, blank=True)
    selected_work = models.JSONField(default=list, blank=True)
    seo_title = models.CharField(max_length=200, blank=True, default="")
    seo_description = models.CharField(max_length=320, blank=True, default="")
    seo_image_url = models.CharField(max_length=500, blank=True, default="")
    owner_notification_email = models.EmailField(blank=True, default="")
    usd_rate_kes = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal("129.00"),
        help_text=(
            "Update the rate when it changes. USD amounts are estimates for "
            "visitors; payments are always charged in KES."
        ),
    )
    usd_markup_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("20.00"),
        help_text=("Shown as an estimate only. Payments are always charged in KES."),
    )
    usd_display_enabled = models.BooleanField(default=True)
    require_staff_2fa = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "site settings"

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        obj, _created = cls.objects.get_or_create(pk=1)
        return obj

    def announcement_is_active(self, now=None):
        from django.utils import timezone

        if not self.announcement_enabled:
            return False
        if not (self.announcement_text or "").strip():
            return False
        now = now or timezone.now()
        if self.announcement_end_at and self.announcement_end_at <= now:
            return False
        return True


class ContactMessage(models.Model):
    STATUS_CHOICES = (
        ("PENDING", "Pending"),
        ("READ", "Read"),
        ("ARCHIVED", "Archived"),
    )
    name = models.CharField(max_length=120)
    email = models.EmailField()
    subject = models.CharField(max_length=200, blank=True, default="")
    message = models.TextField()
    owner_note = models.TextField(blank=True, default="")
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default="PENDING")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at", "-id")

    def __str__(self):
        return f"{self.name} <{self.email}>"


class Notification(models.Model):
    class Kind(models.TextChoices):
        MENTIONED = "MENTIONED", "Mentioned"
        REPLIED = "REPLIED", "Replied to"
        REWARD_RECEIVED = "REWARD_RECEIVED", "Reward received"
        ORDER_READY = "ORDER_READY", "Order ready for collection"
        ORDER_PAID = "ORDER_PAID", "New paid order"
        ORDER_CONFIRMED = "ORDER_CONFIRMED", "Order confirmed"
        EVENT_CANCELLED = "EVENT_CANCELLED", "Event cancelled"
        PRIVATE_MESSAGE = "PRIVATE_MESSAGE", "New private message"
        MODERATION = "MODERATION", "Community notice"

    user = models.ForeignKey(
        "accounts.User", on_delete=models.CASCADE, related_name="notifications"
    )
    kind = models.CharField(max_length=24, choices=Kind.choices)
    text = models.CharField(max_length=500)
    link = models.CharField(max_length=500, blank=True, default="")
    read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at", "-id")
        indexes = [models.Index(fields=("user", "read", "created_at"))]
