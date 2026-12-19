from django.urls import path

from .payment_views import (
    ArticlePurchasePaymentInitializeView,
    ArticlePurchasePaymentVerifyView,
    CancelReaderOrderView,
    EventTicketCheckoutView,
    EventTicketVerifyView,
    MembershipPaymentInitializeView,
    MembershipPaymentVerifyView,
    ProductOrderCheckoutView,
    ProductOrderVerifyView,
    ShopCheckoutView,
    ShopPaymentVerifyView,
    RefundRequestView,
    StudioRefundApproveView,
    StudioRefundRejectView,
    paystack_webhook,
)

app_name = "payments"

urlpatterns = [
    path(
        "article/initialize/",
        ArticlePurchasePaymentInitializeView.as_view(),
        name="article-purchase-initialize",
    ),
    path(
        "article/verify/",
        ArticlePurchasePaymentVerifyView.as_view(),
        name="article-purchase-verify",
    ),
    path(
        "membership/initialize/",
        MembershipPaymentInitializeView.as_view(),
        name="membership-initialize",
    ),
    path(
        "verify/",
        MembershipPaymentVerifyView.as_view(),
        name="payment-verify",
    ),
    path(
        "product/initialize/",
        ProductOrderCheckoutView.as_view(),
        name="product-purchase-initialize",
    ),
    path(
        "product/verify/",
        ProductOrderVerifyView.as_view(),
        name="product-purchase-verify",
    ),
    path(
        "shop/initialize/",
        ShopCheckoutView.as_view(),
        name="shop-checkout-initialize",
    ),
    path(
        "shop/verify/",
        ShopPaymentVerifyView.as_view(),
        name="shop-payment-verify",
    ),
    path(
        "event/initialize/",
        EventTicketCheckoutView.as_view(),
        name="event-ticket-initialize",
    ),
    path(
        "event/verify/",
        EventTicketVerifyView.as_view(),
        name="event-ticket-verify",
    ),
    path("refund/request/", RefundRequestView.as_view(), name="refund-request"),
    path("cancel/", CancelReaderOrderView.as_view(), name="cancel-order"),
    path(
        "studio/refunds/<int:payment_id>/approve/",
        StudioRefundApproveView.as_view(),
        name="studio-refund-approve",
    ),
    path(
        "studio/refunds/<int:payment_id>/reject/",
        StudioRefundRejectView.as_view(),
        name="studio-refund-reject",
    ),
    path("webhook/", paystack_webhook, name="payment-webhook"),
]
