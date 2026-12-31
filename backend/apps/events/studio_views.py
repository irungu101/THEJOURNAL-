from decimal import Decimal

from django.core.cache import cache
from django.db.models import Sum
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationOwnerOrSuperuser

from .models import Event, EventTicketOrder, IssuedTicket, TicketType


class StudioEventDashboardView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request, pk):
        event = get_object_or_404(Event, pk=pk)
        capacity = sum(
            TicketType.objects.filter(event=event).values_list("quantity_available", flat=True)
        )
        sold = IssuedTicket.objects.filter(event=event).count()
        checked_in = IssuedTicket.objects.filter(
            event=event, checked_in_at__isnull=False
        ).count()
        orders_queryset = EventTicketOrder.objects.filter(
            event=event, status=EventTicketOrder.Status.SUCCESSFUL
        )
        revenue = orders_queryset.aggregate(total=Sum("amount"))["total"] or Decimal("0.00")
        orders = [
            {
                "id": order.pk,
                "holder_name": order.holder_name,
                "holder_email": order.holder_email,
                "quantity": order.quantity,
                "amount": str(order.amount),
                "status": order.status,
                "created_at": order.created_at,
            }
            for order in orders_queryset.order_by("-created_at")[:100]
        ]
        return Response(
            {
                "event": {"id": event.pk, "title": event.title, "slug": event.slug},
                "capacity": capacity,
                "tickets_sold": sold,
                "checked_in": checked_in,
                "revenue": f"{Decimal(revenue):.2f}",
                "currency": "KES",
                "orders": orders,
            }
        )


class StudioEventResendTicketView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request, pk):
        event = get_object_or_404(Event, pk=pk)
        raw_order = request.data.get("order_id") or request.data.get("order")
        try:
            order_id = int(raw_order)
        except (TypeError, ValueError):
            return Response({"detail": "Choose a ticket order."}, status=status.HTTP_400_BAD_REQUEST)
        order = EventTicketOrder.objects.filter(pk=order_id, event=event).first()
        if order is None:
            return Response({"detail": "Ticket order not found."}, status=status.HTTP_404_NOT_FOUND)
        if order.status != EventTicketOrder.Status.SUCCESSFUL:
            return Response(
                {"detail": "Only paid or confirmed tickets can be resent."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        key = f"studio_ticket_resend:{event.pk}:{order.pk}"
        if cache.get(key):
            return Response(
                {"detail": "Please wait a minute before resending this ticket again."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        cache.set(key, True, timeout=60)
        from .services import send_ticket_receipt

        sent = send_ticket_receipt(order)
        if not sent:
            return Response(
                {"sent": False, "detail": "We could not send the email right now. Please try again later."}
            )
        return Response({"sent": True, "detail": "Ticket sent to the ticket holder."})
