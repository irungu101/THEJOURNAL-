from django.conf import settings
from django.contrib.auth.base_user import BaseUserManager
from django.contrib.auth.models import AbstractUser
from django.core.exceptions import ValidationError
from django.db import models, transaction
from django.utils import timezone


class UserManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError("An email address is required.")

        from .usernames import generate_username_suggestion, normalize_username

        raw_username = extra_fields.pop("username", None)
        user = self.model(
            email=self.normalize_email(email).strip().lower(),
            **extra_fields,
        )
        if raw_username:
            user.username = str(raw_username).strip()
        elif not user.username:
            user.username = generate_username_suggestion(
                user.display_name, user.email
            )
        user.username_normalized = normalize_username(user.username)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def get_by_natural_key(self, username):
        return self.get(email__iexact=username)

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("is_active", True)
        extra_fields.setdefault("role", User.Role.ADMIN)

        if extra_fields["is_staff"] is not True:
            raise ValueError("A superuser must have is_staff=True.")
        if extra_fields["is_superuser"] is not True:
            raise ValueError("A superuser must have is_superuser=True.")
        if extra_fields["is_active"] is not True:
            raise ValueError("A superuser must have is_active=True.")
        if extra_fields["role"] != User.Role.ADMIN:
            raise ValueError("A superuser must have the ADMIN role.")

        return self.create_user(email, password, **extra_fields)


class User(AbstractUser):
    class Role(models.TextChoices):
        READER = "READER", "Reader"
        CREATOR = "CREATOR", "Creator"
        ADMIN = "ADMIN", "Admin"

    username = models.CharField(max_length=20, blank=True, default="")
    username_normalized = models.CharField(
        max_length=20, null=True, blank=True, editable=False
    )
    needs_username_confirmation = models.BooleanField(default=False)
    username_changed_at = models.DateTimeField(null=True, blank=True)
    terms_accepted_at = models.DateTimeField(null=True, blank=True)
    terms_version = models.CharField(max_length=32, blank=True, default="")
    banned_at = models.DateTimeField(null=True, blank=True, db_index=True)
    banned_reason = models.CharField(max_length=500, blank=True, default="")
    banned_by = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="accounts_users_banned",
    )
    email = models.EmailField(unique=True)
    display_name = models.CharField(max_length=150, blank=True)
    role = models.CharField(
        max_length=7,
        choices=Role.choices,
        default=Role.READER,
        db_index=True,
    )
    owner_note = models.TextField(blank=True, default="")
    totp_secret = models.CharField(max_length=64, blank=True, default="")
    totp_enabled_at = models.DateTimeField(null=True, blank=True)
    mfa_recovery_codes = models.TextField(blank=True, default="")
    avatar_url = models.URLField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    objects = UserManager()

    class Meta(AbstractUser.Meta):
        indexes = [
            models.Index(fields=("role", "created_at"), name="acct_user_role_created"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["username_normalized"],
                name="accounts_user_username_normalized_uniq",
            )
        ]

    def save(self, *args, **kwargs):
        from .usernames import generate_username_suggestion, normalize_username

        if not self.username:
            self.username = generate_username_suggestion(
                self.display_name, self.email, exclude_user_id=self.pk
            )
        normalized = normalize_username(self.username)
        if self.username_normalized != normalized:
            self.username_normalized = normalized
            if kwargs.get("update_fields") is not None:
                kwargs["update_fields"] = set(kwargs["update_fields"]) | {
                    "username",
                    "username_normalized",
                }
        if self.pk:
            update_fields = kwargs.get("update_fields")
            check_active = update_fields is None or "is_active" in update_fields
            check_role = update_fields is None or "role" in update_fields
            if check_active and not self.is_active:
                active_manager = PublicationManager.objects.filter(
                    user_id=self.pk,
                    is_active=True,
                ).first()
                if active_manager:
                    raise ValidationError(
                        "Revoke manager access through the protected manager flow before disabling this account."
                    )
            if check_role and self.role != self.Role.CREATOR and not self.is_superuser:
                if PublicationManager.objects.filter(
                    user_id=self.pk,
                    is_active=True,
                    is_primary_owner=True,
                ).exists():
                    raise ValidationError(
                        "The primary owner's role must remain CREATOR."
                    )
        super().save(*args, **kwargs)

    def __str__(self):
        return self.username or self.display_name or self.email


class UsernameAuditLog(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="username_audit_logs",
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name="username_audits_made",
        null=True,
        blank=True,
    )
    old_username = models.CharField(max_length=20, blank=True)
    new_username = models.CharField(max_length=20, blank=True)
    reason = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at", "-id")

    def __str__(self):
        return f"{self.old_username or '(none)'} -> {self.new_username}"


class CreatorProfile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="creator_profile",
    )
    publication_name = models.CharField(max_length=200, blank=True)
    display_name = models.CharField(max_length=150, blank=True)
    biography = models.TextField(blank=True)
    profile_image_url = models.URLField(blank=True)
    publication_description = models.TextField(blank=True)
    publication_tagline = models.CharField(max_length=255, blank=True)
    website_url = models.URLField(blank=True)
    is_publication_owner = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("is_publication_owner",),
                condition=models.Q(is_publication_owner=True),
                name="unique_publication_owner",
            )
        ]

    def clean(self):
        super().clean()
        if self.is_publication_owner and type(self).objects.filter(
            is_publication_owner=True
        ).exclude(pk=self.pk).exists():
            raise ValidationError(
                {"is_publication_owner": "A publication owner already exists."}
            )

    def save(self, *args, **kwargs):
        self.clean()
        super().save(*args, **kwargs)

    def __str__(self):
        return self.publication_name or f"Creator profile for {self.user.email}"


class PublicationManager(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="publication_manager",
    )
    is_primary_owner = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    can_moderate_community = models.BooleanField(default=False)
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="publication_managers_granted",
    )
    revoked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="publication_managers_revoked",
    )
    granted_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-is_primary_owner", "created_at")
        constraints = [
            models.UniqueConstraint(
                fields=("is_primary_owner",),
                condition=models.Q(is_primary_owner=True),
                name="unique_publication_primary_owner",
            )
        ]

    def revoke(self, revoked_by):
        from .services import revoke_publication_manager

        manager = revoke_publication_manager(self, revoked_by)
        self.refresh_from_db()
        return manager

    def delete(self, *args, **kwargs):
        raise ValidationError("Revoke manager access instead of deleting its audit history.")

    def clean(self):
        super().clean()
        if not self.user_id:
            return
        user = self.user
        if self.is_active and not (
            user.is_superuser
            or user.role in (User.Role.CREATOR, User.Role.ADMIN)
        ):
            raise ValidationError(
                {
                    "user": (
                        "Active publication managers must be creators, "
                        "administrators or superusers."
                    )
                }
            )
        if self.is_primary_owner and not self.is_active:
            raise ValidationError(
                {
                    "is_primary_owner": (
                        "The primary publication owner must remain active."
                    )
                }
            )
        if (
            self.is_primary_owner
            and user.role != User.Role.CREATOR
            and not user.is_superuser
        ):
            raise ValidationError(
                {"user": "The primary publication owner must be a creator account."}
            )

    def save(self, *args, **kwargs):
        self.clean()
        with transaction.atomic():
            if self.pk:
                previous = type(self).objects.select_for_update().get(pk=self.pk)
                if previous.is_primary_owner and (
                    not self.is_primary_owner or not self.is_active
                ):
                    raise ValidationError(
                        "Change primary ownership only through the protected ownership service."
                    )
            if self.is_primary_owner:
                if type(self).objects.select_for_update().filter(
                    is_primary_owner=True
                ).exclude(pk=self.pk).exists():
                    raise ValidationError(
                        "A primary owner already exists; use the protected transfer flow."
                    )
            super().save(*args, **kwargs)
            if self.is_primary_owner:
                CreatorProfile.objects.select_for_update().filter(
                    is_publication_owner=True
                ).exclude(user_id=self.user_id).update(is_publication_owner=False)
                CreatorProfile.objects.update_or_create(
                    user=self.user,
                    defaults={"is_publication_owner": True},
                )
            elif not self.is_active:
                CreatorProfile.objects.filter(
                    user_id=self.user_id,
                    is_publication_owner=True,
                ).update(is_publication_owner=False)

    def __str__(self):
        return f"Publication manager: {self.user}"


class AccountActionToken(models.Model):
    class Purpose(models.TextChoices):
        OWNER_INVITATION = "OWNER_INVITATION", "Primary owner invitation"
        MANAGER_INVITATION = "MANAGER_INVITATION", "Manager invitation"
        PASSWORD_RESET = "PASSWORD_RESET", "Password reset"

    email = models.EmailField(db_index=True)
    display_name = models.CharField(max_length=150, blank=True)
    purpose = models.CharField(max_length=20, choices=Purpose.choices)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="account_action_tokens",
    )
    token_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField(db_index=True)
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="account_action_tokens_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=("purpose", "email", "expires_at")),
        ]

    @property
    def is_usable(self):
        return self.consumed_at is None and self.expires_at > timezone.now()


class AccountModerationAuditLog(models.Model):
    class Action(models.TextChoices):
        REVOKE_MEMBERSHIP = "REVOKE_MEMBERSHIP", "Membership revoked"
        BAN_ACCOUNT = "BAN_ACCOUNT", "Account suspended"
        UNBAN_ACCOUNT = "UNBAN_ACCOUNT", "Account restored"
        ENABLE_2FA = "ENABLE_2FA", "Two-factor authentication enabled"
        DISABLE_2FA = "DISABLE_2FA", "Two-factor authentication disabled"
        FAILED_2FA = "FAILED_2FA", "Two-factor verification failed"
        RECOVERY_CODE_USED = "RECOVERY_CODE_USED", "Recovery code used"
        FAILED_LOGIN = "FAILED_LOGIN", "Failed login"
        LOCKOUT = "LOCKOUT", "Login locked"
        ROLE_CHANGE = "ROLE_CHANGE", "Role changed"
        PAYMENT_RESOLVED = "PAYMENT_RESOLVED", "Payment checked by owner"
        ACCOUNT_DELETED = "ACCOUNT_DELETED", "Account deleted"

    action = models.CharField(max_length=24, choices=Action.choices)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="moderation_actions",
    )
    target = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="moderation_actions_received",
    )
    target_email = models.EmailField(blank=True)
    reason = models.CharField(max_length=500, blank=True, default="")
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at", "-id")
        indexes = [
            models.Index(fields=("created_at", "id"), name="acct_mod_created_id"),
            models.Index(fields=("action", "created_at"), name="acct_mod_action_created"),
        ]

    def __str__(self):
        return f"{self.action} {self.target_email}"


class PublicationManagerAuditLog(models.Model):
    class Action(models.TextChoices):
        OWNER_INVITED = "OWNER_INVITED", "Primary owner invited"
        OWNER_BOOTSTRAPPED = "OWNER_BOOTSTRAPPED", "Primary owner bootstrapped"
        OWNER_TRANSFERRED = "OWNER_TRANSFERRED", "Primary ownership transferred"
        OWNER_RECOVERED = "OWNER_RECOVERED", "Primary ownership recovered"
        MANAGER_INVITED = "MANAGER_INVITED", "Manager invited"
        MANAGER_ACTIVATED = "MANAGER_ACTIVATED", "Manager activated"
        MANAGER_REVOKED = "MANAGER_REVOKED", "Manager revoked"

    action = models.CharField(max_length=24, choices=Action.choices)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="publication_manager_audit_actions",
    )
    manager = models.ForeignKey(
        PublicationManager,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="audit_events",
    )
    previous_owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="publication_manager_previous_owner_events",
    )
    new_owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="publication_manager_new_owner_events",
    )
    target_email = models.EmailField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("created_at", "id"), name="acct_pm_audit_created"),
        ]
