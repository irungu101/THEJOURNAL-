from django.contrib import admin

from .models import Article, ArticleComment, Category, Tag


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "display_order", "is_active", "created_at")
    list_filter = ("is_active",)
    search_fields = ("name", "slug", "description")
    prepopulated_fields = {"slug": ("name",)}
    readonly_fields = ("created_at", "updated_at")
    ordering = ("display_order", "name")


@admin.register(Tag)
class TagAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "created_at")
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}
    readonly_fields = ("created_at",)
    ordering = ("name",)


@admin.register(Article)
class ArticleAdmin(admin.ModelAdmin):
    list_display = (
        "title",
        "slug",
        "author",
        "category",
        "status",
        "access_type",
        "price",
        "currency",
        "is_featured",
        "published_at",
        "created_at",
    )
    list_filter = ("status", "access_type", "category", "is_featured", "tags")
    search_fields = ("title", "slug", "subtitle", "author__email", "author__display_name")
    prepopulated_fields = {"slug": ("title",)}
    readonly_fields = ("created_at", "updated_at", "published_at", "reading_time_minutes")
    filter_horizontal = ("tags",)
    ordering = ("-created_at",)
    date_hierarchy = "published_at"

    fieldsets = (
        (None, {"fields": ("title", "slug", "subtitle")}),
        (
            "Content",
            {
                "fields": (
                    "content",
                    "featured_image_url",
                    "image_caption",
                    "image_attribution",
                )
            },
        ),
        (
            "Classification",
            {"fields": ("author", "category", "tags")},
        ),
        (
            "Publication",
            {
                "fields": (
                    "status",
                    "access_type",
                    "price",
                    "currency",
                    "scheduled_at",
                    "published_at",
                    "is_featured",
                    "preview_boundary",
                    "required_membership_plan",
                )
            },
        ),
        (
            "SEO",
            {"fields": ("seo_title", "seo_description")},
        ),
        (
            "Metadata",
            {"fields": ("created_at", "updated_at", "reading_time_minutes")},
        ),
    )

    def get_queryset(self, request):
        return super().get_queryset(request).select_related("author", "category").prefetch_related("tags")


@admin.register(ArticleComment)
class ArticleCommentAdmin(admin.ModelAdmin):
    list_display = ("id", "article", "author_name", "status", "created_at")
    list_filter = ("status", "created_at")
    search_fields = ("article__title", "author_name", "content")
    readonly_fields = ("created_at", "updated_at", "moderated_at")