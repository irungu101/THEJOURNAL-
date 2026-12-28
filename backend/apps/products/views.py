from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.generics import ListAPIView, RetrieveAPIView
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsAuthenticatedReader, IsPublicationManager
from apps.core.public_cache import PublicCacheListMixin
from apps.core.query_params import clean_search

from .models import Product, ProductOrder
from .shop_services import with_reserved_quantities
from .serializers import (
    ProductOrderSerializer,
    ProductSerializer,
    ProductWriteSerializer,
    PublicProductSerializer,
)


class StudioProductPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


class PublicProductPagination(PageNumberPagination):
    page_size = 12
    page_size_query_param = "page_size"
    max_page_size = 50


def parse_featured_filter(value):
    normalized = value.strip().lower()
    if not normalized:
        return None
    if normalized in ("true", "1"):
        return True
    if normalized in ("false", "0"):
        return False
    raise serializers.ValidationError({"featured": "Choose true or false."})


class StudioProductListCreateView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        queryset = Product.objects.all()

        status_filter = request.query_params.get("status", "").strip().upper()
        if status_filter not in ("", *Product.Status.values):
            raise serializers.ValidationError(
                {"status": "Choose draft, published or archived."}
            )
        if status_filter:
            queryset = queryset.filter(status=status_filter)

        availability_filter = (
            request.query_params.get("availability", "").strip().upper()
        )
        if availability_filter not in ("", *Product.Availability.values):
            raise serializers.ValidationError(
                {"availability": "Choose available or unavailable."}
            )
        if availability_filter:
            queryset = queryset.filter(availability=availability_filter)

        product_type_filter = (
            request.query_params.get("product_type", "").strip().upper()
        )
        if product_type_filter not in ("", *Product.ProductType.values):
            raise serializers.ValidationError(
                {"product_type": "Choose physical, digital or service."}
            )
        if product_type_filter:
            queryset = queryset.filter(product_type=product_type_filter)

        featured_filter = parse_featured_filter(
            request.query_params.get("featured", "")
        )
        if featured_filter is not None:
            queryset = queryset.filter(is_featured=featured_filter)

        search = clean_search(request)
        if search:
            queryset = queryset.filter(
                Q(name__icontains=search)
                | Q(short_description__icontains=search)
                | Q(sku__icontains=search)
                | Q(slug__icontains=search)
            )

        paginator = StudioProductPagination()
        page = paginator.paginate_queryset(queryset, request)
        serializer = ProductSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    def post(self, request):
        serializer = ProductWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        product = serializer.save()
        return Response(
            ProductSerializer(product).data,
            status=status.HTTP_201_CREATED,
        )


class StudioProductDetailView(APIView):
    permission_classes = (IsPublicationManager,)

    def get_object(self, pk):
        return get_object_or_404(Product, pk=pk)

    def get(self, request, pk):
        product = self.get_object(pk)
        return Response(ProductSerializer(product).data)

    def patch(self, request, pk):
        product = self.get_object(pk)
        serializer = ProductWriteSerializer(
            product,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        product = serializer.save()
        return Response(ProductSerializer(product).data)


class ReaderProductOrderListView(ListAPIView):
    serializer_class = ProductOrderSerializer
    permission_classes = (IsAuthenticatedReader,)
    pagination_class = PublicProductPagination

    def get_queryset(self):
        return (
            ProductOrder.objects.filter(reader=self.request.user)
            .select_related("product")
            .prefetch_related("payment_transactions")
        )


class StudioProductOrderListView(ListAPIView):
    serializer_class = ProductOrderSerializer
    permission_classes = (IsPublicationManager,)
    pagination_class = PublicProductPagination

    def get_queryset(self):
        queryset = ProductOrder.objects.select_related("product").prefetch_related(
            "payment_transactions"
        )
        status_filter = self.request.query_params.get("status", "").strip().upper()
        if status_filter in ProductOrder.Status.values:
            queryset = queryset.filter(status=status_filter)
        product_type = self.request.query_params.get("product_type", "").strip().upper()
        if product_type in Product.ProductType.values:
            queryset = queryset.filter(product_type=product_type)
        return queryset


class StudioProductOrderDetailView(APIView):
    permission_classes = (IsPublicationManager,)

    def patch(self, request, pk):
        order = get_object_or_404(
            ProductOrder.objects.select_related("product"), pk=pk
        )
        allowed = {"order_status"}
        if set(request.data) - allowed:
            raise serializers.ValidationError(
                {field: "This field is not accepted." for field in sorted(set(request.data) - allowed)}
            )
        next_status = request.data.get("order_status")
        if next_status not in ("PROCESSING", "SHIPPED", "COMPLETED"):
            raise serializers.ValidationError(
                {"order_status": "Choose processing, shipped or completed."}
            )
        order.fulfilment_status = next_status
        order.save(update_fields=("fulfilment_status", "updated_at"))
        return Response(ProductOrderSerializer(order).data)


class PublicProductListView(PublicCacheListMixin, ListAPIView):
    serializer_class = PublicProductSerializer
    permission_classes = (AllowAny,)
    pagination_class = PublicProductPagination
    public_cache_group = "shop"

    def get_queryset(self):
        return with_reserved_quantities(
            Product.objects.filter(status=Product.Status.PUBLISHED)
            .select_related("category")
            .prefetch_related("images", "variants", "pickup_points")
            .order_by("-is_featured", "-updated_at", "-pk")
        )


class PublicProductDetailView(RetrieveAPIView):
    serializer_class = PublicProductSerializer
    permission_classes = (AllowAny,)
    lookup_field = "slug"
    lookup_url_kwarg = "slug"

    def get_queryset(self):
        return with_reserved_quantities(
            Product.objects.filter(status=Product.Status.PUBLISHED)
            .select_related("category")
            .prefetch_related("images", "variants", "pickup_points")
        )
