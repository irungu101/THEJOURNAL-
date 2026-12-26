from django.contrib.auth import get_user_model, password_validation
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .permissions import (
    is_platform_owner,
    is_primary_publication_owner,
    is_publication_manager,
)

User = get_user_model()


class UserProfileSerializer(serializers.ModelSerializer):
    is_platform_owner = serializers.SerializerMethodField()
    is_publication_manager = serializers.SerializerMethodField()
    is_primary_owner = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id",
            "email",
            "display_name",
            "username",
            "needs_username_confirmation",
            "username_changed_at",
            "role",
            "created_at",
            "is_platform_owner",
            "is_publication_manager",
            "is_primary_owner",
        )
        read_only_fields = fields

    def get_is_platform_owner(self, user):
        return is_platform_owner(user)

    def get_is_publication_manager(self, user):
        return is_publication_manager(user)

    def get_is_primary_owner(self, user):
        return is_primary_publication_owner(user)


class RegistrationSerializer(serializers.Serializer):
    display_name = serializers.CharField(max_length=150)
    username = serializers.CharField(max_length=20)
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    password_confirmation = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
    )
    terms_accepted = serializers.BooleanField(required=False, default=False)

    def validate_username(self, value):
        from .usernames import TAKEN_MESSAGE, username_taken, validate_username

        username = value.strip()
        error = validate_username(username)
        if error:
            raise serializers.ValidationError(error)
        if username_taken(username):
            raise serializers.ValidationError(TAKEN_MESSAGE)
        return username

    def validate_email(self, value):
        normalized_email = value.strip().lower()
        if User.objects.filter(email__iexact=normalized_email).exists():
            raise serializers.ValidationError(
                "An account with this email address already exists."
            )
        return normalized_email

    def validate(self, attrs):
        if attrs["password"] != attrs["password_confirmation"]:
            raise serializers.ValidationError(
                {"password_confirmation": "The passwords do not match."}
            )

        user = User(
            email=attrs["email"],
            display_name=attrs["display_name"],
            username=attrs.get("username", ""),
        )
        try:
            password_validation.validate_password(attrs["password"], user=user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(
                {"password": list(exc.messages)}
            ) from exc
        from .terms import TERMS_REQUIRED_MESSAGE

        if not attrs.get("terms_accepted"):
            raise serializers.ValidationError(
                {"terms_accepted": TERMS_REQUIRED_MESSAGE}
            )
        return attrs


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    remember_me = serializers.BooleanField(required=False, default=False)


class PublicationManagerSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source="user.id", read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)
    display_name = serializers.CharField(source="user.display_name", read_only=True)

    class Meta:
        from .models import PublicationManager

        model = PublicationManager
        fields = (
            "id",
            "user_id",
            "email",
            "display_name",
            "is_primary_owner",
            "is_active",
            "granted_at",
            "revoked_at",
            "granted_by",
            "revoked_by",
        )
        read_only_fields = fields
