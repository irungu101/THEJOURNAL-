from django.urls import path

from .views import (
    CreatorPromotionDetailView,
    CreatorPromotionListCreateView,
    PromotionClickView,
    PublicPromotionListView,
)

app_name = "promotions"

urlpatterns = [
    path("", PublicPromotionListView.as_view(), name="public-promotion-list"),
    path("creator/", CreatorPromotionListCreateView.as_view(), name="creator-promotion-list-create"),
    path("creator/<int:pk>/", CreatorPromotionDetailView.as_view(), name="creator-promotion-detail"),
    path("<slug:slug>/click/", PromotionClickView.as_view(), name="promotion-click"),
]
