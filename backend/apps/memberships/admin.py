from django.contrib import admin

from .models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    MembershipPlan,
    PaymentTransaction,
)


@admin.register(MembershipPlan)
class MembershipPlanAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "slug",
        "price",
        "currency",
        "billing_interval",
        "is_active",
    )
    list_filter = ("billing_interval", "is_active")
    search_fields = ("name", "slug", "description")
    prepopulated_fields = {"slug": ("name",)}


@admin.register(Membership)
class MembershipAdmin(admin.ModelAdmin):
    list_display = ("reader", "plan", "status", "period_start", "period_end")
    list_filter = ("status", "plan")
    search_fields = ("reader__email", "reader__display_name")
    readonly_fields = ("status",)


@admin.register(ArticlePurchase)
class ArticlePurchaseAdmin(admin.ModelAdmin):
    list_display = ("reader", "article", "amount", "currency", "status", "purchased_at")
    list_filter = ("status", "currency")
    search_fields = ("reader__email", "article__title", "transaction_reference")
    readonly_fields = (
        "status",
        "transaction_reference",
        "purchased_at",
    )


@admin.register(PaymentTransaction)
class PaymentTransactionAdmin(admin.ModelAdmin):
    list_display = (
        "internal_reference",
        "reader",
        "amount",
        "currency",
        "transaction_type",
        "status",
        "created_at",
    )
    list_filter = ("transaction_type", "status", "currency")
    search_fields = ("internal_reference", "external_reference", "reader__email")
    readonly_fields = (
        "status",
        "internal_reference",
        "confirmed_at",
        "refunded_at",
    )


@admin.register(Entitlement)
class EntitlementAdmin(admin.ModelAdmin):
    list_display = ("reader", "kind", "status", "starts_at", "ends_at")
    list_filter = ("kind", "status")
    search_fields = ("reader__email",)
