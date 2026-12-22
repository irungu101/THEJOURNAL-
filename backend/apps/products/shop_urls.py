from django.urls import path

from .shop_views import (
    PublicProductDetailView,
    PublicProductListView,
    PublicShopCategoryListView,
    PublicShopSettingsView,
    ReaderResendOrderReceiptView,
    ReaderOrderDetailView,
    ReaderOrderListView,
    StudioCollectOrderView,
    StudioLowStockView,
    StudioResendOrderReceiptView,
    StudioShopCategoryDetailView,
    StudioShopCategoryListCreateView,
    StudioShopOrderDetailView,
    StudioShopOrderListView,
    StudioShopOrderSummaryView,
    StudioShopOrderTransitionView,
    StudioShopSettingsView,
)

app_name = "shop"

urlpatterns = [
    path("settings/", PublicShopSettingsView.as_view(), name="public-settings"),
    path("categories/", PublicShopCategoryListView.as_view(), name="public-category-list"),
    path("products/", PublicProductListView.as_view(), name="public-product-list"),
    path("products/<slug:slug>/", PublicProductDetailView.as_view(), name="public-product-detail"),
    path("me/orders/", ReaderOrderListView.as_view(), name="reader-order-list"),
    path("me/orders/<int:pk>/", ReaderOrderDetailView.as_view(), name="reader-order-detail"),
    path("me/orders/<int:pk>/resend-receipt/", ReaderResendOrderReceiptView.as_view(), name="reader-order-resend-receipt"),
    path("studio/settings/", StudioShopSettingsView.as_view(), name="studio-settings"),
    path("studio/categories/", StudioShopCategoryListCreateView.as_view(), name="studio-category-list-create"),
    path("studio/categories/<int:pk>/", StudioShopCategoryDetailView.as_view(), name="studio-category-detail"),
    path("studio/orders/", StudioShopOrderListView.as_view(), name="studio-order-list"),
    path("studio/orders/summary/", StudioShopOrderSummaryView.as_view(), name="studio-order-summary"),
    path("studio/orders/<int:pk>/", StudioShopOrderDetailView.as_view(), name="studio-order-detail"),
    path("studio/orders/<int:pk>/transition/", StudioShopOrderTransitionView.as_view(), name="studio-order-transition"),
    path("studio/collect/", StudioCollectOrderView.as_view(), name="studio-collect"),
    path("studio/low-stock/", StudioLowStockView.as_view(), name="studio-low-stock"),
    path("studio/orders/<int:pk>/resend-receipt/", StudioResendOrderReceiptView.as_view(), name="studio-order-resend-receipt"),
]
