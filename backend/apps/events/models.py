from datetime import timedelta, timezone as dt_timezone
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone
from django.utils.text import slugify

NAIROBI = ZoneInfo("Africa/Nairobi")


def event_effective_end(event):
    """End time used for ticket sales. Missing end means 23:59 on the start day in Nairobi."""
    if event.end_at is not None:
        return event.end_at
    if event.start_at is None:
        return None
    local_start = event.start_at.astimezone(NAIROBI)
    local_end = local_start.replace(hour=23, minute=59, second=0, microsecond=0)
    return local_end.astimezone(dt_timezone.utc)


class Event(models.Model):
    class OrganizerType(models.TextChoices):
        CREATOR = "CREATOR", "Creator-owned"
        EXTERNAL = "EXTERNAL", "External organiser"

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        PUBLISHED = "PUBLISHED", "Published"
        ARCHIVED = "ARCHIVED", "Archived"

    class DeliveryMode(models.TextChoices):
        IN_PERSON = "IN_PERSON", "In person"
        ONLINE = "ONLINE", "Online"

    title = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, unique=True)
    description = models.TextField(blank=True)
    cover_image_url = models.URLField(max_length=500, blank=True)
    venue = models.CharField(max_length=255, blank=True)
    location = models.CharField(max_length=255, blank=True)
    delivery_mode = models.CharField(
        max_length=10,
        choices=DeliveryMode.choices,
        default=DeliveryMode.IN_PERSON,
        db_index=True,
    )
    start_at = models.DateTimeField()
    end_at = models.DateTimeField(null=True, blank=True)
    multi_day = models.BooleanField(default=False)
    sales_start_at = models.DateTimeField(null=True, blank=True)
    sales_end_at = models.DateTimeField(null=True, blank=True)
    stop_sales_at_start = models.BooleanField(default=False)
    timezone = models.CharField(max_length=64, default="UTC")
    organizer_type = models.CharField(
        max_length=10,
        choices=OrganizerType.choices,
        default=OrganizerType.CREATOR,
        db_index=True,
    )
    organizer_name = models.CharField(max_length=180, blank=True)
    organizer_email = models.EmailField(blank=True)
    organizer_phone = models.CharField(max_length=40, blank=True)
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.DRAFT,
        db_index=True,
    )
    published_at = models.DateTimeField(null=True, blank=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-updated_at", "-pk")
        indexes = [
            models.Index(fields=("status", "start_at")),
            models.Index(fields=("status", "published_at"), name="event_status_published"),
        ]

    def __str__(self):
        return self.title

    @property
    def effective_end_at(self):
        return event_effective_end(self)

    @property
    def sales_open_at(self):
        return self.sales_start_at

    @property
    def sales_close_at(self):
        end = self.effective_end_at
        if self.stop_sales_at_start:
            return min(self.start_at, end) if end else self.start_at
        if self.sales_end_at and end:
            return min(self.sales_end_at, end)
        return self.sales_end_at or end

    def has_ended(self, at=None):
        at = at or timezone.now()
        end = self.effective_end_at
        return end is not None and end <= at

    def sales_status(self, at=None):
        at = at or timezone.now()
        if self.status == self.Status.ARCHIVED:
            return "CANCELLED"
        if self.status != self.Status.PUBLISHED or self.published_at is None or self.published_at > at:
            return "SALES_CLOSED"
        if self.has_ended(at):
            return "EVENT_ENDED"
        if self.sales_start_at and self.sales_start_at > at:
            return "NOT_STARTED"
        close = self.sales_close_at
        if close is not None and close <= at:
            return "SALES_CLOSED"
        tickets = list(self.ticket_types.all()) if self.pk else []
        active = [ticket for ticket in tickets if ticket.is_active]
        if not active:
            return "SALES_CLOSED"
        states = {ticket.sales_status(at) for ticket in active}
        if "ON_SALE" in states:
            return "ON_SALE"
        if states == {"SOLD_OUT"}:
            return "SOLD_OUT"
        if "NOT_STARTED" in states:
            return "NOT_STARTED"
        if states == {"EVENT_ENDED"}:
            return "EVENT_ENDED"
        return "SALES_CLOSED"

    def clean(self):
        super().clean()
        errors = {}
        if not (self.title or "").strip():
            errors["title"] = "Enter an event title."
        now = timezone.now()
        if self.start_at is not None:
            if self.pk is None:
                if self.start_at <= now:
                    errors["start_at"] = "The start date and time must be in the future."
            else:
                previous_start = (
                    type(self)
                    .objects.filter(pk=self.pk)
                    .values_list("start_at", flat=True)
                    .first()
                )
                if (
                    previous_start is not None
                    and previous_start != self.start_at
                    and self.start_at <= now
                ):
                    errors["start_at"] = "An event cannot be moved into the past."
        if self.title and self.start_at:
            duplicate = type(self).objects.filter(
                title__iexact=self.title.strip(),
                start_at=self.start_at,
            )
            if self.pk is not None:
                duplicate = duplicate.exclude(pk=self.pk)
            if duplicate.exists():
                errors["title"] = (
                    "An event with this title and start time already exists."
                )
        if self.start_at and self.end_at:
            duration = self.end_at - self.start_at
            if self.end_at <= self.start_at:
                errors["end_at"] = (
                    "The end date and time must be after the start date and time."
                )
            elif duration < timedelta(minutes=15):
                errors["end_at"] = "The end must be at least 15 minutes after the start."
            elif duration > timedelta(days=14):
                errors["end_at"] = "An event cannot be longer than 14 days."
            elif not self.multi_day and duration > timedelta(hours=24):
                errors["end_at"] = (
                    "An event can last at most 24 hours. Turn on Multi-day for longer events."
                )
        previous = None
        if self.pk is not None:
            previous = (
                type(self)
                .objects.filter(pk=self.pk)
                .values("start_at", "end_at", "sales_start_at", "sales_end_at")
                .first()
            )
        if self.sales_start_at is not None:
            changed = previous is None or previous["sales_start_at"] != self.sales_start_at
            if changed and self.sales_start_at <= now:
                errors["sales_start_at"] = "Ticket sales must open in the future."
            if self.effective_end_at is not None and self.sales_start_at >= self.effective_end_at:
                errors["sales_start_at"] = "Ticket sales must open before the event ends."
            if (
                self.sales_end_at is not None
                and self.sales_start_at is not None
                and self.sales_start_at >= self.sales_end_at
            ):
                errors["sales_start_at"] = "Ticket sales must open before they close."
        if self.sales_end_at is not None:
            changed = previous is None or previous["sales_end_at"] != self.sales_end_at
            open_at = self.sales_start_at or now
            if changed and self.sales_end_at <= open_at:
                errors["sales_end_at"] = "Ticket sales must close after they open."
            if self.effective_end_at is not None and self.sales_end_at > self.effective_end_at:
                errors["sales_end_at"] = (
                    "Ticket sales must close no later than the event ends."
                )
        if previous is not None and self.pk is not None:
            sold = EventTicketOrder.objects.filter(
                event_id=self.pk, status=EventTicketOrder.Status.SUCCESSFUL
            ).exists()
            if sold:
                if previous["start_at"] != self.start_at:
                    errors["start_at"] = (
                        "Tickets have already been sold. You cannot change the start date and time."
                    )
                old_end = previous["end_at"]
                if self.end_at is not None and old_end is not None and self.end_at < old_end:
                    errors["end_at"] = (
                        "Tickets have already been sold. You cannot shorten the event."
                    )
        if self.delivery_mode == self.DeliveryMode.IN_PERSON and not (
            self.venue or ""
        ).strip():
            errors["venue"] = "Enter a venue for an in-person event."
        if self.organizer_type == self.OrganizerType.EXTERNAL:
            if not (self.organizer_name or "").strip():
                errors["organizer_name"] = "Enter the external organiser's name."
            if not (self.organizer_email or "").strip():
                errors["organizer_email"] = "Enter the external organiser's email address."
        normalized_timezone = (self.timezone or "").strip() or "UTC"
        try:
            ZoneInfo(normalized_timezone)
        except (ZoneInfoNotFoundError, ValueError):
            errors["timezone"] = "Enter a valid time zone name, such as UTC."
        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        self.clean()
        if not self.slug:
            base_slug = slugify(self.title) or "event"
            slug = base_slug
            counter = 1
            while (
                type(self)
                .objects.filter(slug=slug)
                .exclude(pk=self.pk)
                .exists()
            ):
                slug = f"{base_slug}-{counter}"
                counter += 1
            self.slug = slug

        if self.pk is None:
            if self.status == self.Status.PUBLISHED and not self.published_at:
                self.published_at = timezone.now()
            elif self.status != self.Status.PUBLISHED:
                self.published_at = None
        else:
            previous_status = (
                type(self)
                .objects.filter(pk=self.pk)
                .values_list("status", flat=True)
                .first()
            )
            if previous_status is not None:
                if (
                    self.status == self.Status.PUBLISHED
                    and previous_status != self.Status.PUBLISHED
                ):
                    self.published_at = timezone.now()
                elif self.status != self.Status.PUBLISHED:
                    self.published_at = None
        super().save(*args, **kwargs)
        if (
            self.organizer_type == self.OrganizerType.EXTERNAL
            and not EventSettlement.objects.filter(event=self).exists()
        ):
            EventSettlement.objects.create(event=self)


class TicketType(models.Model):
    event = models.ForeignKey(
        Event,
        on_delete=models.CASCADE,
        related_name="ticket_types",
    )
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True)
    price = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="KES")
    quantity_available = models.PositiveIntegerField()
    sales_start_at = models.DateTimeField(null=True, blank=True)
    sales_end_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)
    per_order_limit = models.PositiveIntegerField(default=5)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("price", "pk")
        constraints = [
            models.UniqueConstraint(
                fields=("event", "name"),
                name="unique_ticket_type_name_per_event",
            )
        ]

    def __str__(self):
        return f"{self.event} - {self.name}"

    def clean(self):
        super().clean()
        errors = {}
        if not (self.name or "").strip():
            errors["name"] = "Enter a ticket name."
        normalized_currency = (self.currency or "").strip().upper()
        if self.price is not None:
            try:
                numeric_price = Decimal(str(self.price))
                if numeric_price < 0:
                    errors["price"] = "Price cannot be negative."
                elif numeric_price > 0:
                    if numeric_price != numeric_price.to_integral_value():
                        errors["price"] = "Enter a whole number for the ticket price."
                    elif normalized_currency == "KES" and numeric_price < 10:
                        errors["price"] = "Paid tickets must cost at least KES 10."
            except (InvalidOperation, TypeError, ValueError):
                errors["price"] = "Enter a valid price."
        if (
            len(normalized_currency) != 3
            or not normalized_currency.isalpha()
        ):
            errors["currency"] = "Enter a three-letter currency code."
        if self.quantity_available is not None and self.quantity_available < 1:
            errors["quantity_available"] = "Available quantity must be at least 1."
        if self.pk is not None and self.quantity_available is not None:
            sold = self.sold_quantity()
            if self.quantity_available < sold:
                errors["quantity_available"] = (
                    f"You cannot reduce the quantity below the {sold} already sold."
                )
        if (
            self.sales_start_at
            and self.sales_end_at
            and self.sales_end_at <= self.sales_start_at
        ):
            errors["sales_end_at"] = (
                "Ticket sales must end after the sales start time."
            )
        event = self.event if self.event_id else getattr(self, "_pending_event", None)
        if event is not None:
            event_end = event.effective_end_at
            if event_end is not None:
                if self.sales_end_at and self.sales_end_at > event_end:
                    errors["sales_end_at"] = "Ticket sales must end no later than the event ends."
                if self.sales_start_at and self.sales_start_at >= event_end:
                    errors["sales_start_at"] = "Ticket sales must start before the event ends."
        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        self.clean()
        super().save(*args, **kwargs)

    def sales_status(self, at=None):
        at = at or timezone.now()
        event = self.event
        if event.status != Event.Status.PUBLISHED or event.published_at is None or event.published_at > at or not self.is_active:
            return "CANCELLED" if event.status == Event.Status.ARCHIVED else "SALES_CLOSED"
        if event.has_ended(at):
            return "EVENT_ENDED"
        if event.stop_sales_at_start and event.start_at <= at:
            return "SALES_CLOSED"
        if event.sales_start_at and event.sales_start_at > at:
            return "NOT_STARTED"
        if event.sales_end_at and event.sales_end_at <= at:
            return "SALES_CLOSED"
        if self.sales_start_at and self.sales_start_at > at:
            return "NOT_STARTED"
        if self.sales_end_at and self.sales_end_at <= at:
            return "SALES_CLOSED"
        if self.remaining_quantity() <= 0:
            return "SOLD_OUT"
        return "ON_SALE"

    def sold_quantity(self):
        return sum(
            order.quantity
            for order in self.ticket_orders.filter(
                status=EventTicketOrder.Status.SUCCESSFUL
            )
        )

    def reserved_quantity(self, at=None):
        at = at or timezone.now()
        return sum(
            order.quantity
            for order in self.ticket_orders.filter(
                status=EventTicketOrder.Status.PENDING,
                reservation_expires_at__gt=at,
            )
        )

    def remaining_quantity(self):
        return max(
            0,
            self.quantity_available - self.sold_quantity() - self.reserved_quantity(),
        )


class EventTicketOrder(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        SUCCESSFUL = "SUCCESSFUL", "Successful"
        FAILED = "FAILED", "Failed"
        REFUNDED = "REFUNDED", "Refunded"
        CANCELLED = "CANCELLED", "Cancelled"

    reader = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="event_ticket_orders",
    )
    event = models.ForeignKey(
        Event,
        on_delete=models.PROTECT,
        related_name="ticket_orders",
    )
    ticket_type = models.ForeignKey(
        TicketType,
        on_delete=models.PROTECT,
        related_name="ticket_orders",
    )
    event_title = models.CharField(max_length=255)
    ticket_type_name = models.CharField(max_length=150)
    quantity = models.PositiveIntegerField(default=1)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="KES")
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    transaction_reference = models.CharField(max_length=255, unique=True)
    reservation_expires_at = models.DateTimeField(null=True, blank=True)
    holder_name = models.CharField(max_length=150)
    holder_email = models.EmailField()
    purchased_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "-pk")
        indexes = [
            models.Index(fields=("event", "status"), name="eto_event_status"),
            models.Index(fields=("reader", "created_at"), name="eto_reader_created"),
        ]

    def __str__(self):
        return self.transaction_reference


class IssuedTicket(models.Model):
    order = models.ForeignKey(
        EventTicketOrder,
        on_delete=models.CASCADE,
        related_name="tickets",
    )
    event = models.ForeignKey(
        Event,
        on_delete=models.PROTECT,
        related_name="issued_tickets",
    )
    ticket_type = models.ForeignKey(
        TicketType,
        on_delete=models.PROTECT,
        related_name="issued_tickets",
    )
    ticket_index = models.PositiveIntegerField()
    code = models.CharField(max_length=64, unique=True)
    short_code = models.CharField(
        max_length=12, unique=True, null=True, blank=True
    )
    holder_name = models.CharField(max_length=150)
    created_at = models.DateTimeField(auto_now_add=True)
    checked_in_at = models.DateTimeField(null=True, blank=True)
    checked_in_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="checked_in_tickets",
    )

    class Meta:
        ordering = ("pk",)
        indexes = [
            models.Index(fields=("event", "checked_in_at"), name="ticket_event_checked"),
            models.Index(fields=("order", "ticket_type"), name="ticket_order_type"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=("order", "ticket_index"),
                name="unique_issued_ticket_per_order_index",
            )
        ]

    def __str__(self):
        return self.code


class EventSettlement(models.Model):
    class Decision(models.TextChoices):
        REMIT_NET = "REMIT_NET", "Remit net receipts to the organiser"
        PLATFORM_RETAINS = "PLATFORM_RETAINS", "Platform retains receipts"

    event = models.OneToOneField(
        Event,
        on_delete=models.CASCADE,
        related_name="settlement",
    )
    decision = models.CharField(
        max_length=20,
        choices=Decision.choices,
        default=Decision.REMIT_NET,
    )
    commission_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=0,
    )
    gross_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    provider_fees = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    net_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    organiser_amount_owed = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=0,
    )
    payout_reference = models.CharField(max_length=255, blank=True)
    payout_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
    )
    payout_at = models.DateTimeField(null=True, blank=True)
    payout_notes = models.CharField(max_length=500, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-updated_at",)

    def recalculate(self):
        orders = self.event.ticket_orders.filter(
            status=EventTicketOrder.Status.SUCCESSFUL
        )
        gross = sum((order.amount for order in orders), Decimal("0.00"))
        fees = Decimal("0.00")
        for order in orders:
            payment = order.payment_transactions.filter(
                status="SUCCESSFUL"
            ).first()
            if payment:
                fees += payment.provider_fees or Decimal("0.00")
        net = gross - fees
        if self.decision == self.Decision.REMIT_NET:
            commission = (net * self.commission_percent / Decimal("100")).quantize(
                Decimal("0.01")
            )
            owed = max(Decimal("0.00"), net - commission)
        else:
            owed = Decimal("0.00")
        self.gross_amount = gross
        self.provider_fees = fees
        self.net_amount = net
        self.organiser_amount_owed = owed
        self.save(
            update_fields=(
                "gross_amount",
                "provider_fees",
                "net_amount",
                "organiser_amount_owed",
                "updated_at",
            )
        )
        return self
