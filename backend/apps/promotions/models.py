from urllib.parse import urlsplit

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import URLValidator
from django.db import models
from django.db.models import Q
from datetime import timedelta

from django.utils import timezone
from django.utils.text import slugify


def is_safe_web_url(value):
    if not value:
        return True
    if any(ord(character) < 32 or ord(character) == 127 for character in value):
        return False
    try:
        URLValidator(schemes=("http", "https"))(value)
        parsed = urlsplit(value)
        parsed.port
    except (ValidationError, ValueError):
        return False
    return bool(
        parsed.scheme.lower() in ("http", "https")
        and parsed.hostname
        and parsed.username is None
        and parsed.password is None
    )


def is_safe_internal_path(value):
    if not value:
        return True
    if "\\" in value or any(ord(character) < 32 for character in value):
        return False
    try:
        parsed = urlsplit(value)
    except ValueError:
        return False
    return bool(
        value.startswith("/")
        and not value.startswith("//")
        and parsed.scheme == ""
        and parsed.netloc == ""
        and parsed.path.startswith("/")
        and not parsed.path.startswith("//")
    )


class PromotionQuerySet(models.QuerySet):
    def eligible(self, at=None):
        at = at or timezone.now()
        return self.filter(status=Promotion.Status.PUBLISHED).filter(
            Q(start_at__isnull=True) | Q(start_at__lte=at),
            Q(end_at__isnull=True) | Q(end_at__gt=at),
        )


class PromotionManager(models.Manager):
    def get_queryset(self):
        return PromotionQuerySet(self.model, using=self._db)

    def eligible(self, at=None):
        return self.get_queryset().eligible(at)


class Promotion(models.Model):
    class PromotionType(models.TextChoices):
        BOOK = "BOOK", "Books and e-books"
        MERCHANDISE = "MERCHANDISE", "Merchandise"
        COURSE = "COURSE", "Courses and workshops"
        EVENT = "EVENT", "Events and appearances"
        SERVICE = "SERVICE", "Services and consulting"
        PROJECT = "PROJECT", "Projects and collaborations"
        OTHER = "OTHER", "Other"

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        PUBLISHED = "PUBLISHED", "Published"
        INACTIVE = "INACTIVE", "Inactive"
        ARCHIVED = "ARCHIVED", "Archived"

    class Placement(models.TextChoices):
        HOME_FEATURED = "HOME_FEATURED", "Homepage featured"
        HOME_CARDS = "HOME_CARDS", "Homepage cards"
        OFFERS = "OFFERS", "Offers page"

    title = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, unique=True)
    description = models.TextField(blank=True)
    promotion_type = models.CharField(
        max_length=20,
        choices=PromotionType.choices,
        default=PromotionType.OTHER,
        db_index=True,
    )
    image_url = models.URLField(blank=True, max_length=2048)
    destination_url = models.URLField(blank=True, max_length=2048)
    destination_path = models.CharField(max_length=2048, blank=True)
    price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
    )
    currency = models.CharField(max_length=3, default="USD")
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.DRAFT,
        db_index=True,
    )
    start_at = models.DateTimeField(null=True, blank=True)
    end_at = models.DateTimeField(null=True, blank=True)
    is_featured = models.BooleanField(default=False, db_index=True)
    show_on_homepage = models.BooleanField(default=False, db_index=True)
    show_on_offers = models.BooleanField(default=True, db_index=True)
    view_count = models.PositiveBigIntegerField(default=0)
    click_count = models.PositiveBigIntegerField(default=0)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_promotions",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = PromotionManager()

    class Meta:
        ordering = ("-is_featured", "-created_at")
        indexes = [
            models.Index(fields=("status", "start_at", "end_at")),
            models.Index(fields=("status", "show_on_offers")),
            models.Index(fields=("status", "is_featured")),
        ]

    def clean(self):
        super().clean()
        errors = {}
        if self.image_url and not is_safe_web_url(self.image_url):
            errors["image_url"] = "Use an absolute HTTP or HTTPS image URL."
        if self.destination_url and not is_safe_web_url(self.destination_url):
            errors["destination_url"] = "Use an absolute HTTP or HTTPS destination URL."
        if self.destination_path and not is_safe_internal_path(self.destination_path):
            errors["destination_path"] = "Use a safe site-relative path beginning with one slash."
        if self.destination_url and self.destination_path:
            errors["destination_path"] = "Choose either an external URL or an internal path, not both."
        if self.status == self.Status.PUBLISHED:
            if not self.destination_url and not self.destination_path:
                errors["destination_url"] = "A published promotion needs a destination."
            if not (self.is_featured or self.show_on_homepage or self.show_on_offers):
                errors["show_on_offers"] = "Choose at least one public placement before publishing."
        if self.price is not None and self.price <= 0:
            errors["price"] = "Price must be a positive whole number."
        if self.price is not None and (
            len(self.currency or "") != 3 or not (self.currency or "").isalpha()
        ):
            errors["currency"] = "Enter a three-letter currency code when a price is set."
        if self.start_at and self.end_at:
            if self.end_at <= self.start_at:
                errors["end_at"] = "The end date and time must be later than the start date and time."
            elif self.end_at < self.start_at + timedelta(hours=1):
                errors["end_at"] = (
                    "The end date and time must be at least one hour after "
                    "the start date and time."
                )
        if (
            self.pk is None
            and self.start_at is not None
            and self.start_at <= timezone.now()
            and self.status != self.Status.PUBLISHED
        ):
            errors["start_at"] = "The start date and time must be in the future."
        if errors:
            raise ValidationError(errors)

    def get_destination(self):
        self.clean()
        return self.destination_path or self.destination_url

    def save(self, *args, **kwargs):
        if not self.slug:
            base_slug = slugify(self.title) or "promotion"
            slug = base_slug
            counter = 1
            while type(self).objects.filter(slug=slug).exclude(pk=self.pk).exists():
                slug = f"{base_slug}-{counter}"
                counter += 1
            self.slug = slug
        self.clean()
        super().save(*args, **kwargs)

    def __str__(self):
        return self.title
