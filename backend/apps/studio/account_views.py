"""Owner-only account management endpoints for Studio > People > Accounts."""
from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db.models import Count, F, Q, Sum
from django.db.models.functions import Lower
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import (
    AccountModerationAuditLog,
    PublicationManager,
)
from apps.accounts.permissions import (
    IsPublicationOwnerOrSuperuser,
    is_platform_owner,
    is_primary_publication_owner,
)
from apps.core.query_params import clean_search
from apps.events.models import EventTicketOrder
from apps.memberships.models import (
    ArticlePurchase,
    Membership,
    PaymentTransaction,
)
from apps.products.models import ProductOrder

from .serializers import annotate_reader_stats

User = get_user_model()

ACCOUNT_FILTERS = ("all", "members", "not_members", "suspended", "staff")
ACCOUNT_SORTS = ("newest", "name", "pass_expiry")


class AccountPagination(PageNumberPagination):
    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 100


def _is_staff_account(user) -> bool:
    return bool(
        user.is_staff
        or user.is_superuser
        or user.role != User.Role.READER
    )


def _active_pass_filter(now):
    return Q(
        status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
        period_end__gt=now,
    ) & (Q(period_start__isnull=True) | Q(period_start__lte=now))


def _active_pass_ids(now):
    return Membership.objects.filter(_active_pass_filter(now)).values("reader_id")


def _is_owner_account(user) -> bool:
    if user.is_superuser or is_platform_owner(user):
        return True
    if is_primary_publication_owner(user):
        return True
    return PublicationManager.objects.filter(
        user=user, is_active=True, is_primary_owner=True
    ).exists()


def _audit_payload(row):
    return {
        "id": row.pk,
        "action": row.action,
        "action_label": row.get_action_display(),
        "actor_email": row.actor.email if row.actor_id else "",
        "actor_username": row.actor.username if row.actor_id else "",
        "target_email": row.target_email,
        "target_username": row.target.username if row.target_id else "",
        "target_id": row.target_id,
        "reason": row.reason,
        "created_at": row.created_at,
    }


def _account_row(user, actor_id):
    expires = getattr(user, "studio_membership_end", None)
    return {
        "id": user.pk,
        "username": user.username,
        "display_name": user.display_name,
        "email": user.email,
        "role": user.role,
        "is_staff_account": _is_staff_account(user),
        "is_self": user.pk == actor_id,
        "is_active": user.is_active,
        "is_banned": user.banned_at is not None,
        "banned_at": user.banned_at,
        "banned_reason": user.banned_reason,
        "account_type": "Member" if expires else "Reader",
        "pass_expires_at": expires,
        "articles_bought": getattr(user, "studio_articles_bought", 0) or 0,
        "created_at": user.created_at,
        "last_login": user.last_login,
    }


def _account_detail(user):
    now = timezone.now()
    passes = Membership.objects.filter(reader=user).select_related("plan")
    active = (
        passes.filter(_active_pass_filter(now)).order_by("-period_end").first()
    )
    latest = active or passes.order_by("-created_at", "-pk").first()
    pass_payload = None
    if latest is not None:
        pass_payload = {
            "id": latest.pk,
            "plan_name": latest.plan_name
            or (latest.plan.name if latest.plan_id and latest.plan else ""),
            "status": latest.status,
            "is_active": active is not None,
            "started_at": latest.period_start or latest.start_date,
            "expires_at": latest.period_end,
            "is_complimentary": bool(latest.is_complimentary),
            "price_paid": (
                str(latest.price_paid) if latest.price_paid is not None else None
            ),
        }

    articles_bought = ArticlePurchase.objects.filter(
        reader=user, status=ArticlePurchase.Status.SUCCESSFUL
    ).aggregate(total=Count("pk"))["total"] or 0
    total_spent = PaymentTransaction.objects.filter(
        reader=user, status=PaymentTransaction.Status.SUCCESSFUL
    ).aggregate(total=Sum("amount"))["total"] or Decimal("0")
    orders = ProductOrder.objects.filter(reader=user).aggregate(total=Count("pk"))[
        "total"
    ] or 0
    tickets = EventTicketOrder.objects.filter(reader=user).aggregate(
        total=Count("pk")
    )["total"] or 0
    audit_rows = (
        AccountModerationAuditLog.objects.filter(target=user)
        .select_related("actor", "target")
        .order_by("-created_at", "-id")[:5]
    )

    return {
        "profile": {
            **_account_row(user, getattr(user, "_viewer_id", None)),
            "owner_note": user.owner_note,
            "is_owner_account": _is_owner_account(user),
        },
        "pass": pass_payload,
        "stats": {
            "articles_bought": articles_bought,
            "total_spent": f"{Decimal(total_spent).quantize(Decimal('0.01'))}",
            "currency": "KES",
            "orders": orders,
            "tickets": tickets,
        },
        "recent_audit": [_audit_payload(row) for row in audit_rows],
    }


class StudioAccountListView(APIView):
    """Every account (readers, staff and owners) with whitelisted filters."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        now = timezone.now()
        queryset = User.objects.all()

        filter_key = (
            str(request.query_params.get("filter", "all")).strip().lower() or "all"
        )
        if filter_key not in ACCOUNT_FILTERS:
            raise ValidationError(
                {"filter": "Choose all, members, not members, suspended, or staff."}
            )
        if filter_key == "members":
            queryset = queryset.filter(pk__in=_active_pass_ids(now))
        elif filter_key == "not_members":
            queryset = queryset.exclude(pk__in=_active_pass_ids(now))
        elif filter_key == "suspended":
            queryset = queryset.filter(banned_at__isnull=False)
        elif filter_key == "staff":
            queryset = queryset.filter(
                Q(is_staff=True)
                | Q(is_superuser=True)
                | ~Q(role=User.Role.READER)
            )

        search = clean_search(request, strip_at=True)
        if search:
            queryset = queryset.filter(
                Q(username__icontains=search)
                | Q(display_name__icontains=search)
                | Q(email__icontains=search)
            )

        sort_key = (
            str(request.query_params.get("sort", "newest")).strip().lower()
            or "newest"
        )
        if sort_key not in ACCOUNT_SORTS:
            raise ValidationError(
                {"sort": "Choose newest, name, or pass expiry."}
            )

        queryset = annotate_reader_stats(queryset, now)
        if sort_key == "name":
            queryset = queryset.order_by(
                Lower("display_name"), Lower("username"), "pk"
            )
        elif sort_key == "pass_expiry":
            queryset = queryset.order_by(
                F("studio_membership_end").asc(nulls_last=True), "pk"
            )
        else:
            queryset = queryset.order_by("-created_at", "-pk")

        paginator = AccountPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        rows = page if page is not None else list(queryset)
        data = [_account_row(user, request.user.pk) for user in rows]
        if page is not None:
            return paginator.get_paginated_response(data)
        return Response({"count": len(data), "results": data})


class StudioAccountDetailView(APIView):
    """Owner-only account detail; PATCH edits the private owner note only."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def _get_account(self, pk):
        return get_object_or_404(User.objects.all(), pk=pk)

    def get(self, request, pk):
        account = self._get_account(pk)
        return Response(_account_detail_with_viewer(account, request.user.pk))

    def patch(self, request, pk):
        account = self._get_account(pk)
        if "owner_note" not in request.data:
            return Response(
                {"owner_note": "Send an owner_note value."}, status=400
            )
        note = str(request.data.get("owner_note") or "").strip()
        if len(note) > 2000:
            return Response(
                {"owner_note": "Keep the note under 2000 characters."}, status=400
            )
        # Only the private note is writable. Role, email, ban and staff fields
        # sent in the same request are ignored on purpose.
        account.owner_note = note
        account.save(update_fields=("owner_note", "updated_at"))
        return Response(_account_detail_with_viewer(account, request.user.pk))


def _account_detail_with_viewer(account, viewer_id):
    account._viewer_id = viewer_id
    payload = _account_detail(account)
    payload["profile"]["is_self"] = account.pk == viewer_id
    return payload


class StudioAccountExtendPassView(APIView):
    """Owner-only: add days to an account's current pass."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request, pk):
        account = get_object_or_404(User.objects.all(), pk=pk)
        raw_days = request.data.get("days")
        try:
            days = int(raw_days)
        except (TypeError, ValueError):
            return Response(
                {"days": "Enter a whole number of days."}, status=400
            )
        if days < 1 or days > 3650:
            return Response(
                {"days": "Choose between 1 and 3650 days."}, status=400
            )
        now = timezone.now()
        membership = (
            Membership.objects.filter(
                reader=account,
                status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                period_end__gt=now,
            )
            .order_by("-period_end")
            .first()
        )
        if membership is None:
            return Response(
                {"detail": "No active pass was found for this account."},
                status=404,
            )
        from apps.memberships.services import sync_membership_entitlement

        membership.period_end = (membership.period_end or now) + timedelta(
            days=days
        )
        membership.save(update_fields=("period_end", "updated_at"))
        sync_membership_entitlement(membership)
        return Response(
            {
                "detail": f"Pass extended by {days} day{'s' if days != 1 else ''}.",
                "period_end": membership.period_end,
            }
        )
