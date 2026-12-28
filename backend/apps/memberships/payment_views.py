import json
from decimal import Decimal
from collections.abc import Mapping

from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import RequestDataTooBig
from django.db import DatabaseError
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST
from rest_framework import serializers, status
from rest_framework.response import Response
from apps.core.caching import get_rate_limit_cache
from apps.core.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .models import MembershipPlan, PaymentTransaction
from .paystack import (
    PaystackConfigurationError,
    PaystackError,
    PaystackResponseError,
    amount_to_paystack_subunits,
    initialize_paystack_transaction,
    validate_paystack_configuration,
    verify_paystack_webhook_signature,
    verify_paystack_transaction,
)
from apps.accounts.permissions import HasConfirmedUsername

from .permissions import IsAuthenticatedReader
from .services import (
    ArticlePurchaseAlreadyAccessible,
    ArticlePurchaseAlreadyPending,
    ArticlePurchaseNotFound,
    ArticlePurchasePaymentStateError,
    ArticlePurchasePaymentVerificationError,
    ArticlePurchasePriceError,
    ArticlePurchaseUnavailable,
    MembershipPaymentStateError,
    MembershipPaymentVerificationError,
    create_pending_article_purchase_payment,
    fail_pending_article_purchase_payment,
    fail_pending_membership_payment,
    generate_internal_reference,
    log_verify_event,
    mark_payment_mismatch,
    process_verified_article_purchase,
    process_verified_membership_payment,
    record_verify_attempt,
)


class ProductOrderCheckoutSerializer(serializers.Serializer):
    product_id = serializers.IntegerField(min_value=1)
    quantity = serializers.IntegerField(min_value=1, max_value=25, required=False, default=1)
    recipient_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    phone = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    address_line_1 = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    address_line_2 = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    city = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    region = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    postal_code = serializers.CharField(max_length=30, required=False, allow_blank=True, default="")
    country = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")

    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            allowed = {
                "product_id", "quantity", "recipient_name", "phone",
                "address_line_1", "address_line_2", "city", "region",
                "postal_code", "country", "terms_accepted",
            }
            unexpected_fields = set(data) - allowed
            if unexpected_fields:
                raise serializers.ValidationError(
                    {field: "This field is not accepted." for field in sorted(unexpected_fields)}
                )
        return super().to_internal_value(data)


class EventTicketCheckoutSerializer(serializers.Serializer):
    ticket_type_id = serializers.IntegerField(min_value=1)
    quantity = serializers.IntegerField(min_value=1, max_value=10, required=False, default=1)
    holder_name = serializers.CharField(max_length=150)
    holder_email = serializers.EmailField(max_length=254)

    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            unexpected_fields = set(data) - {
                "ticket_type_id", "quantity", "holder_name", "holder_email",
                "terms_accepted",
            }
            if unexpected_fields:
                raise serializers.ValidationError(
                    {field: "This field is not accepted." for field in sorted(unexpected_fields)}
                )
        return super().to_internal_value(data)


class IsReaderAccount(IsAuthenticatedReader):
    def has_permission(self, request, view):
        return bool(
            super().has_permission(request, view)
            and request.user.role == request.user.Role.READER
        )


class IsConfirmedReaderAccount(IsReaderAccount, HasConfirmedUsername):
    def has_permission(self, request, view):
        return bool(
            IsReaderAccount.has_permission(self, request, view)
            and HasConfirmedUsername.has_permission(self, request, view)
        )


class MembershipPaymentInitializeSerializer(serializers.Serializer):
    plan_id = serializers.PrimaryKeyRelatedField(
        source="plan",
        queryset=MembershipPlan.objects.filter(is_active=True),
    )

    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            unexpected_fields = set(data) - {"plan_id", "terms_accepted"}
            if unexpected_fields:
                raise serializers.ValidationError(
                    {
                        field: "This field is not accepted."
                        for field in sorted(unexpected_fields)
                    }
                )
        return super().to_internal_value(data)


class MembershipPaymentVerificationSerializer(serializers.Serializer):
    reference = serializers.CharField(max_length=100, trim_whitespace=True)

    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            unexpected_fields = set(data) - {"reference"}
            if unexpected_fields:
                raise serializers.ValidationError(
                    {
                        field: "This field is not accepted."
                        for field in sorted(unexpected_fields)
                    }
                )
        return super().to_internal_value(data)


class ArticlePurchasePaymentInitializeSerializer(serializers.Serializer):
    article_id = serializers.IntegerField(min_value=1)

    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            unexpected_fields = set(data) - {"article_id", "terms_accepted"}
            if unexpected_fields:
                raise serializers.ValidationError(
                    {
                        field: "This field is not accepted."
                        for field in sorted(unexpected_fields)
                    }
                )
        return super().to_internal_value(data)


class ArticlePurchasePaymentInitializeView(APIView):
    permission_classes = (IsConfirmedReaderAccount,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "payment_initialize"

    def post(self, request):
        serializer = ArticlePurchasePaymentInitializeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            validate_paystack_configuration()
        except PaystackConfigurationError as error:
            return Response(
                {"detail": error.public_message},
                status=error.http_status,
            )

        try:
            article, purchase, payment, reference, amount_subunits = (
                create_pending_article_purchase_payment(
                    request.user,
                    serializer.validated_data["article_id"],
                )
            )
        except ArticlePurchaseNotFound:
            return Response(
                {"detail": "Published article was not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        except ArticlePurchaseUnavailable:
            return Response(
                {"detail": "This article is not available for individual purchase."},
                status=status.HTTP_409_CONFLICT,
            )
        except ArticlePurchaseAlreadyAccessible:
            return Response(
                {
                    "status": "already_accessible",
                    "detail": "You already have access to this article.",
                },
                status=status.HTTP_409_CONFLICT,
            )
        except ArticlePurchaseAlreadyPending as error:
            return Response(
                {
                    "status": "pending",
                    "reference": error.reference,
                    "detail": "An article purchase is already processing.",
                },
                status=status.HTTP_200_OK,
            )
        except ArticlePurchasePriceError:
            return Response(
                {"detail": "This article cannot currently be purchased."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            initialization = initialize_paystack_transaction(
                email=request.user.email,
                amount_subunits=amount_subunits,
                currency=payment.currency,
                reference=reference,
                metadata={
                    "transaction_type": "article_purchase",
                    "internal_reference": reference,
                    "article_id": article.pk,
                    "article_slug": article.slug,
                    "purchase_id": purchase.pk,
                },
                callback_url=(
                    f"{settings.FRONTEND_URL}/membership/payment/return"
                ),
            )
        except PaystackError as error:
            fail_pending_article_purchase_payment(payment.pk)
            return Response(
                {"detail": error.public_message},
                status=error.http_status,
            )

        payment.external_reference = initialization.reference
        payment.save(update_fields=("external_reference", "updated_at"))
        return Response(
            {
                "status": "initialized",
                "authorization_url": initialization.authorization_url,
                "reference": initialization.reference,
                "access_code": initialization.access_code,
            },
            status=status.HTTP_200_OK,
        )


def _payment_verification_rate_limit_response(request):
    user_key = f"payment-verify:user:{request.user.pk}"
    ip = request.META.get("REMOTE_ADDR", "unknown")
    ip_key = f"payment-verify:ip:{ip}"
    limits = ((user_key, 120), (ip_key, 240))
    cache = get_rate_limit_cache()
    for key, limit in limits:
        count = cache.get(key, 0)
        if count >= limit:
            return Response(
                {"detail": "Too many payment verification requests. Please retry later."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
    for key, _limit in limits:
        count = cache.get(key, 0)
        cache.set(key, count + 1, 60)
    return None


class ArticlePurchasePaymentVerifyView(APIView):
    permission_classes = (IsReaderAccount,)
    _skip_rate_limit = False

    def post(self, request):
        if not getattr(self, "_skip_rate_limit", False):
            rate_limit_response = _payment_verification_rate_limit_response(request)
            if rate_limit_response is not None:
                return rate_limit_response
        serializer = MembershipPaymentVerificationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reference = serializer.validated_data["reference"]
        payment = (
            PaymentTransaction.objects.select_related(
                "reader",
                "related_article",
                "related_purchase",
            )
            .filter(internal_reference=reference, reader=request.user)
            .first()
        )
        if payment is None:
            log_verify_event(reference, "ARTICLE_PURCHASE", "unknown_reference")
            return Response(
                {"detail": "Payment transaction was not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if (
            payment.transaction_type
            != PaymentTransaction.TransactionType.ARTICLE_PURCHASE
            or payment.related_article_id is None
        ):
            return Response(
                {"detail": "This transaction cannot activate an article purchase."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if payment.status in (
            PaymentTransaction.Status.FAILED,
            PaymentTransaction.Status.REFUNDED,
        ):
            return Response(
                {
                    "status": payment.status.lower(),
                    "detail": "This payment can no longer activate an article purchase.",
                },
                status=status.HTTP_409_CONFLICT,
            )
        if payment.status == PaymentTransaction.Status.SUCCESSFUL:
            if (
                payment.confirmed_at is None
                or payment.external_reference != payment.internal_reference
            ):
                record_verify_attempt(
                    payment,
                    "pending_record_missing",
                    "The stored payment confirmation is incomplete.",
                )
                return Response(
                    {"detail": "The stored payment confirmation is invalid."},
                    status=status.HTTP_409_CONFLICT,
                )
            return self.activate(request, reference)
        if payment.status not in (
            PaymentTransaction.Status.PENDING,
            PaymentTransaction.Status.MISMATCH,
        ):
            return Response(
                {"detail": "This payment is not available for verification."},
                status=status.HTTP_409_CONFLICT,
            )
        if (
            not payment.external_reference
            or payment.external_reference != payment.internal_reference
        ):
            record_verify_attempt(
                payment,
                "pending_record_missing",
                "The payment has no valid provider reference.",
            )
            return Response(
                {"detail": "This payment has no valid provider reference."},
                status=status.HTTP_409_CONFLICT,
            )

        try:
            amount_to_paystack_subunits(payment.amount, payment.currency)
        except PaystackError:
            record_verify_attempt(
                payment,
                "invalid_stored_amount",
                "The stored payment amount or currency is invalid.",
            )
            return Response(
                {"detail": "The stored payment amount or currency is invalid."},
                status=status.HTTP_409_CONFLICT,
            )

        try:
            verified = verify_paystack_transaction(payment.external_reference)
        except PaystackError as error:
            code = getattr(error, "reason_code", "verify_failed")
            record_verify_attempt(payment, code, error.public_message)
            return Response(
                {
                    "status": "verification_unavailable",
                    "detail": error.public_message,
                },
                status=error.http_status,
            )

        if verified.status in ("pending", "ongoing"):
            record_verify_attempt(
                payment,
                "verify_not_success",
                "Paystack says this payment is still processing.",
            )
            return self.current_pending_response(request, reference)
        if verified.status in ("failed", "abandoned"):
            record_verify_attempt(
                payment,
                "verify_not_success",
                "Paystack says this payment was not completed.",
            )
            return self.handle_provider_failure(request, reference)
        if verified.status != "success":
            record_verify_attempt(
                payment,
                "verify_not_success",
                "Paystack returned an unknown payment status.",
            )
            return Response(
                {
                    "status": "verification_unavailable",
                    "detail": PaystackResponseError.public_message,
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )
        record_verify_attempt(payment, "success", "Payment verified with Paystack.")
        return self.activate(request, reference, provider_verification=verified)

    def current_pending_response(self, request, reference):
        try:
            payment = PaymentTransaction.objects.get(
                internal_reference=reference,
                reader=request.user,
            )
        except PaymentTransaction.DoesNotExist:
            return Response(
                {"detail": "Payment transaction was not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if payment.status == PaymentTransaction.Status.SUCCESSFUL:
            return self.activate(request, reference)
        if payment.status in (
            PaymentTransaction.Status.FAILED,
            PaymentTransaction.Status.REFUNDED,
        ):
            return Response(
                {
                    "status": payment.status.lower(),
                    "detail": "This payment can no longer activate an article purchase.",
                },
                status=status.HTTP_409_CONFLICT,
            )
        return Response(
            {
                "status": "pending",
                "reference": reference,
                "detail": "Payment is still processing.",
            },
            status=status.HTTP_202_ACCEPTED,
        )

    def handle_provider_failure(self, request, reference):
        try:
            payment = PaymentTransaction.objects.get(
                internal_reference=reference,
                reader=request.user,
            )
            payment = fail_pending_article_purchase_payment(payment.pk)
        except DatabaseError:
            return Response(
                {
                    "status": "verification_unavailable",
                    "detail": "Payment status could not be recorded. Please retry.",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except PaymentTransaction.DoesNotExist:
            return Response(
                {"detail": "Payment transaction was not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if payment.status == PaymentTransaction.Status.SUCCESSFUL:
            return self.activate(request, reference)
        if payment.status == PaymentTransaction.Status.REFUNDED:
            return Response(
                {
                    "status": "refunded",
                    "detail": "This payment can no longer activate an article purchase.",
                },
                status=status.HTTP_409_CONFLICT,
            )
        return Response(
            {
                "status": "failed",
                "reference": reference,
                "detail": "Payment was not completed.",
            },
            status=status.HTTP_402_PAYMENT_REQUIRED,
        )

    def activate(self, request, reference, provider_verification=None):
        try:
            purchase = process_verified_article_purchase(
                reference,
                provider_verification,
                reader_id=request.user.pk,
            )
        except PaymentTransaction.DoesNotExist:
            return Response(
                {"detail": "Payment transaction was not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        except ArticlePurchasePaymentStateError:
            return Response(
                {"detail": "This payment cannot activate an article purchase."},
                status=status.HTTP_409_CONFLICT,
            )
        except ArticlePurchasePaymentVerificationError:
            mark_payment_mismatch(reference, provider_verification)
            return Response(
                {
                    "status": "verification_mismatch",
                    "detail": "Provider verification did not match the stored payment.",
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )
        except (ValueError, DatabaseError):
            return Response(
                {
                    "status": "activation_pending",
                    "reference": reference,
                    "detail": (
                        "Payment was verified, but article access activation is pending. "
                        "Please retry verification."
                    ),
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response(
            {
                "status": "successful",
                "reference": reference,
                "purchase": {
                    "id": purchase.pk,
                    "article_id": purchase.article_id,
                    "article_slug": purchase.article.slug,
                    "article_title": purchase.article.title,
                },
            },
            status=status.HTTP_200_OK,
        )


class MembershipPaymentInitializeView(APIView):
    permission_classes = (IsConfirmedReaderAccount,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "payment_initialize"

    def post(self, request):
        serializer = MembershipPaymentInitializeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        plan = serializer.validated_data["plan"]

        try:
            amount_subunits = amount_to_paystack_subunits(plan.price, plan.currency)
        except PaystackError as error:
            return Response(
                {"detail": error.public_message},
                status=error.http_status,
            )

        try:
            validate_paystack_configuration()
        except PaystackConfigurationError as error:
            return Response(
                {"detail": error.public_message},
                status=error.http_status,
            )

        reference = generate_internal_reference(prefix="MEM")
        currency = plan.currency.strip().upper()
        payment = PaymentTransaction.objects.create(
            reader=request.user,
            amount=plan.price,
            currency=currency,
            transaction_type=PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE,
            status=PaymentTransaction.Status.PENDING,
            internal_reference=reference,
            related_membership_plan=plan,
            metadata={
                "transaction_type": "membership",
                "membership_plan_id": plan.pk,
                "membership_plan_slug": plan.slug,
            },
        )

        try:
            initialization = initialize_paystack_transaction(
                email=request.user.email,
                amount_subunits=amount_subunits,
                currency=currency,
                reference=reference,
                metadata={
                    "transaction_type": "membership",
                    "internal_reference": reference,
                    "membership_plan_id": plan.pk,
                    "membership_plan_slug": plan.slug,
                },
            )
        except PaystackError as error:
            payment.status = PaymentTransaction.Status.FAILED
            payment.save(update_fields=("status", "updated_at"))
            return Response(
                {"detail": error.public_message},
                status=error.http_status,
            )

        payment.external_reference = initialization.reference
        payment.save(update_fields=("external_reference", "updated_at"))
        return Response(
            {
                "authorization_url": initialization.authorization_url,
                "reference": initialization.reference,
                "access_code": initialization.access_code,
            },
            status=status.HTTP_200_OK,
        )


class MembershipPaymentVerifyView(APIView):
    permission_classes = (IsReaderAccount,)
    _skip_rate_limit = False

    def post(self, request):
        if not getattr(self, "_skip_rate_limit", False):
            rate_limit_response = _payment_verification_rate_limit_response(request)
            if rate_limit_response is not None:
                return rate_limit_response
        serializer = MembershipPaymentVerificationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reference = serializer.validated_data["reference"]
        payment = (
            PaymentTransaction.objects.select_related(
                "reader",
                "related_membership_plan",
                "related_membership",
            )
            .filter(
                internal_reference=reference,
                reader=request.user,
            )
            .first()
        )
        if payment is None:
            return Response(
                {"detail": "Payment transaction was not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if payment.transaction_type != PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE:
            # All payment types return through this endpoint: branch by reference type.
            # Route by instantiating the correct view for this request without
            # relying on DRF dispatch (which would re-parse the body and re-auth).
            tt = payment.transaction_type
            view = None
            if tt == PaymentTransaction.TransactionType.ARTICLE_PURCHASE:
                view = ArticlePurchasePaymentVerifyView()
            elif tt == PaymentTransaction.TransactionType.PRODUCT_PURCHASE:
                if payment.related_shop_order_id:
                    view = ShopPaymentVerifyView()
                else:
                    view = ProductOrderVerifyView()
            elif tt == PaymentTransaction.TransactionType.EVENT_TICKET:
                view = EventTicketVerifyView()
            if view is None:
                return Response(
                    {"detail": "This transaction cannot be verified here."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            view._skip_rate_limit = True
            view.request = request
            response = view.post(request)
            if isinstance(response.data, dict):
                response.data["transaction_type"] = tt
            return response

        if payment.related_membership_plan_id is None:
            return Response(
                {"detail": "This transaction cannot activate a membership."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if payment.status in (
            PaymentTransaction.Status.FAILED,
            PaymentTransaction.Status.REFUNDED,
        ):
            return Response(
                {
                    "status": payment.status.lower(),
                    "detail": "This payment can no longer activate a membership.",
                },
                status=status.HTTP_409_CONFLICT,
            )
        if payment.status == PaymentTransaction.Status.SUCCESSFUL:
            if (
                payment.confirmed_at is None
                or payment.external_reference != payment.internal_reference
            ):
                record_verify_attempt(
                    payment,
                    "pending_record_missing",
                    "The stored payment confirmation is incomplete.",
                )
                return Response(
                    {"detail": "The stored payment confirmation is invalid."},
                    status=status.HTTP_409_CONFLICT,
                )
            return self.activate(reference, reference)
        if payment.status not in (
            PaymentTransaction.Status.PENDING,
            PaymentTransaction.Status.MISMATCH,
        ):
            return Response(
                {"detail": "This payment is not available for verification."},
                status=status.HTTP_409_CONFLICT,
            )
        if (
            not payment.external_reference
            or payment.external_reference != payment.internal_reference
        ):
            record_verify_attempt(
                payment,
                "pending_record_missing",
                "The payment has no valid provider reference.",
            )
            return Response(
                {"detail": "This payment has no valid provider reference."},
                status=status.HTTP_409_CONFLICT,
            )

        try:
            amount_to_paystack_subunits(payment.amount, payment.currency)
        except PaystackError:
            record_verify_attempt(
                payment,
                "invalid_stored_amount",
                "The stored payment amount or currency is invalid.",
            )
            return Response(
                {"detail": "The stored payment amount or currency is invalid."},
                status=status.HTTP_409_CONFLICT,
            )

        try:
            verified = verify_paystack_transaction(payment.external_reference)
        except PaystackError as error:
            code = getattr(error, "reason_code", "verify_failed")
            record_verify_attempt(payment, code, error.public_message)
            return Response(
                {
                    "status": "verification_unavailable",
                    "detail": error.public_message,
                },
                status=error.http_status,
            )

        if verified.status in ("pending", "ongoing"):
            record_verify_attempt(
                payment,
                "verify_not_success",
                "Paystack says this payment is still processing.",
            )
            return self.current_pending_response(reference)
        if verified.status in ("failed", "abandoned"):
            record_verify_attempt(
                payment,
                "verify_not_success",
                "Paystack says this payment was not completed.",
            )
            return self.handle_provider_failure(reference)
        if verified.status != "success":
            record_verify_attempt(
                payment,
                "verify_not_success",
                "Paystack returned an unknown payment status.",
            )
            return Response(
                {
                    "status": "verification_unavailable",
                    "detail": PaystackResponseError.public_message,
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )
        record_verify_attempt(payment, "success", "Payment verified with Paystack.")

        return self.activate(
            reference,
            reference,
            provider_verification=verified,
        )

    def current_pending_response(self, reference):
        try:
            payment = PaymentTransaction.objects.get(
                internal_reference=reference,
                reader=self.request.user,
            )
        except PaymentTransaction.DoesNotExist:
            return Response(
                {"detail": "Payment transaction was not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if payment.status == PaymentTransaction.Status.SUCCESSFUL:
            return self.activate(reference, reference)
        if payment.status in (
            PaymentTransaction.Status.FAILED,
            PaymentTransaction.Status.REFUNDED,
        ):
            return Response(
                {
                    "status": payment.status.lower(),
                    "detail": "This payment can no longer activate a membership.",
                },
                status=status.HTTP_409_CONFLICT,
            )
        return Response(
            {
                "status": "pending",
                "reference": reference,
                "detail": "Payment is still processing.",
            },
            status=status.HTTP_202_ACCEPTED,
        )

    def handle_provider_failure(self, reference):
        try:
            payment = fail_pending_membership_payment(
                reference,
                reader_id=self.request.user.pk,
            )
        except DatabaseError:
            return Response(
                {
                    "status": "verification_unavailable",
                    "detail": "Payment status could not be recorded. Please retry.",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except PaymentTransaction.DoesNotExist:
            return Response(
                {"detail": "Payment transaction was not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if payment.status == PaymentTransaction.Status.SUCCESSFUL:
            return self.activate(reference, reference)
        if payment.status == PaymentTransaction.Status.REFUNDED:
            return Response(
                {
                    "status": "refunded",
                    "detail": "This payment can no longer activate a membership.",
                },
                status=status.HTTP_409_CONFLICT,
            )
        return Response(
            {
                "status": "failed",
                "reference": reference,
                "detail": "Payment was not completed.",
            },
            status=status.HTTP_402_PAYMENT_REQUIRED,
        )

    def activate(self, internal_reference, reference, provider_verification=None):
        try:
            membership = process_verified_membership_payment(
                internal_reference,
                provider_verification,
                reader_id=self.request.user.pk,
            )
        except PaymentTransaction.DoesNotExist:
            return Response(
                {"detail": "Payment transaction was not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        except MembershipPaymentStateError:
            return Response(
                {
                    "detail": "This payment cannot activate a membership.",
                },
                status=status.HTTP_409_CONFLICT,
            )
        except MembershipPaymentVerificationError:
            mark_payment_mismatch(internal_reference, provider_verification)
            return Response(
                {
                    "status": "verification_mismatch",
                    "detail": "Provider verification did not match the stored payment.",
                },
                status=status.HTTP_502_BAD_GATEWAY,
            )
        except (ValueError, DatabaseError):
            return Response(
                {
                    "status": "activation_pending",
                    "reference": reference,
                    "detail": (
                        "Payment was verified, but membership activation is pending. "
                        "Please retry verification."
                    ),
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(
            {
                "status": "successful",
                "reference": reference,
                "membership": {
                    "id": membership.pk,
                    "status": membership.status,
                    "period_start": membership.period_start,
                    "period_end": membership.period_end,
                },
            },
            status=status.HTTP_200_OK,
        )


class ProductOrderCheckoutView(APIView):
    permission_classes = (IsConfirmedReaderAccount,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "payment_initialize"

    def post(self, request):
        from apps.core.models import SiteSettings
        from apps.products.services import (
            ProductCheckoutError,
            ProductNotFound,
            ProductOutOfStock,
            ProductUnavailable,
            checkout_product,
            fail_pending_product_order,
        )
        if not SiteSettings.load().shop_enabled:
            return Response(
                {"detail": "The shop is taking a short break. Check back soon."},
                status=409,
            )
        serializer = ProductOrderCheckoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        delivery = {
            key: data.get(key, "")
            for key in (
                "recipient_name", "phone", "address_line_1", "address_line_2",
                "city", "region", "postal_code", "country",
            )
        }
        try:
            validate_paystack_configuration()
        except PaystackConfigurationError as error:
            from apps.products.models import Product
            product = Product.objects.filter(pk=data["product_id"], price=0).first()
            if product is None:
                return Response({"detail": error.public_message}, status=error.http_status)
        try:
            order, payment, amount_subunits, reference = checkout_product(
                request.user, data["product_id"], data["quantity"], delivery
            )
        except ProductNotFound:
            return Response({"detail": "Published product was not found."}, status=404)
        except ProductUnavailable:
            return Response({"detail": "This product is not available for purchase."}, status=409)
        except ProductOutOfStock:
            return Response({"detail": "This product is out of stock."}, status=409)
        except ProductCheckoutError as error:
            return Response({"detail": str(error)}, status=400)
        if payment is None:
            return Response(
                {
                    "status": "successful",
                    "free": True,
                    "reference": order.transaction_reference,
                    "order": {
                        "id": order.pk,
                        "product_id": order.product_id,
                        "product_name": order.product_name,
                        "product_type": order.product_type,
                    },
                }
            )
        try:
            initialization = initialize_paystack_transaction(
                email=request.user.email,
                amount_subunits=amount_subunits,
                currency=payment.currency,
                reference=reference,
                metadata={
                    "transaction_type": "product_purchase",
                    "internal_reference": reference,
                    "product_id": order.product_id,
                    "product_order_id": order.pk,
                },
                callback_url=f"{settings.FRONTEND_URL}/membership/payment/return",
            )
        except PaystackError as error:
            fail_pending_product_order(payment.pk)
            return Response({"detail": error.public_message}, status=error.http_status)
        payment.external_reference = initialization.reference
        payment.save(update_fields=("external_reference", "updated_at"))
        return Response(
            {
                "status": "initialized",
                "authorization_url": initialization.authorization_url,
                "reference": initialization.reference,
                "access_code": initialization.access_code,
            }
        )


class ProductOrderVerifyView(APIView):
    permission_classes = (IsReaderAccount,)
    _skip_rate_limit = False

    def post(self, request):
        from apps.products.services import (
            ProductCheckoutError,
            ProductOutOfStock,
            ProductPaymentStateError,
            ProductPaymentVerificationError,
            fail_pending_product_order,
            process_verified_product_order,
        )
        if not getattr(self, "_skip_rate_limit", False):
            rate_limit_response = _payment_verification_rate_limit_response(request)
            if rate_limit_response is not None:
                return rate_limit_response
        serializer = MembershipPaymentVerificationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reference = serializer.validated_data["reference"]
        payment = PaymentTransaction.objects.select_related(
            "related_product_order", "related_product_order__product"
        ).filter(internal_reference=reference, reader=request.user).first()
        if payment is None:
            log_verify_event(reference, "PRODUCT_PURCHASE", "unknown_reference")
            return Response({"detail": "Payment transaction was not found."}, status=404)
        if payment.transaction_type != PaymentTransaction.TransactionType.PRODUCT_PURCHASE:
            return Response({"detail": "This transaction cannot activate a product order."}, status=400)
        if payment.status in (PaymentTransaction.Status.FAILED, PaymentTransaction.Status.REFUNDED):
            return Response({"status": payment.status.lower()}, status=409)
        if payment.status not in (PaymentTransaction.Status.PENDING, PaymentTransaction.Status.MISMATCH):
            try:
                order = process_verified_product_order(reference, reader_id=request.user.pk)
            except ProductPaymentVerificationError:
                mark_payment_mismatch(reference)
                return Response({"status": "verification_mismatch"}, status=502)
            except (ProductPaymentStateError, ProductOutOfStock):
                return Response({"status": "activation_pending"}, status=503)
        else:
            if not payment.external_reference or payment.external_reference != payment.internal_reference:
                record_verify_attempt(payment, "pending_record_missing", "The payment has no valid provider reference.")
                return Response({"status": "verification_unavailable", "detail": "This payment has no valid provider reference."}, status=409)
            try:
                verified = verify_paystack_transaction(payment.external_reference)
            except PaystackError as error:
                code = getattr(error, "reason_code", "verify_failed")
                record_verify_attempt(payment, code, error.public_message)
                return Response({"status": "verification_unavailable", "detail": error.public_message}, status=error.http_status)
            if verified.status in ("pending", "ongoing"):
                record_verify_attempt(payment, "verify_not_success", "Paystack says this payment is still processing.")
                return Response({"status": "pending", "reference": reference}, status=202)
            if verified.status in ("failed", "abandoned"):
                record_verify_attempt(payment, "verify_not_success", "Paystack says this payment was not completed.")
                fail_pending_product_order(payment.pk)
                return Response({"status": "failed", "reference": reference}, status=402)
            if verified.status != "success":
                record_verify_attempt(payment, "verify_not_success", "Paystack returned an unknown payment status.")
                return Response({"status": "verification_unavailable"}, status=502)
            record_verify_attempt(payment, "success", "Payment verified with Paystack.")
            try:
                order = process_verified_product_order(reference, verified, reader_id=request.user.pk)
            except ProductPaymentVerificationError:
                mark_payment_mismatch(reference, verified)
                return Response({"status": "verification_mismatch"}, status=502)
            except (ProductPaymentStateError, ProductOutOfStock, ProductCheckoutError, DatabaseError):
                return Response({"status": "activation_pending", "reference": reference}, status=503)
        return Response({
            "status": "successful",
            "reference": reference,
            "order": {
                "id": order.pk,
                "product_id": order.product_id,
                "product_slug": order.product.slug,
                "product_name": order.product_name,
                "product_type": order.product_type,
                "quantity": order.quantity,
                "amount": str(order.amount),
                "currency": order.currency,
            },
        })


class EventTicketCheckoutView(APIView):
    permission_classes = (IsConfirmedReaderAccount,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "payment_initialize"

    def post(self, request):
        from apps.core.models import SiteSettings
        from apps.events.services import (
            TicketCheckoutError,
            TicketPaymentStateError,
            TicketSalesClosed,
            TicketSoldOut,
            TicketUnavailable,
            checkout_ticket,
            fail_pending_ticket_order,
        )
        if not SiteSettings.load().events_enabled:
            return Response(
                {"detail": "Events are taking a break. Check back soon."},
                status=409,
            )
        serializer = EventTicketCheckoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        from apps.events.models import TicketType
        ticket = TicketType.objects.filter(pk=data["ticket_type_id"]).first()
        if ticket is not None and ticket.price != 0:
            try:
                validate_paystack_configuration()
            except PaystackConfigurationError as error:
                return Response({"detail": error.public_message}, status=error.http_status)
        try:
            order, payment, amount_subunits, reference = checkout_ticket(
                request.user,
                data["ticket_type_id"],
                data["quantity"],
                data["holder_name"],
                data["holder_email"],
            )
        except TicketUnavailable:
            return Response({"detail": "This ticket is not available."}, status=409)
        except TicketSalesClosed:
            return Response({"detail": "Ticket sales are closed for this event."}, status=409)
        except TicketSoldOut:
            return Response({"detail": "This ticket type is sold out."}, status=409)
        except TicketCheckoutError as error:
            return Response({"detail": str(error)}, status=400)
        if payment is None:
            return Response({
                "status": "successful",
                "free": True,
                "reference": order.transaction_reference,
                "order": {"id": order.pk},
            })
        try:
            initialization = initialize_paystack_transaction(
                email=request.user.email,
                amount_subunits=amount_subunits,
                currency=payment.currency,
                reference=reference,
                metadata={
                    "transaction_type": "event_ticket",
                    "internal_reference": reference,
                    "event_id": order.event_id,
                    "ticket_type_id": order.ticket_type_id,
                    "ticket_order_id": order.pk,
                },
                callback_url=f"{settings.FRONTEND_URL}/membership/payment/return",
            )
        except PaystackError as error:
            fail_pending_ticket_order(payment.pk)
            return Response({"detail": error.public_message}, status=error.http_status)
        payment.external_reference = initialization.reference
        payment.save(update_fields=("external_reference", "updated_at"))
        return Response({
            "status": "initialized",
            "authorization_url": initialization.authorization_url,
            "reference": initialization.reference,
            "access_code": initialization.access_code,
        })


class EventTicketVerifyView(APIView):
    permission_classes = (IsReaderAccount,)
    _skip_rate_limit = False

    def post(self, request):
        from apps.events.services import (
            TicketPaymentStateError,
            TicketPaymentVerificationError,
            TicketSoldOut,
            fail_pending_ticket_order,
            process_verified_event_ticket_order,
        )
        if not getattr(self, "_skip_rate_limit", False):
            rate_limit_response = _payment_verification_rate_limit_response(request)
            if rate_limit_response is not None:
                return rate_limit_response
        serializer = MembershipPaymentVerificationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reference = serializer.validated_data["reference"]
        payment = PaymentTransaction.objects.select_related(
            "related_ticket_order", "related_ticket_order__event"
        ).filter(internal_reference=reference, reader=request.user).first()
        if payment is None:
            log_verify_event(reference, "EVENT_TICKET", "unknown_reference")
            return Response({"detail": "Payment transaction was not found."}, status=404)
        if payment.transaction_type != PaymentTransaction.TransactionType.EVENT_TICKET:
            return Response({"detail": "This transaction cannot activate event tickets."}, status=400)
        if payment.status in (PaymentTransaction.Status.FAILED, PaymentTransaction.Status.REFUNDED):
            return Response({"status": payment.status.lower()}, status=409)
        if payment.status not in (PaymentTransaction.Status.PENDING, PaymentTransaction.Status.MISMATCH):
            try:
                order = process_verified_event_ticket_order(reference, reader_id=request.user.pk)
            except TicketPaymentVerificationError:
                mark_payment_mismatch(reference)
                return Response({"status": "verification_mismatch"}, status=502)
            except TicketPaymentStateError:
                return Response({"detail": "This payment cannot activate event tickets."}, status=409)
            except (TicketSoldOut, DatabaseError):
                return Response({"status": "activation_pending", "reference": reference}, status=503)
        else:
            if not payment.external_reference or payment.external_reference != payment.internal_reference:
                record_verify_attempt(payment, "pending_record_missing", "The payment has no valid provider reference.")
                return Response({"status": "verification_unavailable", "detail": "This payment has no valid provider reference."}, status=409)
            try:
                verified = verify_paystack_transaction(payment.external_reference)
            except PaystackError as error:
                code = getattr(error, "reason_code", "verify_failed")
                record_verify_attempt(payment, code, error.public_message)
                return Response({"status": "verification_unavailable", "detail": error.public_message}, status=error.http_status)
            if verified.status in ("pending", "ongoing"):
                record_verify_attempt(payment, "verify_not_success", "Paystack says this payment is still processing.")
                return Response({"status": "pending", "reference": reference}, status=202)
            if verified.status in ("failed", "abandoned"):
                record_verify_attempt(payment, "verify_not_success", "Paystack says this payment was not completed.")
                fail_pending_ticket_order(payment.pk)
                return Response({"status": "failed", "reference": reference}, status=402)
            if verified.status != "success":
                record_verify_attempt(payment, "verify_not_success", "Paystack returned an unknown payment status.")
                return Response({"status": "verification_unavailable"}, status=502)
            record_verify_attempt(payment, "success", "Payment verified with Paystack.")
            try:
                order = process_verified_event_ticket_order(reference, verified, reader_id=request.user.pk)
            except TicketPaymentVerificationError:
                mark_payment_mismatch(reference, verified)
                return Response({"status": "verification_mismatch"}, status=502)
            except (TicketPaymentStateError, TicketSoldOut, DatabaseError):
                return Response({"status": "activation_pending", "reference": reference}, status=503)
        return Response(
            {
                "status": "successful",
                "reference": reference,
                "order": {
                    "id": order.pk,
                    "event_id": order.event_id,
                    "event_slug": order.event.slug,
                    "event_title": order.event_title,
                    "ticket_type_name": order.ticket_type_name,
                    "quantity": order.quantity,
                    "amount": str(order.amount),
                    "currency": order.currency,
                    "tickets": [
                        {"id": t.pk, "code": t.code, "holder_name": t.holder_name, "ticket_index": t.ticket_index}
                        for t in order.tickets.all()
                    ],
                },
            }
        )


class PaymentReferenceTypeView(APIView):
    permission_classes = (IsReaderAccount,)

    def get(self, request):
        reference = str(request.query_params.get("reference", "")).strip()
        if not reference:
            return Response({"detail": "Reference is required."}, status=400)
        payment = PaymentTransaction.objects.filter(
            internal_reference=reference, reader=request.user
        ).only("transaction_type").first()
        if payment is None:
            return Response({"detail": "Payment transaction was not found."}, status=404)
        return Response({"transaction_type": payment.transaction_type})


@csrf_exempt
@require_POST
def paystack_webhook(request):
    if request.content_type != "application/json":
        return JsonResponse(
            {"detail": "Expected an application/json body."},
            status=415,
        )

    content_length = request.META.get("CONTENT_LENGTH")
    if content_length:
        try:
            request_size = int(content_length)
            if request_size < 0:
                raise ValueError
            if request_size > 1_048_576:
                return JsonResponse(
                    {"detail": "Webhook request is too large."},
                    status=413,
                )
        except ValueError:
            return JsonResponse(
                {"detail": "Invalid content length."},
                status=400,
            )

    try:
        raw_body = request.body
    except RequestDataTooBig:
        return JsonResponse(
            {"detail": "Webhook request is too large."},
            status=413,
        )
    if len(raw_body) > 1_048_576:
        return JsonResponse(
            {"detail": "Webhook request is too large."},
            status=413,
        )
    try:
        signature_valid = verify_paystack_webhook_signature(
            raw_body,
            signature=request.headers.get("X-Paystack-Signature"),
        )
    except PaystackConfigurationError as error:
        return JsonResponse(
            {"detail": error.public_message},
            status=error.http_status,
        )
    if not signature_valid:
        return JsonResponse(
            {"detail": "Webhook signature is invalid."},
            status=401,
        )

    try:
        event_payload = json.loads(raw_body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return JsonResponse(
            {"detail": "Webhook body is not valid JSON."},
            status=400,
        )
    if (
        not isinstance(event_payload, dict)
        or not isinstance(event_payload.get("event"), str)
        or not event_payload["event"].strip()
        or not isinstance(event_payload.get("data"), dict)
    ):
        return JsonResponse(
            {"detail": "Webhook event structure is invalid."},
            status=400,
        )

    if event_payload["event"] != "charge.success":
        return JsonResponse({"status": "ignored"})

    reference = event_payload["data"].get("reference")
    if (
        not isinstance(reference, str)
        or not reference.strip()
        or reference != reference.strip()
        or len(reference) > 100
    ):
        return JsonResponse(
            {"detail": "Successful charge event has no valid reference."},
            status=400,
        )
    reference = reference.strip()

    payment = PaymentTransaction.objects.filter(
        internal_reference=reference,
    ).first()
    if payment is None:
        log_verify_event(reference, "UNKNOWN", "unknown_reference")
        return JsonResponse({"status": "ignored"})
    is_membership_payment = (
        payment.transaction_type
        == PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE
        and payment.related_membership_plan_id is not None
    )
    is_article_purchase = (
        payment.transaction_type
        == PaymentTransaction.TransactionType.ARTICLE_PURCHASE
        and payment.related_article_id is not None
    )
    is_product_purchase = (
        payment.transaction_type
        == PaymentTransaction.TransactionType.PRODUCT_PURCHASE
        and (
            payment.related_product_order_id is not None
            or payment.related_shop_order_id is not None
        )
    )
    is_event_ticket = (
        payment.transaction_type
        == PaymentTransaction.TransactionType.EVENT_TICKET
        and payment.related_ticket_order_id is not None
    )
    if not (is_membership_payment or is_article_purchase or is_product_purchase or is_event_ticket) or payment.status in (
        PaymentTransaction.Status.FAILED,
        PaymentTransaction.Status.REFUNDED,
    ):
        return JsonResponse({"status": "ignored"})
    if payment.external_reference != reference:
        record_verify_attempt(
            payment,
            "pending_record_missing",
            "The provider reference did not match the payment record.",
        )
        return JsonResponse({"status": "ignored"})
    if payment.status not in (
        PaymentTransaction.Status.PENDING,
        PaymentTransaction.Status.MISMATCH,
        PaymentTransaction.Status.SUCCESSFUL,
    ):
        return JsonResponse({"status": "ignored"})

    try:
        verified = verify_paystack_transaction(reference)
    except PaystackError as error:
        record_verify_attempt(
            payment,
            getattr(error, "reason_code", "verify_failed"),
            error.public_message,
        )
        return JsonResponse(
            {
                "status": "verification_unavailable",
                "detail": "Payment verification is temporarily unavailable.",
            },
            status=503,
        )
    if verified.status != "success":
        record_verify_attempt(
            payment,
            "verify_not_success",
            "Paystack reports this payment is not confirmed yet.",
        )
        return JsonResponse(
            {
                "status": "verification_unavailable",
                "detail": "Payment is not yet confirmed by the provider.",
            },
            status=503,
        )
    record_verify_attempt(payment, "success", "Payment verified with Paystack.")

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
    from apps.products.shop_services import (
        ShopPaymentStateError,
        ShopPaymentVerificationError,
    )

    try:
        if is_membership_payment:
            process_verified_membership_payment(reference, verified)
        elif is_article_purchase:
            process_verified_article_purchase(reference, verified)
        elif is_product_purchase:
            if payment.related_shop_order_id and not payment.related_product_order_id:
                from apps.products.shop_services import process_verified_shop_order

                process_verified_shop_order(reference, verified)
            else:
                process_verified_product_order(reference, verified)
        else:
            process_verified_event_ticket_order(reference, verified)
    except (
        PaymentTransaction.DoesNotExist,
        MembershipPaymentStateError,
        ArticlePurchasePaymentStateError,
        ProductPaymentStateError,
        ShopPaymentStateError,
        TicketPaymentStateError,
    ):
        return JsonResponse({"status": "ignored"})
    except (
        MembershipPaymentVerificationError,
        ArticlePurchasePaymentVerificationError,
        ProductPaymentVerificationError,
        ShopPaymentVerificationError,
        TicketPaymentVerificationError,
    ):
        mark_payment_mismatch(reference, verified)
        return JsonResponse({"status": "ignored"})
    except (DatabaseError, ValueError):
        return JsonResponse(
            {
                "status": "activation_pending",
                "detail": "Membership activation is pending. The webhook may be retried.",
            },
            status=503,
        )

    return JsonResponse({"status": "processed"})


class RefundRequestView(APIView):
    permission_classes = (IsReaderAccount,)

    def post(self, request):
        reference = request.data.get("reference")
        if not isinstance(reference, str) or not reference.strip():
            return Response({"detail": "Reference is required."}, status=400)
        reference = reference.strip()
        amount_raw = request.data.get("amount")
        payment = PaymentTransaction.objects.select_related("reader").filter(
            internal_reference=reference, reader=request.user
        ).first()
        if payment is None:
            return Response({"detail": "Payment transaction was not found."}, status=404)
        if payment.status not in (
            PaymentTransaction.Status.SUCCESSFUL,
            PaymentTransaction.Status.REFUNDED,
        ):
            return Response({"detail": "This payment cannot be refunded."}, status=409)
        remaining = payment.amount - Decimal(str((payment.metadata or {}).get("refunded_amount", "0")))
        if amount_raw is None:
            amount = remaining
        else:
            try:
                amount = Decimal(str(amount_raw))
            except Exception:
                return Response({"detail": "Refund amount is invalid."}, status=400)
        if amount <= 0 or amount > remaining:
            return Response({"detail": "Refund amount exceeds the remaining balance."}, status=400)

        metadata = dict(payment.metadata or {})
        requests = metadata.setdefault("refund_requests", [])
        for existing in requests:
            if existing.get("status") == "requested":
                return Response(
                    {"status": "requested", "reference": reference, "amount": existing.get("amount")},
                    status=200,
                )
        requests.append(
            {
                "status": "requested",
                "amount": str(amount),
                "reason": str(request.data.get("reason", "")).strip(),
                "requested_by": request.user.pk,
                "at": timezone.now().isoformat() if False else None,
            }
        )
        from django.utils import timezone

        requests[-1]["at"] = timezone.now().isoformat()
        payment.metadata = metadata
        payment.save(update_fields=("metadata", "updated_at"))
        return Response(
            {"status": "requested", "reference": reference, "amount": str(amount)},
            status=202,
        )


class CancelReaderOrderView(APIView):
    permission_classes = (IsReaderAccount,)

    def post(self, request):
        order_type = str(request.data.get("order_type", "")).strip().lower()
        order_id = request.data.get("order_id")
        membership_id = request.data.get("membership_id")
        from django.utils import timezone

        if order_type == "product":
            from apps.products.models import ProductOrder
            from apps.memberships.services import cancel_product_order

            order = ProductOrder.objects.filter(pk=order_id, reader=request.user).first()
            if order is None:
                return Response({"detail": "Order was not found."}, status=404)
            try:
                cancel_product_order(order, actor=request.user, reason=str(request.data.get("reason", "")))
            except ValueError as error:
                return Response({"detail": str(error)}, status=409)
            return Response({"status": "cancelled", "order_id": order.pk})
        if order_type == "event":
            from apps.events.models import EventTicketOrder
            from apps.memberships.services import cancel_event_ticket_order

            order = EventTicketOrder.objects.filter(pk=order_id, reader=request.user).first()
            if order is None:
                return Response({"detail": "Order was not found."}, status=404)
            try:
                cancel_event_ticket_order(order, actor=request.user, reason=str(request.data.get("reason", "")))
            except ValueError as error:
                return Response({"detail": str(error)}, status=409)
            return Response({"status": "cancelled", "order_id": order.pk})
        if order_type == "membership":
            from apps.memberships.models import Membership
            from apps.memberships.services import cancel_membership

            membership = Membership.objects.filter(pk=membership_id, reader=request.user).first()
            if membership is None:
                return Response({"detail": "Membership was not found."}, status=404)
            try:
                cancel_membership(membership, actor=request.user, reason=str(request.data.get("reason", "")))
            except ValueError as error:
                return Response({"detail": str(error)}, status=409)
            return Response({"status": "cancelled", "membership_id": membership.pk})
        return Response({"detail": "Unsupported order type."}, status=400)


from apps.accounts.permissions import IsPublicationOwnerOrSuperuser


class StudioRefundApproveView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request, payment_id):
        payment = PaymentTransaction.objects.select_related("reader").filter(pk=payment_id).first()
        if payment is None:
            return Response({"detail": "Payment transaction was not found."}, status=404)
        amount_raw = request.data.get("amount")
        from django.utils import timezone

        metadata = payment.metadata or {}
        requests_list = metadata.get("refund_requests", [])
        requested_amount = None
        for item in requests_list:
            if item.get("status") == "requested":
                requested_amount = item.get("amount")
        if amount_raw is None and requested_amount is not None:
            amount_raw = requested_amount
        if amount_raw is None:
            amount_raw = payment.amount - Decimal(str(metadata.get("refunded_amount", "0")))
        try:
            amount = Decimal(str(amount_raw))
        except Exception:
            return Response({"detail": "Refund amount is invalid."}, status=400)

        rate_limit_response = _payment_verification_rate_limit_response(request)
        if rate_limit_response is not None:
            return rate_limit_response

        from apps.memberships.services import process_refund

        try:
            process_refund(
                payment,
                amount,
                reason=str(request.data.get("reason", "")).strip(),
                approved_by=request.user,
            )
        except Exception as error:
            return Response({"detail": str(error)}, status=400)

        metadata = dict(payment.metadata or {})
        for item in metadata.get("refund_requests", []):
            if item.get("status") == "requested":
                item["status"] = "approved"
                item["approved_by"] = request.user.pk
                item["approved_at"] = timezone.now().isoformat()
        payment.metadata = metadata
        payment.save(update_fields=("metadata", "updated_at"))
        return Response({"status": "refunded", "payment_id": payment.pk})


class StudioRefundRejectView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request, payment_id):
        payment = PaymentTransaction.objects.filter(pk=payment_id).first()
        if payment is None:
            return Response({"detail": "Payment transaction was not found."}, status=404)
        from django.utils import timezone

        metadata = dict(payment.metadata or {})
        for item in metadata.get("refund_requests", []):
            if item.get("status") == "requested":
                item["status"] = "rejected"
                item["rejected_by"] = request.user.pk
                item["rejected_at"] = timezone.now().isoformat()
                item["reason"] = str(request.data.get("reason", "")).strip()
        payment.metadata = metadata
        payment.save(update_fields=("metadata", "updated_at"))
        return Response({"status": "rejected", "payment_id": payment.pk})


class ShopCheckoutSerializer(serializers.Serializer):
    items = serializers.ListField(child=serializers.DictField(), min_length=1, max_length=50)
    customer = serializers.DictField(required=False, default=dict)
    fulfilment_method = serializers.CharField(required=False, default="COLLECTION")

    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            unexpected = set(data) - {"items", "customer", "fulfilment_method", "terms_accepted"}
            if unexpected:
                raise serializers.ValidationError(
                    {field: "This field is not accepted." for field in sorted(unexpected)}
                )
        return super().to_internal_value(data)


class ShopCheckoutView(APIView):
    permission_classes = (IsConfirmedReaderAccount,)
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "payment_initialize"

    def post(self, request):
        from apps.core.models import SiteSettings
        from apps.products.shop_services import (
            ShopError,
            checkout_cart,
            fail_pending_shop_order,
        )

        if not SiteSettings.load().shop_enabled:
            return Response(
                {"detail": "The shop is taking a short break. Check back soon."},
                status=409,
            )
        serializer = ShopCheckoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            validate_paystack_configuration()
        except PaystackConfigurationError as error:
            # Allow free carts? Shop totals are always > 0 (whole shillings).
            return Response({"detail": error.public_message}, status=error.http_status)
        try:
            order, payment, amount_subunits, reference = checkout_cart(
                request.user,
                data["items"],
                data.get("customer") or {},
                data.get("fulfilment_method", "COLLECTION"),
            )
        except ShopError as error:
            return Response({"detail": str(error)}, status=400)
        try:
            initialization = initialize_paystack_transaction(
                email=request.user.email,
                amount_subunits=amount_subunits,
                currency=payment.currency,
                reference=reference,
                metadata={
                    "transaction_type": "shop_order",
                    "internal_reference": reference,
                    "shop_order_id": order.pk,
                    "order_number": order.order_number,
                },
                callback_url=f"{settings.FRONTEND_URL}/membership/payment/return",
            )
        except PaystackError as error:
            fail_pending_shop_order(payment)
            return Response({"detail": error.public_message}, status=error.http_status)
        payment.external_reference = initialization.reference
        payment.save(update_fields=("external_reference", "updated_at"))
        return Response(
            {
                "status": "initialized",
                "authorization_url": initialization.authorization_url,
                "reference": initialization.reference,
                "access_code": initialization.access_code,
                "order_number": order.order_number,
            },
            status=status.HTTP_200_OK,
        )


class ShopPaymentVerifyView(APIView):
    permission_classes = (IsReaderAccount,)
    _skip_rate_limit = False

    def post(self, request):
        from apps.products.shop_services import (
            ShopPaymentStateError,
            ShopPaymentVerificationError,
            activate_shop_order_from_transaction,
            fail_pending_shop_order,
            process_verified_shop_order,
        )

        if not getattr(self, "_skip_rate_limit", False):
            rate_limit_response = _payment_verification_rate_limit_response(request)
            if rate_limit_response is not None:
                return rate_limit_response
        serializer = MembershipPaymentVerificationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reference = serializer.validated_data["reference"]
        payment = PaymentTransaction.objects.select_related(
            "related_shop_order"
        ).filter(internal_reference=reference, reader=request.user).first()
        if payment is None:
            log_verify_event(reference, "SHOP_ORDER", "unknown_reference")
            return Response({"detail": "Payment transaction was not found."}, status=404)
        if (
            payment.transaction_type != PaymentTransaction.TransactionType.PRODUCT_PURCHASE
            or payment.related_shop_order_id is None
        ):
            return Response({"detail": "This transaction cannot activate a shop order."}, status=400)
        if payment.status in (PaymentTransaction.Status.FAILED, PaymentTransaction.Status.REFUNDED):
            return Response({"status": payment.status.lower()}, status=409)
        if payment.status not in (PaymentTransaction.Status.PENDING, PaymentTransaction.Status.MISMATCH):
            try:
                order = process_verified_shop_order(reference, reader_id=request.user.pk)
            except ShopPaymentVerificationError:
                mark_payment_mismatch(reference)
                return Response({"status": "verification_mismatch"}, status=502)
            except ShopPaymentStateError:
                return Response({"detail": "This payment cannot activate a shop order."}, status=409)
        else:
            if not payment.external_reference or payment.external_reference != payment.internal_reference:
                record_verify_attempt(payment, "pending_record_missing", "The payment has no valid provider reference.")
                return Response({"status": "verification_unavailable", "detail": "This payment has no valid provider reference."}, status=409)
            try:
                verified = verify_paystack_transaction(payment.external_reference)
            except PaystackError as error:
                code = getattr(error, "reason_code", "verify_failed")
                record_verify_attempt(payment, code, error.public_message)
                return Response({"status": "verification_unavailable", "detail": error.public_message}, status=error.http_status)
            if verified.status in ("pending", "ongoing"):
                record_verify_attempt(payment, "verify_not_success", "Paystack says this payment is still processing.")
                return Response({"status": "pending", "reference": reference}, status=202)
            if verified.status in ("failed", "abandoned"):
                record_verify_attempt(payment, "verify_not_success", "Paystack says this payment was not completed.")
                fail_pending_shop_order(payment)
                return Response({"status": "failed", "reference": reference}, status=402)
            if verified.status != "success":
                record_verify_attempt(payment, "verify_not_success", "Paystack returned an unknown payment status.")
                return Response({"status": "verification_unavailable"}, status=502)
            record_verify_attempt(payment, "success", "Payment verified with Paystack.")
            try:
                order = process_verified_shop_order(reference, verified, reader_id=request.user.pk)
            except ShopPaymentVerificationError:
                mark_payment_mismatch(reference, verified)
                return Response({"status": "verification_mismatch"}, status=502)
            except (ShopPaymentStateError,):
                return Response({"status": "activation_pending", "reference": reference}, status=503)
        return Response(
            {
                "status": "successful",
                "reference": reference,
                "order": {
                    "id": order.pk,
                    "order_number": order.order_number,
                    "collection_code": order.collection_code,
                },
            }
        )
