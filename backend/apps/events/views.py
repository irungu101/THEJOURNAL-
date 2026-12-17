from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.generics import ListAPIView, RetrieveAPIView
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from django.utils import timezone

from apps.accounts.permissions import IsAuthenticatedReader, IsPublicationManager

from .models import Event, EventSettlement, EventTicketOrder, TicketType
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

        search = request.query_params.get("search", "").strip()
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
        serializer = TicketTypeWriteSerializer(data=request.data)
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


class PublicEventListView(ListAPIView):
    serializer_class = PublicEventSerializer
    permission_classes = (AllowAny,)
    pagination_class = PublicEventPagination

    def get_queryset(self):
        return (
            Event.objects.filter(status=Event.Status.PUBLISHED)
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
