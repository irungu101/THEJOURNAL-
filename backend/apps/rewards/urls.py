from django.urls import path

from .views import (
    MyRewardsView,
    OwnerGiftCodeDetailView,
    OwnerReadersView,
    OwnerGiftCodeView,
    OwnerGrantRevokeView,
    OwnerGrantView,
    OwnerTopMembersView,
    RedeemGiftCodeView,
    UseCreditView,
)

urlpatterns = [
    path("me/", MyRewardsView.as_view(), name="my-rewards"),
    path("redeem/", RedeemGiftCodeView.as_view(), name="redeem-gift-code"),
    path("credits/use/", UseCreditView.as_view(), name="use-credit"),
    path("owner/grants/", OwnerGrantView.as_view(), name="owner-grants"),
    path("owner/grants/<int:pk>/revoke/", OwnerGrantRevokeView.as_view(), name="owner-grant-revoke"),
    path("owner/gift-codes/", OwnerGiftCodeView.as_view(), name="owner-gift-codes"),
    path("owner/gift-codes/<int:pk>/", OwnerGiftCodeDetailView.as_view(), name="owner-gift-code-detail"),
    path("owner/top-members/", OwnerTopMembersView.as_view(), name="owner-top-members"),
    path("owner/readers/", OwnerReadersView.as_view(), name="owner-readers"),
]
