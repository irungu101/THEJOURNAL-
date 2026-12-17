import re
from urllib.parse import urlsplit

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import Product, ProductOrder


class ProductCoverImageField(serializers.CharField):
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


class ProductSerializer(serializers.ModelSerializer):
    class Meta:
        model = Product
        fields = (
            "id",
            "name",
            "slug",
            "short_description",
            "full_description",
            "product_type",
            "cover_image_url",
            "price",
            "currency",
            "stock_quantity",
            "digital_delivery_url",
            "sku",
            "availability",
            "status",
            "is_featured",
            "published_at",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class ProductWriteSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=255)
    short_description = serializers.CharField(required=False, allow_blank=True)
    full_description = serializers.CharField(required=False, allow_blank=True)
    cover_image_url = ProductCoverImageField(required=False, allow_blank=True)
    price = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=0,
    )
    currency = serializers.CharField(max_length=3, required=False, default="KES")
    stock_quantity = serializers.IntegerField(
        required=False,
        allow_null=True,
        min_value=0,
    )
    digital_delivery_url = serializers.URLField(
        max_length=500,
        required=False,
        allow_blank=True,
    )
    sku = serializers.CharField(
        max_length=100,
        required=False,
        allow_blank=True,
    )
    product_type = serializers.ChoiceField(
        choices=Product.ProductType.choices,
        required=False,
        default=Product.ProductType.PHYSICAL,
    )
    availability = serializers.ChoiceField(
        choices=Product.Availability.choices,
        required=False,
        default=Product.Availability.AVAILABLE,
    )
    status = serializers.ChoiceField(
        choices=Product.Status.choices,
        required=False,
        default=Product.Status.DRAFT,
    )
    is_featured = serializers.BooleanField(required=False, default=False)

    class Meta:
        model = Product
        fields = (
            "name",
            "slug",
            "short_description",
            "full_description",
            "product_type",
            "cover_image_url",
            "price",
            "currency",
            "stock_quantity",
            "digital_delivery_url",
            "sku",
            "availability",
            "status",
            "is_featured",
        )

    def validate_slug(self, value):
        if not value:
            return value
        queryset = Product.objects.filter(slug=value)
        if self.instance is not None:
            queryset = queryset.exclude(pk=self.instance.pk)
        if queryset.exists():
            raise serializers.ValidationError("This slug is already in use.")
        return value

    def validate_currency(self, value):
        normalized = value.strip().upper()
        if len(normalized) != 3 or not normalized.isalpha():
            raise serializers.ValidationError("Enter a three-letter currency code.")
        return normalized

    def validate_sku(self, value):
        normalized = value.strip()
        if normalized:
            queryset = Product.objects.filter(sku__iexact=normalized)
            if self.instance is not None:
                queryset = queryset.exclude(pk=self.instance.pk)
            if queryset.exists():
                raise serializers.ValidationError(
                    "A product with this reference or SKU already exists."
                )
        return normalized

    def validate(self, attrs):
        instance = self.instance or Product()
        for field, value in attrs.items():
            setattr(instance, field, value)
        product_type = attrs.get(
            "product_type",
            self.instance.product_type if self.instance else Product.ProductType.PHYSICAL,
        )
        if (
            product_type == Product.ProductType.PHYSICAL
            and instance.stock_quantity is None
        ):
            instance.stock_quantity = 0
        try:
            instance.clean()
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error
        return attrs


class PublicProductSerializer(serializers.ModelSerializer):
    class Meta:
        model = Product
        fields = (
            "id",
            "name",
            "slug",
            "short_description",
            "full_description",
            "product_type",
            "cover_image_url",
            "price",
            "currency",
            "stock_quantity",
            "sku",
            "availability",
            "is_featured",
            "published_at",
        )
        read_only_fields = fields


class ProductOrderSerializer(serializers.ModelSerializer):
    product_slug = serializers.CharField(source="product.slug", read_only=True)
    digital_delivery_url = serializers.SerializerMethodField()
    payment_fees = serializers.SerializerMethodField()

    class Meta:
        model = ProductOrder
        fields = (
            "id",
            "product",
            "product_slug",
            "product_name",
            "product_type",
            "quantity",
            "unit_price",
            "amount",
            "currency",
            "status",
            "transaction_reference",
            "recipient_name",
            "phone",
            "address_line_1",
            "address_line_2",
            "city",
            "region",
            "postal_code",
            "country",
            "digital_delivery_url",
            "payment_fees",
            "fulfilment_status",
            "purchased_at",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_digital_delivery_url(self, obj):
        if obj.status == ProductOrder.Status.SUCCESSFUL and obj.product_type == Product.ProductType.DIGITAL:
            return obj.product.digital_delivery_url
        return ""

    def get_payment_fees(self, obj):
        payment = obj.payment_transactions.first()
        return str(payment.provider_fees) if payment else "0.00"
