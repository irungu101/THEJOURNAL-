from django.contrib.auth.forms import BaseUserCreationForm, UserChangeForm

from .models import User


class CustomUserCreationForm(BaseUserCreationForm):
    class Meta:
        model = User
        fields = (
            "email",
            "display_name",
            "role",
            "is_active",
            "is_staff",
            "is_superuser",
        )


class CustomUserChangeForm(UserChangeForm):
    class Meta(UserChangeForm.Meta):
        model = User
        fields = "__all__"
