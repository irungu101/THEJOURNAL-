import logging
import smtplib

from django.conf import settings
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth import password_validation
from django.core.exceptions import ImproperlyConfigured, ValidationError
from django.db import IntegrityError, transaction
from django.middleware.csrf import get_token
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from apps.core.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .models import (
    AccountActionToken,
    AccountModerationAuditLog,
    PublicationManager,
    PublicationManagerAuditLog,
    User,
)
from .onboarding import (
    audit_owner_invitation,
    create_action_token,
    deliver_action_email,
    find_action_token,
    invitation_lifetime,
    password_reset_lifetime,
    password_reset_url,
    setup_url,
)
from .permissions import (
    IsDjangoSuperuser,
    IsOwnerOrSelfRevokingManager,
    IsPublicationManager,
    IsPublicationOwnerOrSuperuser,
)
from .services import enforce_session_limit
from .serializers import (
    LoginSerializer,
    RegistrationSerializer,
    UserProfileSerializer,
)

logger = logging.getLogger(__name__)


class PasswordPairSerializer(serializers.Serializer):
    token = serializers.CharField(write_only=True, trim_whitespace=False)
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    password_confirmation = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
    )

    def validate(self, attrs):
        if attrs["password"] != attrs["password_confirmation"]:
            raise serializers.ValidationError(
                {"password_confirmation": "The passwords do not match."}
            )
        return attrs


class OwnerInvitationSerializer(serializers.Serializer):
    email = serializers.EmailField()
    display_name = serializers.CharField(max_length=150)

    def validate_email(self, value):
        return value.strip().lower()


class EmailRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def validate_email(self, value):
        return value.strip().lower()


def _validate_password(password, email, display_name):
    user = User(email=email, display_name=display_name)
    try:
        password_validation.validate_password(password, user=user)
    except ValidationError as exc:
        raise serializers.ValidationError({"password": list(exc.messages)}) from exc


def _email_delivery_failed(action_token):
    AccountActionToken.objects.filter(pk=action_token.pk).update(
        consumed_at=timezone.now()
    )


def _email_error_response(exc):
    logger.exception("Account email delivery failed.")
    return Response(
        {"detail": "The email could not be delivered. Please try again later."},
        status=status.HTTP_503_SERVICE_UNAVAILABLE,
    )


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfTokenView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        return Response({"csrf_token": get_token(request)})


@method_decorator(csrf_protect, name="dispatch")
class RegistrationView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_registration"

    def post(self, request):
        from .lockout import clear_failures, client_ip, ip_key, is_locked, register_failure

        ip = client_ip(request)
        from .turnstile import turnstile_enabled, verify_turnstile

        if turnstile_enabled() and not verify_turnstile(
            request.data.get("turnstile_token"), ip, timeout=8
        ):
            return Response(
                {"detail": "Please complete the security check and try again."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if is_locked("register", ip_key(ip)):
            return Response(
                {"detail": "Too many attempts. Try again later."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        serializer = RegistrationSerializer(data=request.data)
        if not serializer.is_valid():
            attempts = register_failure("register", ip_key(ip), limit=20)
            if attempts >= 20:
                return Response(
                    {"detail": "Too many attempts. Try again later."},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        clear_failures("register", ip_key(ip))

        from .terms import CURRENT_TERMS_VERSION

        try:
            with transaction.atomic():
                user = User.objects.create_user(
                    email=serializer.validated_data["email"],
                    password=serializer.validated_data["password"],
                    display_name=serializer.validated_data["display_name"],
                    username=serializer.validated_data["username"],
                    role=User.Role.READER,
                    terms_accepted_at=timezone.now(),
                    terms_version=CURRENT_TERMS_VERSION,
                )
        except IntegrityError:
            if not User.objects.filter(
                email__iexact=serializer.validated_data["email"]
            ).exists():
                raise
            raise serializers.ValidationError(
                {"email": "An account with this email address already exists."}
            )

        login(request, user, backend="django.contrib.auth.backends.ModelBackend")
        enforce_session_limit(user, request.session.session_key)
        return Response(
            {"user": UserProfileSerializer(user).data},
            status=status.HTTP_201_CREATED,
        )


class UsernameAvailabilityView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_username_check"

    def get(self, request):
        from .lockout import client_ip, ip_key, is_locked, register_failure
        from .usernames import TAKEN_MESSAGE, username_taken, validate_username

        ip = client_ip(request)
        if is_locked("username_check", ip_key(ip)):
            return Response(
                {"available": False, "detail": "Too many checks. Try again later."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        register_failure("username_check", ip_key(ip), limit=60)
        username = str(request.query_params.get("username", "")).strip()
        error = validate_username(username)
        if error:
            return Response({"available": False, "detail": error})
        if username_taken(username):
            return Response({"available": False, "detail": TAKEN_MESSAGE})
        return Response({"available": True, "detail": "That username is available."})


class ChooseUsernameView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_sensitive"

    def post(self, request):
        from datetime import timedelta

        from .models import UsernameAuditLog
        from .usernames import (
            TAKEN_MESSAGE,
            normalize_username,
            username_taken,
            validate_username,
        )

        user = request.user
        username = str(request.data.get("username", "")).strip()
        error = validate_username(username)
        if error:
            return Response({"username": error}, status=400)
        if username_taken(username, exclude_user_id=user.pk):
            return Response({"username": TAKEN_MESSAGE}, status=400)

        same = normalize_username(username) == normalize_username(user.username)
        if not user.needs_username_confirmation:
            if same:
                return Response(
                    {"username": "That is already your username."}, status=400
                )
            if user.username_changed_at:
                next_change = user.username_changed_at + timedelta(days=30)
                if timezone.now() < next_change:
                    return Response(
                        {
                            "username": (
                                "You can change your username once every 30 days. "
                                f"You can change it again on {next_change.strftime('%d %b %Y')}."
                            )
                        },
                        status=400,
                    )

        update_fields = [
            "username",
            "username_normalized",
            "needs_username_confirmation",
            "username_changed_at",
            "updated_at",
        ]
        if user.needs_username_confirmation and user.terms_accepted_at is None:
            from .terms import CURRENT_TERMS_VERSION, TERMS_REQUIRED_MESSAGE

            if request.data.get("terms_accepted") is not True:
                return Response({"terms_accepted": TERMS_REQUIRED_MESSAGE}, status=400)
            user.terms_accepted_at = timezone.now()
            user.terms_version = CURRENT_TERMS_VERSION
            update_fields.extend(("terms_accepted_at", "terms_version"))

        old_username = user.username
        user.username = username
        user.username_normalized = normalize_username(username)
        user.needs_username_confirmation = False
        user.username_changed_at = timezone.now()
        user.save(update_fields=update_fields)
        UsernameAuditLog.objects.create(
            user=user,
            actor=user,
            old_username=old_username,
            new_username=user.username,
            reason="Member chose username",
        )
        return Response({"user": UserProfileSerializer(user).data})


@method_decorator(csrf_protect, name="dispatch")
class LoginView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_login"

    def post(self, request):
        from .lockout import (
            account_key,
            clear_failures,
            client_ip,
            ip_key,
            is_locked,
            progressive_delay,
            register_failure,
        )

        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].strip().lower()
        ip = client_ip(request)
        locked_message = "Too many attempts. Try again later."
        from .turnstile import turnstile_enabled, verify_turnstile

        if turnstile_enabled():
            from .lockout import failure_count

            recent_failures = max(
                failure_count("login", account_key(email)),
                failure_count("login", ip_key(ip)),
            )
            if recent_failures >= 3 and not verify_turnstile(
                request.data.get("turnstile_token"), ip, timeout=3
            ):
                return Response(
                    {"detail": "Please complete the security check and try again."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        if is_locked("login", account_key(email)) or is_locked("login", ip_key(ip)):
            AccountModerationAuditLog.objects.create(
                action=AccountModerationAuditLog.Action.LOCKOUT,
                target_email=email,
                reason="Login blocked while locked",
            )
            return Response(
                {"detail": locked_message},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        user = authenticate(
            request,
            username=email,
            password=serializer.validated_data["password"],
        )
        if user is None or not user.is_active:
            attempts = register_failure("login", account_key(email))
            register_failure("login", ip_key(ip), limit=20)
            AccountModerationAuditLog.objects.create(
                action=AccountModerationAuditLog.Action.FAILED_LOGIN,
                target_email=email,
                reason="Wrong email or password",
                metadata={"attempts": attempts},
            )
            if attempts >= 8:
                AccountModerationAuditLog.objects.create(
                    action=AccountModerationAuditLog.Action.LOCKOUT,
                    target_email=email,
                    reason="Too many failed attempts",
                )
            delay = progressive_delay(attempts)
            if delay:
                import time

                time.sleep(delay)
            if attempts >= 8:
                return Response(
                    {"detail": locked_message},
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            return Response(
                {"detail": "The email or password is incorrect."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        clear_failures("login", account_key(email))
        clear_failures("login", ip_key(ip))

        if user.banned_at:
            from .moderation import BANNED_MESSAGE

            return Response(
                {"detail": BANNED_MESSAGE},
                status=status.HTTP_403_FORBIDDEN,
            )

        login(request, user)
        enforce_session_limit(user, request.session.session_key)
        from .permissions import is_publication_manager

        if not serializer.validated_data["remember_me"]:
            request.session.set_expiry(0)
        elif is_publication_manager(user):
            # Owner and staff sessions expire after 12 hours of inactivity.
            request.session.set_expiry(12 * 60 * 60)
        else:
            request.session.set_expiry(14 * 24 * 60 * 60)
        return Response({"user": UserProfileSerializer(user).data})


@method_decorator(csrf_protect, name="dispatch")
class LogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        logout(request)
        return Response({"detail": "You have been logged out."})


class PossibleSharingView(APIView):
    permission_classes = [IsPublicationOwnerOrSuperuser]

    def get(self, request):
        from django.contrib.sessions.models import Session
        from django.contrib.auth import get_user_model

        User = get_user_model()
        counts = {}
        for session in Session.objects.filter(expire_date__gt=timezone.now()):
            try:
                data = session.get_decoded()
            except Exception:
                continue
            user_id = data.get("_auth_user_id")
            if user_id is None:
                continue
            counts[user_id] = counts.get(user_id, 0) + 1
        suspicious = [
            {"user_id": int(user_id), "session_count": count}
            for user_id, count in counts.items()
            if count >= 2
        ]
        users = User.objects.filter(id__in=[item["user_id"] for item in suspicious])
        user_map = {user.id: user for user in users}
        result = []
        for item in suspicious:
            user = user_map.get(item["user_id"])
            if user is None:
                continue
            result.append(
                {
                    "user_id": user.id,
                    "email": user.email,
                    "display_name": user.display_name,
                    "session_count": item["session_count"],
                }
            )
        return Response({"results": result})


class CurrentUserView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        if not request.user.is_authenticated:
            return Response(
                {"detail": "Authentication credentials were not provided."},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        from apps.memberships.studio_views import lazy_reconcile_reader_payments

        lazy_reconcile_reader_payments(request.user)
        return Response({"user": UserProfileSerializer(request.user).data})

    def patch(self, request):
        if not request.user.is_authenticated:
            return Response(
                {"detail": "Authentication credentials were not provided."},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        if set(request.data) - {"display_name"}:
            return Response(
                {"detail": "Only your display name can be changed here."}, status=400
            )
        display_name = str(request.data.get("display_name", "")).strip()
        if not display_name:
            return Response({"display_name": "Enter your name."}, status=400)
        if len(display_name) > 150:
            return Response(
                {"display_name": "Keep your name under 150 characters."}, status=400
            )
        user = request.user
        user.display_name = display_name
        user.save(update_fields=("display_name", "updated_at"))
        return Response({"user": UserProfileSerializer(user).data})


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_sensitive"

    def post(self, request):
        current_password = str(request.data.get("current_password", ""))
        new_password = str(request.data.get("new_password", ""))
        confirmation = str(request.data.get("new_password_confirmation", ""))
        user = request.user
        if not user.check_password(current_password):
            return Response(
                {"current_password": "That current password is not correct."}, status=400
            )
        if new_password != confirmation:
            return Response(
                {"new_password_confirmation": "The two new passwords do not match."},
                status=400,
            )
        try:
            password_validation.validate_password(new_password, user=user)
        except ValidationError as exc:
            return Response({"new_password": list(exc.messages)}, status=400)
        user.set_password(new_password)
        user.save(update_fields=("password", "updated_at"))
        update_session_auth_hash(request, user)
        return Response({"detail": "Your password has been updated."})


class PublicationManagerListCreateView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_sensitive"

    def get_permissions(self):
        if self.request.method == "GET":
            return [IsPublicationManager()]
        return [IsPublicationOwnerOrSuperuser()]

    def get(self, request):
        managers = PublicationManager.objects.filter(is_active=True).select_related("user")
        from .serializers import PublicationManagerSerializer
        return Response(PublicationManagerSerializer(managers, many=True).data)

    def post(self, request):
        user_id = request.data.get("user")
        if type(user_id) is not int:
            return Response({"user": "A numeric user id is required."}, status=400)
        if set(request.data) - {"user", "is_primary_owner", "is_active"}:
            return Response({"detail": "Unexpected manager fields."}, status=400)
        if "is_primary_owner" in request.data:
            value = request.data["is_primary_owner"]
            if type(value) is not bool:
                return Response(
                    {"is_primary_owner": "A JSON boolean is required."},
                    status=400,
                )
            if value:
                return Response(
                    {"detail": "Use the protected ownership bootstrap or transfer flow."},
                    status=400,
                )
        if "is_active" in request.data:
            value = request.data["is_active"]
            if type(value) is not bool:
                return Response(
                    {"is_active": "A JSON boolean is required."},
                    status=400,
                )
            if not value:
                return Response(
                    {"detail": "Create a manager active, then revoke access explicitly."},
                    status=400,
                )
        try:
            user = User.objects.get(pk=user_id)
        except User.DoesNotExist:
            return Response({"detail": "User not found."}, status=404)
        try:
            from .services import set_publication_manager
            manager, created = set_publication_manager(
                user=user,
                granted_by=request.user,
                is_active=True,
            )
        except (ValueError, ValidationError) as exc:
            message = exc.messages[0] if hasattr(exc, "messages") else str(exc)
            return Response({"detail": message}, status=400)

        from .serializers import PublicationManagerSerializer
        return Response(
            PublicationManagerSerializer(manager).data,
            status=201 if created else 200,
        )


class PublicationManagerDetailView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_sensitive"

    def get_permissions(self):
        return [IsOwnerOrSelfRevokingManager()]

    def get_object(self, pk):
        try:
            return PublicationManager.objects.select_related("user").get(pk=pk)
        except PublicationManager.DoesNotExist:
            return None

    def patch(self, request, pk):
        manager = self.get_object(pk)
        if not manager:
            return Response({"detail": "Publication manager not found."}, status=404)

        if set(request.data) != {"is_active"}:
            return Response(
                {"detail": "Only is_active may be changed here; ownership uses a separate flow."},
                status=400,
            )
        is_active = request.data["is_active"]
        if type(is_active) is not bool:
            return Response({"is_active": "A JSON boolean is required."}, status=400)

        try:
            if not is_active:
                from .services import revoke_publication_manager
                manager = revoke_publication_manager(manager, request.user)
            elif manager.is_primary_owner and not manager.is_active:
                if not request.user.is_superuser:
                    return Response(
                        {"detail": "Only a Django superuser may recover an inactive primary owner."},
                        status=403,
                    )
                from .services import set_publication_manager
                manager, _ = set_publication_manager(
                    manager.user,
                    request.user,
                    is_primary_owner=True,
                    is_active=True,
                )
            elif not manager.is_active:
                from .services import set_publication_manager
                manager, _ = set_publication_manager(
                    manager.user,
                    request.user,
                    is_active=True,
                )
        except (ValueError, ValidationError) as exc:
            message = exc.messages[0] if hasattr(exc, "messages") else str(exc)
            return Response({"detail": message}, status=400)

        from .serializers import PublicationManagerSerializer
        return Response(PublicationManagerSerializer(manager).data)


class OwnershipTransferView(APIView):
    permission_classes = [IsPublicationManager]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_sensitive"

    def post(self, request, pk):
        if request.data:
            return Response({"detail": "This operation does not accept a request body."}, status=400)
        try:
            manager = PublicationManager.objects.select_related("user").get(pk=pk)
        except PublicationManager.DoesNotExist:
            return Response({"detail": "Publication manager not found."}, status=404)
        try:
            from .services import transfer_primary_ownership
            manager = transfer_primary_ownership(manager, request.user)
        except (ValueError, ValidationError) as exc:
            message = exc.messages[0] if hasattr(exc, "messages") else str(exc)
            return Response({"detail": message}, status=403)
        from .serializers import PublicationManagerSerializer
        return Response(PublicationManagerSerializer(manager).data)


class OwnershipRecoveryView(APIView):
    permission_classes = [IsDjangoSuperuser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_sensitive"

    def post(self, request, pk):
        if request.data:
            return Response({"detail": "This operation does not accept a request body."}, status=400)
        try:
            manager = PublicationManager.objects.select_related("user").get(pk=pk)
        except PublicationManager.DoesNotExist:
            return Response({"detail": "Publication manager not found."}, status=404)
        try:
            from .services import recover_primary_ownership
            manager = recover_primary_ownership(manager, request.user)
        except (ValueError, ValidationError) as exc:
            message = exc.messages[0] if hasattr(exc, "messages") else str(exc)
            return Response({"detail": message}, status=400)
        from .serializers import PublicationManagerSerializer
        return Response(PublicationManagerSerializer(manager).data)


@method_decorator(csrf_protect, name="dispatch")
class OwnerInvitationView(APIView):
    permission_classes = [IsDjangoSuperuser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_sensitive"

    def post(self, request):
        serializer = OwnerInvitationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]
        display_name = serializer.validated_data["display_name"].strip()
        if not display_name:
            raise serializers.ValidationError({"display_name": "A display name is required."})
        if User.objects.filter(email__iexact=email).exists():
            return Response(
                {"detail": "An account with this email address already exists."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if PublicationManager.objects.filter(is_primary_owner=True).exists():
            return Response(
                {"detail": "A primary owner already exists."},
                status=status.HTTP_409_CONFLICT,
            )

        action_token, raw_token = create_action_token(
            purpose=AccountActionToken.Purpose.OWNER_INVITATION,
            email=email,
            display_name=display_name,
            created_by=request.user,
            lifetime=invitation_lifetime(),
        )
        audit_owner_invitation(request.user, email)
        url = setup_url(raw_token)
        try:
            deliver_action_email(
                email=email,
                subject="Set up your publication owner account",
                message=f"Use this secure, single-use link to create your account:\n\n{url}",
            )
        except (ImproperlyConfigured, OSError, RuntimeError, smtplib.SMTPException) as exc:
            _email_delivery_failed(action_token)
            return _email_error_response(exc)

        response_data = {"detail": "The invitation has been sent."}
        if settings.DEBUG:
            response_data["setup_url"] = url
        return Response(response_data, status=status.HTTP_201_CREATED)


@method_decorator(csrf_protect, name="dispatch")
class OwnerInvitationRedemptionView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_invitation_redeem"

    def post(self, request):
        serializer = PasswordPairSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action_token = find_action_token(
            serializer.validated_data["token"],
            AccountActionToken.Purpose.OWNER_INVITATION,
        )
        if not action_token:
            return Response(
                {"detail": "This setup link is invalid, expired or already used."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            with transaction.atomic():
                action_token = AccountActionToken.objects.select_for_update().get(
                    pk=action_token.pk
                )
                if not action_token.is_usable:
                    return Response(
                        {"detail": "This setup link is invalid, expired or already used."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if (
                    User.objects.filter(email__iexact=action_token.email).exists()
                    or PublicationManager.objects.filter(is_primary_owner=True).exists()
                ):
                    return Response(
                        {"detail": "The invitation can no longer be redeemed."},
                        status=status.HTTP_409_CONFLICT,
                    )
                _validate_password(
                    serializer.validated_data["password"],
                    action_token.email,
                    action_token.display_name,
                )
                user = User.objects.create_user(
                    email=action_token.email,
                    password=serializer.validated_data["password"],
                    display_name=action_token.display_name,
                    role=User.Role.CREATOR,
                )
                manager = PublicationManager.objects.create(
                    user=user,
                    is_primary_owner=True,
                    is_active=True,
                    granted_by=action_token.created_by,
                )
                action_token.user = user
                action_token.consumed_at = timezone.now()
                action_token.save(update_fields=("user", "consumed_at"))
                PublicationManagerAuditLog.objects.create(
                    action=PublicationManagerAuditLog.Action.OWNER_BOOTSTRAPPED,
                    actor=action_token.created_by,
                    manager=manager,
                    new_owner=user,
                    target_email=user.email,
                )
        except IntegrityError:
            return Response(
                {"detail": "The invitation can no longer be redeemed."},
                status=status.HTTP_409_CONFLICT,
            )
        return Response({"detail": "Your owner account is ready. You can now sign in."})


@method_decorator(csrf_protect, name="dispatch")
class ManagerInvitationRedemptionView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_invitation_redeem"

    def post(self, request):
        serializer = PasswordPairSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action_token = find_action_token(
            serializer.validated_data["token"],
            AccountActionToken.Purpose.MANAGER_INVITATION,
        )
        if not action_token or not action_token.user_id:
            return Response(
                {"detail": "This setup link is invalid, expired or already used."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            with transaction.atomic():
                action_token = AccountActionToken.objects.select_for_update().get(
                    pk=action_token.pk
                )
                user = User.objects.select_for_update().get(pk=action_token.user_id)
                if (
                    not action_token.is_usable
                    or user.is_active
                    or not action_token.created_by
                    or user.email.casefold() != action_token.email.casefold()
                ):
                    return Response(
                        {"detail": "This setup link is invalid, expired or already used."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if user.role != User.Role.CREATOR or user.has_usable_password():
                    return Response(
                        {"detail": "This account cannot redeem the setup link."},
                        status=status.HTTP_409_CONFLICT,
                    )
                _validate_password(
                    serializer.validated_data["password"],
                    user.email,
                    user.display_name,
                )
                user.set_password(serializer.validated_data["password"])
                user.is_active = True
                user.save(update_fields=("password", "is_active"))
                from .services import set_publication_manager
                manager, _ = set_publication_manager(
                    user,
                    action_token.created_by,
                    is_active=True,
                )
                if manager.is_primary_owner:
                    raise ValueError("A primary owner cannot redeem a secondary-manager invitation.")
                action_token.consumed_at = timezone.now()
                action_token.save(update_fields=("consumed_at",))
        except IntegrityError:
            return Response(
                {"detail": "This setup link cannot be redeemed."},
                status=status.HTTP_409_CONFLICT,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_409_CONFLICT)
        return Response({"detail": "Your manager account is ready. You can now sign in."})


@method_decorator(csrf_protect, name="dispatch")
class PasswordResetRequestView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_password_reset_request"

    def post(self, request):
        from .lockout import (
            account_key,
            client_ip,
            ip_key,
            is_locked,
            register_failure,
        )

        serializer = EmailRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]
        ip = client_ip(request)
        from .turnstile import turnstile_enabled, verify_turnstile

        if turnstile_enabled() and not verify_turnstile(
            request.data.get("turnstile_token"), ip, timeout=3
        ):
            return Response(
                {"detail": "Please complete the security check and try again."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        generic = {
            "detail": "If an active account matches that email, reset instructions will be sent."
        }
        if is_locked("reset", ip_key(ip)):
            return Response(
                {"detail": "Too many attempts. Try again later."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        if is_locked("reset", account_key(email)):
            # Stay generic so a lock never reveals whether the email exists.
            return Response(generic)
        register_failure("reset", ip_key(ip), limit=20)
        attempts = register_failure("reset", account_key(email))
        if attempts >= 8:
            return Response(generic)
        user = User.objects.filter(email__iexact=email, is_active=True).first()
        if user:
            action_token, raw_token = create_action_token(
                purpose=AccountActionToken.Purpose.PASSWORD_RESET,
                email=user.email,
                user=user,
                lifetime=password_reset_lifetime(),
            )
            try:
                deliver_action_email(
                    email=user.email,
                    subject="Reset your account password",
                    message=(
                        "Use this secure, single-use link to choose a new password:\n\n"
                        f"{password_reset_url(raw_token)}"
                    ),
                )
            except (ImproperlyConfigured, OSError, RuntimeError, smtplib.SMTPException) as exc:
                _email_delivery_failed(action_token)
                return _generic_reset_response(exc)
        return Response(generic)


def _generic_reset_response(exc):
    logger.exception("Password-reset email delivery failed.")
    return Response(
        {"detail": "If an active account matches that email, reset instructions will be sent."}
    )


@method_decorator(csrf_protect, name="dispatch")
class PasswordResetConfirmView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_password_reset_confirm"

    def post(self, request):
        serializer = PasswordPairSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action_token = find_action_token(
            serializer.validated_data["token"],
            AccountActionToken.Purpose.PASSWORD_RESET,
        )
        if not action_token or not action_token.user_id:
            return Response(
                {"detail": "This reset link is invalid, expired or already used."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            with transaction.atomic():
                action_token = AccountActionToken.objects.select_for_update().get(
                    pk=action_token.pk
                )
                if (
                    not action_token.is_usable
                    or not action_token.user.is_active
                    or action_token.user.email.casefold() != action_token.email.casefold()
                ):
                    return Response(
                        {"detail": "This reset link is invalid, expired or already used."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                _validate_password(
                    serializer.validated_data["password"],
                    action_token.user.email,
                    action_token.user.display_name,
                )
                action_token.user.set_password(serializer.validated_data["password"])
                action_token.user.save(update_fields=("password",))
                action_token.consumed_at = timezone.now()
                action_token.save(update_fields=("consumed_at",))
                AccountActionToken.objects.filter(
                    user=action_token.user,
                    purpose=AccountActionToken.Purpose.PASSWORD_RESET,
                    consumed_at__isnull=True,
                ).exclude(pk=action_token.pk).update(consumed_at=timezone.now())
        except ValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)}) from exc
        return Response({"detail": "Your password has been updated. Sign in with your new password."})


import base64
import hashlib
import json
import secrets
from urllib.parse import urlencode, urlsplit, quote
from urllib.request import HTTPRedirectHandler, Request as UrlRequest, build_opener
from urllib.error import HTTPError, URLError

from django.http import HttpResponseRedirect

GOOGLE_STATE_MAX_AGE_SECONDS = 600


class _GoogleNoRedirectHandler(HTTPRedirectHandler):
    def redirect_request(self, request, file_pointer, code, message, headers, new_url):
        return None


def _open_google_https(request_or_url, timeout=10):
    """Open only fixed https Google endpoints, with timeouts and no redirects."""
    request = (
        request_or_url
        if isinstance(request_or_url, UrlRequest)
        else UrlRequest(request_or_url)
    )
    parsed = urlsplit(request.full_url)
    if (
        parsed.scheme != "https"
        or parsed.hostname != "oauth2.googleapis.com"
        or parsed.username
        or parsed.password
        or parsed.port not in (None, 443)
    ):
        raise URLError("Unsupported Google endpoint.")
    opener = build_opener(_GoogleNoRedirectHandler)
    return opener.open(request, timeout=timeout)


def _safe_next_path(value):
    if not isinstance(value, str):
        return "/"
    value = value.strip()
    if not value or not value.startswith("/") or value.startswith("//"):
        return "/"
    if "\\" in value or any(ord(char) < 32 or ord(char) == 127 for char in value):
        return "/"
    lowered = value.lower()
    if lowered.startswith("/javascript:") or lowered.startswith("/data:"):
        return "/"
    parsed = urlsplit(value)
    if parsed.scheme or parsed.netloc:
        return "/"
    return value


def _google_configured():
    return bool(
        settings.GOOGLE_OAUTH_CLIENT_ID
        and settings.GOOGLE_OAUTH_CLIENT_SECRET
        and settings.GOOGLE_OAUTH_REDIRECT_URI
    )


def _verify_google_id_token(id_token):
    """Verify a Google ID token and return (claims, error_code).

    Google's tokeninfo endpoint validates the signature and issuer on
    Google's side. We also check the audience, expiry and verified email.
    """
    if not isinstance(id_token, str) or not id_token.strip():
        return None, "invalid_id_token"
    try:
        with _open_google_https(
            "https://oauth2.googleapis.com/tokeninfo?id_token="
            + quote(id_token.strip(), safe=""),
            timeout=10,
        ) as response:
            claims = json.loads(response.read(100000))
    except (HTTPError, URLError, TimeoutError, OSError, json.JSONDecodeError):
        return None, "invalid_id_token"
    if not isinstance(claims, dict):
        return None, "invalid_id_token"
    if claims.get("aud") != settings.GOOGLE_OAUTH_CLIENT_ID:
        return None, "invalid_id_token"
    if claims.get("iss") not in {"https://accounts.google.com", "accounts.google.com"}:
        return None, "invalid_id_token"
    try:
        if int(claims.get("exp", 0)) <= int(timezone.now().timestamp()):
            return None, "invalid_id_token"
    except (TypeError, ValueError):
        return None, "invalid_id_token"
    if not isinstance(claims.get("email"), str) or not claims["email"].strip():
        return None, "invalid_id_token"
    email_verified = claims.get("email_verified")
    if email_verified not in (True, "true"):
        return None, "email_unverified"
    return claims, None


def _exchange_google_code(code, verifier):
    payload = urlencode(
        {
            "code": code,
            "client_id": settings.GOOGLE_OAUTH_CLIENT_ID,
            "client_secret": settings.GOOGLE_OAUTH_CLIENT_SECRET,
            "redirect_uri": settings.GOOGLE_OAUTH_REDIRECT_URI,
            "grant_type": "authorization_code",
            "code_verifier": verifier,
        }
    ).encode("utf-8")
    request = UrlRequest(
        "https://oauth2.googleapis.com/token",
        data=payload,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with _open_google_https(request, timeout=10) as response:
            result = json.loads(response.read(100000))
    except (HTTPError, URLError, TimeoutError, OSError, json.JSONDecodeError):
        return None
    if not isinstance(result, dict):
        return None
    return result


class GoogleOAuthStartView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_google"

    def get(self, request):
        if not _google_configured():
            return Response(
                {"detail": "Google sign-in is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        state = secrets.token_urlsafe(32)
        verifier = secrets.token_urlsafe(64)
        challenge = (
            base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("utf-8")).digest())
            .rstrip(b"=")
            .decode("ascii")
        )
        request.session["google_oauth_state"] = state
        request.session["google_oauth_verifier"] = verifier
        request.session["google_oauth_started_at"] = timezone.now().timestamp()
        request.session["google_oauth_next"] = _safe_next_path(
            request.query_params.get("next")
        )
        params = {
            "client_id": settings.GOOGLE_OAUTH_CLIENT_ID,
            "redirect_uri": settings.GOOGLE_OAUTH_REDIRECT_URI,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "access_type": "online",
            "prompt": "select_account",
        }
        url = "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode(params)
        return Response({"authorization_url": url})


class GoogleOAuthCallbackView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "account_google"

    def get(self, request):
        frontend = settings.FRONTEND_URL
        error = request.query_params.get("error")
        if error:
            code = "access_denied" if str(error) == "access_denied" else "cancelled"
            return HttpResponseRedirect(
                f"{frontend}/login?oauth_error={quote(code)}"
            )

        state = request.query_params.get("state")
        expected_state = request.session.pop("google_oauth_state", None)
        verifier = request.session.pop("google_oauth_verifier", None)
        started_at = request.session.pop("google_oauth_started_at", None)
        next_path = _safe_next_path(request.session.pop("google_oauth_next", "/"))
        if (
            not isinstance(state, str)
            or not expected_state
            or not secrets.compare_digest(state, expected_state)
            or not verifier
        ):
            return HttpResponseRedirect(
                f"{frontend}/login?oauth_error=invalid_state"
            )
        try:
            if (
                started_at is None
                or timezone.now().timestamp() - float(started_at)
                > GOOGLE_STATE_MAX_AGE_SECONDS
            ):
                return HttpResponseRedirect(
                    f"{frontend}/login?oauth_error=state_expired"
                )
        except (TypeError, ValueError):
            return HttpResponseRedirect(
                f"{frontend}/login?oauth_error=invalid_state"
            )

        code = request.query_params.get("code")
        if not isinstance(code, str) or not code.strip():
            return HttpResponseRedirect(
                f"{frontend}/login?oauth_error=missing_code"
            )

        token_data = _exchange_google_code(code.strip(), verifier)
        if not token_data:
            return HttpResponseRedirect(
                f"{frontend}/login?oauth_error=token_exchange_failed"
            )

        claims, verify_error = _verify_google_id_token(token_data.get("id_token"))
        if not claims:
            return HttpResponseRedirect(
                f"{frontend}/login?oauth_error={verify_error or 'invalid_id_token'}"
            )

        email = claims["email"].strip().lower()
        avatar_url = str(claims.get("picture") or "").strip()[:500]
        display_name = str(claims.get("name") or "").strip()[:150]
        user = User.objects.filter(email__iexact=email).first()
        if user is None:
            user = User.objects.create_user(
                email=email,
                password=None,
                display_name=display_name,
                role=User.Role.READER,
            )
            user.avatar_url = avatar_url
            user.needs_username_confirmation = True
            user.set_unusable_password()
            user.save(
                update_fields=(
                    "avatar_url",
                    "needs_username_confirmation",
                    "password",
                    "updated_at",
                )
            )
        else:
            if not user.is_active:
                return HttpResponseRedirect(
                    f"{frontend}/login?oauth_error=account_disabled"
                )
            update_fields = []
            if avatar_url and not user.avatar_url:
                user.avatar_url = avatar_url
                update_fields.append("avatar_url")
            if display_name and not user.display_name:
                user.display_name = display_name
                update_fields.append("display_name")
            if update_fields:
                update_fields.append("updated_at")
                user.save(update_fields=update_fields)

        login(request, user, backend="django.contrib.auth.backends.ModelBackend")
        enforce_session_limit(user, request.session.session_key)
        if user.needs_username_confirmation:
            return HttpResponseRedirect(
                f"{frontend}/choose-username?next={quote(next_path, safe='/')}"
            )
        return HttpResponseRedirect(f"{frontend}{next_path}")
