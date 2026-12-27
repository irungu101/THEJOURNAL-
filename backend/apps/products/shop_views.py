"""Shop public, reader and Studio API views."""
from __future__ import annotations

from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationManager, IsAuthenticatedReader
from apps.products.models import (
    DeliveryArea,
    Order,
    PickupPoint,
    Product,
    ProductImage,
    ProductVariant,
    ShopCategory,
    ShopSettings,
)
from apps.products.shop_services import (
    OrderCollectionError,
    OrderTransitionError,
    collect_order_by_code,
    effective_price,
    find_order_by_code,
    low_stock_products,
    stock_available,
    transition_order,
)
from apps.products.serializers import (
    PublicProductSerializer,
    ShopCategorySerializer,
    ShopSettingsSerializer,
    OrderSerializer,
    OrderOwnerNoteSerializer,
    OrderTransitionSerializer,
    CollectOrderSerializer,
    PickupPointSerializer,
    DeliveryAreaSerializer,
)


class ShopPagination(PageNumberPagination):
    page_size = 12
    page_size_query_param = "page_size"
    max_page_size = 48


class PublicShopCategoryListView(APIView):
    authentication_classes = []
    permission_classes = (AllowAny,)

    def get(self, request):
        categories = ShopCategory.objects.filter(is_active=True).order_by(
            "display_order", "name"
        )
        return Response(ShopCategorySerializer(categories, many=True).data)


class PublicProductListView(APIView):
    authentication_classes = []
    permission_classes = (AllowAny,)

    def get(self, request):
        queryset = Product.objects.filter(
            status=Product.Status.PUBLISHED,
            published_at__isnull=False,
            published_at__lte=timezone.now(),
        ).select_related("category")
        category_slug = request.query_params.get("category")
        if category_slug:
            queryset = queryset.filter(category__slug=category_slug, category__is_active=True)
        search = request.query_params.get("search", "").strip()
        if search:
            queryset = queryset.filter(
                Q(name__icontains=search)
                | Q(short_description__icontains=search)
                | Q(description__icontains=search)
            )
        sort = request.query_params.get("sort", "newest")
        if sort == "price_asc":
            queryset = queryset.order_by("price")
        elif sort == "price_desc":
            queryset = queryset.order_by("-price")
        else:
            queryset = queryset.order_by("-published_at", "-pk")
        paginator = ShopPagination()
        page = paginator.paginate_queryset(queryset, request)
        serializer = PublicProductSerializer(page, many=True, context={"request": request})
        return paginator.get_paginated_response(serializer.data)


class PublicProductDetailView(APIView):
    authentication_classes = []
    permission_classes = (AllowAny,)

    def get(self, request, slug):
        product = (
            Product.objects.select_related("category")
            .prefetch_related("images", "variants")
            .filter(
                slug=slug,
                status=Product.Status.PUBLISHED,
                published_at__isnull=False,
                published_at__lte=timezone.now(),
            )
            .first()
        )
        if product is None:
            return Response({"detail": "Product not found."}, status=404)
        serializer = PublicProductSerializer(product, context={"request": request})
        return Response(serializer.data)


class ReaderOrderListView(APIView):
    permission_classes = (IsAuthenticatedReader,)

    def get(self, request):
        orders = Order.objects.filter(reader=request.user).prefetch_related("items")
        return Response(OrderSerializer(orders, many=True).data)


class ReaderOrderDetailView(APIView):
    permission_classes = (IsAuthenticatedReader,)

    def get(self, request, pk):
        order = Order.objects.filter(reader=request.user, pk=pk).prefetch_related("items").first()
        if order is None:
            return Response({"detail": "Order not found."}, status=404)
        return Response(OrderSerializer(order).data)


class PublicShopSettingsView(APIView):
    authentication_classes = []
    permission_classes = (AllowAny,)

    def get(self, request):
        settings_obj = ShopSettings.load()
        response = Response(
            {
                "collection_address": settings_obj.collection_address,
                "collection_hours": settings_obj.collection_hours,
                "instructions": settings_obj.instructions,
                "confirmation_time_message": settings_obj.confirmation_time_message,
                "delivery_enabled": settings_obj.delivery_enabled,
                "delivery_fee": str(settings_obj.delivery_fee),
                "free_delivery_threshold": (
                    str(settings_obj.free_delivery_threshold)
                    if settings_obj.free_delivery_threshold is not None
                    else None
                ),
                "minimum_order": (
                    str(settings_obj.minimum_order)
                    if settings_obj.minimum_order is not None
                    else None
                ),
                "pickup_points": PickupPointSerializer(
                    PickupPoint.objects.filter(is_active=True), many=True
                ).data,
                "delivery_areas": DeliveryAreaSerializer(
                    DeliveryArea.objects.filter(is_active=True), many=True
                ).data,
            }
        )
        response["Cache-Control"] = "no-store, max-age=0, must-revalidate"
        return response


class ReaderResendOrderReceiptView(APIView):
    permission_classes = (IsAuthenticatedReader,)

    def post(self, request, pk):
        from django.core.cache import cache
        from apps.products.shop_services import send_order_receipt

        order = Order.objects.filter(reader=request.user, pk=pk).prefetch_related("items").first()
        if order is None:
            return Response({"detail": "Order not found."}, status=404)
        if order.status == Order.Status.PENDING:
            return Response({"detail": "This order is not paid yet."}, status=409)
        key = f"shop-receipt:{request.user.pk}:{order.pk}"
        if cache.get(key):
            return Response(
                {"detail": "Please wait a minute before resending the receipt again."},
                status=429,
            )
        cache.set(key, 1, 60)
        sent = send_order_receipt(order)
        if not sent:
            return Response(
                {"detail": "We could not send the receipt right now. Please try again later."},
                status=503,
            )
        return Response({"sent": True})


class ReaderCartView(APIView):
    permission_classes = (IsAuthenticatedReader,)

    def get(self, request):
        from apps.products.shop_services import load_reader_cart

        return Response({"items": load_reader_cart(request.user)})

    def put(self, request):
        from apps.products.shop_services import save_reader_cart

        items = request.data.get("items") if isinstance(request.data, dict) else None
        if not isinstance(items, list):
            return Response({"detail": "Send the cart as a list of items."}, status=400)
        if len(items) > 50:
            return Response({"detail": "Too many items in one cart."}, status=400)
        cart = save_reader_cart(request.user, items)
        return Response({"items": cart.items})


class StudioShopSettingsView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        return Response(ShopSettingsSerializer(ShopSettings.load()).data)

    def patch(self, request):
        instance = ShopSettings.load()
        serializer = ShopSettingsSerializer(instance, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class StudioShopCategoryListCreateView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        categories = ShopCategory.objects.all().order_by("display_order", "name")
        return Response(ShopCategorySerializer(categories, many=True).data)

    def post(self, request):
        serializer = ShopCategorySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=201)


class StudioShopCategoryDetailView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request, pk):
        category = ShopCategory.objects.filter(pk=pk).first()
        if category is None:
            return Response({"detail": "Category not found."}, status=404)
        return Response(ShopCategorySerializer(category).data)

    def patch(self, request, pk):
        category = ShopCategory.objects.filter(pk=pk).first()
        if category is None:
            return Response({"detail": "Category not found."}, status=404)
        serializer = ShopCategorySerializer(category, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        category = ShopCategory.objects.filter(pk=pk).first()
        if category is None:
            return Response({"detail": "Category not found."}, status=404)
        category.is_active = False
        category.save(update_fields=("is_active", "updated_at"))
        return Response(status=204)


class StudioShopOrderListView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        queryset = Order.objects.prefetch_related("items").all()
        status_filter = request.query_params.get("status")
        if status_filter:
            queryset = queryset.filter(status=status_filter.upper())
        tab = (request.query_params.get("tab") or "").strip().lower()
        if tab == "todo":
            queryset = queryset.filter(status__in=[Order.Status.PAID, Order.Status.CONFIRMED])
        elif tab == "in_progress":
            queryset = queryset.filter(
                status__in=[Order.Status.READY, Order.Status.OUT_FOR_DELIVERY]
            )
        elif tab == "done":
            queryset = queryset.filter(
                status__in=[
                    Order.Status.COLLECTED,
                    Order.Status.DELIVERED,
                    Order.Status.CANCELLED,
                ]
            )
        point_filter = request.query_params.get("pickup_point")
        if point_filter:
            try:
                queryset = queryset.filter(
                    pickup_point_name__iexact=point_filter.strip()
                )
            except (TypeError, ValueError):
                pass
        area_filter = request.query_params.get("delivery_area")
        if area_filter:
            queryset = queryset.filter(delivery_area_name__iexact=area_filter.strip())
        search = request.query_params.get("search", "").strip()
        if search:
            filters = (
                Q(order_number__icontains=search)
                | Q(collection_code__icontains=search)
                | Q(customer_name__icontains=search)
                | Q(email__icontains=search)
                | Q(phone__icontains=search)
            )
            digits = "".join(ch for ch in search if ch.isdigit())
            if digits.startswith("0") and len(digits) == 10:
                filters |= Q(phone__icontains=f"+254{digits[1:]}")
            queryset = queryset.filter(filters)
        return Response(OrderSerializer(queryset, many=True).data)


class StudioShopOrderSummaryView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        return Response(
            {
                "unread_count": Order.objects.filter(status=Order.Status.PAID).count(),
                "to_prepare_count": Order.objects.filter(
                    status__in=[Order.Status.PAID, Order.Status.CONFIRMED]
                ).count(),
                "ready_for_pickup_count": Order.objects.filter(
                    status=Order.Status.READY
                ).count(),
                "out_for_delivery_count": Order.objects.filter(
                    status=Order.Status.OUT_FOR_DELIVERY
                ).count(),
                "needs_attention_count": Order.objects.filter(
                    status=Order.Status.NEEDS_ATTENTION
                ).count(),
            }
        )


class StudioShopOrderDetailView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request, pk):
        order = Order.objects.filter(pk=pk).prefetch_related("items").first()
        if order is None:
            return Response({"detail": "Order not found."}, status=404)
        return Response(OrderSerializer(order).data)

    def patch(self, request, pk):
        order = Order.objects.filter(pk=pk).prefetch_related("items").first()
        if order is None:
            return Response({"detail": "Order not found."}, status=404)
        serializer = OrderOwnerNoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order.owner_note = serializer.validated_data["owner_note"]
        order.save(update_fields=("owner_note", "updated_at"))
        return Response(OrderSerializer(order).data)


class StudioShopOrderTransitionView(APIView):
    permission_classes = (IsPublicationManager,)

    def post(self, request, pk):
        serializer = OrderTransitionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            order = transition_order(
                pk,
                serializer.validated_data["status"],
                serializer.validated_data.get("note", ""),
            )
        except OrderTransitionError as error:
            return Response({"detail": str(error)}, status=400)
        except Order.DoesNotExist:
            return Response({"detail": "Order not found."}, status=404)
        return Response(OrderSerializer(order).data)


class StudioCollectOrderView(APIView):
    permission_classes = (IsPublicationManager,)

    def post(self, request):
        serializer = CollectOrderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            order = collect_order_by_code(serializer.validated_data["code"])
        except OrderCollectionError as error:
            return Response({"detail": str(error)}, status=400)
        return Response(OrderSerializer(order).data)


class StudioLowStockView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        threshold = request.query_params.get("threshold")
        try:
            threshold = int(threshold) if threshold is not None else None
        except ValueError:
            threshold = None
        products = low_stock_products(threshold)
        return Response(PublicProductSerializer(products, many=True).data)


class StudioResendOrderReceiptView(APIView):
    permission_classes = (IsPublicationManager,)

    def post(self, request, pk):
        order = Order.objects.filter(pk=pk).first()
        if order is None:
            return Response({"detail": "Order not found."}, status=404)
        from apps.products.shop_services import send_order_receipt

        sent = send_order_receipt(order)
        return Response({"sent": sent})


class StudioPickupPointListView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        points = PickupPoint.objects.prefetch_related("products").all()
        return Response(PickupPointSerializer(points, many=True).data)

    def post(self, request):
        serializer = PickupPointSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=201)


class StudioPickupPointDetailView(APIView):
    permission_classes = (IsPublicationManager,)

    def patch(self, request, pk):
        point = PickupPoint.objects.filter(pk=pk).first()
        if point is None:
            return Response({"detail": "Pickup point not found."}, status=404)
        serializer = PickupPointSerializer(point, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        point = PickupPoint.objects.filter(pk=pk).first()
        if point is None:
            return Response({"detail": "Pickup point not found."}, status=404)
        point.is_active = False
        point.save(update_fields=("is_active", "updated_at"))
        return Response(status=204)


class StudioDeliveryAreaListView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        return Response(DeliveryAreaSerializer(DeliveryArea.objects.all(), many=True).data)

    def post(self, request):
        serializer = DeliveryAreaSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=201)


class StudioDeliveryAreaDetailView(APIView):
    permission_classes = (IsPublicationManager,)

    def patch(self, request, pk):
        area = DeliveryArea.objects.filter(pk=pk).first()
        if area is None:
            return Response({"detail": "Delivery area not found."}, status=404)
        serializer = DeliveryAreaSerializer(area, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        area = DeliveryArea.objects.filter(pk=pk).first()
        if area is None:
            return Response({"detail": "Delivery area not found."}, status=404)
        area.is_active = False
        area.save(update_fields=("is_active", "updated_at"))
        return Response(status=204)


class StudioCollectLookupView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        try:
            order = find_order_by_code(request.query_params.get("code", ""))
        except OrderCollectionError as error:
            return Response({"detail": str(error)}, status=400)
        return Response(OrderSerializer(order).data)


class StudioShopSetupView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        from apps.core.models import SiteSettings

        has_pickup_point = PickupPoint.objects.filter(is_active=True).exists()
        has_product = Product.objects.exclude(status=Product.Status.ARCHIVED).exists()
        shop_enabled = bool(SiteSettings.load().shop_enabled)
        return Response(
            {
                "has_pickup_point": has_pickup_point,
                "has_product": has_product,
                "shop_enabled": shop_enabled,
                "complete": has_pickup_point and has_product and shop_enabled,
            }
        )


class StudioShopOrderPackingSlipView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request, pk):
        order = Order.objects.prefetch_related("items").filter(pk=pk).first()
        if order is None:
            return Response({"detail": "Order not found."}, status=404)
        from reportlab.lib.pagesizes import A4
        from reportlab.pdfgen import canvas
        import io

        buffer = io.BytesIO()
        pdf = canvas.Canvas(buffer, pagesize=A4)
        pdf.setFont("Helvetica-Bold", 16)
        pdf.drawString(50, 800, "Packing slip")
        pdf.setFont("Helvetica", 11)
        y = 770
        rows = [
            ("Order", order.order_number),
            ("Placed", str(order.created_at)),
            ("Buyer", order.customer_name),
            ("Phone", order.phone),
            ("Email", order.email),
            ("Method", "Pick up" if order.fulfilment_method == "COLLECTION" else "Delivery"),
        ]
        if order.fulfilment_method == "COLLECTION":
            rows.append(("Pickup point", order.pickup_point_name))
            if order.pickup_point_address:
                rows.append(("Address", order.pickup_point_address))
        else:
            rows.append(("Delivery area", order.delivery_area_name))
        if order.note:
            rows.append(("Buyer note", order.note))
        if order.owner_note:
            rows.append(("Owner note", order.owner_note))
        for label, value in rows:
            pdf.setFont("Helvetica-Bold", 10)
            pdf.drawString(50, y, str(label).upper())
            pdf.setFont("Helvetica", 11)
            text = str(value)
            if len(text) > 90:
                text = text[:87] + "..."
            pdf.drawString(170, y, text)
            y -= 22
        y -= 8
        pdf.setFont("Helvetica-Bold", 11)
        pdf.drawString(50, y, "Items")
        y -= 20
        for item in order.items.all():
            pdf.setFont("Helvetica", 10)
            line = f"{item.quantity} x {item.product_name}"
            if item.variant_name:
                line += f" ({item.variant_name})"
            pdf.drawString(50, y, line)
            pdf.drawRightString(550, y, f"KES {item.line_total}")
            y -= 18
        y -= 8
        pdf.setFont("Helvetica-Bold", 11)
        pdf.drawString(50, y, f"Total: KES {order.total}")
        pdf.showPage()
        pdf.save()
        pdf_bytes = buffer.getvalue()
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = (
            f'attachment; filename="packing-slip-{order.order_number}.pdf"'
        )
        response["Cache-Control"] = "private, no-store"
        return response
