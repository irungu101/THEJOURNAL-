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

from apps.accounts.permissions import IsPublicationManager
from apps.articles.models import Article, ArticleComment
from apps.memberships.models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    PaymentTransaction,
)
from apps.promotions.models import Promotion

from .serializers import (
    NewsletterDraftSerializer,
    StudioCommunityCommentModerationSerializer,
    StudioCommunityCommentSerializer,
    StudioReaderEntitlementSerializer,
    StudioReaderMembershipSerializer,
    StudioReaderPurchaseSerializer,
    StudioReaderSerializer,
    StudioReaderTransactionSerializer,
)
from .models import NewsletterCampaign, NewsletterDraft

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

        return Response(
            {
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
            queryset = queryset.filter(
                Q(email__icontains=search)
                | Q(display_name__icontains=search)
            )

        status_filter = self.request.query_params.get("status", "").strip().lower()
        if status_filter not in ("", "active", "inactive"):
            raise serializers.ValidationError(
                {"status": "Choose active or inactive."}
            )
        if status_filter:
            queryset = queryset.filter(is_active=status_filter == "active")
        return queryset.order_by("-created_at", "-pk")


class StudioReaderDetailView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request, pk):
        reader = get_object_or_404(
            User.objects.filter(role=User.Role.READER),
            pk=pk,
        )
        return Response(StudioReaderSerializer(reader).data)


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


class StudioNewsletterDraftListCreateView(ListCreateAPIView):
    permission_classes = (IsPublicationManager,)
    serializer_class = NewsletterDraftSerializer
    pagination_class = StudioPagination

    def get_queryset(self):
        queryset = NewsletterDraft.objects.all()
        status_filter = self.request.query_params.get("status", "").strip().upper()
        if status_filter not in ("", *NewsletterDraft.Status.values):
            raise serializers.ValidationError(
                {"status": "Choose draft or archived."}
            )
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        return queryset

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class StudioNewsletterDraftDetailView(RetrieveUpdateAPIView):
    permission_classes = (IsPublicationManager,)
    serializer_class = NewsletterDraftSerializer
    queryset = NewsletterDraft.objects.all()

    def update(self, request, *args, **kwargs):
        draft = self.get_object()
        if NewsletterCampaign.objects.filter(draft=draft).exists():
            return Response(
                {"detail": "A newsletter draft cannot be changed after it is sent."},
                status=status.HTTP_409_CONFLICT,
            )
        return super().update(request, *args, **kwargs)
