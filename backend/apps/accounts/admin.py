from django.contrib import admin
from django.contrib import messages
from django.contrib.auth.admin import UserAdmin as DjangoUserAdmin
from django.core.exceptions import ValidationError

from .forms import CustomUserChangeForm, CustomUserCreationForm
from .models import (
    CreatorProfile,
    PublicationManager,
    PublicationManagerAuditLog,
    User,
)


@admin.register(User)
class UserAdmin(DjangoUserAdmin):
    form = CustomUserChangeForm
    add_form = CustomUserCreationForm
    add_form_template = None
    fieldsets = (
        (None, {"fields": ("email", "password")}),
        (
            "Personal information",
            {"fields": ("display_name", "first_name", "last_name", "role")},
        ),
        (
            "Permissions",
            {
                "fields": (
                    "is_active",
                    "is_staff",
                    "is_superuser",
                    "groups",
                    "user_permissions",
                )
            },
        ),
        (
            "Important dates",
            {
                "fields": (
                    "last_login",
                    "date_joined",
                    "created_at",
                    "updated_at",
                )
            },
        ),
    )
    add_fieldsets = (
        (
            None,
            {
                "classes": ("wide",),
                "fields": (
                    "email",
                    "display_name",
                    "role",
                    "is_active",
                    "is_staff",
                    "is_superuser",
                    "password1",
                    "password2",
                ),
            },
        ),
    )
    list_display = (
        "email",
        "display_name",
        "role",
        "is_staff",
        "is_active",
        "created_at",
    )
    list_filter = ("role", "is_staff", "is_superuser", "is_active")
    search_fields = ("email", "display_name", "first_name", "last_name")
    ordering = ("email",)
    readonly_fields = ("last_login", "date_joined", "created_at", "updated_at")
    filter_horizontal = ("groups", "user_permissions")

    def save_model(self, request, obj, form, change):
        try:
            super().save_model(request, obj, form, change)
        except ValidationError as exc:
            message = exc.messages[0] if hasattr(exc, "messages") else str(exc)
            self.message_user(request, message, level=messages.ERROR)


@admin.register(CreatorProfile)
class CreatorProfileAdmin(admin.ModelAdmin):
    list_display = (
        "publication_name",
        "display_name",
        "user",
        "is_publication_owner",
        "updated_at",
    )
    list_filter = ("is_publication_owner",)
    search_fields = ("publication_name", "display_name", "user__email")
    readonly_fields = ("is_publication_owner", "created_at", "updated_at")
    actions = ("transfer_publication_owner",)

    def transfer_publication_owner(self, request, queryset):
        profiles = list(queryset.filter(user__role="CREATOR"))
        if len(profiles) != 1:
            self.message_user(
                request,
                "Select exactly one Creator profile.",
            )
            return
        profile = profiles[0]
        try:
            from .services import recover_primary_ownership, set_publication_manager
            manager, _ = set_publication_manager(
                user=profile.user,
                granted_by=request.user,
                is_active=True,
            )
            recover_primary_ownership(manager, request.user)
            self.message_user(request, "Publication owner recovered.")
        except (ValueError, ValidationError) as exc:
            message = exc.messages[0] if hasattr(exc, "messages") else str(exc)
            self.message_user(request, message, level="error")


@admin.register(PublicationManager)
class PublicationManagerAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "is_primary_owner",
        "is_active",
        "granted_by",
        "granted_at",
        "revoked_by",
        "revoked_at",
    )
    list_filter = ("is_primary_owner", "is_active")
    search_fields = ("user__email", "user__display_name")
    readonly_fields = (
        "granted_by",
        "granted_at",
        "revoked_by",
        "revoked_at",
        "created_at",
        "updated_at",
    )

    def has_delete_permission(self, request, obj=None):
        return False

    def save_model(self, request, obj, form, change):
        from django.core.exceptions import ValidationError
        try:
            obj.full_clean()
            from .services import set_publication_manager
            set_publication_manager(
                user=obj.user,
                granted_by=request.user,
                is_primary_owner=obj.is_primary_owner,
                is_active=obj.is_active,
            )
        except (ValueError, ValidationError) as exc:
            message = exc.messages[0] if hasattr(exc, "messages") else str(exc)
            from django.contrib import messages
            messages.error(request, message)


@admin.register(PublicationManagerAuditLog)
class PublicationManagerAuditLogAdmin(admin.ModelAdmin):
    list_display = (
        "action",
        "actor",
        "manager",
        "previous_owner",
        "new_owner",
        "target_email",
        "created_at",
    )
    list_filter = ("action", "created_at")
    search_fields = ("target_email", "actor__email", "manager__user__email")
    readonly_fields = (
        "action",
        "actor",
        "manager",
        "previous_owner",
        "new_owner",
        "target_email",
        "created_at",
    )

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
