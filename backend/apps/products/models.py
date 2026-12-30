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
    # Shop fields. All optional so older products keep working.
    category = models.ForeignKey(
        "ShopCategory",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="products",
    )
    sale_price = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True
    )
    compare_at_price = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True
    )
    sale_start_at = models.DateTimeField(null=True, blank=True)
    sale_end_at = models.DateTimeField(null=True, blank=True)
    weight_notes = models.TextField(blank=True)
    pickup_points = models.ManyToManyField(
        "PickupPoint", blank=True, related_name="products"
    )
    # How customers get this product. Both default to on so older products keep
    # working; a published product must allow at least one way to receive it.
    pickup_enabled = models.BooleanField(default=True)
    delivery_enabled = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-updated_at", "-pk")
        indexes = [
            models.Index(fields=("status", "availability")),
            models.Index(fields=("status", "published_at"), name="prod_status_published"),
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
        if self.sale_price is not None:
            try:
                sale = Decimal(str(self.sale_price))
                base = Decimal(str(self.price))
                if sale <= 0:
                    errors["sale_price"] = "Sale price must be more than zero."
                elif sale != sale.to_integral_value():
                    errors["sale_price"] = "Enter a whole number of shillings."
                elif sale >= base:
                    errors["sale_price"] = "Sale price must be lower than the normal price."
            except (InvalidOperation, TypeError, ValueError):
                errors["sale_price"] = "Enter a valid sale price."
        if self.compare_at_price is not None:
            try:
                compare = Decimal(str(self.compare_at_price))
                base = Decimal(str(self.price))
                if compare <= base:
                    errors["compare_at_price"] = (
                        "Was-price must be higher than the normal price."
                    )
            except (InvalidOperation, TypeError, ValueError):
                errors["compare_at_price"] = "Enter a valid was-price."
        if self.sale_start_at and self.sale_end_at and self.sale_end_at <= self.sale_start_at:
            errors["sale_end_at"] = "The sale must end after it starts."
        if self.status == self.Status.PUBLISHED and not (
            self.pickup_enabled or self.delivery_enabled
        ):
            errors["pickup_enabled"] = (
                "Turn on pickup or delivery before publishing this product."
            )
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
        indexes = [
            models.Index(fields=("status", "created_at"), name="porder_status_created"),
            models.Index(fields=("reader", "created_at"), name="porder_reader_created"),
        ]

    def __str__(self):
        return self.transaction_reference


class ShopCategory(models.Model):
    name = models.CharField(max_length=150)
    slug = models.SlugField(max_length=150, unique=True)
    description = models.TextField(blank=True)
    display_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("display_order", "name")
        verbose_name_plural = "shop categories"

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        if not self.slug:
            base = slugify(self.name) or "category"
            slug = base
            counter = 1
            while ShopCategory.objects.filter(slug=slug).exclude(pk=self.pk).exists():
                slug = f"{base}-{counter}"
                counter += 1
            self.slug = slug
        super().save(*args, **kwargs)


class ProductImage(models.Model):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="images")
    image_url = models.CharField(max_length=500)
    alt_text = models.CharField(max_length=255, blank=True)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ("position", "pk")

    def __str__(self):
        return f"{self.product} image {self.position}"


class ProductVariant(models.Model):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="variants")
    name = models.CharField(max_length=80, default="Option")
    value = models.CharField(max_length=120)
    sku = models.CharField(max_length=100, blank=True, default="")
    price_override = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True
    )
    stock_quantity = models.PositiveIntegerField(null=True, blank=True)
    position = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("position", "pk")
        constraints = [
            models.UniqueConstraint(
                fields=("product", "name", "value"),
                name="unique_product_variant_name_value",
            )
        ]

    def __str__(self):
        return f"{self.product} - {self.name}: {self.value}"


class ShopSettings(models.Model):
    """Single-row shop settings owned by the publication owner."""

    collection_address = models.TextField(blank=True)
    collection_hours = models.TextField(blank=True)
    instructions = models.TextField(blank=True)
    confirmation_time_message = models.CharField(
        max_length=120, default="within 1 to 2 hours"
    )
    delivery_enabled = models.BooleanField(default=False)
    delivery_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    # Optional order-level rules. Blank means "no rule".
    free_delivery_threshold = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True
    )
    minimum_order = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True
    )
    low_stock_threshold = models.PositiveIntegerField(default=3)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "shop settings"

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        obj, _created = cls.objects.get_or_create(pk=1)
        return obj

    def clean(self):
        super().clean()
        errors = {}
        for field in ("free_delivery_threshold", "minimum_order", "delivery_fee"):
            value = getattr(self, field)
            if value is None:
                continue
            try:
                amount = Decimal(str(value))
            except (InvalidOperation, TypeError, ValueError):
                errors[field] = "Enter a whole number of shillings."
                continue
            if amount < 0:
                errors[field] = "This amount cannot be negative."
            elif amount != amount.to_integral_value():
                errors[field] = "Enter a whole number of shillings."
        if errors:
            raise ValidationError(errors)


class PickupPoint(models.Model):
    """A place where buyers can collect a paid order."""

    name = models.CharField(max_length=150)
    address = models.TextField(blank=True)
    phone = models.CharField(max_length=40, blank=True, default="")
    map_url = models.URLField(max_length=500, blank=True, default="")
    hours = models.CharField(max_length=200, blank=True, default="")
    notes = models.TextField(blank=True, default="")
    is_active = models.BooleanField(default=True, db_index=True)
    display_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("display_order", "pk")

    def __str__(self):
        return self.name


class DeliveryArea(models.Model):
    """A named delivery area and its whole-shilling fee."""

    name = models.CharField(max_length=150)
    fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    estimated_time = models.CharField(max_length=120, blank=True, default="")
    is_active = models.BooleanField(default=True, db_index=True)
    display_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("display_order", "pk")

    def __str__(self):
        return self.name


class OrderSequence(models.Model):
    year = models.PositiveIntegerField(unique=True)
    last_value = models.PositiveIntegerField(default=0)


class Order(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending payment"
        PAID = "PAID", "New"
        CONFIRMED = "CONFIRMED", "Confirmed"
        READY = "READY", "Ready for pickup"
        OUT_FOR_DELIVERY = "OUT_FOR_DELIVERY", "Out for delivery"
        COLLECTED = "COLLECTED", "Collected"
        DELIVERED = "DELIVERED", "Delivered"
        CANCELLED = "CANCELLED", "Cancelled"
        NEEDS_ATTENTION = "NEEDS_ATTENTION", "Needs attention"

    class FulfilmentMethod(models.TextChoices):
        COLLECTION = "COLLECTION", "Collection"
        DELIVERY = "DELIVERY", "Delivery"

    order_number = models.CharField(max_length=32, unique=True)
    reader = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="shop_orders",
    )
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.PENDING, db_index=True
    )
    fulfilment_method = models.CharField(
        max_length=12,
        choices=FulfilmentMethod.choices,
        default=FulfilmentMethod.COLLECTION,
    )
    customer_name = models.CharField(max_length=150)
    phone = models.CharField(max_length=40)
    email = models.EmailField()
    note = models.TextField(blank=True)
    delivery_address = models.CharField(max_length=255, blank=True)
    delivery_city = models.CharField(max_length=120, blank=True)
    delivery_region = models.CharField(max_length=120, blank=True)
    pickup_point_name = models.CharField(max_length=150, blank=True, default="")
    pickup_point_address = models.TextField(blank=True, default="")
    pickup_point_hours = models.CharField(max_length=200, blank=True, default="")
    pickup_point_phone = models.CharField(max_length=40, blank=True, default="")
    delivery_area_name = models.CharField(max_length=150, blank=True, default="")
    delivery_area_estimated_time = models.CharField(max_length=120, blank=True, default="")
    delivery_area_fee = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True
    )
    subtotal = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    delivery_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    total = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    currency = models.CharField(max_length=3, default="KES")
    payment_reference = models.CharField(max_length=255, unique=True, null=True, blank=True)
    collection_code = models.CharField(max_length=64, unique=True)
    short_code = models.CharField(
        max_length=12, unique=True, null=True, blank=True
    )
    collected_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="collected_shop_orders",
    )
    reservation_expires_at = models.DateTimeField(null=True, blank=True, db_index=True)
    status_note = models.CharField(max_length=500, blank=True)
    owner_note = models.TextField(blank=True, default="")
    paid_at = models.DateTimeField(null=True, blank=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    ready_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    refunded_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "-pk")
        indexes = [
            models.Index(fields=("status", "created_at"), name="order_status_created"),
            models.Index(fields=("reader", "created_at"), name="order_reader_created"),
        ]

    def __str__(self):
        return self.order_number


class SavedCart(models.Model):
    """A signed-in reader's cart, so it follows them across devices."""

    reader = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="saved_cart",
    )
    items = models.JSONField(default=list, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Cart for user {self.reader_id}"


class OrderItem(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="order_items")
    variant = models.ForeignKey(
        ProductVariant, on_delete=models.SET_NULL, null=True, blank=True, related_name="order_items"
    )
    product_name = models.CharField(max_length=255)
    variant_name = models.CharField(max_length=180, blank=True)
    sku = models.CharField(max_length=100, blank=True)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    quantity = models.PositiveIntegerField(default=1)
    line_total = models.DecimalField(max_digits=10, decimal_places=2)
    image_url = models.CharField(max_length=500, blank=True)

    class Meta:
        ordering = ("pk",)

    def __str__(self):
        return f"{self.product_name} x {self.quantity}"
