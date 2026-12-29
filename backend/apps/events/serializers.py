import re
from datetime import timedelta
from urllib.parse import urlsplit

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import Event, EventSettlement, EventTicketOrder, IssuedTicket, TicketType


class EventCoverImageField(serializers.CharField):
    def __init__(self, **kwargs):
        kwargs.setdefault("max_length", 500)
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        if not value:
            return value
        if re.fullmatch(r"/images/editorial/photos/[A-Za-z0-9._-]+", value):
            return value
        parsed = urlsplit(value)
        if (
            parsed.scheme.lower() not in ("http", "https")
            or not parsed.netloc
            or parsed.username
            or parsed.password
        ):
            raise serializers.ValidationError(
                "Enter a hosted image URL or choose an image from the editorial library."
            )
        return serializers.URLField(max_length=self.max_length).to_internal_value(
            value
        )


class TicketTypeSerializer(serializers.ModelSerializer):
    remaining_quantity = serializers.SerializerMethodField()
    sales_status = serializers.SerializerMethodField()

    class Meta:
        model = TicketType
        fields = (
            "id",
            "name",
            "description",
            "price",
            "currency",
            "quantity_available",
            "remaining_quantity",
            "sales_status",
            "sales_start_at",
            "sales_end_at",
            "is_active",
            "per_order_limit",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_remaining_quantity(self, obj):
        return obj.remaining_quantity()

    def get_sales_status(self, obj):
        return obj.sales_status()


class TicketTypeWriteSerializer(serializers.ModelSerializer):
    price = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=0,
    )
    quantity_available = serializers.IntegerField(min_value=1)
    currency = serializers.CharField(max_length=3, required=False, default="KES")
    per_order_limit = serializers.IntegerField(min_value=1, required=False, default=5)

    class Meta:
        model = TicketType
        fields = (
            "name",
            "description",
            "price",
            "currency",
            "quantity_available",
            "sales_start_at",
            "sales_end_at",
            "is_active",
            "per_order_limit",
        )

    def validate_currency(self, value):
        normalized = value.strip().upper()
        if len(normalized) != 3 or not normalized.isalpha():
            raise serializers.ValidationError("Enter a three-letter currency code.")
        return normalized

    def validate(self, attrs):
        instance = self.instance or TicketType()
        for field, value in attrs.items():
            setattr(instance, field, value)
        event = self.context.get("event")
        if event is not None and not instance.event_id:
            instance._pending_event = event
            instance.event = event
        try:
            instance.clean()
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error
        return attrs


class EventSerializer(serializers.ModelSerializer):
    ticket_types = TicketTypeSerializer(many=True, read_only=True)

    class Meta:
        model = Event
        fields = (
            "id",
            "title",
            "slug",
            "description",
            "cover_image_url",
            "venue",
            "location",
            "delivery_mode",
            "start_at",
            "end_at",
            "multi_day",
            "effective_end_at",
            "sales_start_at",
            "sales_end_at",
            "stop_sales_at_start",
            "sales_status",
            "timezone",
            "organizer_type",
            "organizer_name",
            "organizer_email",
            "organizer_phone",
            "status",
            "published_at",
            "created_at",
            "updated_at",
            "ticket_types",
        )
        read_only_fields = fields


class EventWriteSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=255)
    cover_image_url = EventCoverImageField(required=False, allow_blank=True)
    end_at = serializers.DateTimeField(required=False, allow_null=True)
    timezone = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=64,
        default="UTC",
    )

    class Meta:
        model = Event
        fields = (
            "title",
            "slug",
            "description",
            "cover_image_url",
            "venue",
            "location",
            "delivery_mode",
            "start_at",
            "end_at",
            "multi_day",
            "sales_start_at",
            "sales_end_at",
            "stop_sales_at_start",
            "timezone",
            "organizer_type",
            "organizer_name",
            "organizer_email",
            "organizer_phone",
            "status",
        )

    def validate_slug(self, value):
        if not value:
            return value
        queryset = Event.objects.filter(slug=value)
        if self.instance is not None:
            queryset = queryset.exclude(pk=self.instance.pk)
        if queryset.exists():
            raise serializers.ValidationError("This slug is already in use.")
        return value

    def validate_timezone(self, value):
        return value.strip() or "UTC"

    def validate(self, attrs):
        instance = self.instance or Event()
        for field, value in attrs.items():
            setattr(instance, field, value)
        if instance.start_at and not instance.end_at:
            # Keep older callers working and always store an explicit end.
            instance.end_at = instance.start_at + timedelta(hours=2)
            attrs["end_at"] = instance.end_at
        try:
            instance.clean()
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error
        if instance.pk:
            ticket_errors = {}
            for ticket in instance.ticket_types.all():
                if ticket.sales_end_at and instance.effective_end_at and ticket.sales_end_at > instance.effective_end_at:
                    ticket_errors["end_at"] = (
                        "Some ticket sales end after the new event end. Update those ticket types first."
                    )
                    break
                if ticket.sales_start_at and instance.effective_end_at and ticket.sales_start_at >= instance.effective_end_at:
                    ticket_errors["end_at"] = (
                        "Some ticket sales start after the new event end. Update those ticket types first."
                    )
                    break
            if ticket_errors:
                raise serializers.ValidationError(ticket_errors)
        return attrs


class PublicEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = Event
        fields = (
            "id",
            "title",
            "slug",
            "description",
            "cover_image_url",
            "venue",
            "location",
            "delivery_mode",
            "start_at",
            "end_at",
            "multi_day",
            "effective_end_at",
            "sales_start_at",
            "sales_end_at",
            "stop_sales_at_start",
            "sales_status",
            "timezone",
            "organizer_type",
            "organizer_name",
            "published_at",
        )
        read_only_fields = fields


class PublicEventDetailSerializer(PublicEventSerializer):
    ticket_types = serializers.SerializerMethodField()

    class Meta(PublicEventSerializer.Meta):
        fields = PublicEventSerializer.Meta.fields + ("ticket_types",)
        read_only_fields = fields

    def get_ticket_types(self, obj):
        active_tickets = [ticket for ticket in obj.ticket_types.all() if ticket.is_active]
        return TicketTypeSerializer(active_tickets, many=True).data


class IssuedTicketSerializer(serializers.ModelSerializer):
    qr_url = serializers.SerializerMethodField()
    short_code_display = serializers.SerializerMethodField()

    class Meta:
        model = IssuedTicket
        fields = (
            "id",
            "ticket_index",
            "code",
            "short_code",
            "short_code_display",
            "holder_name",
            "checked_in_at",
            "qr_url",
        )
        read_only_fields = fields

    def get_qr_url(self, obj):
        return f"/api/v1/verify/{obj.code}/qr/"

    def get_short_code_display(self, obj):
        from apps.core.codes import format_short_code

        return format_short_code(obj.short_code) if obj.short_code else obj.code


class PublicEventTicketOrderSerializer(serializers.ModelSerializer):
    event_slug = serializers.CharField(source="event.slug", read_only=True)
    event_start_at = serializers.DateTimeField(source="event.start_at", read_only=True)
    event_end_at = serializers.SerializerMethodField()
    event_venue = serializers.CharField(source="event.venue", read_only=True)
    event_location = serializers.CharField(source="event.location", read_only=True)
    event_delivery_mode = serializers.CharField(source="event.delivery_mode", read_only=True)
    payment_fees = serializers.SerializerMethodField()
    tickets = IssuedTicketSerializer(many=True, read_only=True)

    class Meta:
        model = EventTicketOrder
        fields = (
            "id",
            "event",
            "event_slug",
            "event_title",
            "event_start_at",
            "event_end_at",
            "event_venue",
            "event_location",
            "event_delivery_mode",
            "tickets",
            "ticket_type_name",
            "quantity",
            "unit_price",
            "amount",
            "currency",
            "status",
            "transaction_reference",
            "holder_name",
            "holder_email",
            "payment_fees",
            "purchased_at",
            "created_at",
        )
        read_only_fields = fields

    def get_event_end_at(self, obj):
        value = obj.event.effective_end_at or obj.event.end_at
        return value.isoformat() if value else None

    def get_payment_fees(self, obj):
        cached = getattr(obj, "_prefetched_objects_cache", {}).get(
            "payment_transactions"
        )
        if cached is not None:
            payments = list(cached)
            payment = payments[0] if payments else None
        else:
            payment = obj.payment_transactions.first()
        return str(payment.provider_fees) if payment else "0.00"


class EventSettlementSerializer(serializers.ModelSerializer):
    event_title = serializers.CharField(source="event.title", read_only=True)

    class Meta:
        model = EventSettlement
        fields = (
            "id",
            "event",
            "event_title",
            "decision",
            "commission_percent",
            "gross_amount",
            "provider_fees",
            "net_amount",
            "organiser_amount_owed",
            "payout_reference",
            "payout_amount",
            "payout_at",
            "payout_notes",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "event",
            "event_title",
            "gross_amount",
            "provider_fees",
            "net_amount",
            "organiser_amount_owed",
            "payout_at",
            "updated_at",
        )

    def validate_commission_percent(self, value):
        if value < 0 or value > 100:
            raise serializers.ValidationError("Enter a percentage between 0 and 100.")
        return value
