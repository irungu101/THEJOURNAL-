from django.db.models import Prefetch
from rest_framework import status
from rest_framework.generics import ListAPIView, RetrieveAPIView
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.public_cache import PublicCacheListMixin, PublicCacheRetrieveMixin

from .models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    MembershipPlan,
    PaymentTransaction,
)
from .permissions import (
    IsAuthenticatedReader,
    IsPublicationOwnerOrAdmin,
)
from .serializers import (
    ArticlePurchaseSerializer,
    CreatorArticlePurchaseSerializer,
    CreatorMembershipSerializer,
    CreatorPaymentTransactionSerializer,
    EntitlementSerializer,
    MembershipPlanCreateSerializer,
    MembershipPlanSerializer,
    MembershipSerializer,
    ReaderPaymentTransactionSerializer,
)


class StandardResultsSetPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 50


class PublicMembershipPlanListView(PublicCacheListMixin, ListAPIView):
    serializer_class = MembershipPlanSerializer
    permission_classes = (AllowAny,)
    pagination_class = None
    public_cache_group = "plans"

    def get_queryset(self):
        return MembershipPlan.objects.filter(is_active=True)


class PublicMembershipPlanDetailView(PublicCacheRetrieveMixin, RetrieveAPIView):
    serializer_class = MembershipPlanSerializer
    permission_classes = (AllowAny,)
    lookup_field = "slug"
    lookup_url_kwarg = "slug"
    public_cache_group = "plans"

    def get_queryset(self):
        return MembershipPlan.objects.filter(is_active=True)


class ReaderLazyReconcileMixin:
    def list(self, request, *args, **kwargs):
        from .studio_views import lazy_reconcile_reader_payments

        lazy_reconcile_reader_payments(request.user)
        return super().list(request, *args, **kwargs)


class ReaderMembershipListView(ReaderLazyReconcileMixin, ListAPIView):
    serializer_class = MembershipSerializer
    permission_classes = (IsAuthenticatedReader,)
    pagination_class = StandardResultsSetPagination

    def get_queryset(self):
        return Membership.objects.filter(reader=self.request.user).select_related("plan")


class ReaderArticlePurchaseListView(ReaderLazyReconcileMixin, ListAPIView):
    serializer_class = ArticlePurchaseSerializer
    permission_classes = (IsAuthenticatedReader,)
    pagination_class = StandardResultsSetPagination

    def get_queryset(self):
        return ArticlePurchase.objects.filter(reader=self.request.user).select_related("article")


class ReaderPaymentTransactionListView(ReaderLazyReconcileMixin, ListAPIView):
    serializer_class = ReaderPaymentTransactionSerializer
    permission_classes = (IsAuthenticatedReader,)
    pagination_class = StandardResultsSetPagination

    def get_queryset(self):
        return PaymentTransaction.objects.filter(
            reader=self.request.user,
        ).select_related(
            "related_membership_plan",
        )


class ReaderEntitlementListView(ReaderLazyReconcileMixin, ListAPIView):
    serializer_class = EntitlementSerializer
    permission_classes = (IsAuthenticatedReader,)
    pagination_class = StandardResultsSetPagination

    def get_queryset(self):
        return Entitlement.objects.filter(reader=self.request.user).select_related(
            "source_membership",
            "source_purchase",
            "source_transaction",
        )


class CreatorMembershipPlanListCreateView(APIView):
    permission_classes = (IsPublicationOwnerOrAdmin,)

    def get(self, request):
        return Response(MembershipPlanSerializer(
            MembershipPlan.objects.all(),
            many=True,
        ).data)

    def post(self, request):
        serializer = MembershipPlanCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        plan = serializer.save()
        return Response(
            MembershipPlanSerializer(plan).data,
            status=status.HTTP_201_CREATED,
        )


class CreatorMembershipPlanDetailView(APIView):
    permission_classes = (IsPublicationOwnerOrAdmin,)

    def get_object(self, pk):
        try:
            return MembershipPlan.objects.get(pk=pk)
        except MembershipPlan.DoesNotExist:
            return None

    def get(self, request, pk):
        plan = self.get_object(pk)
        if not plan:
            return Response({"detail": "Membership plan not found."}, status=404)
        return Response(MembershipPlanSerializer(plan).data)

    def patch(self, request, pk):
        plan = self.get_object(pk)
        if not plan:
            return Response({"detail": "Membership plan not found."}, status=404)
        serializer = MembershipPlanCreateSerializer(plan, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        plan = serializer.save()
        return Response(MembershipPlanSerializer(plan).data)

    def delete(self, request, pk):
        plan = self.get_object(pk)
        if not plan:
            return Response({"detail": "Membership plan not found."}, status=404)
        plan.is_active = False
        plan.save(update_fields=("is_active", "updated_at"))
        return Response(status=status.HTTP_204_NO_CONTENT)


class CreatorMembershipListView(ListAPIView):
    serializer_class = CreatorMembershipSerializer
    permission_classes = (IsPublicationOwnerOrAdmin,)
    pagination_class = StandardResultsSetPagination

    def get_queryset(self):
        queryset = Membership.objects.all().select_related(
            "reader",
            "plan",
        ).prefetch_related(
            Prefetch(
                "payment_transactions",
                queryset=PaymentTransaction.objects.order_by("-created_at"),
            )
        )
        status_filter = self.request.query_params.get("status")
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        plan_slug = self.request.query_params.get("plan")
        if plan_slug:
            queryset = queryset.filter(plan__slug=plan_slug)
        return queryset


class CreatorArticlePurchaseListView(ListAPIView):
    serializer_class = CreatorArticlePurchaseSerializer
    permission_classes = (IsPublicationOwnerOrAdmin,)
    pagination_class = StandardResultsSetPagination

    def get_queryset(self):
        queryset = ArticlePurchase.objects.all().select_related("reader", "article")
        status_filter = self.request.query_params.get("status")
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        return queryset


class CreatorPaymentTransactionListView(ListAPIView):
    serializer_class = CreatorPaymentTransactionSerializer
    permission_classes = (IsPublicationOwnerOrAdmin,)
    pagination_class = StandardResultsSetPagination

    def get_queryset(self):
        queryset = PaymentTransaction.objects.all().select_related("reader")
        status_filter = self.request.query_params.get("status")
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        transaction_type = self.request.query_params.get("transaction_type")
        if transaction_type:
            queryset = queryset.filter(transaction_type=transaction_type)
        return queryset
