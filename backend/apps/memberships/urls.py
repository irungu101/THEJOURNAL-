from django.urls import path

from .views import (
    CreatorArticlePurchaseListView,
    CreatorMembershipListView,
    CreatorMembershipPlanDetailView,
    CreatorMembershipPlanListCreateView,
    CreatorPaymentTransactionListView,
    PublicMembershipPlanDetailView,
    PublicMembershipPlanListView,
    ReaderArticlePurchaseListView,
    ReaderEntitlementListView,
    ReaderMembershipListView,
    ReaderPaymentTransactionListView,
)

app_name = "memberships"

urlpatterns = [
    path("plans/", PublicMembershipPlanListView.as_view(), name="plan-list"),
    path("plans/<slug:slug>/", PublicMembershipPlanDetailView.as_view(), name="plan-detail"),

    path("me/memberships/", ReaderMembershipListView.as_view(), name="reader-memberships"),
    path("me/purchases/", ReaderArticlePurchaseListView.as_view(), name="reader-purchases"),
    path("me/transactions/", ReaderPaymentTransactionListView.as_view(), name="reader-transactions"),
    path("me/entitlements/", ReaderEntitlementListView.as_view(), name="reader-entitlements"),

    path("creator/plans/", CreatorMembershipPlanListCreateView.as_view(), name="creator-plan-list-create"),
    path("creator/plans/<int:pk>/", CreatorMembershipPlanDetailView.as_view(), name="creator-plan-detail"),
    path("creator/memberships/", CreatorMembershipListView.as_view(), name="creator-memberships"),
    path("creator/purchases/", CreatorArticlePurchaseListView.as_view(), name="creator-purchases"),
    path("creator/transactions/", CreatorPaymentTransactionListView.as_view(), name="creator-transactions"),
]
