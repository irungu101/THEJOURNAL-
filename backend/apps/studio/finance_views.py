from datetime import date, datetime, timedelta, timezone as dt_timezone
from apps.core.query_params import clean_search, ensure_date_span
from apps.core.security.sanitize import SafeCsvWriter
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.db.models import Count, DecimalField, ExpressionWrapper, F, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationOwnerOrSuperuser
from apps.events.models import EventSettlement
from apps.memberships.models import PaymentTransaction
from apps.products.models import Order as ShopOrder, OrderItem, Product, ShopSettings
from apps.events.models import Event, EventTicketOrder
from apps.memberships.models import ArticlePurchase
from apps.articles.models import Article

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
                "currency": row["currency"] or "KES",
                "gross": money(gross),
                "fees": money(fees),
                "net": money(gross - fees),
                "transaction_count": row["count"] or 0,
            }
        )
    return lines


class StudioFinancialSummaryView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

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
                    "transaction_type": row["transaction_type"] or "OTHER",
                    "category": TYPE_CATEGORIES.get(
                        row["transaction_type"],
                        (row["transaction_type"] or "other").lower(),
                    ),
                    "currency": row["currency"] or "KES",
                    "amount": money(row["amount"]),
                    "transaction_count": row["count"] or 0,
                }
                for row in rows
            ]

        settlements = []
        for settlement in EventSettlement.objects.select_related("event").order_by(
            "event__start_at", "pk"
        ):
            settlements.append(
                {
                    "event_id": settlement.event_id,
                    "event_title": settlement.event.title or "",
                    "organizer_name": settlement.event.organizer_name or "",
                    "organizer_email": settlement.event.organizer_email or "",
                    "decision": settlement.decision or "REMIT_NET",
                    "commission_percent": str(settlement.commission_percent or "0"),
                    "currency": "KES",
                    "gross_amount": money(settlement.gross_amount),
                    "provider_fees": money(settlement.provider_fees),
                    "net_amount": money(settlement.net_amount),
                    "organiser_amount_owed": money(settlement.organiser_amount_owed),
                    "payout_reference": settlement.payout_reference or "",
                    "payout_amount": (
                        money(settlement.payout_amount)
                        if settlement.payout_amount is not None
                        else None
                    ),
                    "payout_at": settlement.payout_at,
                    "payout_notes": settlement.payout_notes or "",
                }
            )

        return Response(
            {
                "generated_at": timezone.now(),
                "categories": categories,
                "refunds": [],
                "pending": status_lines(PaymentTransaction.Status.PENDING),
                "failed": status_lines(PaymentTransaction.Status.FAILED),
                "organiser_settlements": settlements,
                "notes": {
                    "fees": "Paystack fees are recorded separately and already subtracted from net receipts.",
                    "customer_fee_surcharge": "No customer fee surcharge is added at checkout.",
                },
            }
        )


def _nairobi_day_bounds(now=None):
    now = now or timezone.now()
    local = now.astimezone(NAIROBI)
    start_local = local.replace(hour=0, minute=0, second=0, microsecond=0)
    end_local = start_local + timedelta(days=1)
    return start_local.astimezone(dt_timezone.utc), end_local.astimezone(dt_timezone.utc)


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
            start_date = date.fromisoformat(start)
            end_date = date.fromisoformat(end)
            ensure_date_span(start_date, end_date)
            s = datetime.fromisoformat(start).replace(tzinfo=NAIROBI)
            e = datetime.fromisoformat(end).replace(tzinfo=NAIROBI) + timedelta(days=1)
            start_local, end_local = s, e
        except ValueError:
            start_local = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
            end_local = start_local + timedelta(days=1)
    else:
        start_local = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
        end_local = start_local + timedelta(days=1)
    return start_local.astimezone(dt_timezone.utc), end_local.astimezone(dt_timezone.utc)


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
    permission_classes = (IsPublicationOwnerOrSuperuser,)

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

        # No refunds policy: net always equals revenue.
        refunds_total = Decimal("0")

        source_totals = {
            "articles": Decimal("0"),
            "memberships": Decimal("0"),
            "shop": Decimal("0"),
            "events": Decimal("0"),
        }
        source_counts = {"articles": 0, "memberships": 0, "shop": 0, "events": 0}
        source_map = {
            PaymentTransaction.TransactionType.ARTICLE_PURCHASE: "articles",
            PaymentTransaction.TransactionType.MEMBERSHIP_PURCHASE: "memberships",
            PaymentTransaction.TransactionType.PRODUCT_PURCHASE: "shop",
            PaymentTransaction.TransactionType.EVENT_TICKET: "events",
        }
        successful_rows = list(
            successful.values_list("transaction_type", "amount", "created_at")
        )
        daily = {}
        for transaction_type, amount, created_at in successful_rows:
            src = source_map.get(transaction_type)
            if src in source_totals:
                source_totals[src] += amount or Decimal("0")
                source_counts[src] += 1
            day = created_at.astimezone(NAIROBI).date().isoformat()
            daily[day] = daily.get(day, Decimal("0")) + (amount or Decimal("0"))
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

        top_readers = (
            successful.values("reader__id", "reader__email", "reader__display_name")
            .annotate(total=Sum("amount"), count=Count("pk"))
            .order_by("-total")[:10]
        )
        top_readers_data = [
            {
                "reader_id": r["reader__id"],
                "email": r["reader__email"] or "",
                "name": r["reader__display_name"] or "",
                "amount": money(r["total"]),
                "count": r["count"] or 0,
            }
            for r in top_readers
        ]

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
        week_s, week_e = _range_bounds("7d")
        month_s, month_e = _range_bounds("this_month")
        payment_cards = PaymentTransaction.objects.aggregate(
            today=Sum(
                "amount",
                filter=Q(
                    status=PaymentTransaction.Status.SUCCESSFUL,
                    created_at__gte=today_s,
                    created_at__lt=today_e,
                ),
            ),
            this_week=Sum(
                "amount",
                filter=Q(
                    status=PaymentTransaction.Status.SUCCESSFUL,
                    created_at__gte=week_s,
                    created_at__lt=week_e,
                ),
            ),
            this_month=Sum(
                "amount",
                filter=Q(
                    status=PaymentTransaction.Status.SUCCESSFUL,
                    created_at__gte=month_s,
                    created_at__lt=month_e,
                ),
            ),
            all_time=Sum(
                "amount",
                filter=Q(status=PaymentTransaction.Status.SUCCESSFUL),
            ),
            pending_all=Sum(
                "amount",
                filter=Q(status=PaymentTransaction.Status.PENDING),
            ),
            pending_range=Sum(
                "amount",
                filter=Q(
                    status=PaymentTransaction.Status.PENDING,
                    created_at__gte=range_start,
                    created_at__lt=range_end,
                ),
            ),
            successful_all=Count(
                "pk", filter=Q(status=PaymentTransaction.Status.SUCCESSFUL)
            ),
        )
        pending_total = payment_cards["pending_range"] or Decimal("0")
        cards = {
            "today": money(payment_cards["today"]),
            "this_week": money(payment_cards["this_week"]),
            "this_month": money(payment_cards["this_month"]),
            "all_time": money(payment_cards["all_time"]),
            "net_after_refunds": money(payment_cards["all_time"]),
            "pending": money(payment_cards["pending_all"]),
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

        top_articles = [
            {
                "title": row["article__title"] or "Untitled article",
                "slug": row["article__slug"] or "",
                "count": row["count"] or 0,
                "amount": money(row["amount"]),
            }
            for row in ArticlePurchase.objects.filter(
                status=ArticlePurchase.Status.SUCCESSFUL,
                is_complimentary=False,
                purchased_at__gte=range_start,
                purchased_at__lt=range_end,
            )
            .values("article__title", "article__slug")
            .annotate(count=Count("id"), amount=Sum("amount"))
            .order_by("-amount")[:5]
        ]
        paid_orders = ShopOrder.objects.filter(
            status__in=(
                ShopOrder.Status.PAID,
                ShopOrder.Status.READY,
                ShopOrder.Status.COLLECTED,
                ShopOrder.Status.DELIVERED,
            ),
            paid_at__gte=range_start,
            paid_at__lt=range_end,
        ).values("id")
        top_products = [
            {
                "name": row["product_name"] or "Product",
                "quantity": row["quantity"] or 0,
                "amount": money(row["amount"]),
            }
            for row in OrderItem.objects.filter(order_id__in=paid_orders)
            .values("product_name")
            .annotate(quantity=Sum("quantity"), amount=Sum("line_total"))
            .order_by("-amount")[:5]
        ]
        top_events = [
            {
                "title": row["event_title"] or "Event",
                "orders": row["orders"] or 0,
                "tickets": row["tickets"] or 0,
                "amount": money(row["amount"]),
            }
            for row in EventTicketOrder.objects.filter(
                status=EventTicketOrder.Status.SUCCESSFUL,
                created_at__gte=range_start,
                created_at__lt=range_end,
            )
            .values("event_title")
            .annotate(orders=Count("id"), tickets=Sum("quantity"), amount=Sum("amount"))
            .order_by("-amount")[:5]
        ]
        upcoming = [
            {
                "id": event.id,
                "title": event.title or "",
                "start_at": event.start_at,
                "tickets_sold": event.tickets_sold or 0,
            }
            for event in Event.objects.filter(start_at__gte=timezone.now())
            .exclude(status="CANCELLED")
            .annotate(
                tickets_sold=Coalesce(
                    Sum(
                        "ticket_orders__quantity",
                        filter=Q(
                            ticket_orders__status=EventTicketOrder.Status.SUCCESSFUL
                        ),
                    ),
                    Value(0),
                )
            )
            .order_by("start_at")[:5]
        ]
        from apps.rewards.services import value_given_away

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
                "top_articles": top_articles,
                "top_products": top_products,
                "top_events": top_events,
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
                    "upcoming_events": upcoming,
                    "value_given_away": money(value_given_away()),
                    "has_data": bool(
                        total_revenue or payment_cards["successful_all"]
                    ),
                },
            }
        )


def _transaction_rows(range_key, start, end, search="", tx_type=""):
    range_start, range_end = _range_bounds(range_key, start, end)
    queryset = (
        PaymentTransaction.objects.filter(
            status=PaymentTransaction.Status.SUCCESSFUL,
            created_at__gte=range_start,
            created_at__lt=range_end,
        )
        .select_related(
            "reader",
            "related_article",
            "related_purchase__article",
            "related_membership_plan",
            "related_shop_order",
            "related_ticket_order",
        )
        .order_by("-created_at", "-id")
    )
    rows = []
    for payment in queryset:
        source = _source_for_payment(payment)
        if source not in ("articles", "memberships", "shop", "events"):
            continue
        if tx_type and tx_type != "all" and source != tx_type:
            continue
        if source == "articles":
            article = payment.related_article or (
                payment.related_purchase.article if payment.related_purchase_id else None
            )
            description = article.title if article else "Article purchase"
        elif source == "memberships":
            description = (
                payment.related_membership_plan.name
                if payment.related_membership_plan_id
                else "Membership pass"
            )
        elif source == "shop":
            description = (
                f"Shop order {payment.related_shop_order.order_number}"
                if payment.related_shop_order_id
                else "Shop order"
            )
        else:
            description = (
                f"Event tickets: {payment.related_ticket_order.event_title}"
                if payment.related_ticket_order_id
                else "Event tickets"
            )
        customer = payment.reader.email if payment.reader_id else ""
        search_value = search.strip().lower()
        if search_value and search_value not in " ".join(
            [payment.internal_reference or "", description, customer]
        ).lower():
            continue
        rows.append(
            {
                "reference": payment.internal_reference,
                "type": source,
                "description": description,
                "customer": customer,
                "amount": money(payment.amount),
                "currency": payment.currency,
                "status": payment.status,
                "created_at": payment.created_at,
            }
        )
    return rows


class StudioFinanceTransactionsView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        range_key = request.query_params.get("range", "30d")
        start = request.query_params.get("start")
        end = request.query_params.get("end")
        search = clean_search(request)
        tx_type = request.query_params.get("type", "all")
        rows = _transaction_rows(range_key, start, end, search, tx_type)
        if request.query_params.get("export") == "csv":
            import csv

            from django.http import HttpResponse

            response = HttpResponse(content_type="text/csv")
            response["Content-Disposition"] = 'attachment; filename="transactions.csv"'
            writer = SafeCsvWriter(csv.writer(response))
            writer.writerow(["Reference", "Type", "Description", "Customer", "Amount", "Currency", "Status", "Created at (Nairobi)"])
            for row in rows:
                writer.writerow(
                    [
                        row["reference"],
                        row["type"],
                        row["description"],
                        row["customer"],
                        row["amount"],
                        row["currency"],
                        row["status"],
                        row["created_at"].astimezone(NAIROBI).isoformat(),
                    ]
                )
            return response
        try:
            page = max(1, int(request.query_params.get("page", 1)))
        except (TypeError, ValueError):
            page = 1
        page_size = 25
        total = len(rows)
        start_index = (page - 1) * page_size
        page_rows = rows[start_index : start_index + page_size]
        for row in page_rows:
            row["created_at"] = row["created_at"].astimezone(NAIROBI).isoformat()
        return Response(
            {
                "count": total,
                "page": page,
                "page_size": page_size,
                "has_more": start_index + page_size < total,
                "results": page_rows,
            }
        )
