from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.db.models import Count, Sum
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationManager
from apps.events.models import EventSettlement
from apps.memberships.models import PaymentRefund, PaymentTransaction
from apps.products.models import Order as ShopOrder, Product, ShopSettings

TYPE_CATEGORIES = {
    PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE: "memberships",
    PaymentTransaction.TransactionType.ARTICLE_PURCHASE: "article_purchases",
    PaymentTransaction.TransactionType.PRODUCT_PURCHASE: "products",
    PaymentTransaction.TransactionType.EVENT_TICKET: "event_tickets",
}

NAIROBI = ZoneInfo("Africa/Nairobi")


def money(value):
    return str((value or Decimal("0.00")).quantize(Decimal("0.01")))


def category_lines(transaction_type):
    rows = (
        PaymentTransaction.objects.filter(
            transaction_type=transaction_type,
            status=PaymentTransaction.Status.SUCCESSFUL,
        )
        .values("currency")
        .annotate(gross=Sum("amount"), fees=Sum("provider_fees"), count=Count("pk"))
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
                    "category": TYPE_CATEGORIES.get(
                        row["transaction_type"], row["transaction_type"].lower()
                    ),
                    "currency": row["currency"],
                    "amount": money(row["amount"]),
                    "transaction_count": row["count"],
                }
                for row in rows
            ]

        refund_rows = (
            PaymentTransaction.objects.filter(status=PaymentTransaction.Status.REFUNDED)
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
                    "currency": "KES",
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
            }
        )


def _nairobi_day_bounds(now=None):
    now = now or timezone.now()
    local = now.astimezone(NAIROBI)
    start_local = local.replace(hour=0, minute=0, second=0, microsecond=0)
    end_local = start_local + timedelta(days=1)
    return start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc)


def _range_bounds(range_key, start=None, end=None):
    now = timezone.now()
    local_now = now.astimezone(NAIROBI)
    if range_key == "today":
        start_local = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
        end_local = start_local + timedelta(days=1)
    elif range_key == "7d":
        end_local = local_now.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
        start_local = end_local - timedelta(days=7)
    elif range_key == "30d":
        end_local = local_now.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
        start_local = end_local - timedelta(days=30)
    elif range_key == "this_month":
        start_local = local_now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        if start_local.month == 12:
            end_local = start_local.replace(year=start_local.year + 1, month=1)
        else:
            end_local = start_local.replace(month=start_local.month + 1)
    elif range_key == "last_month":
        first_this = local_now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        end_local = first_this
        if first_this.month == 1:
            start_local = first_this.replace(year=first_this.year - 1, month=12)
        else:
            start_local = first_this.replace(month=first_this.month - 1)
    elif range_key == "this_year":
        start_local = local_now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
        end_local = start_local.replace(year=start_local.year + 1)
    elif range_key == "custom" and start and end:
        try:
            s = datetime.fromisoformat(start).replace(tzinfo=NAIROBI)
            e = datetime.fromisoformat(end).replace(tzinfo=NAIROBI) + timedelta(days=1)
            start_local, end_local = s, e
        except ValueError:
            start_local = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
            end_local = start_local + timedelta(days=1)
    else:
        start_local = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
        end_local = start_local + timedelta(days=1)
    return start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc)


def _source_for_payment(payment):
    if payment.transaction_type == PaymentTransaction.TransactionType.ARTICLE_PURCHASE:
        return "articles"
    if payment.transaction_type == PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE:
        return "memberships"
    if payment.transaction_type == PaymentTransaction.TransactionType.EVENT_TICKET:
        return "events"
    if payment.transaction_type == PaymentTransaction.TransactionType.PRODUCT_PURCHASE:
        return "shop"
    return "other"


class StudioFinanceDashboardView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        range_key = request.query_params.get("range", "30d")
        start = request.query_params.get("start")
        end = request.query_params.get("end")
        range_start, range_end = _range_bounds(range_key, start, end)

        successful = PaymentTransaction.objects.filter(
            status=PaymentTransaction.Status.SUCCESSFUL,
            created_at__gte=range_start,
            created_at__lt=range_end,
        )

        refunds_qs = PaymentRefund.objects.filter(
            created_at__gte=range_start, created_at__lt=range_end
        )
        refunds_total = refunds_qs.aggregate(total=Sum("amount"))["total"] or Decimal("0")

        source_totals = {
            "articles": Decimal("0"),
            "memberships": Decimal("0"),
            "shop": Decimal("0"),
            "events": Decimal("0"),
        }
        source_counts = {"articles": 0, "memberships": 0, "shop": 0, "events": 0}
        for payment in successful.only("transaction_type", "amount"):
            src = _source_for_payment(payment)
            if src in source_totals:
                source_totals[src] += payment.amount or Decimal("0")
                source_counts[src] += 1
        total_revenue = sum(source_totals.values(), Decimal("0"))

        sources = []
        for key, label in (
            ("articles", "Articles"),
            ("memberships", "Memberships"),
            ("shop", "Shop orders"),
            ("events", "Event tickets"),
        ):
            amount = source_totals[key]
            sources.append(
                {
                    "source": key,
                    "label": label,
                    "amount": money(amount),
                    "count": source_counts[key],
                    "share": (
                        float(amount / total_revenue * 100) if total_revenue else 0.0
                    ),
                }
            )

        pending_total = (
            PaymentTransaction.objects.filter(
                status=PaymentTransaction.Status.PENDING,
                created_at__gte=range_start,
                created_at__lt=range_end,
            ).aggregate(total=Sum("amount"))["total"]
            or Decimal("0")
        )

        top_readers = (
            successful.values("reader__id", "reader__email", "reader__display_name")
            .annotate(total=Sum("amount"), count=Count("pk"))
            .order_by("-total")[:10]
        )
        top_readers_data = [
            {
                "reader_id": r["reader__id"],
                "email": r["reader__email"],
                "name": r["reader__display_name"],
                "amount": money(r["total"]),
                "count": r["count"],
            }
            for r in top_readers
        ]

        daily = {}
        for payment in successful.only("created_at", "amount"):
            d = payment.created_at.astimezone(NAIROBI).date().isoformat()
            daily[d] = daily.get(d, Decimal("0")) + (payment.amount or Decimal("0"))
        chart = []
        current = range_start.astimezone(NAIROBI).date()
        end_day = range_end.astimezone(NAIROBI).date()
        while current <= end_day:
            chart.append(
                {
                    "date": current.isoformat(),
                    "amount": money(daily.get(current.isoformat(), Decimal("0"))),
                }
            )
            current = current + timedelta(days=1)

        today_s, today_e = _nairobi_day_bounds()
        cards = {
            "today": money(
                PaymentTransaction.objects.filter(
                    status=PaymentTransaction.Status.SUCCESSFUL,
                    created_at__gte=today_s,
                    created_at__lt=today_e,
                ).aggregate(total=Sum("amount"))["total"]
            ),
            "this_week": money(
                PaymentTransaction.objects.filter(
                    status=PaymentTransaction.Status.SUCCESSFUL,
                    created_at__gte=_range_bounds("7d")[0],
                    created_at__lt=_range_bounds("7d")[1],
                ).aggregate(total=Sum("amount"))["total"]
            ),
            "this_month": money(
                PaymentTransaction.objects.filter(
                    status=PaymentTransaction.Status.SUCCESSFUL,
                    created_at__gte=_range_bounds("this_month")[0],
                    created_at__lt=_range_bounds("this_month")[1],
                ).aggregate(total=Sum("amount"))["total"]
            ),
            "all_time": money(
                PaymentTransaction.objects.filter(
                    status=PaymentTransaction.Status.SUCCESSFUL,
                ).aggregate(total=Sum("amount"))["total"]
            ),
            "net_after_refunds": money(
                (
                    PaymentTransaction.objects.filter(
                        status=PaymentTransaction.Status.SUCCESSFUL
                    ).aggregate(total=Sum("amount"))["total"]
                    or Decimal("0")
                )
                - (
                    PaymentRefund.objects.aggregate(total=Sum("amount"))["total"]
                    or Decimal("0")
                )
            ),
            "pending": money(
                PaymentTransaction.objects.filter(
                    status=PaymentTransaction.Status.PENDING,
                ).aggregate(total=Sum("amount"))["total"]
            ),
        }

        try:
            threshold = ShopSettings.load().low_stock_threshold
            low_stock = Product.objects.filter(
                status=Product.Status.PUBLISHED,
                stock_quantity__isnull=False,
                stock_quantity__lte=threshold,
            ).count()
        except Exception:
            low_stock = 0

        return Response(
            {
                "range": {"key": range_key, "start": range_start, "end": range_end},
                "range_total": money(total_revenue),
                "range_refunds": money(refunds_total),
                "range_net": money(total_revenue - refunds_total),
                "range_pending": money(pending_total),
                "sources": sources,
                "chart": chart,
                "top_readers": top_readers_data,
                "cards": cards,
                "operational": {
                    "orders_awaiting_collection": ShopOrder.objects.filter(
                        status__in=(ShopOrder.Status.PAID, ShopOrder.Status.READY)
                    ).count(),
                    "payments_needing_attention": PaymentTransaction.objects.filter(
                        status__in=(
                            PaymentTransaction.Status.PENDING,
                            PaymentTransaction.Status.MISMATCH,
                        )
                    ).count(),
                    "low_stock_products": low_stock,
                },
            }
        )


class StudioRecordRefundView(APIView):
    permission_classes = (IsPublicationManager,)

    def post(self, request):
        payment_id = request.data.get("payment_id")
        amount = request.data.get("amount")
        note = str(request.data.get("note", ""))[:1000]
        try:
            payment = PaymentTransaction.objects.get(pk=payment_id)
        except (PaymentTransaction.DoesNotExist, TypeError, ValueError):
            return Response({"detail": "Payment not found."}, status=404)
        try:
            amount = Decimal(str(amount))
        except Exception:
            return Response({"detail": "Enter a valid refund amount."}, status=400)
        if amount <= 0 or amount > payment.amount:
            return Response({"detail": "Refund amount must be between 1 and the payment amount."}, status=400)
        refund = PaymentRefund.objects.create(
            payment=payment,
            amount=amount,
            note=note,
            recorded_by=request.user,
        )
        # Update payment/order status if full refund
        if amount >= payment.amount:
            payment.status = PaymentTransaction.Status.REFUNDED
            payment.save(update_fields=("status", "updated_at"))
            # shop order
            if payment.related_shop_order_id:
                from apps.products.models import Order as ShopOrder

                order = ShopOrder.objects.filter(pk=payment.related_shop_order_id).first()
                if order is not None:
                    order.status = ShopOrder.Status.REFUNDED
                    order.refunded_at = timezone.now()
                    order.save(update_fields=("status", "refunded_at", "updated_at"))
        return Response({"id": refund.pk, "amount": money(refund.amount)})
