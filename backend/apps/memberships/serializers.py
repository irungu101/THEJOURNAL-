from django.contrib.auth import get_user_model
from rest_framework import serializers

from .models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    MembershipPlan,
    PaymentTransaction,
)


class StudioReaderSerializer(serializers.ModelSerializer):
    class Meta:
        model = get_user_model()
        fields = ("id", "email", "display_name", "username")
        read_only_fields = fields


class MembershipPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = MembershipPlan
        fields = (
            "id",
            "name",
            "slug",
            "description",
            "price",
            "currency",
            "duration_days",
            "billing_interval",
            "benefits",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "slug", "created_at", "updated_at")


class MembershipPlanCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = MembershipPlan
        fields = (
            "id",
            "name",
            "slug",
            "description",
            "price",
            "currency",
            "duration_days",
            "billing_interval",
            "benefits",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")


class MembershipSerializer(serializers.ModelSerializer):
    plan = MembershipPlanSerializer(read_only=True)
    is_currently_active = serializers.SerializerMethodField()

    class Meta:
        model = Membership
        fields = (
            "id",
            "plan",
            "status",
            "start_date",
            "period_start",
            "period_end",
            "cancelled_at",
            "is_currently_active",
            "is_complimentary",
            "granted_at",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_is_currently_active(self, obj):
        return obj.is_currently_active()


class CreatorMembershipSerializer(MembershipSerializer):
    reader = StudioReaderSerializer(read_only=True)
    transaction_reference = serializers.SerializerMethodField()

    class Meta(MembershipSerializer.Meta):
        fields = MembershipSerializer.Meta.fields + (
            "reader",
            "transaction_reference",
        )
        read_only_fields = fields

    def get_transaction_reference(self, obj):
        payment = next(iter(obj.payment_transactions.all()), None)
        if not payment:
            return None
        return payment.external_reference or payment.internal_reference


class ArticlePurchaseSerializer(serializers.ModelSerializer):
    article_slug = serializers.CharField(source="article.slug", read_only=True)
    article_title = serializers.CharField(source="article.title", read_only=True)

    class Meta:
        model = ArticlePurchase
        fields = (
            "id",
            "article",
            "article_slug",
            "article_title",
            "amount",
            "currency",
            "status",
            "transaction_reference",
            "purchased_at",
            "expires_at",
            "is_complimentary",
            "granted_at",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class CreatorArticlePurchaseSerializer(ArticlePurchaseSerializer):
    reader = StudioReaderSerializer(read_only=True)

    class Meta(ArticlePurchaseSerializer.Meta):
        fields = ArticlePurchaseSerializer.Meta.fields + ("reader",)
        read_only_fields = fields


class ReaderPaymentTransactionSerializer(serializers.ModelSerializer):
    related_membership_id = serializers.IntegerField(read_only=True)
    related_membership_plan = MembershipPlanSerializer(read_only=True)
    related_purchase_id = serializers.IntegerField(read_only=True)
    related_article_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = PaymentTransaction
        fields = (
            "id",
            "amount",
            "currency",
            "transaction_type",
            "status",
            "internal_reference",
            "related_membership_id",
            "related_membership_plan",
            "related_purchase_id",
            "related_article_id",
            "confirmed_at",
            "refunded_at",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class CreatorPaymentTransactionSerializer(ReaderPaymentTransactionSerializer):
    reader = StudioReaderSerializer(read_only=True)

    class Meta(ReaderPaymentTransactionSerializer.Meta):
        fields = ReaderPaymentTransactionSerializer.Meta.fields + (
            "external_reference",
            "metadata",
            "mismatch_reason",
            "verify_reason_code",
            "verify_message",
            "last_verify_at",
            "verify_attempts",
            "reader",
        )
        read_only_fields = fields


class EntitlementSerializer(serializers.ModelSerializer):
    content_object_type = serializers.SerializerMethodField()

    class Meta:
        model = Entitlement
        fields = (
            "id",
            "kind",
            "status",
            "source_membership",
            "source_purchase",
            "source_transaction",
            "content_object_type",
            "object_id",
            "starts_at",
            "ends_at",
            "created_at",
            "updated_at",
            "is_active_at",
        )
        read_only_fields = fields

    def get_content_object_type(self, obj):
        return obj.content_type.model if obj.content_type else None

    is_active_at = serializers.SerializerMethodField()

    def get_is_active_at(self, obj):
        return obj.is_active_at()
