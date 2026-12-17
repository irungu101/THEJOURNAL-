from decimal import Decimal

from django.db.models import Count, Sum
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationManager
from apps.events.models import EventSettlement
from apps.memberships.models import PaymentTransaction

from .serializers import StudioReaderSerializer  # noqa: F401


TYPE_CATEGORIES = {
    PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE: "memberships",
    PaymentTransaction.TransactionType.ARTICLE_PURCHASE: "article_purchases",
    PaymentTransaction.TransactionType.PRODUCT_PURCHASE: "products",
    PaymentTransaction.TransactionType.EVENT_TICKET: "event_tickets",
}


def money(value):
    return str((value or Decimal("0.00")).quantize(Decimal("0.01")))


def category_lines(transaction_type):
    rows = (
        PaymentTransaction.objects.filter(
            transaction_type=transaction_type,
            status=PaymentTransaction.Status.SUCCESSFUL,
        )
        .values("currency")
        .annotate(
            gross=Sum("amount"),
            fees=Sum("provider_fees"),
            count=Count("pk"),
        )
        .order_by("currency")
    )
    lines = []
    for row in rows:
        gross = row["gross"] or Decimal("0.00")
        fees = row["fees"] or Decimal("0.00")
        lines.append(
            {
                "currency": row["currency"],
                "gross": money(gross),
                "fees": money(fees),
                "net": money(gross - fees),
                "transaction_count": row["count"],
            }
        )
    return lines


class StudioFinancialSummaryView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        categories = {
            category: category_lines(transaction_type)
            for transaction_type, category in TYPE_CATEGORIES.items()
        }

        def status_lines(status):
            rows = (
                PaymentTransaction.objects.filter(status=status)
                .values("transaction_type", "currency")
                .annotate(amount=Sum("amount"), count=Count("pk"))
                .order_by("transaction_type", "currency")
            )
            return [
                {
                    "transaction_type": row["transaction_type"],
                    "category": TYPE_CATEGORIES.get(row["transaction_type"], row["transaction_type"].lower()),
                    "currency": row["currency"],
                    "amount": money(row["amount"]),
                    "transaction_count": row["count"],
                }
                for row in rows
            ]

        refund_rows = (
            PaymentTransaction.objects.filter(
                status=PaymentTransaction.Status.REFUNDED
            )
            .values("currency")
            .annotate(amount=Sum("amount"), count=Count("pk"))
            .order_by("currency")
        )

        settlements = []
        for settlement in EventSettlement.objects.select_related("event").order_by(
            "event__start_at", "pk"
        ):
            settlements.append(
                {
                    "event_id": settlement.event_id,
                    "event_title": settlement.event.title,
                    "organizer_name": settlement.event.organizer_name,
                    "organizer_email": settlement.event.organizer_email,
                    "decision": settlement.decision,
                    "commission_percent": str(settlement.commission_percent),
                    "currency": next(
                        (
                            order.currency
                            for order in settlement.event.ticket_orders.all()
                        ),
                        "KES",
                    ),
                    "gross_amount": money(settlement.gross_amount),
                    "provider_fees": money(settlement.provider_fees),
                    "net_amount": money(settlement.net_amount),
                    "organiser_amount_owed": money(settlement.organiser_amount_owed),
                    "payout_reference": settlement.payout_reference,
                    "payout_amount": (
                        money(settlement.payout_amount)
                        if settlement.payout_amount is not None
                        else None
                    ),
                    "payout_at": settlement.payout_at,
                    "payout_notes": settlement.payout_notes,
                }
            )

        return Response(
            {
                "generated_at": timezone.now(),
                "categories": categories,
                "refunds": [
                    {
                        "currency": row["currency"],
                        "amount": money(row["amount"]),
                        "transaction_count": row["count"],
                    }
                    for row in refund_rows
                ],
                "pending": status_lines(PaymentTransaction.Status.PENDING),
                "failed": status_lines(PaymentTransaction.Status.FAILED),
                "organiser_settlements": settlements,
                "notes": {
                    "fees": "Provider fees are recorded from verified Paystack responses when supplied; older payments show zero until reconciled.",
                    "customer_fee_surcharge": "Disabled. Paystack automatic customer fee pass-through is not available for Kenyan merchants.",
                },
            }
        )
