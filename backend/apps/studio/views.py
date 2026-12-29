from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import BigIntegerField, Count, F, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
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
from apps.core.query_params import clean_search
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
    annotate_reader_stats,
)

User = get_user_model()


class StudioPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


def _revenue_breakdown(period_start, today_start, now):
    """One grouped query for today's and this month's revenue by type."""
    rows = (
        PaymentTransaction.objects.filter(
            status=PaymentTransaction.Status.SUCCESSFUL,
            refunded_at__isnull=True,
            confirmed_at__lte=now,
        )
        .filter(Q(confirmed_at__gte=today_start) | Q(confirmed_at__gte=period_start))
        .exclude(
            transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
            related_purchase__status=ArticlePurchase.Status.REFUNDED,
        )
        .values("currency")
        .annotate(
            mem_today=Sum(
                "amount",
                filter=Q(
                    transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
                    confirmed_at__gte=today_start,
                ),
            ),
            mem_today_count=Count(
                "pk",
                filter=Q(
                    transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
                    confirmed_at__gte=today_start,
                ),
            ),
            mem_period=Sum(
                "amount",
                filter=Q(
                    transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
                    confirmed_at__gte=period_start,
                ),
            ),
            mem_period_count=Count(
                "pk",
                filter=Q(
                    transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
                    confirmed_at__gte=period_start,
                ),
            ),
            art_today=Sum(
                "amount",
                filter=Q(
                    transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
                    confirmed_at__gte=today_start,
                ),
            ),
            art_today_count=Count(
                "pk",
                filter=Q(
                    transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
                    confirmed_at__gte=today_start,
                ),
            ),
            art_period=Sum(
                "amount",
                filter=Q(
                    transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
                    confirmed_at__gte=period_start,
                ),
            ),
            art_period_count=Count(
                "pk",
                filter=Q(
                    transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
                    confirmed_at__gte=period_start,
                ),
            ),
        )
        .order_by("currency")
    )
    result = {
        "today_memberships": [],
        "today_articles": [],
        "memberships": [],
        "articles": [],
    }
    for row in rows:
        for key, amount_key, count_key in (
            ("today_memberships", "mem_today", "mem_today_count"),
            ("today_articles", "art_today", "art_today_count"),
            ("memberships", "mem_period", "mem_period_count"),
            ("articles", "art_period", "art_period_count"),
        ):
            if row[count_key]:
                result[key].append(
                    {
                        "currency": row["currency"],
                        "amount": str(row[amount_key]),
                        "successful_transactions": row[count_key],
                    }
                )
    return result


class StudioDashboardView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        now = timezone.now()
        period_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        from .finance_views import _nairobi_day_bounds, money
        from apps.products.models import Order as ShopOrder

        today_nairobi = _nairobi_day_bounds(now)
        recent_readers = annotate_reader_stats(
            User.objects.filter(role=User.Role.READER), now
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
            MessageReport,
        )
        from apps.events.models import Event, EventTicketOrder
        from apps.memberships.models import MembershipPlan
        from apps.products.models import Product, ShopSettings

        last_read_subquery = CommunityChannelReadState.objects.filter(
            user=request.user, channel=OuterRef("pk")
        ).values("last_read_message_id")[:1]
        unread_messages = (
            CommunityChannel.objects.annotate(
                last_read_id=Coalesce(
                    Subquery(last_read_subquery, output_field=BigIntegerField()),
                    Value(0),
                )
            )
            .annotate(
                unread=Count(
                    "messages",
                    filter=Q(
                        messages__id__gt=F("last_read_id"),
                        messages__deleted_at__isnull=True,
                    )
                    & ~Q(messages__author=request.user),
                )
            )
            .aggregate(total=Sum("unread"))["total"]
            or 0
        )

        week_end = now + timedelta(days=7)
        week_events = (
            Event.objects.filter(start_at__gte=now, start_at__lte=week_end)
            .exclude(status=Event.Status.ARCHIVED)
            .annotate(
                tickets_sold=Coalesce(
                    Sum(
                        "ticket_orders__quantity",
                        filter=Q(
                            ticket_orders__status=EventTicketOrder.Status.SUCCESSFUL
                        ),
                    ),
                    Value(0),
                )
            )
            .order_by("start_at")[:5]
        )
        events_this_week = [
            {
                "id": event.id,
                "title": event.title,
                "slug": event.slug,
                "start_at": event.start_at,
                "tickets_sold": event.tickets_sold,
            }
            for event in week_events
        ]

        article_counts = Article.objects.aggregate(
            scheduled=Count(
                "pk", filter=Q(status=Article.Status.SCHEDULED)
            ),
            draft=Count("pk", filter=Q(status=Article.Status.DRAFT)),
            published=Count(
                "pk",
                filter=Q(
                    status=Article.Status.PUBLISHED,
                    published_at__isnull=False,
                    published_at__lte=now,
                ),
            ),
        )
        payment_counts = PaymentTransaction.objects.aggregate(
            pending=Count(
                "pk", filter=Q(status=PaymentTransaction.Status.PENDING)
            ),
            mismatched=Count(
                "pk", filter=Q(status=PaymentTransaction.Status.MISMATCH)
            ),
            today_revenue=Sum(
                "amount",
                filter=Q(
                    status=PaymentTransaction.Status.SUCCESSFUL,
                    created_at__gte=today_nairobi[0],
                    created_at__lt=today_nairobi[1],
                ),
            ),
        )
        event_counts = Event.objects.aggregate(
            total=Count("pk"),
            upcoming=Count(
                "pk",
                filter=Q(start_at__gte=now) & ~Q(status="CANCELLED"),
            ),
        )
        reader_counts = User.objects.filter(role=User.Role.READER).aggregate(
            total=Count("pk"),
            new_this_month=Count(
                "pk", filter=Q(created_at__gte=period_start)
            ),
        )
        low_stock_threshold = (
            ShopSettings.objects.filter(pk=1)
            .values_list("low_stock_threshold", flat=True)
            .first()
        )
        if low_stock_threshold is None:
            low_stock_threshold = 3
        product_counts = Product.objects.aggregate(
            low_stock=Count(
                "pk",
                filter=Q(
                    status=Product.Status.PUBLISHED,
                    product_type=Product.ProductType.PHYSICAL,
                    stock_quantity__isnull=False,
                    stock_quantity__lte=low_stock_threshold,
                ),
            ),
            active=Count("pk", filter=~Q(status=Product.Status.ARCHIVED)),
        )
        active_memberships_count = (
            Membership.objects.filter(
                status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                period_end__isnull=False,
                period_end__gte=now,
            )
            .filter(Q(period_start__isnull=True) | Q(period_start__lte=now))
            .count()
        )
        open_reports = MessageReport.objects.filter(
            status=MessageReport.Status.OPEN
        ).count()
        shop_counts = ShopOrder.objects.aggregate(
            to_prepare=Count(
                "pk",
                filter=Q(
                    status__in=(ShopOrder.Status.PAID, ShopOrder.Status.READY)
                ),
            ),
            needs_attention=Count(
                "pk", filter=Q(status=ShopOrder.Status.NEEDS_ATTENTION)
            ),
        )
        orders_to_prepare = shop_counts["to_prepare"]
        revenue_breakdown = _revenue_breakdown(period_start, today_start, now)
        promotion_counts = Promotion.objects.aggregate(
            total=Count("pk"),
            eligible=Count(
                "pk",
                filter=Q(status=Promotion.Status.PUBLISHED)
                & (Q(start_at__isnull=True) | Q(start_at__lte=now))
                & (Q(end_at__isnull=True) | Q(end_at__gt=now)),
            ),
        )
        promotions_total = promotion_counts["total"]
        promotions_eligible = promotion_counts["eligible"]
        plans_exist = MembershipPlan.objects.filter(
            is_active=True, price__gt=0
        ).exists()

        summary = {
            "scheduled_articles": article_counts["scheduled"],
            "pending_payments": payment_counts["pending"],
            "open_community_reports": open_reports,
            "upcoming_events": event_counts["upcoming"],
            "new_readers_this_month": reader_counts["new_this_month"],
            "revenue_today": money(payment_counts["today_revenue"]),
            "orders_to_prepare": orders_to_prepare,
            "unread_messages": unread_messages,
            "events_this_week": events_this_week,
            "low_stock_count": product_counts["low_stock"],
            "has_membership_plans": plans_exist,
            "has_products": bool(product_counts["active"]),
            "has_events": bool(event_counts["total"]),
        }

        needs_attention = []
        if shop_counts["needs_attention"]:
            for order in ShopOrder.objects.filter(
                status=ShopOrder.Status.NEEDS_ATTENTION
            ).order_by("-created_at")[:5]:
                needs_attention.append(
                    {
                        "kind": "shop_order",
                        "label": f"Shop order {order.order_number} needs attention",
                        "amount": money(order.total),
                        "created_at": order.created_at,
                    }
                )
        if payment_counts["mismatched"]:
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
                    "registered_readers": reader_counts["total"],
                    "active_memberships": active_memberships_count,
                    "published_articles": article_counts["published"],
                    "draft_articles": article_counts["draft"],
                    "promotions": promotions_total,
                    "eligible_promotions": promotions_eligible,
                    "scheduled_articles": article_counts["scheduled"],
                    "pending_payments": payment_counts["pending"],
                    "open_community_reports": 0,
                    "upcoming_events": 0,
                },
                "today_revenue": {
                    "memberships": revenue_breakdown["today_memberships"],
                    "article_purchases": revenue_breakdown["today_articles"],
                },
                "revenue": {
                    "memberships": revenue_breakdown["memberships"],
                    "article_purchases": revenue_breakdown["articles"],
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
        search = clean_search(self.request, strip_at=True)
        if search:
            search_term = search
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
        return annotate_reader_stats(
            queryset.order_by("-created_at", "-pk"), timezone.now()
        )


class StudioReaderDetailView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request, pk):
        reader = get_object_or_404(
            annotate_reader_stats(
                User.objects.filter(role=User.Role.READER), timezone.now()
            ),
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
        from datetime import date, datetime, time as dt_time
        from datetime import timezone as dt_timezone

        from apps.accounts.models import AccountModerationAuditLog

        rows = AccountModerationAuditLog.objects.select_related(
            "actor", "target"
        ).order_by("-created_at", "-id")
        action = str(request.query_params.get("action", "")).strip().upper()
        if action:
            if action not in AccountModerationAuditLog.Action.values:
                raise serializers.ValidationError(
                    {"action": "Choose a valid action."}
                )
            rows = rows.filter(action=action)
        search = clean_search(request, strip_at=True)
        if search:
            rows = rows.filter(
                Q(target_email__icontains=search)
                | Q(target__username__icontains=search)
                | Q(reason__icontains=search)
                | Q(actor__email__icontains=search)
                | Q(actor__username__icontains=search)
            )

        def _parse_day(param):
            raw = str(request.query_params.get(param, "")).strip()
            if not raw:
                return None
            try:
                parsed = date.fromisoformat(raw)
            except ValueError:
                raise serializers.ValidationError(
                    {param: "Use a date like 2026-12-29."}
                )
            return datetime.combine(parsed, dt_time.min, tzinfo=dt_timezone.utc)

        date_from = _parse_day("date_from")
        date_to = _parse_day("date_to")
        if date_from and date_to and date_to < date_from:
            raise serializers.ValidationError(
                {"date_to": "The end date must be on or after the start date."}
            )
        if date_from:
            rows = rows.filter(created_at__gte=date_from)
        if date_to:
            rows = rows.filter(created_at__lt=date_to + timedelta(days=1))
        page = self.paginate_queryset(rows)
        items = page if page is not None else list(rows)
        data = [
            {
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

        search = clean_search(self.request)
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



class StudioInsightsView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        from datetime import timedelta
        from zoneinfo import ZoneInfo

        from django.db.models import Sum

        from apps.articles.models import Article, ArticleDailyView
        from apps.memberships.models import Membership
        from apps.studio.models import NewsletterSubscriber

        today = timezone.localdate(timezone=ZoneInfo("Africa/Nairobi"))
        week_start = today - timedelta(days=6)
        month_start = today - timedelta(days=29)
        daily_rows = (
            ArticleDailyView.objects.filter(date__gte=month_start, date__lte=today)
            .values("date")
            .annotate(total=Sum("view_count"))
        )
        by_date = {row["date"]: int(row["total"] or 0) for row in daily_rows}
        views_last_7 = sum(value for day, value in by_date.items() if day >= week_start)
        views_last_30 = sum(by_date.values())
        top = (
            ArticleDailyView.objects.filter(date__gte=month_start, date__lte=today)
            .values("article_id", "article__title", "article__slug")
            .annotate(total=Sum("view_count"))
            .order_by("-total")[:5]
        )
        top_articles = [
            {
                "id": row["article_id"],
                "title": row["article__title"],
                "slug": row["article__slug"],
                "views": int(row["total"] or 0),
            }
            for row in top
        ]
        since_dt = timezone.now() - timedelta(days=7)
        new_subscribers = NewsletterSubscriber.objects.filter(
            created_at__gte=since_dt
        ).count()
        new_members = Membership.objects.filter(created_at__gte=since_dt).count()
        daily = []
        for offset in range(13, -1, -1):
            day = today - timedelta(days=offset)
            daily.append({"date": day.isoformat(), "views": by_date.get(day, 0)})
        return Response(
            {
                "views_last_7": views_last_7,
                "views_last_30": views_last_30,
                "top_articles": top_articles,
                "daily": daily,
                "new_subscribers": new_subscribers,
                "new_members": new_members,
            }
        )
