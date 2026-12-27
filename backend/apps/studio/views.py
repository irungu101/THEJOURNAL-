from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.timezone import now
from rest_framework import serializers, status
from rest_framework.generics import (
    ListAPIView,
    ListCreateAPIView,
    RetrieveUpdateAPIView,
)
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationManager, IsPublicationOwnerOrSuperuser
from apps.articles.models import Article, ArticleComment
from apps.memberships.models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    PaymentTransaction,
)
from apps.promotions.models import Promotion

from apps.memberships.serializers import ArticlePurchaseSerializer
from .serializers import (
    StudioCommunityCommentModerationSerializer,
    StudioCommunityCommentSerializer,
    StudioReaderEntitlementSerializer,
    StudioReaderMembershipSerializer,
    StudioReaderPurchaseSerializer,
    StudioReaderSerializer,
    StudioReaderTransactionSerializer,
)

User = get_user_model()


class StudioPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


def _successful_revenue(transaction_type, period_start, now):
    records = (
        PaymentTransaction.objects.filter(
            transaction_type=transaction_type,
            status=PaymentTransaction.Status.SUCCESSFUL,
            confirmed_at__gte=period_start,
            confirmed_at__lte=now,
            refunded_at__isnull=True,
        )
        .exclude(
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            related_purchase__status=ArticlePurchase.Status.REFUNDED,
        )
        .values("currency")
        .annotate(total_amount=Sum("amount"), transaction_count=Count("pk"))
        .order_by("currency")
    )
    return [
        {
            "currency": record["currency"],
            "amount": str(record["total_amount"]),
            "successful_transactions": record["transaction_count"],
        }
        for record in records
    ]


class StudioDashboardView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        now = timezone.now()
        period_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        from .finance_views import _nairobi_day_bounds, money
        from apps.products.models import Order as ShopOrder

        today_nairobi = _nairobi_day_bounds(now)
        active_memberships = Membership.objects.filter(
            status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
            period_end__isnull=False,
            period_end__gte=now,
        ).filter(Q(period_start__isnull=True) | Q(period_start__lte=now))
        published_articles = Article.objects.filter(
            status=Article.Status.PUBLISHED,
            published_at__isnull=False,
            published_at__lte=now,
        )

        recent_readers = User.objects.filter(
            role=User.Role.READER,
        ).order_by("-created_at", "-pk")[:5]
        recent_transactions = (
            PaymentTransaction.objects.select_related("reader")
            .order_by("-created_at", "-pk")[:5]
        )
        recent_comments = (
            ArticleComment.objects.select_related("article", "author")
            .order_by("-created_at", "-pk")[:5]
        )

        from apps.community.models import (
            CommunityChannel,
            CommunityChannelReadState,
            CommunityMessage,
            MessageReport,
        )
        from apps.events.models import Event, EventTicketOrder
        from apps.memberships.models import MembershipPlan
        from apps.products.models import Product
        from apps.products.shop_services import low_stock_products

        read_states = dict(
            CommunityChannelReadState.objects.filter(user=request.user).values_list(
                "channel_id", "last_read_message_id"
            )
        )
        unread_messages = 0
        for channel in CommunityChannel.objects.only("id"):
            last_read = read_states.get(channel.id, 0)
            unread_messages += (
                CommunityMessage.objects.filter(
                    channel=channel,
                    id__gt=last_read,
                    deleted_at__isnull=True,
                )
                .exclude(author=request.user)
                .count()
            )

        week_end = now + timedelta(days=7)
        week_events = (
            Event.objects.filter(start_at__gte=now, start_at__lte=week_end)
            .exclude(status=Event.Status.ARCHIVED)
            .order_by("start_at")[:5]
        )
        events_this_week = []
        for event in week_events:
            sold = (
                EventTicketOrder.objects.filter(
                    event=event, status=EventTicketOrder.Status.SUCCESSFUL
                ).aggregate(total=Sum("quantity"))["total"]
                or 0
            )
            events_this_week.append(
                {
                    "id": event.id,
                    "title": event.title,
                    "slug": event.slug,
                    "start_at": event.start_at,
                    "tickets_sold": sold,
                }
            )

        summary = {
            "scheduled_articles": Article.objects.filter(
                status=Article.Status.SCHEDULED,
            ).count(),
            "pending_payments": PaymentTransaction.objects.filter(
                status=PaymentTransaction.Status.PENDING,
            ).count(),
            "open_community_reports": MessageReport.objects.filter(
                status=MessageReport.Status.OPEN
            ).count(),
            "upcoming_events": Event.objects.filter(
                start_at__gte=now,
            ).exclude(status="CANCELLED").count(),
            "new_readers_this_month": User.objects.filter(
                role=User.Role.READER, created_at__gte=period_start
            ).count(),
            "revenue_today": money(
                PaymentTransaction.objects.filter(
                    status=PaymentTransaction.Status.SUCCESSFUL,
                    created_at__gte=today_nairobi[0],
                    created_at__lt=today_nairobi[1],
                ).aggregate(total=Sum("amount"))["total"]
            ),
            "orders_to_prepare": ShopOrder.objects.filter(
                status__in=(ShopOrder.Status.PAID, ShopOrder.Status.READY)
            ).count(),
            "unread_messages": unread_messages,
            "events_this_week": events_this_week,
            "low_stock_count": low_stock_products().count(),
            "has_membership_plans": MembershipPlan.objects.filter(
                is_active=True, price__gt=0
            ).exists(),
            "has_products": Product.objects.exclude(
                status=Product.Status.ARCHIVED
            ).exists(),
            "has_events": Event.objects.exists(),
        }

        needs_attention = []
        for order in ShopOrder.objects.filter(status=ShopOrder.Status.NEEDS_ATTENTION).order_by("-created_at")[:5]:
            needs_attention.append(
                {
                    "kind": "shop_order",
                    "label": f"Shop order {order.order_number} needs attention",
                    "amount": money(order.total),
                    "created_at": order.created_at,
                }
            )
        for payment in PaymentTransaction.objects.filter(
            status=PaymentTransaction.Status.MISMATCH
        ).order_by("-created_at")[:5]:
            needs_attention.append(
                {
                    "kind": "payment_mismatch",
                    "label": f"Payment {payment.internal_reference} amount mismatch",
                    "amount": money(payment.amount),
                    "created_at": payment.created_at,
                }
            )
        return Response(
            {
                "summary_extra": summary,
                "needs_attention": needs_attention,
                "generated_at": now,
                "financial_period": {
                    "start": period_start,
                    "end": now,
                    "timezone": "UTC",
                    "label": "Current calendar month to date",
                },
                "summary": {
                    "registered_readers": User.objects.filter(
                        role=User.Role.READER,
                    ).count(),
                    "active_memberships": active_memberships.count(),
                    "published_articles": published_articles.count(),
                    "draft_articles": Article.objects.filter(
                        status=Article.Status.DRAFT,
                    ).count(),
                    "promotions": Promotion.objects.count(),
                    "eligible_promotions": Promotion.objects.eligible(now).count(),
                    "scheduled_articles": Article.objects.filter(
                        status=Article.Status.SCHEDULED,
                    ).count(),
                    "pending_payments": PaymentTransaction.objects.filter(
                        status=PaymentTransaction.Status.PENDING,
                    ).count(),
                    "open_community_reports": 0,
                    "upcoming_events": 0,
                },
                "today_revenue": {
                    "memberships": _successful_revenue(
                        PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
                        today_start,
                        now,
                    ),
                    "article_purchases": _successful_revenue(
                        PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
                        today_start,
                        now,
                    ),
                },
                "revenue": {
                    "memberships": _successful_revenue(
                        PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
                        period_start,
                        now,
                    ),
                    "article_purchases": _successful_revenue(
                        PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
                        period_start,
                        now,
                    ),
                },
                "recent_readers": StudioReaderSerializer(
                    recent_readers,
                    many=True,
                ).data,
                "recent_transactions": [
                    {
                        "id": transaction.pk,
                        "reader": {
                            "id": transaction.reader_id,
                            "email": transaction.reader.email,
                            "display_name": transaction.reader.display_name,
                        },
                        "amount": transaction.amount,
                        "currency": transaction.currency,
                        "transaction_type": transaction.transaction_type,
                        "status": transaction.status,
                        "internal_reference": transaction.internal_reference,
                        "created_at": transaction.created_at,
                        "confirmed_at": transaction.confirmed_at,
                        "refunded_at": transaction.refunded_at,
                    }
                    for transaction in recent_transactions
                ],
                "recent_community_activity": StudioCommunityCommentSerializer(
                    recent_comments,
                    many=True,
                ).data,
            }
        )


class StudioReaderListView(ListAPIView):
    permission_classes = (IsPublicationManager,)
    serializer_class = StudioReaderSerializer
    pagination_class = StudioPagination

    def get_queryset(self):
        queryset = User.objects.filter(role=User.Role.READER)
        search = self.request.query_params.get("search", "").strip()
        if search:
            search_term = search.lstrip("@")
            queryset = queryset.filter(
                Q(email__icontains=search_term)
                | Q(display_name__icontains=search_term)
                | Q(username__icontains=search_term)
            )

        status_filter = self.request.query_params.get("status", "").strip().lower()
        if status_filter not in ("", "active", "inactive", "banned"):
            raise serializers.ValidationError(
                {"status": "Choose active, inactive, or suspended."}
            )
        if status_filter == "banned":
            queryset = queryset.filter(banned_at__isnull=False)
        elif status_filter == "active":
            queryset = queryset.filter(is_active=True, banned_at__isnull=True)
        elif status_filter == "inactive":
            queryset = queryset.filter(is_active=False)
        type_filter = self.request.query_params.get("type", "").strip().lower()
        if type_filter not in ("", "reader", "member"):
            raise serializers.ValidationError(
                {"type": "Choose reader or member."}
            )
        if type_filter:
            now = timezone.now()
            active_reader_ids = Membership.objects.filter(
                status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                period_end__gt=now,
                period_start__lte=now,
            ).values("reader_id")
            if type_filter == "member":
                queryset = queryset.filter(pk__in=active_reader_ids)
            else:
                queryset = queryset.exclude(pk__in=active_reader_ids)
        return queryset.order_by("-created_at", "-pk")


class StudioReaderDetailView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request, pk):
        reader = get_object_or_404(
            User.objects.filter(role=User.Role.READER),
            pk=pk,
        )
        return Response(StudioReaderSerializer(reader).data)

    def patch(self, request, pk):
        from apps.accounts.models import UsernameAuditLog
        from apps.accounts.permissions import is_primary_publication_owner
        from apps.accounts.usernames import (
            TAKEN_MESSAGE,
            normalize_username,
            username_taken,
            validate_username,
        )

        reader = get_object_or_404(
            User.objects.filter(role=User.Role.READER),
            pk=pk,
        )
        if "username" in request.data:
            if not (
                request.user.is_superuser
                or is_primary_publication_owner(request.user)
            ):
                return Response(
                    {"detail": "Only the owner can change a username."}, status=403
                )
            new_username = str(request.data.get("username") or "").strip()
            error = validate_username(new_username)
            if error:
                return Response({"username": error}, status=400)
            if username_taken(new_username, exclude_user_id=reader.pk):
                return Response({"username": TAKEN_MESSAGE}, status=400)
            old_username = reader.username
            reader.username = new_username
            reader.username_normalized = normalize_username(new_username)
            reader.needs_username_confirmation = False
            reader.save(
                update_fields=(
                    "username",
                    "username_normalized",
                    "needs_username_confirmation",
                    "updated_at",
                )
            )
            UsernameAuditLog.objects.create(
                user=reader,
                actor=request.user,
                old_username=old_username,
                new_username=new_username,
                reason=str(request.data.get("reason") or "Updated by owner")[:255],
            )
            if "owner_note" not in request.data:
                return Response(StudioReaderSerializer(reader).data)
        if "owner_note" not in request.data:
            return Response({"owner_note": "Send an owner_note value."}, status=400)
        note = str(request.data.get("owner_note") or "").strip()
        if len(note) > 2000:
            return Response({"owner_note": "Keep the note under 2000 characters."}, status=400)
        reader.owner_note = note
        reader.save(update_fields=("owner_note", "updated_at"))
        return Response(StudioReaderSerializer(reader).data)


class StudioReaderRevokeMembershipView(APIView):
    """Owner-only: end a reader's active membership pass immediately."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request, reader_id):
        from apps.accounts.moderation import (
            ModerationError,
            revoke_reader_membership,
        )
        from apps.accounts.step_up import check_step_up

        gate = check_step_up(request)
        if gate is not None:
            return gate

        reader = get_object_or_404(
            User.objects.filter(role=User.Role.READER), pk=reader_id
        )
        try:
            memberships = revoke_reader_membership(
                reader,
                request.user,
                reason=request.data.get("reason", ""),
                membership_id=request.data.get("membership_id"),
            )
        except ModerationError as error:
            return Response({"detail": error.message}, status=error.status_code)
        return Response(
            {
                "detail": "Membership revoked.",
                "memberships": StudioReaderMembershipSerializer(
                    memberships, many=True
                ).data,
            }
        )


class StudioReaderBanView(APIView):
    """Owner-only: suspend a reader account."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request, reader_id):
        from apps.accounts.moderation import ModerationError, ban_account
        from apps.accounts.step_up import check_step_up

        gate = check_step_up(request)
        if gate is not None:
            return gate
        reader = User.objects.filter(pk=reader_id).first()
        if reader is None:
            return Response({"detail": "Reader not found."}, status=404)
        try:
            reader = ban_account(
                reader,
                request.user,
                reason=request.data.get("reason", ""),
            )
        except ModerationError as error:
            return Response({"detail": error.message}, status=error.status_code)
        return Response(StudioReaderSerializer(reader).data)


class StudioReaderUnbanView(APIView):
    """Owner-only: restore a suspended reader account."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request, reader_id):
        from apps.accounts.moderation import ModerationError, unban_account
        from apps.accounts.step_up import check_step_up

        gate = check_step_up(request)
        if gate is not None:
            return gate
        reader = User.objects.filter(pk=reader_id).first()
        if reader is None:
            return Response({"detail": "Reader not found."}, status=404)
        try:
            reader = unban_account(
                reader,
                request.user,
                reason=request.data.get("reason", ""),
            )
        except ModerationError as error:
            return Response({"detail": error.message}, status=error.status_code)
        return Response(StudioReaderSerializer(reader).data)


class StudioComplimentaryMembershipView(APIView):
    """Owner-only complimentary pass grant. Never touches Paystack or revenue."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request, reader_id):
        from datetime import timedelta
        from apps.memberships.models import MembershipPlan
        from apps.memberships.services import sync_membership_entitlement

        reader = get_object_or_404(
            User.objects.filter(role=User.Role.READER), pk=reader_id
        )
        plans = MembershipPlan.objects.filter(is_active=True).order_by("price")
        plan_id = request.data.get("plan_id")
        if plan_id:
            plan = plans.filter(pk=plan_id).first()
            if plan is None:
                return Response({"plan_id": "Choose an active plan."}, status=400)
        else:
            plan = plans.first()
        if plan is None:
            return Response(
                {"detail": "Create an active membership plan first."}, status=400
            )
        raw_days = request.data.get("duration_days")
        if raw_days in (None, ""):
            days = int(plan.duration_days or 30)
        else:
            try:
                days = int(raw_days)
            except (TypeError, ValueError):
                return Response({"duration_days": "Enter a whole number of days."}, status=400)
            if days < 1 or days > 3650:
                return Response({"duration_days": "Choose between 1 and 3650 days."}, status=400)
        now = timezone.now()
        active = (
            Membership.objects.filter(
                reader=reader,
                status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                period_end__gt=now,
            )
            .order_by("-period_end")
            .first()
        )
        start = active.period_end if active is not None else now
        membership = Membership.objects.create(
            reader=reader,
            plan=plan,
            plan_name=plan.name,
            price_paid=0,
            duration_days=days,
            status=Membership.Status.ACTIVE,
            start_date=start,
            period_start=start,
            period_end=start + timedelta(days=days),
            is_complimentary=True,
            granted_by=request.user,
            granted_at=now,
        )
        sync_membership_entitlement(membership)
        return Response(
            StudioReaderMembershipSerializer(membership).data,
            status=status.HTTP_201_CREATED,
        )


class StudioComplimentaryArticleView(APIView):
    """Owner-only complimentary article access. Never touches Paystack or revenue."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request, reader_id):
        from datetime import timedelta
        from uuid import uuid4
        from apps.memberships.services import sync_article_purchase_entitlement

        reader = get_object_or_404(
            User.objects.filter(role=User.Role.READER), pk=reader_id
        )
        article_id = request.data.get("article_id")
        article = Article.objects.filter(pk=article_id).first()
        if article is None:
            return Response({"article_id": "Choose an article."}, status=400)
        raw_days = request.data.get("duration_days")
        days = None
        if raw_days not in (None, "", 0, "0"):
            try:
                days = int(raw_days)
            except (TypeError, ValueError):
                return Response({"duration_days": "Enter a whole number of days."}, status=400)
            if days < 1 or days > 3650:
                return Response({"duration_days": "Choose between 1 and 3650 days."}, status=400)
        now = timezone.now()
        existing = ArticlePurchase.objects.filter(
            reader=reader,
            article=article,
            status=ArticlePurchase.Status.SUCCESSFUL,
        ).first()
        if existing is not None:
            if existing.is_active_at(now) and days and existing.expires_at is not None:
                existing.expires_at = existing.expires_at + timedelta(days=days)
                existing.save(update_fields=("expires_at", "updated_at"))
                sync_article_purchase_entitlement(existing)
            return Response(ArticlePurchaseSerializer(existing).data)
        purchase = ArticlePurchase.objects.create(
            reader=reader,
            article=article,
            amount=0,
            currency="KES",
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference=f"COMP-ART-{uuid4().hex[:16].upper()}",
            purchased_at=now,
            expires_at=(now + timedelta(days=days)) if days else None,
            is_complimentary=True,
            granted_by=request.user,
            granted_at=now,
        )
        sync_article_purchase_entitlement(purchase)
        return Response(
            ArticlePurchaseSerializer(purchase).data,
            status=status.HTTP_201_CREATED,
        )


class StudioComplimentaryRevokeView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request, reader_id):
        from apps.memberships.models import MembershipPlan  # noqa: F401
        from apps.memberships.services import (
            sync_article_purchase_entitlement,
            sync_membership_entitlement,
        )

        reader = get_object_or_404(
            User.objects.filter(role=User.Role.READER), pk=reader_id
        )
        now = timezone.now()
        membership_id = request.data.get("membership_id")
        purchase_id = request.data.get("purchase_id")
        if membership_id:
            membership = Membership.objects.filter(
                pk=membership_id, reader=reader, is_complimentary=True
            ).first()
            if membership is None:
                return Response(
                    {"detail": "Complimentary membership not found."}, status=404
                )
            membership.status = Membership.Status.EXPIRED
            membership.period_end = min(membership.period_end or now, now)
            membership.save(update_fields=("status", "period_end", "updated_at"))
            sync_membership_entitlement(membership)
            return Response({"revoked": True, "membership_id": membership.id})
        if purchase_id:
            purchase = ArticlePurchase.objects.filter(
                pk=purchase_id, reader=reader, is_complimentary=True
            ).first()
            if purchase is None:
                return Response(
                    {"detail": "Complimentary article access not found."}, status=404
                )
            purchase.status = ArticlePurchase.Status.REVOKED
            purchase.save(update_fields=("status", "updated_at"))
            sync_article_purchase_entitlement(purchase)
            return Response({"revoked": True, "purchase_id": purchase.id})
        return Response(
            {"detail": "Provide membership_id or purchase_id."}, status=400
        )


class StudioAccountActionsLogView(ListAPIView):
    """Owner-only log of bans, unbans, revocations and 2FA events."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)
    pagination_class = StudioPagination
    serializer_class = None

    def list(self, request, *args, **kwargs):
        from apps.accounts.models import AccountModerationAuditLog

        rows = AccountModerationAuditLog.objects.select_related(
            "actor", "target"
        ).order_by("-created_at", "-id")
        action = str(request.query_params.get("action", "")).strip().upper()
        if action and action in AccountModerationAuditLog.Action.values:
            rows = rows.filter(action=action)
        search = str(request.query_params.get("search", "")).strip()[:100]
        if search:
            rows = rows.filter(
                Q(target_email__icontains=search)
                | Q(reason__icontains=search)
                | Q(actor__email__icontains=search)
            )
        page = self.paginate_queryset(rows)
        items = page if page is not None else list(rows)
        data = [
            {
                "id": row.pk,
                "action": row.action,
                "action_label": row.get_action_display(),
                "actor_email": row.actor.email if row.actor_id else "",
                "target_email": row.target_email,
                "target_id": row.target_id,
                "reason": row.reason,
                "created_at": row.created_at,
            }
            for row in items
        ]
        if page is not None:
            return self.get_paginated_response(data)
        return Response({"count": len(data), "results": data})


class StudioReaderHistoryListView(ListAPIView):
    permission_classes = (IsPublicationManager,)
    pagination_class = StudioPagination

    def get_reader(self):
        return get_object_or_404(
            User.objects.filter(role=User.Role.READER),
            pk=self.kwargs["reader_id"],
        )


class StudioReaderMembershipListView(StudioReaderHistoryListView):
    serializer_class = StudioReaderMembershipSerializer

    def get_queryset(self):
        return Membership.objects.filter(
            reader=self.get_reader(),
        ).select_related("plan").order_by("-created_at", "-pk")


class StudioReaderPurchaseListView(StudioReaderHistoryListView):
    serializer_class = StudioReaderPurchaseSerializer

    def get_queryset(self):
        return ArticlePurchase.objects.filter(
            reader=self.get_reader(),
        ).select_related("article").order_by("-created_at", "-pk")


class StudioReaderTransactionListView(StudioReaderHistoryListView):
    serializer_class = StudioReaderTransactionSerializer

    def get_queryset(self):
        return PaymentTransaction.objects.filter(
            reader=self.get_reader(),
        ).select_related(
            "related_membership_plan",
        ).order_by("-created_at", "-pk")


class StudioReaderEntitlementListView(StudioReaderHistoryListView):
    serializer_class = StudioReaderEntitlementSerializer

    def get_queryset(self):
        return Entitlement.objects.filter(
            reader=self.get_reader(),
        ).select_related(
            "source_membership",
            "source_purchase",
        ).order_by("-created_at", "-pk")


class StudioCommunityCommentListView(ListAPIView):
    permission_classes = (IsPublicationManager,)
    serializer_class = StudioCommunityCommentSerializer
    pagination_class = StudioPagination

    def get_queryset(self):
        queryset = ArticleComment.objects.select_related("article", "author")
        status_filter = self.request.query_params.get("status", "").strip().upper()
        if status_filter not in ("", *ArticleComment.Status.values):
            raise serializers.ValidationError(
                {"status": "Choose published or hidden."}
            )
        if status_filter:
            queryset = queryset.filter(status=status_filter)

        search = self.request.query_params.get("search", "").strip()
        if search:
            queryset = queryset.filter(
                Q(article__title__icontains=search)
                | Q(author_name__icontains=search)
                | Q(author__display_name__icontains=search)
                | Q(content__icontains=search)
            )
        return queryset


class StudioCommunityCommentModerateView(APIView):
    permission_classes = (IsPublicationManager,)

    def post(self, request, pk):
        serializer = StudioCommunityCommentModerationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            comment = get_object_or_404(
                ArticleComment.objects.select_for_update(),
                pk=pk,
            )
            comment.status = serializer.validated_data["status"]
            comment.moderated_by = request.user
            comment.moderated_at = now()
            comment.moderation_note = serializer.validated_data.get(
                "moderation_note",
                "",
            ).strip()
            comment.save(
                update_fields=(
                    "status",
                    "moderated_by",
                    "moderated_at",
                    "moderation_note",
                    "updated_at",
                )
            )
        return Response(StudioCommunityCommentSerializer(comment).data)

