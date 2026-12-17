from django.urls import path

from .views import (
    PublicProductDetailView,
    PublicProductListView,
    ReaderProductOrderListView,
)

app_name = "products"

urlpatterns = [
    path("me/orders/", ReaderProductOrderListView.as_view(), name="reader-product-orders"),
    path("", PublicProductListView.as_view(), name="public-product-list"),
    path("<slug:slug>/", PublicProductDetailView.as_view(), name="public-product-detail"),
]
