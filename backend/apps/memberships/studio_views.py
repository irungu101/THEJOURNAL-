from datetime import timedelta

from django.db import DatabaseError
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationOwnerOrSuperuser
from apps.studio.views import StudioPagination

from .models import PaymentAuditLog, PaymentTransaction
from .paystack import (
    PaystackError,
    PaystackVerification,
    amount_to_paystack_subunits,
    verify_paystack_transaction,
)
from .serializers import CreatorPaymentTransactionSerializer
from .services import (
    ArticlePurchasePaymentStateError,
    ArticlePurchasePaymentVerificationError,
    MembershipPaymentStateError,
    MembershipPaymentVerificationError,
    fail_pending_article_purchase_payment,
    fail_pending_membership_payment,
    mark_payment_mismatch,
    process_verified_article_purchase,
    process_verified_membership_payment,
)


LAZY_RECONCILE_AFTER = timedelta(minutes=10)
LAZY_RECONCILE_LIMIT = 3


def reconcile_payment(payment, *, provider_status="abandoned"):
    """Verify one pending payment with the provider and fulfil it.

    Returns (payment, outcome) where outcome is one of:
    successful, pending, failed, mismatch, ignored, unavailable.
    """
    from apps.events.services import (
        TicketPaymentStateError,
        TicketPaymentVerificationError,
        fail_pending_ticket_order,
        process_verified_event_ticket_order,
    )
    from apps.products.services import (
        ProductPaymentStateError,
        ProductPaymentVerificationError,
        fail_pending_product_order,
        process_verified_product_order,
    )

    if payment.status not in (
        PaymentTransaction.Status.PENDING,
        PaymentTransaction.Status.MISMATCH,
    ):
        return payment, "ignored"
    if not payment.external_reference or payment.external_reference != payment.internal_reference:
        return payment, "ignored"
    try:
        verified = verify_paystack_transaction(payment.external_reference)
    except PaystackError:
        return payment, "unavailable"

    if verified.status in ("pending", "ongoing"):
        return payment, "pending"
    if verified.status in ("failed", "abandoned"):
        if verified.status == "abandoned":
            metadata = dict(payment.metadata or {})
            metadata["provider_status"] = "abandoned"
            payment.metadata = metadata
            payment.status = PaymentTransaction.Status.ABANDONED
            payment.save(update_fields=("status", "metadata", "updated_at"))
            from .services import sync_article_purchase_entitlement

            purchase = payment.related_purchase
            if purchase is not None:
                purchase.status = type(purchase).Status.FAILED
                purchase.save(update_fields=("status", "updated_at"))
                sync_article_purchase_entitlement(purchase)
            return payment, "failed"
        if payment.transaction_type == PaymentTransaction.TransactionType.ARTICLE_PURCHASE:
            fail_pending_article_purchase_payment(payment.pk)
        elif payment.transaction_type == PaymentTransaction.TransactionType.PRODUCT_PURCHASE:
            fail_pending_product_order(payment.pk)
        elif payment.transaction_type == PaymentTransaction.TransactionType.EVENT_TICKET:
            fail_pending_ticket_order(payment.pk)
        else:
            fail_pending_membership_payment(payment.internal_reference)
        payment.refresh_from_db()
        return payment, "failed"
    if verified.status != "success":
        return payment, "unavailable"

    try:
        if payment.transaction_type == PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE:
            process_verified_membership_payment(payment.internal_reference, verified)
        elif payment.transaction_type == PaymentTransaction.TransactionType.ARTICLE_PURCHASE:
            process_verified_article_purchase(payment.internal_reference, verified)
        elif payment.transaction_type == PaymentTransaction.TransactionType.PRODUCT_PURCHASE:
            process_verified_product_order(payment.internal_reference, verified)
        elif payment.transaction_type == PaymentTransaction.TransactionType.EVENT_TICKET:
            process_verified_event_ticket_order(payment.internal_reference, verified)
        else:
            return payment, "ignored"
    except (
        MembershipPaymentVerificationError,
        ArticlePurchasePaymentVerificationError,
        ProductPaymentVerificationError,
        TicketPaymentVerificationError,
    ):
        mark_payment_mismatch(payment.internal_reference, verified)
        payment.refresh_from_db()
        return payment, "mismatch"
    except (
        MembershipPaymentStateError,
        ArticlePurchasePaymentStateError,
        ProductPaymentStateError,
        TicketPaymentStateError,
        DatabaseError,
        ValueError,
    ):
        return payment, "ignored"
    payment.refresh_from_db()
    return payment, "successful"


class StudioPaymentListView(APIView):
    """Owner payment screen with lazy reconciliation of old pending payments."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        cutoff = timezone.now() - LAZY_RECONCILE_AFTER
        stale = list(
            PaymentTransaction.objects.filter(
                status=PaymentTransaction.Status.PENDING,
                created_at__lte=cutoff,
                external_reference__isnull=False,
            ).exclude(external_reference="")[:LAZY_RECONCILE_LIMIT]
        )
        for payment in stale:
            try:
                reconcile_payment(payment)
            except Exception:
                continue

        queryset = PaymentTransaction.objects.select_related("reader").order_by(
            "-created_at", "-pk"
        )
        status_filter = request.query_params.get("status", "").strip().upper()
        if status_filter:
            if status_filter not in PaymentTransaction.Status.values:
                return Response({"status": "Choose a known status."}, status=400)
            queryset = queryset.filter(status=status_filter)
        transaction_type = request.query_params.get("transaction_type", "").strip().upper()
        if transaction_type:
            if transaction_type not in PaymentTransaction.TransactionType.values:
                return Response({"transaction_type": "Choose a known type."}, status=400)
            queryset = queryset.filter(transaction_type=transaction_type)

        paginator = StudioPagination()
        page = paginator.paginate_queryset(queryset, request)
        serializer = CreatorPaymentTransactionSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class StudioPaymentReverifyView(APIView):
    """Owner action: re-check one pending payment with Paystack."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "studio_payment_reverify"

    def post(self, request, pk):
        payment = PaymentTransaction.objects.filter(pk=pk).first()
        if payment is None:
            return Response({"detail": "Payment transaction was not found."}, status=404)
        if payment.status not in (
            PaymentTransaction.Status.PENDING,
            PaymentTransaction.Status.MISMATCH,
        ):
            return Response(
                {
                    "detail": "Only pending or held payments need a re-check.",
                    "status": payment.status,
                },
                status=status.HTTP_409_CONFLICT,
            )
        payment, outcome = reconcile_payment(payment)
        payload = CreatorPaymentTransactionSerializer(payment).data
        return Response(
            {
                "outcome": outcome,
                "payment": payload,
            },
            status=200 if outcome != "unavailable" else 503,
        )


class StudioPaymentManualResolveView(APIView):
    """Owner action: fulfil a reviewed stuck or held payment exactly once."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "studio_payment_reverify"

    def post(self, request, pk):
        from apps.events.services import (
            TicketPaymentStateError,
            TicketPaymentVerificationError,
            process_verified_event_ticket_order,
        )
        from apps.products.services import (
            ProductPaymentStateError,
            ProductPaymentVerificationError,
            process_verified_product_order,
        )

        payment = PaymentTransaction.objects.filter(pk=pk).first()
        if payment is None:
            return Response({"detail": "Payment transaction was not found."}, status=404)
        reason = str(request.data.get("reason", "")).strip()
        if not reason:
            return Response(
                {"detail": "Enter a short reason for resolving this payment."},
                status=400,
            )
        if payment.status == PaymentTransaction.Status.SUCCESSFUL:
            PaymentAuditLog.objects.create(
                payment=payment,
                action=PaymentAuditLog.Action.MANUAL_RESOLVE,
                actor=request.user,
                reason=reason,
                details={"already_fulfilled": True},
            )
            return Response(
                {
                    "outcome": "successful",
                    "payment": CreatorPaymentTransactionSerializer(payment).data,
                }
            )
        if payment.status not in (
            PaymentTransaction.Status.PENDING,
            PaymentTransaction.Status.MISMATCH,
        ):
            return Response(
                {"detail": "This payment cannot be resolved manually."},
                status=409,
            )
        if not payment.external_reference:
            payment.external_reference = payment.internal_reference
            payment.save(update_fields=("external_reference", "updated_at"))
        if payment.external_reference != payment.internal_reference:
            return Response(
                {"detail": "This payment has a conflicting provider reference."},
                status=409,
            )
        try:
            expected_amount = amount_to_paystack_subunits(
                payment.amount,
                payment.currency,
            )
        except PaystackError:
            return Response(
                {"detail": "The stored payment amount or currency is invalid."},
                status=409,
            )
        verification = PaystackVerification(
            status="success",
            reference=payment.external_reference,
            amount=expected_amount,
            currency=payment.currency.strip().upper(),
            customer_email=None,
        )
        try:
            if payment.transaction_type == PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE:
                process_verified_membership_payment(
                    payment.internal_reference, verification
                )
            elif payment.transaction_type == PaymentTransaction.TransactionType.ARTICLE_PURCHASE:
                process_verified_article_purchase(
                    payment.internal_reference, verification
                )
            elif payment.transaction_type == PaymentTransaction.TransactionType.PRODUCT_PURCHASE:
                process_verified_product_order(payment.internal_reference, verification)
            elif payment.transaction_type == PaymentTransaction.TransactionType.EVENT_TICKET:
                process_verified_event_ticket_order(payment.internal_reference, verification)
            else:
                return Response(
                    {"detail": "This payment type cannot be resolved manually."},
                    status=409,
                )
        except (
            MembershipPaymentVerificationError,
            ArticlePurchasePaymentVerificationError,
            ProductPaymentVerificationError,
            TicketPaymentVerificationError,
            MembershipPaymentStateError,
            ArticlePurchasePaymentStateError,
            ProductPaymentStateError,
            TicketPaymentStateError,
            ValueError,
            DatabaseError,
        ):
            return Response(
                {"detail": "This payment could not be resolved. Check its details and try again."},
                status=409,
            )
        payment.refresh_from_db()
        if payment.status != PaymentTransaction.Status.SUCCESSFUL:
            return Response(
                {"detail": "This payment could not be resolved. Check its details and try again."},
                status=409,
            )
        PaymentAuditLog.objects.create(
            payment=payment,
            action=PaymentAuditLog.Action.MANUAL_RESOLVE,
            actor=request.user,
            reason=reason,
            details={"already_fulfilled": False},
        )
        return Response(
            {
                "outcome": "successful",
                "payment": CreatorPaymentTransactionSerializer(payment).data,
            }
        )
