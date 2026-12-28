from django.core.exceptions import ValidationError
from django.db.models import F, Q
from django.http import HttpResponseRedirect
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.generics import ListAPIView
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.query_params import clean_search

from .models import Promotion
from .permissions import IsPromotionManager
from .serializers import PromotionSerializer, PromotionWriteSerializer, PublicPromotionSerializer


class PromotionPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


class CreatorPromotionListCreateView(APIView):
    permission_classes = (IsPromotionManager,)

    def get(self, request):
        queryset = Promotion.objects.all()
        search = clean_search(request)
        if search:
            queryset = queryset.filter(
                Q(title__icontains=search) | Q(description__icontains=search)
            )
        promotion_status = request.query_params.get("status")
        if promotion_status:
            queryset = queryset.filter(status=promotion_status)
        promotion_type = request.query_params.get("promotion_type")
        if promotion_type:
            queryset = queryset.filter(promotion_type=promotion_type)

        paginator = PromotionPagination()
        page = paginator.paginate_queryset(queryset, request)
        serializer = PromotionSerializer(
            page,
            many=True,
            context={"request": request},
        )
        return paginator.get_paginated_response(serializer.data)

    def post(self, request):
        serializer = PromotionWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        promotion = serializer.save(created_by=request.user)
        return Response(
            PromotionSerializer(promotion, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class CreatorPromotionDetailView(APIView):
    permission_classes = (IsPromotionManager,)

    def get(self, request, pk):
        promotion = get_object_or_404(Promotion, pk=pk)
        return Response(
            PromotionSerializer(promotion, context={"request": request}).data
        )

    def patch(self, request, pk):
        promotion = get_object_or_404(Promotion, pk=pk)
        serializer = PromotionWriteSerializer(
            promotion,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        promotion = serializer.save()
        return Response(
            PromotionSerializer(promotion, context={"request": request}).data
        )


class PublicPromotionListView(ListAPIView):
    serializer_class = PublicPromotionSerializer
    permission_classes = (AllowAny,)
    pagination_class = PromotionPagination

    def get_queryset(self):
        queryset = Promotion.objects.eligible()
        placement = self.request.query_params.get(
            "placement",
            Promotion.Placement.OFFERS,
        )
        if placement == Promotion.Placement.HOME_FEATURED:
            return queryset.filter(is_featured=True)
        if placement == Promotion.Placement.HOME_CARDS:
            return queryset.filter(show_on_homepage=True, is_featured=False)
        if placement == Promotion.Placement.OFFERS:
            return queryset.filter(show_on_offers=True)
        return queryset.none()

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        promotions = page if page is not None else list(queryset)
        promotion_ids = [promotion.pk for promotion in promotions]
        if promotion_ids:
            Promotion.objects.filter(pk__in=promotion_ids).update(
                view_count=F("view_count") + 1,
            )
        serializer = self.get_serializer(promotions, many=True)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)


class PromotionClickView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request, slug):
        promotion = get_object_or_404(
            Promotion.objects.eligible(),
            slug=slug,
        )
        try:
            destination = promotion.get_destination()
        except ValidationError:
            return Response(
                {"detail": "Promotion destination is unavailable."},
                status=status.HTTP_404_NOT_FOUND,
            )
        Promotion.objects.filter(pk=promotion.pk).update(
            click_count=F("click_count") + 1,
        )
        response = HttpResponseRedirect(destination)
        response["Referrer-Policy"] = "no-referrer"
        return response
