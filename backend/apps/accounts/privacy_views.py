"""Self-service data export and account deletion for readers."""
from __future__ import annotations

from django.contrib.auth import logout
from django.contrib.sessions.models import Session
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.community.models import CommunityMessage
from apps.events.models import EventTicketOrder
from apps.memberships.models import Membership, PaymentTransaction
from apps.products.models import Order, ProductOrder
from apps.rewards.models import RewardGrant

from .models import AccountModerationAuditLog, PublicationManager, User
from .permissions import is_platform_owner, is_primary_publication_owner


def _values(queryset, fields):
    available = {field.name for field in queryset.model._meta.fields}
    return list(queryset.values(*[field for field in fields if field in available]))


def build_account_export(user: User) -> dict:
    """Everything the reader owns, and nothing that belongs to someone else."""
    return {
        "generated_at": timezone.now().isoformat(),
        "profile": {
            "id": user.id,
            "username": user.username,
            "display_name": user.display_name,
            "email": user.email,
            "role": user.role,
            "created_at": user.created_at.isoformat() if user.created_at else None,
            "terms_version": user.terms_version,
            "terms_accepted_at": (
                user.terms_accepted_at.isoformat() if user.terms_accepted_at else None
            ),
        },
        "product_orders": _values(
            ProductOrder.objects.filter(reader=user).order_by("-created_at"),
            [
                "id",
                "product_name",
                "quantity",
                "amount",
                "currency",
                "status",
                "transaction_reference",
                "created_at",
            ],
        ),
        "shop_orders": _values(
            Order.objects.filter(reader=user).order_by("-created_at"),
            [
                "id",
                "order_number",
                "status",
                "total",
                "currency",
                "customer_name",
                "email",
                "phone",
                "created_at",
            ],
        ),
        "ticket_orders": [
            {
                **_order,
                "tickets": _values(
                    order.tickets.order_by("ticket_index"),
                    ["id", "code", "ticket_index", "holder_name", "checked_in_at"],
                ),
            }
            for order in EventTicketOrder.objects.filter(reader=user).order_by("-created_at")
            for _order in [
                _values(
                    EventTicketOrder.objects.filter(pk=order.pk),
                    [
                        "id",
                        "event_title",
                        "ticket_type_name",
                        "quantity",
                        "amount",
                        "currency",
                        "status",
                        "transaction_reference",
                        "created_at",
                    ],
                )[0]
            ]
        ],
        "payments": _values(
            PaymentTransaction.objects.filter(reader=user).order_by("-created_at"),
            [
                "id",
                "internal_reference",
                "external_reference",
                "amount",
                "currency",
                "transaction_type",
                "status",
                "created_at",
            ],
        ),
        "rewards": _values(
            RewardGrant.objects.filter(user=user).order_by("-created_at"),
            [
                "id",
                "kind",
                "pass_days",
                "credits_granted",
                "credits_remaining",
                "note",
                "reason",
                "expires_at",
                "revoked_at",
                "created_at",
            ],
        ),
        "community_messages": _values(
            CommunityMessage.objects.filter(author=user).order_by("created_at"),
            ["id", "channel_id", "body", "created_at"],
        ),
    }


class AccountExportView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        return Response(build_account_export(request.user))


class AccountDeleteSerializer(serializers.Serializer):
    password = serializers.CharField(write_only=True, trim_whitespace=False)


class AccountDeleteView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        serializer = AccountDeleteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user
        if (
            user.is_superuser
            or is_platform_owner(user)
            or is_primary_publication_owner(user)
            or PublicationManager.objects.filter(
                user=user, is_active=True, is_primary_owner=True
            ).exists()
        ):
            return Response(
                {"detail": "The owner account cannot be deleted here."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not user.check_password(serializer.validated_data["password"]):
            return Response(
                {"detail": "That password is not correct."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        placeholder_email = f"deleted_{user.id}@deleted.invalid"
        placeholder_username = f"deleted_{user.id}"[:20]
        with transaction.atomic():
            # Keep financial and ticket records, but remove personal details.
            ProductOrder.objects.filter(reader=user).update(
                recipient_name="Deleted user",
                phone="",
                address_line_1="",
                address_line_2="",
                city="",
                region="",
                postal_code="",
                country="",
            )
            Order.objects.filter(reader=user).update(
                customer_name="Deleted user",
                phone="",
                email=placeholder_email,
                delivery_address="",
                delivery_city="",
                delivery_region="",
                note="",
            )
            EventTicketOrder.objects.filter(reader=user).update(
                holder_name="Deleted user",
                holder_email=placeholder_email,
            )
            for order in EventTicketOrder.objects.filter(reader=user):
                order.tickets.update(holder_name="Deleted user")
            PaymentTransaction.objects.filter(reader=user).update(
                metadata={}, mismatch_reason={}
            )
            CommunityMessage.objects.filter(author=user).update(author=None)

            user.username = placeholder_username
            user.username_normalized = placeholder_username.lower()
            user.email = placeholder_email
            user.display_name = ""
            user.avatar_url = ""
            user.first_name = ""
            user.last_name = ""
            user.owner_note = ""
            user.totp_secret = ""
            user.totp_enabled_at = None
            user.mfa_recovery_codes = ""
            user.needs_username_confirmation = False
            user.is_active = False
            user.set_unusable_password()
            user.save()

            for session in Session.objects.filter(expire_date__gt=timezone.now()):
                try:
                    if str(session.get_decoded().get("_auth_user_id")) == str(user.id):
                        session.delete()
                except Exception:
                    continue

            AccountModerationAuditLog.objects.create(
                action=AccountModerationAuditLog.Action.ACCOUNT_DELETED,
                actor=None,
                target=user,
                target_email=placeholder_email,
                reason="Self-service account deletion",
                metadata={"user_id": user.id},
            )

        logout(request)
        return Response({"detail": "Your account has been deleted."})
