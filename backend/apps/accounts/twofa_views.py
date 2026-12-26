"""Owner and staff two-factor authentication (TOTP) API views."""

from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import twofa


class TwoFactorStatusView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        user = request.user
        required = twofa.is_two_factor_required(user)
        enabled = bool(user.totp_enabled_at)
        return Response(
            {
                "enabled": enabled,
                "required": required,
                "verified": twofa.session_verified(request) if required else True,
                "setup_required": required and not enabled,
                "recovery_codes_remaining": twofa.recovery_codes_remaining(user),
            }
        )


class TwoFactorSetupView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        user = request.user
        if user.totp_enabled_at:
            return Response(
                {"detail": "Two-factor authentication is already on."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        secret = twofa.generate_secret()
        user.totp_secret = secret
        user.save(update_fields=("totp_secret", "updated_at"))
        uri = twofa.provisioning_uri(user, secret)
        return Response(
            {
                "secret": secret,
                "otpauth_url": uri,
                "qr_data_uri": twofa.qr_data_uri(uri),
            }
        )


def _code_from(request):
    return str(request.data.get("code", "")).strip()


class TwoFactorEnableView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        user = request.user
        if user.totp_enabled_at:
            return Response(
                {"detail": "Two-factor authentication is already on."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not user.totp_secret:
            return Response(
                {"detail": "Start the two-factor setup first."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if twofa.verification_locked(user):
            return Response(
                {"detail": "Too many attempts. Try again later."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        if not twofa.verify_totp(user.totp_secret, _code_from(request)):
            twofa.register_verification_failure(user)
            twofa.record_mfa_audit("FAILED_2FA", user, detail="Enable code did not match")
            return Response(
                {"detail": "That code did not match. Try again."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        plain_codes, hashed = twofa.generate_recovery_codes()
        user.totp_enabled_at = timezone.now()
        user.mfa_recovery_codes = hashed
        user.save(update_fields=("totp_enabled_at", "mfa_recovery_codes", "updated_at"))
        twofa.clear_verification_failures(user)
        twofa.mark_session_verified(request)
        twofa.record_mfa_audit("ENABLE_2FA", user)
        return Response(
            {
                "detail": "Two-factor authentication is on.",
                "recovery_codes": plain_codes,
            }
        )


class TwoFactorVerifyView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        user = request.user
        if twofa.verification_locked(user):
            return Response(
                {"detail": "Too many attempts. Try again later."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        if not user.totp_enabled_at or not user.totp_secret:
            return Response(
                {"detail": "Two-factor authentication is not set up on this account."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not twofa.verify_totp(user.totp_secret, _code_from(request)):
            twofa.register_verification_failure(user)
            twofa.record_mfa_audit("FAILED_2FA", user, detail="Code did not match")
            return Response(
                {"detail": "That code did not match. Try again."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        twofa.clear_verification_failures(user)
        twofa.mark_session_verified(request)
        return Response({"detail": "Verified.", "verified": True})


class TwoFactorRecoverView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        user = request.user
        if twofa.verification_locked(user):
            return Response(
                {"detail": "Too many attempts. Try again later."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        if not user.totp_enabled_at:
            return Response(
                {"detail": "Two-factor authentication is not set up on this account."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not twofa.use_recovery_code(user, _code_from(request)):
            twofa.register_verification_failure(user)
            twofa.record_mfa_audit("FAILED_2FA", user, detail="Recovery code did not match")
            return Response(
                {"detail": "That recovery code did not match. Try again."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        twofa.clear_verification_failures(user)
        twofa.mark_session_verified(request)
        twofa.record_mfa_audit("RECOVERY_CODE_USED", user)
        return Response(
            {
                "detail": "Recovery code accepted. Set up a new code when you can.",
                "verified": True,
                "recovery_codes_remaining": twofa.recovery_codes_remaining(user),
            }
        )


class TwoFactorDisableView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        user = request.user
        password = str(request.data.get("password", ""))
        code = _code_from(request)
        if not user.check_password(password):
            return Response(
                {"detail": "That password is not correct."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not user.totp_enabled_at:
            return Response(
                {"detail": "Two-factor authentication is already off."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        valid = twofa.verify_totp(user.totp_secret, code)
        if not valid and code:
            valid = twofa.use_recovery_code(user, code)
        if not valid:
            return Response(
                {"detail": "Enter your password and a valid authenticator or recovery code."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user.totp_secret = ""
        user.totp_enabled_at = None
        user.mfa_recovery_codes = ""
        user.save(
            update_fields=(
                "totp_secret",
                "totp_enabled_at",
                "mfa_recovery_codes",
                "updated_at",
            )
        )
        twofa.clear_verification_failures(user)
        twofa.record_mfa_audit("DISABLE_2FA", user)
        return Response({"detail": "Two-factor authentication is off."})
