from django.contrib.auth import get_user_model
from django.db.models import Count
from rest_framework import serializers

from apps.articles.models import ArticleComment
from apps.memberships.models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    PaymentTransaction,
)

User = get_user_model()


def annotate_reader_stats(queryset, now=None):
    """Add active pass expiry and purchase count without per-row queries."""
    from django.db.models import IntegerField, OuterRef, Q, Subquery, Value
    from django.db.models.functions import Coalesce
    from django.utils import timezone

    now = now or timezone.now()
    active = (
        Membership.objects.filter(
            reader=OuterRef("pk"),
            status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
            period_end__gt=now,
        )
        .filter(Q(period_start__isnull=True) | Q(period_start__lte=now))
        .order_by("-period_end")
    )
    purchases = (
        ArticlePurchase.objects.filter(
            reader=OuterRef("pk"), status=ArticlePurchase.Status.SUCCESSFUL
        )
        .values("reader")
        .annotate(total=Count("pk"))
        .values("total")
    )
    return queryset.annotate(
        studio_membership_end=Subquery(active.values("period_end")[:1]),
        studio_articles_bought=Coalesce(
            Subquery(purchases, output_field=IntegerField()), Value(0)
        ),
    )


class StudioReaderSerializer(serializers.ModelSerializer):
    account_type = serializers.SerializerMethodField()
    pass_expires_at = serializers.SerializerMethodField()
    articles_bought = serializers.SerializerMethodField()
    is_banned = serializers.SerializerMethodField()

    def get_is_banned(self, user):
        return user.banned_at is not None

    class Meta:
        model = User
        fields = (
            "id",
            "email",
            "display_name",
            "username",
            "needs_username_confirmation",
            "created_at",
            "is_active",
            "owner_note",
            "banned_at",
            "banned_reason",
            "is_banned",
            "account_type",
            "pass_expires_at",
            "articles_bought",
        )
        read_only_fields = fields

    def _active_membership(self, user):
        from django.db.models import Q
        from django.utils import timezone

        from apps.memberships.models import Membership

        now = timezone.now()
        return (
            Membership.objects.filter(
                reader=user,
                status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                period_end__gt=now,
            )
            .filter(Q(period_start__isnull=True) | Q(period_start__lte=now))
            .order_by("-period_end")
            .first()
        )

    def get_account_type(self, user):
        if hasattr(user, "studio_membership_end"):
            return "Member" if user.studio_membership_end is not None else "Reader"
        active = getattr(user, "_studio_active_membership", None)
        if active is None:
            active = self._active_membership(user)
        return "Member" if active is not None else "Reader"

    def get_pass_expires_at(self, user):
        if hasattr(user, "studio_membership_end"):
            return user.studio_membership_end
        active = getattr(user, "_studio_active_membership", None)
        if active is None:
            active = self._active_membership(user)
        return active.period_end if active is not None else None

    def get_articles_bought(self, user):
        if hasattr(user, "studio_articles_bought"):
            return user.studio_articles_bought
        return ArticlePurchase.objects.filter(
            reader=user, status=ArticlePurchase.Status.SUCCESSFUL
        ).count()


class StudioReaderMembershipSerializer(serializers.ModelSerializer):
    plan_name = serializers.CharField(source="plan.name", read_only=True)
    plan_slug = serializers.CharField(source="plan.slug", read_only=True)
    billing_interval = serializers.CharField(
        source="plan.billing_interval",
        read_only=True,
    )
    is_currently_active = serializers.SerializerMethodField()

    class Meta:
        model = Membership
        fields = (
            "id",
            "plan_name",
            "plan_slug",
            "billing_interval",
            "status",
            "start_date",
            "period_start",
            "period_end",
            "cancelled_at",
            "revoked_at",
            "revoke_reason",
            "is_currently_active",
            "is_complimentary",
            "granted_at",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_is_currently_active(self, membership):
        return membership.is_currently_active()


class StudioReaderPurchaseSerializer(serializers.ModelSerializer):
    article_title = serializers.CharField(source="article.title", read_only=True)
    article_slug = serializers.CharField(source="article.slug", read_only=True)

    class Meta:
        model = ArticlePurchase
        fields = (
            "id",
            "article_title",
            "article_slug",
            "amount",
            "currency",
            "status",
            "purchased_at",
            "expires_at",
            "is_complimentary",
            "granted_at",
            "created_at",
        )
        read_only_fields = fields


class StudioReaderTransactionSerializer(serializers.ModelSerializer):
    related_membership_plan = serializers.CharField(
        source="related_membership_plan.name",
        read_only=True,
    )

    class Meta:
        model = PaymentTransaction
        fields = (
            "id",
            "amount",
            "currency",
            "transaction_type",
            "status",
            "internal_reference",
            "related_membership_plan",
            "confirmed_at",
            "refunded_at",
            "created_at",
        )
        read_only_fields = fields


class StudioReaderEntitlementSerializer(serializers.ModelSerializer):
    is_active_at = serializers.SerializerMethodField()

    class Meta:
        model = Entitlement
        fields = (
            "id",
            "kind",
            "status",
            "source_membership",
            "source_purchase",
            "starts_at",
            "ends_at",
            "created_at",
            "is_active_at",
        )
        read_only_fields = fields

    def get_is_active_at(self, entitlement):
        return entitlement.is_active_at()


class StudioCommunityCommentSerializer(serializers.ModelSerializer):
    article_title = serializers.CharField(source="article.title", read_only=True)
    article_slug = serializers.CharField(source="article.slug", read_only=True)
    author_name = serializers.SerializerMethodField()

    class Meta:
        model = ArticleComment
        fields = (
            "id",
            "article_title",
            "article_slug",
            "author_name",
            "content",
            "status",
            "moderated_at",
            "moderation_note",
            "created_at",
        )
        read_only_fields = fields

    def get_author_name(self, comment):
        if comment.author_id:
            return comment.author.display_name or comment.author_name or "Reader"
        return comment.author_name or "Reader"


class StudioCommunityCommentModerationSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=ArticleComment.Status.choices)
    moderation_note = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=500,
    )


class NewsletterSubscriberEmailSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def to_internal_value(self, data):
        if hasattr(data, "keys") and set(data) != {"email"}:
            raise serializers.ValidationError(
                {"detail": "Only an email address is accepted."}
            )
        return super().to_internal_value(data)

    def validate_email(self, value):
        return value.strip().lower()


class NewsletterActionTokenSerializer(serializers.Serializer):
    token = serializers.CharField(max_length=128, trim_whitespace=False)
