from datetime import timedelta
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone
from django.utils.text import slugify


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
    end_at = models.DateTimeField()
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
        ]

    def __str__(self):
        return self.title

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
            if self.end_at <= self.start_at:
                errors["end_at"] = (
                    "The end date and time must be after the start date and time."
                )
            elif self.end_at < self.start_at + timedelta(hours=1):
                errors["end_at"] = (
                    "The end date and time must be at least one hour after "
                    "the start date and time."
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
        if self.price is not None:
            try:
                if Decimal(str(self.price)) < 0:
                    errors["price"] = "Price cannot be negative."
            except (InvalidOperation, TypeError, ValueError):
                errors["price"] = "Enter a valid price."
        normalized_currency = (self.currency or "").strip().upper()
        if (
            len(normalized_currency) != 3
            or not normalized_currency.isalpha()
        ):
            errors["currency"] = "Enter a three-letter currency code."
        if self.quantity_available is not None and self.quantity_available < 1:
            errors["quantity_available"] = "Available quantity must be at least 1."
        if (
            self.sales_start_at
            and self.sales_end_at
            and self.sales_end_at <= self.sales_start_at
        ):
            errors["sales_end_at"] = (
                "Ticket sales must end after the sales start time."
            )
        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        self.clean()
        super().save(*args, **kwargs)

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
    holder_name = models.CharField(max_length=150)
    created_at = models.DateTimeField(auto_now_add=True)
    checked_in_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("pk",)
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
