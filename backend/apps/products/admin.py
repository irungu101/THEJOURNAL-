from django.contrib import admin

from .models import Product


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "slug",
        "product_type",
        "price",
        "currency",
        "status",
        "availability",
        "is_featured",
    )
    list_filter = ("status", "availability", "product_type", "is_featured", "currency")
    search_fields = ("name", "slug", "sku", "short_description")
