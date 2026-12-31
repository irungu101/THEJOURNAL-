from django.urls import path

from apps.accounts.step_up import OwnerStepUpView

from .security_views import StudioSecurityLogView
from .account_views import (
    StudioAccountDetailView,
    StudioAccountExtendPassView,
    StudioAccountListView,
)
from .views import (
    StudioAccountActionsLogView,
    StudioCommunityCommentListView,
    StudioCommunityCommentModerateView,
    StudioComplimentaryArticleView,
    StudioComplimentaryMembershipView,
    StudioComplimentaryRevokeView,
    StudioDashboardView,
    StudioInsightsView,
    StudioReaderDetailView,
    StudioReaderEntitlementListView,
    StudioReaderListView,
    StudioReaderBanView,
    StudioReaderMembershipListView,
    StudioReaderPurchaseListView,
    StudioReaderRevokeMembershipView,
    StudioReaderTransactionListView,
    StudioReaderUnbanView,
)
from apps.events.views import (
    StudioEventAttendeesView,
    StudioEventCancelView,
    StudioEventCheckInView,
    StudioEventDetailView,
    StudioEventListCreateView,
    StudioEventSettlementView,
    StudioEventTicketDetailView,
    StudioEventTicketListCreateView,
    StudioTicketOrderListView,
)
from apps.products.views import (
    StudioProductDetailView,
    StudioProductListCreateView,
    StudioProductOrderDetailView,
    StudioProductOrderListView,
)
from .finance_views import (
    StudioFinanceDashboardView,
    StudioFinanceTransactionsView,
    StudioFinancialSummaryView,
)
from apps.core.settings_views import StudioSiteSettingsView
from apps.core.contact_views import (
    StudioContactMessageDetailView,
    StudioContactMessageListView,
    StudioContactUnreadCountView,
)
from apps.core.verification_views import RepairCodesView, StudioVerifyView
from apps.core.storage_views import StudioImageUploadView
from apps.memberships.studio_views import (
    StudioPaymentExportView,
    StudioPaymentListView,
    StudioPaymentManualResolveView,
    StudioPaymentReconcileAllView,
    StudioPaymentReverifyView,
)
from apps.articles.studio_views import (
    StudioCategoryDetailView,
    StudioCategoryListView,
    StudioTagDetailView,
    StudioTagListView,
    StudioTagMergeView,
)
from apps.events.studio_views import (
    StudioEventDashboardView,
    StudioEventResendTicketView,
)
from .newsletter_views import (
    StudioNewsletterSubscriberDetailView,
    StudioNewsletterSubscriberExportView,
    StudioNewsletterSubscriberListView,
)

app_name = "studio"

urlpatterns = [
    path("dashboard/", StudioDashboardView.as_view(), name="dashboard"),
    path("step-up/", OwnerStepUpView.as_view(), name="owner-step-up"),
    path("account-actions/", StudioAccountActionsLogView.as_view(), name="account-actions-log"),
    path("security-log/", StudioSecurityLogView.as_view(), name="security-log"),
    path("settings/", StudioSiteSettingsView.as_view(), name="settings"),
    path("insights/", StudioInsightsView.as_view(), name="insights"),
    path("messages/", StudioContactMessageListView.as_view(), name="message-list"),
    path("messages/count/", StudioContactUnreadCountView.as_view(), name="message-count"),
    path("messages/<int:pk>/", StudioContactMessageDetailView.as_view(), name="message-detail"),
    path("uploads/image/", StudioImageUploadView.as_view(), name="image-upload"),
    path("payments/", StudioPaymentListView.as_view(), name="payment-list"),
    path("payments/repair-codes/", RepairCodesView.as_view(), name="repair-codes"),
    path("payments/export/", StudioPaymentExportView.as_view(), name="payment-export"),
    path(
        "payments/reconcile-all/",
        StudioPaymentReconcileAllView.as_view(),
        name="payment-reconcile-all",
    ),
    path(
        "payments/<int:pk>/reverify/",
        StudioPaymentReverifyView.as_view(),
        name="payment-reverify",
    ),
    path(
        "payments/<int:pk>/resolve/",
        StudioPaymentManualResolveView.as_view(),
        name="payment-resolve",
    ),
    path(
        "events/",
        StudioEventListCreateView.as_view(),
        name="event-list-create",
    ),
    path(
        "events/<int:pk>/",
        StudioEventDetailView.as_view(),
        name="event-detail",
    ),
    path(
        "events/<int:event_id>/tickets/",
        StudioEventTicketListCreateView.as_view(),
        name="event-ticket-list-create",
    ),
    path(
        "events/<int:event_id>/tickets/<int:pk>/",
        StudioEventTicketDetailView.as_view(),
        name="event-ticket-detail",
    ),
        path(
        "events/<int:event_id>/settlement/",
        StudioEventSettlementView.as_view(),
        name="event-settlement",
    ),
    path(
        "events/<int:event_id>/check-in/",
        StudioEventCheckInView.as_view(),
        name="event-check-in",
    ),
    path(
        "events/<int:event_id>/attendees/",
        StudioEventAttendeesView.as_view(),
        name="event-attendees",
    ),
    path(
        "events/<int:pk>/cancel/",
        StudioEventCancelView.as_view(),
        name="event-cancel",
    ),
    path(
        "ticket-orders/",
        StudioTicketOrderListView.as_view(),
        name="ticket-order-list",
    ),
    path(
        "product-orders/",
        StudioProductOrderListView.as_view(),
        name="product-order-list",
    ),
    path(
        "product-orders/<int:pk>/",
        StudioProductOrderDetailView.as_view(),
        name="product-order-detail",
    ),
    path(
        "financial-summary/",
        StudioFinancialSummaryView.as_view(),
        name="financial-summary",
    ),
    path(
        "finance/",
        StudioFinanceDashboardView.as_view(),
        name="finance-dashboard",
    ),
    path(
        "finance/transactions/",
        StudioFinanceTransactionsView.as_view(),
        name="finance-transactions",
    ),
    path("products/",
        StudioProductListCreateView.as_view(),
        name="product-list-create",
    ),
    path(
        "products/<int:pk>/",
        StudioProductDetailView.as_view(),
        name="product-detail",
    ),
    path(
        "community/comments/",
        StudioCommunityCommentListView.as_view(),
        name="community-comments",
    ),
    path(
        "community/comments/<int:pk>/moderate/",
        StudioCommunityCommentModerateView.as_view(),
        name="community-comment-moderate",
    ),
    path(
        "newsletter/subscribers/",
        StudioNewsletterSubscriberListView.as_view(),
        name="newsletter-subscriber-list",
    ),
    path(
        "newsletter/subscribers/<int:pk>/",
        StudioNewsletterSubscriberDetailView.as_view(),
        name="newsletter-subscriber-detail",
    ),
    path(
        "newsletter/subscribers/export/",
        StudioNewsletterSubscriberExportView.as_view(),
        name="newsletter-subscriber-export",
    ),
    path(
        "categories/",
        StudioCategoryListView.as_view(),
        name="category-list",
    ),
    path(
        "categories/<int:pk>/",
        StudioCategoryDetailView.as_view(),
        name="category-detail",
    ),
    path("tags/", StudioTagListView.as_view(), name="tag-list"),
    path("tags/<int:pk>/", StudioTagDetailView.as_view(), name="tag-detail"),
    path("tags/<int:pk>/merge/", StudioTagMergeView.as_view(), name="tag-merge"),
    path(
        "events/<int:pk>/dashboard/",
        StudioEventDashboardView.as_view(),
        name="event-dashboard",
    ),
    path(
        "events/<int:pk>/resend-ticket/",
        StudioEventResendTicketView.as_view(),
        name="event-resend-ticket",
    ),
    path("verify/", StudioVerifyView.as_view(), name="verify"),
    path("accounts/", StudioAccountListView.as_view(), name="account-list"),
    path("accounts/<int:pk>/", StudioAccountDetailView.as_view(), name="account-detail"),
    path(
        "accounts/<int:pk>/extend-pass/",
        StudioAccountExtendPassView.as_view(),
        name="account-extend-pass",
    ),
    path("readers/", StudioReaderListView.as_view(), name="reader-list"),
    path("readers/<int:pk>/", StudioReaderDetailView.as_view(), name="reader-detail"),
    path(
        "readers/<int:reader_id>/memberships/",
        StudioReaderMembershipListView.as_view(),
        name="reader-memberships",
    ),
    path(
        "readers/<int:reader_id>/purchases/",
        StudioReaderPurchaseListView.as_view(),
        name="reader-purchases",
    ),
    path(
        "readers/<int:reader_id>/transactions/",
        StudioReaderTransactionListView.as_view(),
        name="reader-transactions",
    ),
    path(
        "readers/<int:reader_id>/revoke-membership/",
        StudioReaderRevokeMembershipView.as_view(),
        name="reader-revoke-membership",
    ),
    path(
        "readers/<int:reader_id>/ban/",
        StudioReaderBanView.as_view(),
        name="reader-ban",
    ),
    path(
        "readers/<int:reader_id>/unban/",
        StudioReaderUnbanView.as_view(),
        name="reader-unban",
    ),
    path(
        "readers/<int:reader_id>/entitlements/",
        StudioReaderEntitlementListView.as_view(),
        name="reader-entitlements",
    ),
    path(
        "readers/<int:reader_id>/complimentary/membership/",
        StudioComplimentaryMembershipView.as_view(),
        name="reader-complimentary-membership",
    ),
    path(
        "readers/<int:reader_id>/complimentary/article/",
        StudioComplimentaryArticleView.as_view(),
        name="reader-complimentary-article",
    ),
    path(
        "readers/<int:reader_id>/complimentary/revoke/",
        StudioComplimentaryRevokeView.as_view(),
        name="reader-complimentary-revoke",
    ),
]
