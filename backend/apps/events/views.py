from django.db.models import Q
from zoneinfo import ZoneInfo

from apps.core.query_params import clean_search
from apps.core.security.sanitize import SafeCsvWriter
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.generics import ListAPIView, RetrieveAPIView
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from django.utils import timezone

from apps.accounts.permissions import IsAuthenticatedReader, IsPublicationManager
from apps.core.public_cache import PublicCacheListMixin

from .models import Event, EventSettlement, EventTicketOrder, IssuedTicket, TicketType
from .serializers import (
    EventSerializer,
    EventSettlementSerializer,
    EventWriteSerializer,
    PublicEventDetailSerializer,
    PublicEventSerializer,
    PublicEventTicketOrderSerializer,
    TicketTypeSerializer,
    TicketTypeWriteSerializer,
)


class StudioEventPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


class PublicEventPagination(PageNumberPagination):
    page_size = 12
    page_size_query_param = "page_size"
    max_page_size = 50


class StudioEventListCreateView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request):
        queryset = Event.objects.prefetch_related("ticket_types")
        status_filter = request.query_params.get("status", "").strip().upper()
        if status_filter not in ("", *Event.Status.values):
            raise serializers.ValidationError(
                {"status": "Choose draft, published or archived."}
            )
        if status_filter:
            queryset = queryset.filter(status=status_filter)

        search = clean_search(request)
        if search:
            queryset = queryset.filter(
                Q(title__icontains=search)
                | Q(venue__icontains=search)
                | Q(location__icontains=search)
            )

        paginator = StudioEventPagination()
        page = paginator.paginate_queryset(queryset, request)
        serializer = EventSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    def post(self, request):
        serializer = EventWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        event = serializer.save()
        event = Event.objects.prefetch_related("ticket_types").get(pk=event.pk)
        return Response(
            EventSerializer(event).data,
            status=status.HTTP_201_CREATED,
        )


class StudioEventDetailView(APIView):
    permission_classes = (IsPublicationManager,)

    def get_object(self, pk):
        return get_object_or_404(
            Event.objects.prefetch_related("ticket_types"),
            pk=pk,
        )

    def get(self, request, pk):
        event = self.get_object(pk)
        return Response(EventSerializer(event).data)

    def patch(self, request, pk):
        event = self.get_object(pk)
        serializer = EventWriteSerializer(
            event,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        event = serializer.save()
        event = Event.objects.prefetch_related("ticket_types").get(pk=event.pk)
        return Response(EventSerializer(event).data)


class StudioEventTicketListCreateView(APIView):
    permission_classes = (IsPublicationManager,)

    def get_event(self, event_id):
        return get_object_or_404(Event, pk=event_id)

    def get(self, request, event_id):
        event = self.get_event(event_id)
        tickets = event.ticket_types.all()
        return Response(TicketTypeSerializer(tickets, many=True).data)

    def post(self, request, event_id):
        event = self.get_event(event_id)
        serializer = TicketTypeWriteSerializer(data=request.data, context={"event": event})
        serializer.is_valid(raise_exception=True)
        name = serializer.validated_data["name"].strip()
        if TicketType.objects.filter(event=event, name__iexact=name).exists():
            raise serializers.ValidationError(
                {"name": "A ticket type with this name already exists for this event."}
            )
        serializer.validated_data["name"] = name
        ticket = serializer.save(event=event)
        return Response(
            TicketTypeSerializer(ticket).data,
            status=status.HTTP_201_CREATED,
        )


class StudioEventTicketDetailView(APIView):
    permission_classes = (IsPublicationManager,)

    def get_object(self, event_id, pk):
        return get_object_or_404(
            TicketType.objects.select_related("event"),
            event_id=event_id,
            pk=pk,
        )

    def get(self, request, event_id, pk):
        ticket = self.get_object(event_id, pk)
        return Response(TicketTypeSerializer(ticket).data)

    def patch(self, request, event_id, pk):
        ticket = self.get_object(event_id, pk)
        serializer = TicketTypeWriteSerializer(
            ticket,
            data=request.data,
            partial=True,
            context={"event": ticket.event},
        )
        serializer.is_valid(raise_exception=True)
        if "name" in serializer.validated_data:
            name = serializer.validated_data["name"].strip()
            duplicate = (
                TicketType.objects.filter(event_id=event_id, name__iexact=name)
                .exclude(pk=ticket.pk)
                .exists()
            )
            if duplicate:
                raise serializers.ValidationError(
                    {
                        "name": (
                            "A ticket type with this name already exists for this event."
                        )
                    }
                )
            serializer.validated_data["name"] = name
        ticket = serializer.save()
        return Response(TicketTypeSerializer(ticket).data)


class ReaderTicketOrderListView(ListAPIView):
    serializer_class = PublicEventTicketOrderSerializer
    permission_classes = (IsAuthenticatedReader,)
    pagination_class = PublicEventPagination

    def get_queryset(self):
        return (
            EventTicketOrder.objects.filter(reader=self.request.user)
            .select_related("event", "ticket_type")
            .prefetch_related("tickets", "payment_transactions")
        )


class ReaderTicketOrderDetailView(APIView):
    permission_classes = (IsAuthenticatedReader,)

    def get(self, request, pk):
        order = (
            EventTicketOrder.objects.filter(pk=pk, reader=request.user)
            .select_related("event", "ticket_type")
            .prefetch_related("tickets", "payment_transactions")
            .first()
        )
        if order is None:
            return Response({"detail": "Ticket order not found."}, status=404)
        return Response(PublicEventTicketOrderSerializer(order).data)


class ReaderTicketResendView(APIView):
    permission_classes = (IsAuthenticatedReader,)

    def post(self, request, pk):
        from django.core.cache import cache

        order = EventTicketOrder.objects.filter(pk=pk, reader=request.user).first()
        if order is None:
            return Response({"detail": "Ticket order not found."}, status=404)
        if order.status != EventTicketOrder.Status.SUCCESSFUL:
            return Response({"detail": "Only paid or confirmed tickets can be resent."}, status=400)
        key = f"ticket_resend:{request.user.id}:{order.pk}"
        if cache.get(key):
            return Response(
                {"detail": "Please wait a minute before resending this receipt again."}, status=429
            )
        cache.set(key, True, timeout=60)
        from .services import send_ticket_receipt

        sent = send_ticket_receipt(order)
        if not sent:
            return Response({"sent": False, "detail": "We could not send the email right now. Please try again later."})
        return Response({"sent": True, "detail": "Ticket receipt sent to your email."})


class StudioTicketOrderListView(ListAPIView):
    serializer_class = PublicEventTicketOrderSerializer
    permission_classes = (IsPublicationManager,)
    pagination_class = PublicEventPagination

    def get_queryset(self):
        queryset = EventTicketOrder.objects.select_related(
            "event", "ticket_type"
        ).prefetch_related("tickets", "payment_transactions")
        status_filter = self.request.query_params.get("status", "").strip().upper()
        if status_filter in EventTicketOrder.Status.values:
            queryset = queryset.filter(status=status_filter)
        event_filter = self.request.query_params.get("event", "").strip()
        if event_filter.isdigit():
            queryset = queryset.filter(event_id=int(event_filter))
        return queryset


class StudioEventSettlementView(APIView):
    permission_classes = (IsPublicationManager,)

    def get_event(self, event_id):
        event = get_object_or_404(Event, pk=event_id)
        if event.organizer_type != Event.OrganizerType.EXTERNAL:
            raise serializers.ValidationError(
                {"detail": "Settlement records exist only for external-organiser events."}
            )
        settlement, _ = EventSettlement.objects.get_or_create(event=event)
        settlement.recalculate()
        return settlement

    def get(self, request, event_id):
        try:
            settlement = self.get_event(event_id)
        except serializers.ValidationError as error:
            return Response(error.detail, status=status.HTTP_400_BAD_REQUEST)
        return Response(EventSettlementSerializer(settlement).data)

    def patch(self, request, event_id):
        try:
            settlement = self.get_event(event_id)
        except serializers.ValidationError as error:
            return Response(error.detail, status=status.HTTP_400_BAD_REQUEST)
        allowed = {
            "decision", "commission_percent", "payout_reference",
            "payout_amount", "payout_notes",
        }
        unexpected = set(request.data) - allowed
        if unexpected:
            raise serializers.ValidationError(
                {field: "This field is not accepted." for field in sorted(unexpected)}
            )
        serializer = EventSettlementSerializer(
            settlement, data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        settlement = serializer.save()
        if (
            ("payout_reference" in request.data and settlement.payout_reference.strip())
            or ("payout_amount" in request.data and settlement.payout_amount is not None)
        ):
            settlement.payout_at = timezone.now()
            settlement.save(update_fields=("payout_at", "updated_at"))
        settlement.recalculate()
        return Response(EventSettlementSerializer(settlement).data)


class PublicEventListView(PublicCacheListMixin, ListAPIView):
    serializer_class = PublicEventSerializer
    permission_classes = (AllowAny,)
    pagination_class = PublicEventPagination
    public_cache_group = "events"

    def get_queryset(self):
        now = timezone.now()
        local_now = now.astimezone(ZoneInfo("Africa/Nairobi"))
        today_start = local_now.replace(
            hour=0, minute=0, second=0, microsecond=0
        ).astimezone(now.tzinfo)
        return (
            Event.objects.filter(status=Event.Status.PUBLISHED)
            .filter(
                Q(end_at__gt=now)
                | Q(end_at__isnull=True, start_at__gte=today_start)
            )
            .prefetch_related("ticket_types")
            .order_by("start_at", "pk")
        )


class PublicEventDetailView(RetrieveAPIView):
    serializer_class = PublicEventDetailSerializer
    permission_classes = (AllowAny,)
    lookup_field = "slug"
    lookup_url_kwarg = "slug"

    def get_queryset(self):
        return Event.objects.filter(
            status=Event.Status.PUBLISHED,
        ).prefetch_related("ticket_types")


class StudioEventCheckInView(APIView):
    permission_classes = (IsPublicationManager,)

    def post(self, request, event_id):
        from django.utils import timezone

        from apps.core.verification import extract_verification_code

        code = extract_verification_code(request.data.get("code", "")).upper()
        if not code:
            return Response({"detail": "Enter a ticket code."}, status=400)
        ticket = IssuedTicket.objects.select_related("event", "ticket_type", "order").filter(
            event_id=event_id, code=code
        ).first()
        if ticket is None:
            # Allow lookup by code globally then verify event.
            ticket = IssuedTicket.objects.select_related("event", "ticket_type", "order").filter(
                code=code
            ).first()
            if ticket is None or ticket.event_id != event_id:
                return Response({"detail": "No ticket matches that code for this event."}, status=404)
        if ticket.checked_in_at is not None:
            return Response(
                {
                    "detail": f"Already checked in at {ticket.checked_in_at.astimezone(timezone.get_current_timezone()).strftime('%d %b %Y, %H:%M')}.",
                    "checked_in_at": ticket.checked_in_at,
                },
                status=409,
            )
        ticket.checked_in_at = timezone.now()
        ticket.checked_in_by = request.user
        ticket.save(update_fields=("checked_in_at", "checked_in_by"))
        return Response(
            {
                "status": "checked_in",
                "ticket": {
                    "id": ticket.pk,
                    "code": ticket.code,
                    "holder_name": ticket.holder_name,
                    "ticket_type": ticket.ticket_type.name,
                    "checked_in_at": ticket.checked_in_at,
                },
            }
        )


class StudioEventAttendeesView(APIView):
    permission_classes = (IsPublicationManager,)

    def get(self, request, event_id):
        event = get_object_or_404(Event, pk=event_id)
        tickets = IssuedTicket.objects.filter(event=event).select_related("ticket_type", "order")
        search = clean_search(request, lower=True)
        if search:
            tickets = tickets.filter(
                Q(holder_name__icontains=search) | Q(code__icontains=search)
            )
        rows = [
            {
                "id": t.pk,
                "code": t.code,
                "holder_name": t.holder_name,
                "ticket_type": t.ticket_type.name,
                "checked_in_at": t.checked_in_at,
                "order_number": t.order_id,
            }
            for t in tickets.order_by("created_at")
        ]
        if request.query_params.get("format") == "csv":
            import csv
            from django.http import HttpResponse

            response = HttpResponse(content_type="text/csv")
            response["Content-Disposition"] = f'attachment; filename="attendees-{event.slug}.csv"'
            writer = SafeCsvWriter(csv.writer(response))
            writer.writerow(["Code", "Holder", "Ticket type", "Checked in at"])
            for row in rows:
                writer.writerow(
                    [
                        row["code"],
                        row["holder_name"],
                        row["ticket_type"],
                        row["checked_in_at"].isoformat() if row["checked_in_at"] else "",
                    ]
                )
            return response
        return Response({"event": event.title, "attendees": rows, "total": len(rows)})


class StudioEventCancelView(APIView):
    permission_classes = (IsPublicationManager,)

    def post(self, request, pk):
        event = get_object_or_404(Event, pk=pk)
        if event.status == Event.Status.ARCHIVED:
            return Response({"detail": "Event is already cancelled."}, status=409)
        paid_orders = EventTicketOrder.objects.filter(
            event=event, status=EventTicketOrder.Status.SUCCESSFUL
        ).select_related("reader")
        holder_ids = set()
        for order in paid_orders:
            if order.reader_id:
                holder_ids.add(order.reader_id)
        event.status = Event.Status.ARCHIVED
        event.save(update_fields=("status", "updated_at"))
        from apps.core.notifications import notify

        for user_id in holder_ids:
            from django.contrib.auth import get_user_model

            user = get_user_model().objects.filter(pk=user_id).first()
            notify(
                user,
                "EVENT_CANCELLED",
                f"{event.title} has been cancelled.",
                f"/events/{event.slug}/",
            )
        return Response({"status": "cancelled"})


def _ics_escape(value):
    return (
        str(value or "")
        .replace("\\", "\\\\")
        .replace(";", r"\;")
        .replace(",", r"\,")
        .replace("\n", "\n")
        .replace("\r", "")
    )


class PublicEventCalendarView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request, slug):
        event = get_object_or_404(Event, slug=slug)
        start = event.start_at
        from datetime import timedelta

        end = event.effective_end_at or event.end_at or (start + timedelta(hours=1))
        from datetime import timezone as dt_timezone

        start_utc = start.astimezone(dt_timezone.utc)
        end_utc = end.astimezone(dt_timezone.utc)
        title = _ics_escape(event.title)
        location = _ics_escape(
            "Online event" if event.delivery_mode == Event.DeliveryMode.ONLINE else (event.venue or event.location or "")
        )
        description = _ics_escape(
            f"{event.description or ''}\n\nEvent page: /events/{event.slug}/"
        )
        uid = f"event-{event.pk}@thejournal"
        lines = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//The Journal//Events//EN",
            "CALSCALE:GREGORIAN",
            "METHOD:PUBLISH",
            "BEGIN:VEVENT",
            f"UID:{uid}",
            f"DTSTAMP:{timezone.now().astimezone(dt_timezone.utc).strftime('%Y%m%dT%H%M%SZ')}",
            f"DTSTART:{start_utc.strftime('%Y%m%dT%H%M%SZ')}",
            f"DTEND:{end_utc.strftime('%Y%m%dT%H%M%SZ')}",
            f"SUMMARY:{title}",
            f"DESCRIPTION:{description}",
            f"LOCATION:{location}",
            f"URL:/events/{event.slug}/",
            "END:VEVENT",
            "END:VCALENDAR",
        ]
        body = "\r\n".join(lines) + "\r\n"
        response = HttpResponse(body, content_type="text/calendar; charset=utf-8")
        response["Content-Disposition"] = (
            f'attachment; filename="{event.slug}.ics"'
        )
        return response
