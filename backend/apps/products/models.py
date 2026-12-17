from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone
from django.utils.text import slugify


class Product(models.Model):
    class ProductType(models.TextChoices):
        PHYSICAL = "PHYSICAL", "Physical product"
        DIGITAL = "DIGITAL", "Digital product"
        SERVICE = "SERVICE", "Service"

    class Availability(models.TextChoices):
        AVAILABLE = "AVAILABLE", "Available"
        UNAVAILABLE = "UNAVAILABLE", "Unavailable"

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        PUBLISHED = "PUBLISHED", "Published"
        ARCHIVED = "ARCHIVED", "Archived"

    name = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, unique=True)
    short_description = models.TextField(blank=True)
    full_description = models.TextField(blank=True)
    product_type = models.CharField(
        max_length=10,
        choices=ProductType.choices,
        default=ProductType.PHYSICAL,
        db_index=True,
    )
    cover_image_url = models.URLField(max_length=500, blank=True)
    price = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="KES")
    stock_quantity = models.PositiveIntegerField(null=True, blank=True)
    digital_delivery_url = models.URLField(max_length=500, blank=True)
    sku = models.CharField(max_length=100, blank=True, default="", db_index=True)
    availability = models.CharField(
        max_length=15,
        choices=Availability.choices,
        default=Availability.AVAILABLE,
        db_index=True,
    )
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.DRAFT,
        db_index=True,
    )
    is_featured = models.BooleanField(default=False, db_index=True)
    published_at = models.DateTimeField(null=True, blank=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-updated_at", "-pk")
        indexes = [
            models.Index(fields=("status", "availability")),
        ]

    def __str__(self):
        return self.name

    def clean(self):
        super().clean()
        errors = {}
        if not (self.name or "").strip():
            errors["name"] = "Enter a product name."
        if self.price is not None:
            try:
                if Decimal(str(self.price)) < 0:
                    errors["price"] = "Price cannot be negative."
            except (InvalidOperation, TypeError, ValueError):
                errors["price"] = "Enter a valid price."
        normalized_currency = (self.currency or "").strip().upper()
        if len(normalized_currency) != 3 or not normalized_currency.isalpha():
            errors["currency"] = "Enter a three-letter currency code."
        if self.product_type not in self.ProductType.values:
            errors["product_type"] = "Choose a valid product type."
        if self.availability not in self.Availability.values:
            errors["availability"] = "Choose a valid availability status."
        if self.status not in self.Status.values:
            errors["status"] = "Choose a valid publication status."
        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        self.clean()
        if not self.slug:
            base_slug = slugify(self.name) or "product"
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


class ProductOrder(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        SUCCESSFUL = "SUCCESSFUL", "Successful"
        FAILED = "FAILED", "Failed"
        REFUNDED = "REFUNDED", "Refunded"
        CANCELLED = "CANCELLED", "Cancelled"

    reader = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="product_orders",
    )
    product = models.ForeignKey(
        Product,
        on_delete=models.PROTECT,
        related_name="orders",
    )
    product_name = models.CharField(max_length=255)
    product_type = models.CharField(max_length=10, choices=Product.ProductType.choices)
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
    recipient_name = models.CharField(max_length=150, blank=True)
    phone = models.CharField(max_length=40, blank=True)
    address_line_1 = models.CharField(max_length=255, blank=True)
    address_line_2 = models.CharField(max_length=255, blank=True)
    city = models.CharField(max_length=100, blank=True)
    region = models.CharField(max_length=100, blank=True)
    postal_code = models.CharField(max_length=30, blank=True)
    country = models.CharField(max_length=100, blank=True)
    class FulfilmentStatus(models.TextChoices):
        NOT_STARTED = "NOT_STARTED", "Not started"
        PROCESSING = "PROCESSING", "Processing"
        SHIPPED = "SHIPPED", "Shipped"
        COMPLETED = "COMPLETED", "Completed"

    fulfilment_status = models.CharField(
        max_length=12,
        choices=FulfilmentStatus.choices,
        default=FulfilmentStatus.NOT_STARTED,
    )
    purchased_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "-pk")

    def __str__(self):
        return self.transaction_reference
