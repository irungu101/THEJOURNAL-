import logging
import secrets
from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from apps.core.email import run_email_safely

from .models import (
    ArticlePurchase,
    Entitlement,
    Membership,
    PaymentTransaction,
)
from .paystack import PaystackError, amount_to_paystack_subunits, refund_paystack_transaction


logger = logging.getLogger(__name__)

VERIFY_OUTCOME_MESSAGES = {
    "success": "Payment verified with Paystack.",
    "verify_not_success": "Paystack reports this payment is not confirmed yet.",
    "verify_http_error": "Paystack rejected the verification request.",
    "verify_invalid_response": "Paystack returned an invalid verification response.",
    "verify_configuration_error": "Payment verification is not configured.",
    "verify_invalid_reference": "The payment reference is not valid.",
    "paystack_unreachable": "Paystack could not be reached.",
    "amount_mismatch": "The amount received does not match the order.",
    "currency_mismatch": "The currency received does not match the order.",
    "reference_mismatch": "The reference from Paystack does not match the order.",
    "unknown_reference": "No payment record matches this reference.",
    "pending_record_missing": "The payment has no valid provider reference.",
    "invalid_stored_amount": "The stored payment amount or currency is invalid.",
    "verification_mismatch": "The payment details did not match the order.",
}


def log_verify_event(reference, transaction_type, code):
    logger.info(
        "payment_verify reference=%s type=%s outcome=%s attempt=0",
        reference,
        transaction_type,
        code,
    )


def record_verify_attempt(payment, code, message="", *, increment=True):
    """Store a short outcome code and one-line message on the payment."""
    if payment is None or not payment.pk:
        return None
    now = timezone.now()
    plain_message = (message or VERIFY_OUTCOME_MESSAGES.get(code, ""))[:255]
    updates = {
        "verify_reason_code": code,
        "verify_message": plain_message,
        "last_verify_at": now,
        "updated_at": now,
    }
    if increment:
        updates["verify_attempts"] = F("verify_attempts") + 1
    PaymentTransaction.objects.filter(pk=payment.pk).update(**updates)
    payment.refresh_from_db(
        fields=[
            "verify_reason_code",
            "verify_message",
            "last_verify_at",
            "verify_attempts",
            "updated_at",
        ]
    )
    logger.info(
        "payment_verify reference=%s type=%s outcome=%s attempt=%s",
        payment.internal_reference,
        payment.transaction_type,
        code,
        payment.verify_attempts,
    )
    return payment


def build_mismatch_reason(payment, provider_verification=None):
    """Return plain mismatch data for the owner, never secrets or raw payloads."""
    reason = "verification_mismatch"
    received_amount = None
    received_currency = None
    if provider_verification is not None:
        expected_subunits = None
        try:
            expected_subunits = amount_to_paystack_subunits(
                payment.amount,
                payment.currency,
            )
        except PaystackError:
            expected_subunits = None
        raw_amount = getattr(provider_verification, "amount", None)
        if isinstance(raw_amount, int) and not isinstance(raw_amount, bool):
            received_amount = str(
                (Decimal(raw_amount) / Decimal("100")).quantize(Decimal("0.01"))
            )
        raw_currency = getattr(provider_verification, "currency", None)
        received_currency = (
            str(raw_currency).strip().upper() if raw_currency is not None else None
        )
        if getattr(provider_verification, "status", None) != "success":
            reason = "status_mismatch"
        elif getattr(provider_verification, "reference", None) != payment.external_reference:
            reason = "reference_mismatch"
        elif expected_subunits is not None and raw_amount != expected_subunits:
            reason = "amount_mismatch"
        elif received_currency != str(payment.currency or "").strip().upper():
            reason = "currency_mismatch"
        else:
            reason = "provider_mismatch"
    return {
        "reason": reason,
        "expected_amount": str(payment.amount),
        "received_amount": received_amount,
        "expected_currency": str(payment.currency or "").strip().upper(),
        "received_currency": received_currency,
    }


def mark_payment_mismatch(reference, provider_verification=None):
    """Flag a paid transaction whose provider details do not match.

    Runs after the verification transaction has rolled back, so the flag is
    kept for the owner and the payment is never silently granted.
    """
    payment = PaymentTransaction.objects.filter(internal_reference=reference).first()
    if payment is None:
        log_verify_event(reference, "UNKNOWN", "unknown_reference")
        return None
    if payment.status not in (
        PaymentTransaction.Status.PENDING,
        PaymentTransaction.Status.MISMATCH,
    ):
        return payment
    was_pending = payment.status == PaymentTransaction.Status.PENDING
    metadata = dict(payment.metadata or {})
    mismatch = build_mismatch_reason(payment, provider_verification)
    metadata["mismatch"] = mismatch
    metadata["flagged_at"] = timezone.now().isoformat()
    payment.status = PaymentTransaction.Status.MISMATCH
    payment.mismatch_reason = mismatch
    payment.metadata = metadata
    payment.save(
        update_fields=("status", "metadata", "mismatch_reason", "updated_at")
    )
    reason_code = mismatch.get("reason") or "verification_mismatch"
    if reason_code == "status_mismatch":
        reason_code = "verify_not_success"
    record_verify_attempt(
        payment,
        reason_code,
        mismatch.get("message") or VERIFY_OUTCOME_MESSAGES.get(reason_code, ""),
        increment=was_pending,
    )
    return payment


def send_payment_receipt(payment):
    """Send a plain-text receipt. A failure here never blocks fulfilment."""
    try:
        from django.conf import settings
        from django.core.mail import send_mail

        if not payment.reader.email:
            return
        subject = f"Your receipt from The Journal ({payment.internal_reference})"
        message = "\n".join(
            [
                "Thank you for your payment to The Journal.",
                "",
                f"Reference: {payment.internal_reference}",
                f"Type: {payment.get_transaction_type_display()}",
                f"Amount: {payment.currency} {payment.amount}",
                "",
                "You can see your passes and purchases in your account.",
            ]
        )
        run_email_safely(
            lambda: send_mail(
                subject,
                message,
                settings.DEFAULT_FROM_EMAIL,
                [payment.reader.email],
                fail_silently=False,
            ),
            context=f"payment receipt {payment.internal_reference}",
        )
    except Exception:
        import logging

        logging.getLogger(__name__).warning(
            "Receipt email could not be sent for payment %s",
            getattr(payment, "internal_reference", ""),
        )



def generate_internal_reference(prefix="CP"):
    return f"{prefix}-{timezone.now().strftime('%Y%m%d%H%M%S')}-{secrets.token_hex(8)}"


@dataclass(frozen=True)
class VerifiedPaymentConfirmation:
    internal_reference: str
    reader_id: int
    amount: Decimal
    currency: str
    external_reference: str | None = None
    membership_plan_id: int | None = None
    article_id: int | None = None
    product_order_id: int | None = None
    shop_order_id: int | None = None
    ticket_order_id: int | None = None
    provider_fees: Decimal | None = None


def sync_membership_entitlement(membership):
    now = timezone.now()
    active_status = membership.status in (
        Membership.Status.ACTIVE,
        Membership.Status.CANCELLED,
    )
    period_active = (
        membership.period_end is not None
        and (membership.period_start is None or membership.period_start <= now)
        and membership.period_end >= now
    )

    entitlement_status = Entitlement.Status.ACTIVE if active_status and period_active else Entitlement.Status.EXPIRED
    entitlement, _ = Entitlement.objects.update_or_create(
        reader=membership.reader,
        source_membership=membership,
        defaults={
            "kind": Entitlement.Kind.MEMBERSHIP,
            "status": entitlement_status,
            "starts_at": membership.period_start or membership.start_date,
            "ends_at": membership.period_end,
        },
    )
    return entitlement


def revoke_membership_entitlement(membership):
    Entitlement.objects.filter(source_membership=membership).update(
        status=Entitlement.Status.REVOKED,
        updated_at=timezone.now(),
    )


def membership_period_for_plan(plan, starts_at):
    duration_days = getattr(plan, "duration_days", None)
    if not duration_days:
        if plan.billing_interval == plan.BillingInterval.MONTHLY:
            duration_days = 30
        elif plan.billing_interval == plan.BillingInterval.ANNUAL:
            duration_days = 365
        else:
            raise ValueError("Unsupported membership billing interval.")
    return starts_at, starts_at + timedelta(days=duration_days)


class MembershipPaymentStateError(ValueError):
    pass


class MembershipPaymentVerificationError(ValueError):
    pass


class ArticlePurchasePaymentStateError(ValueError):
    pass


class ArticlePurchasePaymentVerificationError(ValueError):
    pass


class ArticlePurchaseUnavailable(ValueError):
    pass


class ArticlePurchaseNotFound(ValueError):
    pass


class ArticlePurchaseAlreadyAccessible(ValueError):
    pass


class ArticlePurchaseAlreadyPending(ValueError):
    def __init__(self, reference):
        super().__init__("An article purchase is already pending.")
        self.reference = reference


class ArticlePurchasePriceError(ValueError):
    pass


def sync_article_purchase_entitlement(purchase):
    if purchase.status != ArticlePurchase.Status.SUCCESSFUL:
        Entitlement.objects.filter(source_purchase=purchase).update(
            status=Entitlement.Status.REVOKED,
            updated_at=timezone.now(),
        )
        return None

    entitlement, _ = Entitlement.objects.update_or_create(
        reader=purchase.reader,
        source_purchase=purchase,
        defaults={
            "kind": Entitlement.Kind.ARTICLE_PURCHASE,
            "status": Entitlement.Status.ACTIVE,
            "source_transaction": PaymentTransaction.objects.filter(
                related_purchase=purchase
            ).first(),
            "starts_at": purchase.purchased_at or purchase.created_at,
            "ends_at": purchase.expires_at,
        },
    )
    return entitlement


@transaction.atomic
def confirm_payment_transaction(confirmation):
    if not isinstance(confirmation, VerifiedPaymentConfirmation):
        raise ValueError("Payment confirmation must come from a verified payment adapter.")

    payment = PaymentTransaction.objects.select_for_update().get(
        internal_reference=confirmation.internal_reference
    )

    if payment.reader_id != confirmation.reader_id:
        raise ValueError("Payment confirmation reader does not match the transaction.")
    if Decimal(str(payment.amount)) != Decimal(str(confirmation.amount)):
        raise ValueError("Payment confirmation amount does not match the transaction.")
    if payment.currency.upper() != confirmation.currency.upper():
        raise ValueError("Payment confirmation currency does not match the transaction.")

    if payment.status in (
        PaymentTransaction.Status.FAILED,
        PaymentTransaction.Status.REFUNDED,
    ):
        raise ValueError("A failed or refunded transaction cannot be reactivated.")

    if payment.transaction_type == PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE:
        if confirmation.membership_plan_id is None:
            raise ValueError("A membership confirmation must identify its plan.")
        if payment.related_membership_plan_id != confirmation.membership_plan_id:
            raise ValueError("Payment confirmation plan does not match the transaction.")
    elif payment.transaction_type == PaymentTransaction.TransactionType.ARTICLE_PURCHASE:
        if confirmation.article_id is None:
            raise ValueError("An article confirmation must identify its article.")
        if payment.related_article_id != confirmation.article_id:
            raise ValueError("Payment confirmation article does not match the transaction.")
    elif payment.transaction_type == PaymentTransaction.TransactionType.PRODUCT_PURCHASE:
        if payment.related_shop_order_id:
            if (
                confirmation.shop_order_id is not None
                and payment.related_shop_order_id != confirmation.shop_order_id
            ):
                raise ValueError(
                    "Payment confirmation shop order does not match the transaction."
                )
        else:
            if confirmation.product_order_id is None:
                raise ValueError("A product confirmation must identify its product order.")
            if payment.related_product_order_id != confirmation.product_order_id:
                raise ValueError("Payment confirmation product order does not match the transaction.")
    elif payment.transaction_type == PaymentTransaction.TransactionType.EVENT_TICKET:
        if confirmation.ticket_order_id is None:
            raise ValueError("A ticket confirmation must identify its ticket order.")
        if payment.related_ticket_order_id != confirmation.ticket_order_id:
            raise ValueError("Payment confirmation ticket order does not match the transaction.")
    else:
        raise ValueError("Unsupported transaction type.")

    if payment.status == PaymentTransaction.Status.SUCCESSFUL:
        if confirmation.external_reference and payment.external_reference not in (None, confirmation.external_reference):
            raise ValueError("Payment confirmation external reference conflicts with the transaction.")
        return payment

    if confirmation.external_reference:
        conflicting = PaymentTransaction.objects.filter(
            external_reference=confirmation.external_reference
        ).exclude(pk=payment.pk).exists()
        if conflicting:
            raise ValueError("Payment confirmation external reference is already used.")
        payment.external_reference = confirmation.external_reference

    if payment.reader.banned_at:
        payment.status = PaymentTransaction.Status.MISMATCH
        payment.verify_reason_code = "account_banned"
        payment.verify_message = (
            "Payment held for owner review because the account is suspended."
        )
        payment.last_verify_at = timezone.now()
        payment.mismatch_reason = {
            "reason": "account_banned",
            "message": payment.verify_message,
        }
        payment.save(
            update_fields=(
                "external_reference",
                "status",
                "verify_reason_code",
                "verify_message",
                "last_verify_at",
                "mismatch_reason",
                "updated_at",
            )
        )
        return payment

    payment.status = PaymentTransaction.Status.SUCCESSFUL
    payment.confirmed_at = timezone.now()
    payment.mismatch_reason = {}
    payment.verify_reason_code = "success"
    payment.verify_message = VERIFY_OUTCOME_MESSAGES["success"]
    payment.last_verify_at = payment.confirmed_at
    if confirmation.provider_fees is not None:
        fees = Decimal(str(confirmation.provider_fees))
        if not fees.is_finite() or fees < 0 or fees > Decimal(str(payment.amount)):
            # Paystack fees can exceed a very small charge; never block fulfilment.
            fees = None
        if fees is not None:
            payment.provider_fees = fees
    payment.save(
        update_fields=(
            "status",
            "confirmed_at",
            "external_reference",
            "provider_fees",
            "mismatch_reason",
            "verify_reason_code",
            "verify_message",
            "last_verify_at",
            "updated_at",
        )
    )
    from apps.core.verification_resolve import ensure_receipt_code

    ensure_receipt_code(payment)
    return payment


@transaction.atomic
def activate_membership_from_transaction(payment, period_start=None, period_end=None):
    payment = PaymentTransaction.objects.select_for_update().get(pk=payment.pk)
    if payment.status != PaymentTransaction.Status.SUCCESSFUL:
        raise ValueError("Only successful transactions can activate memberships.")
    if payment.transaction_type != PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE:
        raise ValueError("The transaction type does not permit membership activation.")
    if not payment.related_membership_plan_id:
        raise ValueError("The payment transaction is missing its intended membership plan.")
    if not period_start or not period_end:
        raise ValueError("Membership activation requires both period start and end.")
    if period_end <= period_start:
        raise ValueError("Membership period end must follow period start.")

    plan = payment.related_membership_plan
    if not plan.is_active:
        raise ValueError("The membership plan is not active.")
    period_duration = period_end - period_start
    if plan.billing_interval == plan.BillingInterval.MONTHLY:
        if not timedelta(days=27) <= period_duration <= timedelta(days=32):
            raise ValueError("Monthly membership period is invalid.")
    elif plan.billing_interval == plan.BillingInterval.ANNUAL:
        if not timedelta(days=360) <= period_duration <= timedelta(days=370):
            raise ValueError("Annual membership period is invalid.")
    else:
        raise ValueError("Unsupported membership billing interval.")

    if payment.related_membership_id:
        membership = payment.related_membership
        if membership.reader_id != payment.reader_id or membership.plan_id != plan.id:
            raise ValueError("Related membership does not match the transaction.")
        if membership.status in (Membership.Status.EXPIRED, Membership.Status.FAILED):
            raise ValueError("A terminal membership cannot be reactivated through an existing relation.")
        membership.period_start = min(membership.period_start or period_start, period_start)
        membership.period_end = max(membership.period_end or period_end, period_end)
        membership.status = Membership.Status.ACTIVE
        membership.cancelled_at = None
        membership.save(
            update_fields=("period_start", "period_end", "status", "cancelled_at", "updated_at")
        )
        sync_membership_entitlement(membership)
        return membership

    existing = Membership.objects.filter(
        reader=payment.reader,
        plan=plan,
        status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
        period_end__gt=timezone.now(),
    ).first()
    if existing:
        existing.period_start = min(existing.period_start or period_start, period_start)
        current_end = existing.period_end or period_end
        if period_start < current_end:
            # Early renewal stacks the new period onto the current end date.
            existing.period_end = current_end + period_duration
        else:
            existing.period_end = max(current_end, period_end)
        existing.status = Membership.Status.ACTIVE
        existing.cancelled_at = None
        existing.save(
            update_fields=("period_start", "period_end", "status", "cancelled_at", "updated_at")
        )
        payment.related_membership = existing
        payment.save(update_fields=("related_membership", "updated_at"))
        sync_membership_entitlement(existing)
        return existing

    membership = Membership.objects.create(
        reader=payment.reader,
        plan=plan,
        status=Membership.Status.ACTIVE,
        start_date=period_start,
        period_start=period_start,
        period_end=period_end,
    )
    payment.related_membership = membership
    payment.save(update_fields=("related_membership", "updated_at"))
    sync_membership_entitlement(membership)
    return membership


@transaction.atomic
def process_verified_membership_payment(
    reference,
    provider_verification=None,
    *,
    reader_id=None,
):
    payment = (
        PaymentTransaction.objects.select_for_update()
        .filter(internal_reference=reference)
        .first()
    )
    if payment is None or (
        reader_id is not None and payment.reader_id != reader_id
    ):
        raise PaymentTransaction.DoesNotExist
    if (
        payment.transaction_type
        != PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE
        or payment.related_membership_plan_id is None
    ):
        raise MembershipPaymentStateError
    if payment.status in (
        PaymentTransaction.Status.FAILED,
        PaymentTransaction.Status.REFUNDED,
    ):
        raise MembershipPaymentStateError
    if payment.status not in (
        PaymentTransaction.Status.PENDING,
        PaymentTransaction.Status.MISMATCH,
        PaymentTransaction.Status.SUCCESSFUL,
    ):
        raise MembershipPaymentStateError
    if (
        not payment.external_reference
        or payment.external_reference != payment.internal_reference
    ):
        raise MembershipPaymentVerificationError

    if provider_verification is not None:
        if provider_verification.status != "success":
            raise MembershipPaymentVerificationError
        try:
            expected_amount = amount_to_paystack_subunits(
                payment.amount,
                payment.currency,
            )
        except PaystackError:
            raise MembershipPaymentVerificationError from None
        if (
            provider_verification.reference != payment.external_reference
            or provider_verification.amount != expected_amount
            or provider_verification.currency != payment.currency.strip().upper()
        ):
            raise MembershipPaymentVerificationError
    elif payment.status != PaymentTransaction.Status.SUCCESSFUL:
        raise MembershipPaymentVerificationError

    if payment.status in (
        PaymentTransaction.Status.PENDING,
        PaymentTransaction.Status.MISMATCH,
    ):
        if provider_verification is None:
            raise MembershipPaymentVerificationError
        confirmation = VerifiedPaymentConfirmation(
            internal_reference=payment.internal_reference,
            reader_id=payment.reader_id,
            amount=payment.amount,
            currency=payment.currency,
            external_reference=provider_verification.reference,
            membership_plan_id=payment.related_membership_plan_id,
            provider_fees=(
                Decimal(str(provider_verification.fees)) / Decimal("100")
                if getattr(provider_verification, "fees", None) is not None
                else None
            ),
        )
        payment = confirm_payment_transaction(confirmation)
    elif provider_verification is not None:
        confirmation = VerifiedPaymentConfirmation(
            internal_reference=payment.internal_reference,
            reader_id=payment.reader_id,
            amount=payment.amount,
            currency=payment.currency,
            external_reference=provider_verification.reference,
            membership_plan_id=payment.related_membership_plan_id,
            provider_fees=(
                Decimal(str(provider_verification.fees)) / Decimal("100")
                if getattr(provider_verification, "fees", None) is not None
                else None
            ),
        )
        payment = confirm_payment_transaction(confirmation)

    if payment.confirmed_at is None:
        raise MembershipPaymentStateError
    if payment.related_membership_id:
        membership = payment.related_membership
        if (
            membership.reader_id != payment.reader_id
            or membership.plan_id != payment.related_membership_plan_id
        ):
            raise MembershipPaymentStateError
        send_payment_receipt(payment)
        return membership

    period_start, period_end = membership_period_for_plan(
        payment.related_membership_plan,
        payment.confirmed_at,
    )
    membership = activate_membership_from_transaction(
        payment,
        period_start=period_start,
        period_end=period_end,
    )
    send_payment_receipt(payment)
    return membership


@transaction.atomic
def fail_pending_membership_payment(reference, *, reader_id=None):
    payment = (
        PaymentTransaction.objects.select_for_update()
        .filter(internal_reference=reference)
        .first()
    )
    if payment is None or (
        reader_id is not None and payment.reader_id != reader_id
    ):
        raise PaymentTransaction.DoesNotExist
    if payment.status in (
        PaymentTransaction.Status.PENDING,
        PaymentTransaction.Status.MISMATCH,
    ):
        payment.status = PaymentTransaction.Status.FAILED
        payment.save(update_fields=("status", "updated_at"))
    return payment


@transaction.atomic
def activate_article_purchase_from_transaction(payment, article):
    payment = PaymentTransaction.objects.select_for_update().get(pk=payment.pk)
    if payment.status != PaymentTransaction.Status.SUCCESSFUL:
        raise ValueError("Only successful transactions can activate article purchases.")
    if payment.transaction_type != PaymentTransaction.TransactionType.ARTICLE_PURCHASE:
        raise ValueError("The transaction type does not permit article purchase activation.")
    if not payment.related_article_id:
        raise ValueError("The payment transaction is missing its intended article.")
    if article.id != payment.related_article_id:
        raise ValueError("The article does not match the transaction.")
    duration_days = getattr(article, "access_duration_days", None)

    def compute_expiry(base):
        if duration_days is None:
            return None
        return base + timedelta(days=duration_days)

    if payment.related_purchase_id:
        purchase = payment.related_purchase
        if (
            purchase.reader_id != payment.reader_id
            or purchase.article_id != article.id
            or Decimal(str(purchase.amount)) != Decimal(str(payment.amount))
            or purchase.currency.strip().upper() != payment.currency.strip().upper()
        ):
            raise ValueError("Related purchase does not match the transaction.")
        if purchase.transaction_reference != payment.internal_reference:
            # A repeated purchase merges into an existing successful purchase.
            # The merged purchase row keeps this payment's reference.
            merged_source = ArticlePurchase.objects.filter(
                reader=payment.reader,
                article=article,
                transaction_reference=payment.internal_reference,
            ).exists()
            if not merged_source:
                raise ValueError(
                    "Related purchase reference does not match the transaction."
                )
        if purchase.status in (
            ArticlePurchase.Status.FAILED,
            ArticlePurchase.Status.REFUNDED,
        ):
            raise ValueError("A terminal purchase cannot be reactivated.")
        if purchase.status == ArticlePurchase.Status.PENDING:
            now = timezone.now()
            purchased_at = payment.confirmed_at or now
            # A reader can pay again after an expired purchase, or buy twice.
            # The database allows one SUCCESSFUL row per reader and article, so
            # merge into the existing successful purchase instead of failing.
            existing_success = (
                ArticlePurchase.objects.filter(
                    reader=payment.reader,
                    article=article,
                    status=ArticlePurchase.Status.SUCCESSFUL,
                )
                .exclude(pk=purchase.pk)
                .first()
            )
            if existing_success is not None:
                if existing_success.expires_at is not None:
                    base = (
                        existing_success.expires_at
                        if existing_success.expires_at > now
                        else now
                    )
                    existing_success.expires_at = (
                        compute_expiry(base) if duration_days else None
                    )
                    existing_success.save(
                        update_fields=("expires_at", "updated_at")
                    )
                purchase.status = ArticlePurchase.Status.REVOKED
                purchase.purchased_at = purchased_at
                purchase.save(
                    update_fields=("status", "purchased_at", "updated_at")
                )
                payment.related_purchase = existing_success
                payment.save(update_fields=("related_purchase", "updated_at"))
                sync_article_purchase_entitlement(existing_success)
                return existing_success
            purchase.status = ArticlePurchase.Status.SUCCESSFUL
            purchase.purchased_at = purchased_at
            if purchase.expires_at is not None and purchase.expires_at > now:
                purchase.expires_at = compute_expiry(purchase.expires_at) if duration_days else None
            else:
                purchase.expires_at = compute_expiry(purchase.purchased_at)
            purchase.save(update_fields=("status", "purchased_at", "expires_at", "updated_at"))
        sync_article_purchase_entitlement(purchase)
        return purchase

    existing = ArticlePurchase.objects.filter(
        reader=payment.reader,
        article=article,
        status=ArticlePurchase.Status.SUCCESSFUL,
    ).first()
    if existing:
        now = timezone.now()
        base = existing.expires_at if (existing.expires_at is not None and existing.expires_at > now) else now
        existing.expires_at = compute_expiry(base)
        existing.purchased_at = existing.purchased_at or now
        existing.save(update_fields=("expires_at", "purchased_at", "updated_at"))
        payment.related_purchase = existing
        payment.save(update_fields=("related_purchase", "updated_at"))
        sync_article_purchase_entitlement(existing)
        return existing

    purchase = ArticlePurchase.objects.create(
        reader=payment.reader,
        article=article,
        amount=payment.amount,
        currency=payment.currency,
        status=ArticlePurchase.Status.SUCCESSFUL,
        transaction_reference=payment.internal_reference,
        purchased_at=timezone.now(),
        expires_at=compute_expiry(timezone.now()),
    )
    payment.related_purchase = purchase
    payment.save(update_fields=("related_purchase", "updated_at"))
    sync_article_purchase_entitlement(purchase)
    return purchase


@transaction.atomic
def create_pending_article_purchase_payment(reader, article_id):
    from apps.articles.models import Article

    try:
        article = Article.objects.select_for_update().get(pk=article_id)
    except Article.DoesNotExist:
        raise ArticlePurchaseNotFound from None

    if (
        article.status != Article.Status.PUBLISHED
        or article.published_at is None
        or article.published_at > timezone.now()
    ):
        raise ArticlePurchaseNotFound
    if article.access_type not in (
        Article.AccessType.METERED_PREVIEW,
        Article.AccessType.ONE_TIME_PURCHASE,
        Article.AccessType.MEMBER_OR_PURCHASE,
    ):
        raise ArticlePurchaseUnavailable
    successful_purchase = ArticlePurchase.objects.filter(
        reader=reader,
        article=article,
        status=ArticlePurchase.Status.SUCCESSFUL,
    ).first()
    if article.has_full_content_access(reader) and not (
        successful_purchase is not None
        and successful_purchase.is_currently_successful()
    ):
        raise ArticlePurchaseAlreadyAccessible

    pending_purchase = (
        ArticlePurchase.objects.select_for_update()
        .filter(
            reader=reader,
            article=article,
            status=ArticlePurchase.Status.PENDING,
        )
        .first()
    )
    if pending_purchase is not None:
        raise ArticlePurchaseAlreadyPending(pending_purchase.transaction_reference)

    currency = article.currency.strip().upper()
    try:
        amount_subunits = amount_to_paystack_subunits(article.price, currency)
    except PaystackError:
        raise ArticlePurchasePriceError from None

    reference = generate_internal_reference(prefix="ART")
    purchase = ArticlePurchase.objects.create(
        reader=reader,
        article=article,
        amount=article.price,
        currency=currency,
        status=ArticlePurchase.Status.PENDING,
        transaction_reference=reference,
    )
    payment = PaymentTransaction.objects.create(
        reader=reader,
        amount=article.price,
        currency=currency,
        transaction_type=PaymentTransaction.TransactionType.ARTICLE_PURCHASE,
        status=PaymentTransaction.Status.PENDING,
        internal_reference=reference,
        related_purchase=purchase,
        related_article=article,
        metadata={
            "transaction_type": "article_purchase",
            "article_id": article.pk,
            "article_slug": article.slug,
        },
    )
    return article, purchase, payment, reference, amount_subunits


@transaction.atomic
def fail_pending_article_purchase_payment(payment_id):
    payment = PaymentTransaction.objects.select_for_update().get(pk=payment_id)
    if (
        payment.transaction_type != PaymentTransaction.TransactionType.ARTICLE_PURCHASE
        or payment.related_article_id is None
    ):
        raise ArticlePurchasePaymentStateError
    if payment.status in (
        PaymentTransaction.Status.PENDING,
        PaymentTransaction.Status.MISMATCH,
    ):
        payment.status = PaymentTransaction.Status.FAILED
        payment.save(update_fields=("status", "updated_at"))
    return payment


@transaction.atomic
def process_verified_article_purchase(
    reference,
    provider_verification=None,
    *,
    reader_id=None,
):
    payment = (
        PaymentTransaction.objects.select_for_update()
        .filter(internal_reference=reference)
        .first()
    )
    if payment is None or (
        reader_id is not None and payment.reader_id != reader_id
    ):
        raise PaymentTransaction.DoesNotExist
    if (
        payment.transaction_type != PaymentTransaction.TransactionType.ARTICLE_PURCHASE
        or payment.related_article_id is None
    ):
        raise ArticlePurchasePaymentStateError
    if payment.status in (
        PaymentTransaction.Status.FAILED,
        PaymentTransaction.Status.REFUNDED,
    ):
        raise ArticlePurchasePaymentStateError
    if payment.status not in (
        PaymentTransaction.Status.PENDING,
        PaymentTransaction.Status.MISMATCH,
        PaymentTransaction.Status.SUCCESSFUL,
    ):
        raise ArticlePurchasePaymentStateError
    if (
        not payment.external_reference
        or payment.external_reference != payment.internal_reference
    ):
        raise ArticlePurchasePaymentVerificationError

    if provider_verification is not None:
        if provider_verification.status != "success":
            raise ArticlePurchasePaymentVerificationError
        try:
            expected_amount = amount_to_paystack_subunits(
                payment.amount,
                payment.currency,
            )
        except PaystackError:
            raise ArticlePurchasePaymentVerificationError from None
        if (
            provider_verification.reference != payment.external_reference
            or provider_verification.amount != expected_amount
            or provider_verification.currency != payment.currency.strip().upper()
        ):
            raise ArticlePurchasePaymentVerificationError
    elif payment.status != PaymentTransaction.Status.SUCCESSFUL:
        raise ArticlePurchasePaymentVerificationError

    if payment.status in (
        PaymentTransaction.Status.PENDING,
        PaymentTransaction.Status.MISMATCH,
    ):
        if provider_verification is None:
            raise ArticlePurchasePaymentVerificationError
        confirmation = VerifiedPaymentConfirmation(
            internal_reference=payment.internal_reference,
            reader_id=payment.reader_id,
            amount=payment.amount,
            currency=payment.currency,
            external_reference=provider_verification.reference,
            article_id=payment.related_article_id,
            provider_fees=(
                Decimal(str(provider_verification.fees)) / Decimal("100")
                if getattr(provider_verification, "fees", None) is not None
                else None
            ),
        )
        payment = confirm_payment_transaction(confirmation)
    elif provider_verification is not None:
        confirmation = VerifiedPaymentConfirmation(
            internal_reference=payment.internal_reference,
            reader_id=payment.reader_id,
            amount=payment.amount,
            currency=payment.currency,
            external_reference=provider_verification.reference,
            article_id=payment.related_article_id,
            provider_fees=(
                Decimal(str(provider_verification.fees)) / Decimal("100")
                if getattr(provider_verification, "fees", None) is not None
                else None
            ),
        )
        payment = confirm_payment_transaction(confirmation)

    purchase = activate_article_purchase_from_transaction(
        payment,
        payment.related_article,
    )
    send_payment_receipt(payment)
    return purchase


@transaction.atomic
def refund_article_purchase(purchase):
    if purchase.status == ArticlePurchase.Status.REFUNDED:
        return purchase
    purchase.status = ArticlePurchase.Status.REFUNDED
    purchase.save(update_fields=("status", "updated_at"))
    sync_article_purchase_entitlement(purchase)

    payment = PaymentTransaction.objects.filter(related_purchase=purchase).first()
    if payment:
        PaymentTransaction.objects.filter(pk=payment.pk).update(
            status=PaymentTransaction.Status.REFUNDED,
            refunded_at=timezone.now(),
            updated_at=timezone.now(),
        )
    return purchase


@transaction.atomic
def refund_payment_transaction(payment, external_reference=None):
    if payment.status == PaymentTransaction.Status.REFUNDED:
        if external_reference and payment.external_reference not in (None, external_reference):
            raise ValueError("Refund external reference conflicts with the transaction.")
        if payment.related_purchase_id:
            return refund_article_purchase(payment.related_purchase)
        return payment

    if payment.status == PaymentTransaction.Status.FAILED:
        raise ValueError("A failed transaction cannot be refunded.")

    if external_reference:
        conflicting = PaymentTransaction.objects.filter(
            external_reference=external_reference
        ).exclude(pk=payment.pk).exists()
        if conflicting:
            raise ValueError("Refund external reference is already used.")
        payment.external_reference = external_reference

    payment.status = PaymentTransaction.Status.REFUNDED
    payment.refunded_at = timezone.now()
    payment.save(update_fields=("status", "refunded_at", "external_reference", "updated_at"))

    if payment.related_purchase_id:
        refund_article_purchase(payment.related_purchase)
    return payment


class RefundProcessingError(ValueError):
    pass


def _refunded_amount(payment):
    try:
        return Decimal(str((payment.metadata or {}).get("refunded_amount", "0")))
    except Exception:
        return Decimal("0.00")


@transaction.atomic
def process_refund(payment, amount, *, reason="", approved_by=None, provider_reference_override=None):
    payment = PaymentTransaction.objects.select_for_update().get(pk=payment.pk)
    if payment.status in (PaymentTransaction.Status.FAILED,):
        raise RefundProcessingError("A failed transaction cannot be refunded.")
    if payment.status == PaymentTransaction.Status.REFUNDED and _refunded_amount(payment) >= payment.amount:
        return payment

    amount = Decimal(str(amount))
    if amount <= 0 or amount > payment.amount:
        raise RefundProcessingError("Refund amount is invalid.")
    remaining = payment.amount - _refunded_amount(payment)
    if amount > remaining:
        raise RefundProcessingError("Refund exceeds the remaining refundable amount.")

    external_ref = payment.external_reference or payment.internal_reference
    amount_subunits = amount_to_paystack_subunits(amount, payment.currency)
    provider_result = {}
    try:
        provider_result = refund_paystack_transaction(
            reference=external_ref,
            amount_subunits=amount_subunits,
        )
    except PaystackError as error:
        metadata = dict(payment.metadata or {})
        metadata.setdefault("refunds", []).append(
            {
                "status": "failed",
                "amount": str(amount),
                "reason": reason,
                "approved_by": getattr(approved_by, "pk", approved_by),
                "error": str(error),
                "at": timezone.now().isoformat(),
            }
        )
        payment.metadata = metadata
        payment.save(update_fields=("metadata", "updated_at"))
        raise RefundProcessingError("Refund could not be processed.") from error

    refunded_total = _refunded_amount(payment) + amount
    metadata = dict(payment.metadata or {})
    metadata.setdefault("refunds", []).append(
        {
            "status": "successful",
            "amount": str(amount),
            "reason": reason,
            "approved_by": getattr(approved_by, "pk", approved_by),
            "provider_reference": provider_result.get("id")
            or provider_result.get("reference")
            or provider_reference_override,
            "at": timezone.now().isoformat(),
        }
    )
    metadata["refunded_amount"] = str(refunded_total)
    payment.metadata = metadata
    if refunded_total >= payment.amount:
        payment.status = PaymentTransaction.Status.REFUNDED
        payment.refunded_at = timezone.now()
    payment.save(
        update_fields=("status", "refunded_at", "metadata", "updated_at")
    )

    if payment.related_purchase_id and refunded_total >= payment.amount:
        refund_article_purchase(payment.related_purchase)
    if payment.related_membership_id and refunded_total >= payment.amount:
        membership = payment.related_membership
        membership.status = Membership.Status.CANCELLED
        membership.cancelled_at = timezone.now()
        membership.period_end = min(membership.period_end or timezone.now(), timezone.now())
        membership.save(update_fields=("status", "cancelled_at", "period_end", "updated_at"))
        sync_membership_entitlement(membership)
    return payment


@transaction.atomic
def cancel_product_order(order, *, actor=None, reason=""):
    from apps.products.models import ProductOrder

    order = ProductOrder.objects.select_for_update().get(pk=order.pk)
    if order.status in (ProductOrder.Status.CANCELLED, ProductOrder.Status.REFUNDED):
        return order
    if order.status == ProductOrder.Status.PENDING:
        order.status = ProductOrder.Status.CANCELLED
        order.reservation_expires_at = None
        order.save(update_fields=("status", "reservation_expires_at", "updated_at"))
        return order
    if order.status == ProductOrder.Status.SUCCESSFUL:
        raise ValueError("Paid orders cannot be cancelled. Contact the customer directly.")
    return order


@transaction.atomic
def cancel_event_ticket_order(order, *, actor=None, reason=""):
    from apps.events.models import EventTicketOrder
    from django.utils import timezone as tz

    order = EventTicketOrder.objects.select_for_update().get(pk=order.pk)
    if order.status in (EventTicketOrder.Status.CANCELLED, EventTicketOrder.Status.REFUNDED):
        return order
    if order.status != EventTicketOrder.Status.PENDING:
        raise ValueError("Paid ticket orders cannot be cancelled. Contact the creator directly.")
    order.status = EventTicketOrder.Status.CANCELLED
    order.reservation_expires_at = None
    order.save(update_fields=("status", "reservation_expires_at", "updated_at"))
    return order


@transaction.atomic
def cancel_membership(membership, *, actor=None, reason=""):
    membership = Membership.objects.select_for_update().get(pk=membership.pk)
    if membership.status in (Membership.Status.EXPIRED, Membership.Status.FAILED):
        raise ValueError("This membership cannot be cancelled.")
    membership.status = Membership.Status.CANCELLED
    membership.cancelled_at = timezone.now()
    membership.save(update_fields=("status", "cancelled_at", "updated_at"))
    sync_membership_entitlement(membership)
    return membership
