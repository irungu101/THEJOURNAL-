import csv
from apps.core.security.sanitize import SafeCsvWriter
from datetime import datetime, time, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.db import DatabaseError
from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from apps.core.caching import get_rate_limit_cache
from apps.core.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationOwnerOrSuperuser
from apps.studio.views import StudioPagination

from apps.core.query_params import clean_search, ensure_date_span
from rest_framework.exceptions import ValidationError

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
    record_verify_attempt,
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
        record_verify_attempt(
            payment,
            "pending_record_missing",
            "The payment has no valid provider reference.",
        )
        return payment, "ignored"
    try:
        verified = verify_paystack_transaction(payment.external_reference)
    except PaystackError as error:
        record_verify_attempt(
            payment,
            getattr(error, "reason_code", "verify_failed"),
            error.public_message,
        )
        return payment, "unavailable"

    if verified.status in ("pending", "ongoing"):
        record_verify_attempt(
            payment,
            "verify_not_success",
            "Paystack says this payment is still processing.",
        )
        return payment, "pending"
    if verified.status in ("failed", "abandoned"):
        record_verify_attempt(
            payment,
            "verify_not_success",
            "Paystack says this payment was not completed.",
        )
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
        record_verify_attempt(
            payment,
            "verify_not_success",
            "Paystack returned an unknown payment status.",
        )
        return payment, "unavailable"
    record_verify_attempt(payment, "success", "Payment verified with Paystack.")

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


NAIROBI = ZoneInfo("Africa/Nairobi")

STATUS_LABELS = {
    PaymentTransaction.Status.PENDING: "Confirming",
    PaymentTransaction.Status.SUCCESSFUL: "Paid",
    PaymentTransaction.Status.MISMATCH: "Held for review",
    PaymentTransaction.Status.FAILED: "Failed",
    PaymentTransaction.Status.ABANDONED: "Abandoned",
    PaymentTransaction.Status.REFUNDED: "Reversed",
}

TYPE_LABELS = {
    PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE: "Membership pass",
    PaymentTransaction.TransactionType.ARTICLE_PURCHASE: "Article",
    PaymentTransaction.TransactionType.PRODUCT_PURCHASE: "Shop order",
    PaymentTransaction.TransactionType.EVENT_TICKET: "Event ticket",
    PaymentTransaction.TransactionType.REFUND: "Reversal",
    PaymentTransaction.TransactionType.OTHER: "Other",
}


def _parse_filter_date(value, *, end_of_day=False):
    try:
        day = datetime.strptime(value.strip(), "%Y-%m-%d").date()
    except (ValueError, AttributeError):
        return None
    boundary = time(23, 59, 59, 999999) if end_of_day else time(0, 0)
    return datetime.combine(day, boundary, tzinfo=NAIROBI).astimezone(dt_timezone.utc)


LAZY_READER_RECONCILE_WINDOW = timedelta(hours=48)
LAZY_READER_RECONCILE_LIMIT = 3
LAZY_READER_RECONCILE_COOLDOWN_SECONDS = 60


def lazy_reconcile_reader_payments(reader):
    """Re-verify up to 3 of this reader's recent pending payments.

    Called when a reader opens their account, library, or a paid article.
    Rate-limited per reader so a page refresh never floods Paystack.
    """
    if reader is None or not getattr(reader, "is_authenticated", False):
        return []
    cache_key = f"reader-lazy-reconcile:{reader.pk}"
    try:
        if not get_rate_limit_cache().add(
            cache_key, 1, LAZY_READER_RECONCILE_COOLDOWN_SECONDS
        ):
            return []
    except Exception:
        return []
    cutoff = timezone.now() - LAZY_READER_RECONCILE_WINDOW
    pending = list(
        PaymentTransaction.objects.filter(
            reader=reader,
            status__in=(
                PaymentTransaction.Status.PENDING,
                PaymentTransaction.Status.MISMATCH,
            ),
            created_at__gte=cutoff,
        ).order_by("-created_at", "-pk")[:LAZY_READER_RECONCILE_LIMIT]
    )
    results = []
    for payment in pending:
        try:
            results.append(reconcile_payment(payment))
        except Exception:
            continue
    return results


def _reconcile_stale_payments():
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


def _filtered_studio_payments(request):
    queryset = PaymentTransaction.objects.select_related("reader").order_by(
        "-created_at", "-pk"
    )
    status_filter = request.query_params.get("status", "").strip().upper()
    if status_filter:
        if status_filter not in PaymentTransaction.Status.values:
            return None, Response({"status": "Choose a known status."}, status=400)
        queryset = queryset.filter(status=status_filter)
    transaction_type = request.query_params.get("transaction_type", "").strip().upper()
    if transaction_type:
        if transaction_type not in PaymentTransaction.TransactionType.values:
            return None, Response(
                {"transaction_type": "Choose a known type."}, status=400
            )
        queryset = queryset.filter(transaction_type=transaction_type)

    search = clean_search(request)
    if search:
        if search.startswith("@"):
            username = search[1:].strip()
            if username:
                queryset = queryset.filter(reader__username__icontains=username)
        else:
            queryset = queryset.filter(
                Q(internal_reference__icontains=search)
                | Q(external_reference__icontains=search)
                | Q(reader__email__icontains=search)
                | Q(reader__username__icontains=search)
                | Q(reader__display_name__icontains=search)
            )

    date_from_raw = request.query_params.get("date_from", "").strip()
    date_to_raw = request.query_params.get("date_to", "").strip()
    date_from = _parse_filter_date(date_from_raw) if date_from_raw else None
    date_to = _parse_filter_date(date_to_raw, end_of_day=True) if date_to_raw else None
    if date_from_raw and date_from is None:
        return None, Response(
            {"date_from": "Enter the start date as YYYY-MM-DD."}, status=400
        )
    if date_to_raw and date_to is None:
        return None, Response(
            {"date_to": "Enter the end date as YYYY-MM-DD."}, status=400
        )
    if date_from and date_to and date_from > date_to:
        return None, Response(
            {"date_to": "The end date must be on or after the start date."}, status=400
        )
    try:
        ensure_date_span(date_from, date_to)
    except ValidationError as error:
        return None, Response(error.detail, status=400)
    if date_from:
        queryset = queryset.filter(created_at__gte=date_from)
    if date_to:
        queryset = queryset.filter(created_at__lte=date_to)
    return queryset, None


def _mismatch_summary(payment):
    mismatch = payment.mismatch_reason
    if not mismatch or not isinstance(mismatch, dict):
        return ""
    reason = mismatch.get("reason", "") or "mismatch"
    parts = [str(reason).replace("_", " ")]
    if mismatch.get("expected_amount") or mismatch.get("received_amount"):
        parts.append(
            "expected "
            f"{mismatch.get('expected_currency') or payment.currency} "
            f"{mismatch.get('expected_amount') or payment.amount}"
        )
        if mismatch.get("received_amount"):
            parts.append(
                "received "
                f"{mismatch.get('received_currency') or payment.currency} "
                f"{mismatch.get('received_amount')}"
            )
    if mismatch.get("expected_currency") and mismatch.get("received_currency"):
        parts.append(
            f"currency {mismatch.get('expected_currency')} -> {mismatch.get('received_currency')}"
        )
    return "; ".join(parts)


class StudioPaymentListView(APIView):
    """Owner payment screen with lazy reconciliation of old pending payments."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        _reconcile_stale_payments()
        queryset, error = _filtered_studio_payments(request)
        if error is not None:
            return error
        paginator = StudioPagination()
        page = paginator.paginate_queryset(queryset, request)
        serializer = CreatorPaymentTransactionSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class StudioPaymentExportView(APIView):
    """Owner CSV export of the filtered payment list. No provider calls."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        queryset, error = _filtered_studio_payments(request)
        if error is not None:
            return error
        response = HttpResponse(content_type="text/csv")
        filename = f"payments-{timezone.now().strftime('%Y%m%d-%H%M%S')}.csv"
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        writer = SafeCsvWriter(csv.writer(response))
        writer.writerow(
            [
                "Recorded",
                "Status",
                "Type",
                "Reader",
                "Email",
                "Username",
                "Amount",
                "Currency",
                "Reference",
                "Provider reference",
                "Confirmed",
                "Reversed",
                "Mismatch or review note",
            ]
        )
        for payment in queryset.iterator():
            writer.writerow(
                [
                    payment.created_at.isoformat() if payment.created_at else "",
                    STATUS_LABELS.get(payment.status, payment.status),
                    TYPE_LABELS.get(payment.transaction_type, payment.transaction_type),
                    payment.reader.display_name if payment.reader else "",
                    payment.reader.email if payment.reader else "",
                    f"@{payment.reader.username}" if payment.reader and payment.reader.username else "",
                    payment.amount,
                    payment.currency,
                    payment.internal_reference,
                    payment.external_reference or "",
                    payment.confirmed_at.isoformat() if payment.confirmed_at else "",
                    payment.refunded_at.isoformat() if payment.refunded_at else "",
                    _mismatch_summary(payment),
                ]
            )
        return response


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


class StudioPaymentReconcileAllView(APIView):
    """Owner action: safely re-check every pending or held payment."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "studio_payment_reverify"

    def post(self, request):
        candidates = list(
            PaymentTransaction.objects.filter(
                status__in=(
                    PaymentTransaction.Status.PENDING,
                    PaymentTransaction.Status.MISMATCH,
                )
            )
            .order_by("created_at", "pk")[:200]
            .values_list("pk", flat=True)
        )
        checked = 0
        completed = 0
        failed = 0
        unavailable = 0
        unresolved = []
        for pk in candidates:
            payment = PaymentTransaction.objects.filter(pk=pk).first()
            if payment is None:
                continue
            if payment.status not in (
                PaymentTransaction.Status.PENDING,
                PaymentTransaction.Status.MISMATCH,
            ):
                continue
            checked += 1
            try:
                payment, outcome = reconcile_payment(payment)
            except Exception:
                outcome = "unavailable"
            if outcome == "successful":
                completed += 1
            elif outcome == "failed":
                failed += 1
            elif outcome == "unavailable":
                unavailable += 1
                unresolved.append(payment)
            else:
                unresolved.append(payment)
        still_pending = len(unresolved)
        first_reason = ""
        if unresolved:
            first = unresolved[0]
            first_reason = (
                first.verify_reason_code
                or (first.mismatch_reason or {}).get("reason", "")
                or "still_confirming"
            )
        summary = f"{checked} checked, {completed} completed, {still_pending} still pending"
        if first_reason:
            summary += f": {first_reason}"
        return Response(
            {
                "checked": checked,
                "completed": completed,
                "still_pending": still_pending,
                "failed": failed,
                "unavailable": unavailable,
                "summary": summary,
                "unordered_reasons": [
                    {
                        "reference": item.internal_reference,
                        "reason_code": item.verify_reason_code
                        or (item.mismatch_reason or {}).get("reason", ""),
                    }
                    for item in unresolved
                ],
            }
        )


class StudioPaymentManualResolveView(APIView):
    """Owner action: fulfil a reviewed stuck or held payment exactly once."""

    permission_classes = (IsPublicationOwnerOrSuperuser,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "studio_payment_reverify"

    def post(self, request, pk):
        from apps.accounts.step_up import check_step_up

        gate = check_step_up(request)
        if gate is not None:
            return gate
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
