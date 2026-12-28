from django.conf import settings
from django.db import models


class RewardGrant(models.Model):
    class Kind(models.TextChoices):
        PASS = "PASS", "Free pass"
        ARTICLES = "ARTICLES", "Free articles"
        CREDITS = "CREDITS", "Article credits"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="reward_grants"
    )
    kind = models.CharField(max_length=16, choices=Kind.choices, db_index=True)
    plan = models.ForeignKey(
        "memberships.MembershipPlan", on_delete=models.SET_NULL, null=True, blank=True, related_name="reward_grants"
    )
    membership = models.ForeignKey(
        "memberships.Membership", on_delete=models.SET_NULL, null=True, blank=True, related_name="reward_grants"
    )
    pass_days = models.PositiveIntegerField(null=True, blank=True)
    articles = models.ManyToManyField("articles.Article", blank=True, related_name="reward_grants")
    credits_granted = models.PositiveIntegerField(default=0)
    credits_remaining = models.PositiveIntegerField(default=0)
    expires_at = models.DateTimeField(null=True, blank=True)
    note = models.CharField(max_length=300, blank=True, default="")
    reason = models.CharField(max_length=300, blank=True, default="")
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="reward_grants_made"
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at", "-id")
        indexes = [
            models.Index(fields=("user", "created_at"), name="grant_user_created"),
        ]


class RewardCreditUse(models.Model):
    grant = models.ForeignKey(RewardGrant, on_delete=models.CASCADE, related_name="credit_uses")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="reward_credit_uses")
    article = models.ForeignKey("articles.Article", on_delete=models.CASCADE, related_name="credit_uses")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=("user", "created_at"), name="credit_use_user_created"),
        ]
        constraints = [
            models.UniqueConstraint(fields=("user", "article"), name="unique_reward_credit_per_article")
        ]


class GiftCode(models.Model):
    class Kind(models.TextChoices):
        PASS = "PASS", "Free pass"
        CREDITS = "CREDITS", "Article credits"

    code = models.CharField(max_length=24, unique=True)
    kind = models.CharField(max_length=16, choices=Kind.choices)
    plan = models.ForeignKey(
        "memberships.MembershipPlan", on_delete=models.SET_NULL, null=True, blank=True, related_name="gift_codes"
    )
    pass_days = models.PositiveIntegerField(null=True, blank=True)
    credits = models.PositiveIntegerField(default=0)
    max_uses = models.PositiveIntegerField(default=1)
    used_count = models.PositiveIntegerField(default=0)
    expires_at = models.DateTimeField(null=True, blank=True)
    label = models.CharField(max_length=120, blank=True, default="")
    is_active = models.BooleanField(default=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="gift_codes_created"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)


class GiftCodeRedemption(models.Model):
    code = models.ForeignKey(GiftCode, on_delete=models.CASCADE, related_name="redemptions")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="gift_code_redemptions")
    grant = models.ForeignKey(RewardGrant, on_delete=models.SET_NULL, null=True, blank=True, related_name="redemptions")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("user", "created_at"), name="gift_redemption_user"),
        ]
