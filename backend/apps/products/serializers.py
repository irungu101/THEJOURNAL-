import re
from urllib.parse import urlsplit

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import (
    Order,
    OrderItem,
    Product,
    ProductImage,
    ProductOrder,
    ProductVariant,
    PickupPoint,
    DeliveryArea,
    ShopCategory,
    ShopSettings,
)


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


class ProductVariantSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductVariant
        fields = ("id", "name", "value", "sku", "price_override", "stock_quantity", "position", "is_active")


class ProductImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductImage
        fields = ("id", "image_url", "alt_text", "position")


class ProductSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True, default="")
    category_slug = serializers.CharField(source="category.slug", read_only=True, default="")
    variants = ProductVariantSerializer(many=True, read_only=True)
    images = ProductImageSerializer(many=True, read_only=True)
    pickup_point_ids = serializers.PrimaryKeyRelatedField(
        source="pickup_points", many=True, queryset=PickupPoint.objects.all(), required=False
    )
    delivery_enabled = serializers.BooleanField(read_only=True)
    pickup_enabled = serializers.BooleanField(read_only=True)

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
            "status",
            "is_featured",
            "published_at",
            "category",
            "category_name",
            "category_slug",
            "sale_price",
            "compare_at_price",
            "sale_start_at",
            "sale_end_at",
            "pickup_point_ids",
            "pickup_enabled",
            "delivery_enabled",
            "variants",
            "images",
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
    category = serializers.PrimaryKeyRelatedField(
        queryset=ShopCategory.objects.all(), required=False, allow_null=True
    )
    sale_price = serializers.DecimalField(
        max_digits=10, decimal_places=2, required=False, allow_null=True
    )
    compare_at_price = serializers.DecimalField(
        max_digits=10, decimal_places=2, required=False, allow_null=True
    )
    sale_start_at = serializers.DateTimeField(required=False, allow_null=True)
    sale_end_at = serializers.DateTimeField(required=False, allow_null=True)
    pickup_enabled = serializers.BooleanField(required=False, default=True)
    delivery_enabled = serializers.BooleanField(required=False, default=True)
    pickup_point_ids = serializers.PrimaryKeyRelatedField(
        source="pickup_points",
        many=True,
        queryset=PickupPoint.objects.all(),
        required=False,
    )
    variants = ProductVariantSerializer(many=True, required=False)
    images = ProductImageSerializer(many=True, required=False)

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
            "sku",
            "availability",
            "status",
            "is_featured",
            "category",
            "sale_price",
            "compare_at_price",
            "sale_start_at",
            "sale_end_at",
            "pickup_enabled",
            "delivery_enabled",
            "pickup_point_ids",
            "variants",
            "images",
        )

    def create(self, validated_data):
        variants = validated_data.pop("variants", None)
        images = validated_data.pop("images", None)
        points = validated_data.pop("pickup_points", None)
        product = super().create(validated_data)
        self._sync_children(product, variants, images)
        if points is not None:
            product.pickup_points.set(points)
        return product

    def update(self, instance, validated_data):
        variants = validated_data.pop("variants", None)
        images = validated_data.pop("images", None)
        points = validated_data.pop("pickup_points", None)
        product = super().update(instance, validated_data)
        self._sync_children(product, variants, images)
        if points is not None:
            product.pickup_points.set(points)
        return product

    def _sync_children(self, product, variants, images):
        if variants is not None:
            product.variants.all().delete()
            for index, item in enumerate(variants):
                item = {k: v for k, v in item.items() if k != "id"}
                ProductVariant.objects.create(product=product, position=item.pop("position", index), **item)
        if images is not None:
            product.images.all().delete()
            for index, item in enumerate(images):
                item = {k: v for k, v in item.items() if k != "id"}
                ProductImage.objects.create(product=product, position=item.pop("position", index), **item)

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
            if field in ("variants", "images", "pickup_points"):
                continue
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
    category_name = serializers.CharField(source="category.name", read_only=True, default="")
    category_slug = serializers.CharField(source="category.slug", read_only=True, default="")
    variants = ProductVariantSerializer(many=True, read_only=True)
    images = ProductImageSerializer(many=True, read_only=True)
    pickup_point_ids = serializers.PrimaryKeyRelatedField(
        source="pickup_points", many=True, read_only=True
    )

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
            "category",
            "category_name",
            "category_slug",
            "sale_price",
            "compare_at_price",
            "sale_start_at",
            "sale_end_at",
            "pickup_point_ids",
            "variants",
            "images",
        )
        read_only_fields = fields


class ProductOrderSerializer(serializers.ModelSerializer):
    product_slug = serializers.CharField(source="product.slug", read_only=True)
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
            "payment_fees",
            "fulfilment_status",
            "purchased_at",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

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


class ShopCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ShopCategory
        fields = ("id", "name", "slug", "description", "display_order", "is_active", "created_at", "updated_at")
        read_only_fields = ("id", "slug", "created_at", "updated_at")

    def validate(self, attrs):
        instance = self.instance or ShopCategory()
        for field, value in attrs.items():
            setattr(instance, field, value)
        try:
            instance.clean()
        except DjangoValidationError as error:
            raise serializers.ValidationError(getattr(error, "message_dict", str(error))) from error
        return attrs


class ShopSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = ShopSettings
        fields = (
            "collection_address",
            "collection_hours",
            "instructions",
            "confirmation_time_message",
            "delivery_enabled",
            "delivery_fee",
            "free_delivery_threshold",
            "minimum_order",
            "low_stock_threshold",
            "updated_at",
        )
        read_only_fields = ("updated_at",)

    def validate(self, attrs):
        instance = self.instance or ShopSettings()
        for field, value in attrs.items():
            setattr(instance, field, value)
        try:
            instance.clean()
        except DjangoValidationError as error:
            raise serializers.ValidationError(
                getattr(error, "message_dict", str(error))
            ) from error
        return attrs


class ProductImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductImage
        fields = ("id", "image_url", "alt_text", "position")


class ProductVariantSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductVariant
        fields = ("id", "name", "value", "sku", "price_override", "stock_quantity", "position", "is_active")


class PublicProductSerializer(serializers.ModelSerializer):
    effective_price = serializers.SerializerMethodField()
    is_on_sale = serializers.SerializerMethodField()
    stock_available = serializers.SerializerMethodField()
    images = ProductImageSerializer(many=True, read_only=True)
    variants = ProductVariantSerializer(many=True, read_only=True)
    pickup_point_ids = serializers.PrimaryKeyRelatedField(
        source="pickup_points", many=True, read_only=True
    )
    category_slug = serializers.CharField(source="category.slug", read_only=True, default="")
    category_name = serializers.CharField(source="category.name", read_only=True, default="")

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
            "category",
            "category_slug",
            "category_name",
            "sale_price",
            "compare_at_price",
            "sale_start_at",
            "sale_end_at",
            "weight_notes",
            "pickup_enabled",
            "delivery_enabled",
            "pickup_point_ids",
            "effective_price",
            "is_on_sale",
            "stock_available",
            "images",
            "variants",
        )
        read_only_fields = fields

    def get_effective_price(self, obj):
        from apps.products.shop_services import effective_price

        return str(effective_price(obj))

    def get_is_on_sale(self, obj):
        from apps.products.shop_services import is_product_on_sale

        return is_product_on_sale(obj)

    def get_stock_available(self, obj):
        if hasattr(obj, "reserved_quantity_cached"):
            base = obj.stock_quantity if obj.stock_quantity is not None else 0
            return max(0, base - obj.reserved_quantity_cached)
        from apps.products.shop_services import stock_available

        return stock_available(product=obj)


class OrderItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderItem
        fields = (
            "id",
            "product",
            "product_name",
            "variant_name",
            "sku",
            "unit_price",
            "quantity",
            "line_total",
            "image_url",
        )
        read_only_fields = fields


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    fulfilment_method_display = serializers.CharField(
        source="get_fulfilment_method_display", read_only=True
    )
    collection_qr_url = serializers.SerializerMethodField()
    short_code_display = serializers.SerializerMethodField()

    def get_collection_qr_url(self, obj):
        return f"/api/v1/verify/{obj.collection_code}/qr/"

    def get_short_code_display(self, obj):
        from apps.core.codes import format_short_code

        return format_short_code(obj.short_code) if obj.short_code else obj.collection_code

    class Meta:
        model = Order
        fields = (
            "id",
            "order_number",
            "status",
            "status_display",
            "fulfilment_method",
            "fulfilment_method_display",
            "customer_name",
            "phone",
            "email",
            "note",
            "delivery_address",
            "delivery_city",
            "delivery_region",
            "pickup_point_name",
            "pickup_point_address",
            "pickup_point_hours",
            "pickup_point_phone",
            "delivery_area_name",
            "delivery_area_estimated_time",
            "delivery_area_fee",
            "subtotal",
            "delivery_fee",
            "total",
            "currency",
            "payment_reference",
            "collection_code",
            "short_code",
            "short_code_display",
            "collection_qr_url",
            "reservation_expires_at",
            "status_note",
            "owner_note",
            "paid_at",
            "confirmed_at",
            "ready_at",
            "completed_at",
            "refunded_at",
            "created_at",
            "updated_at",
            "items",
        )
        read_only_fields = fields


class OrderTransitionSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=Order.Status.choices)
    note = serializers.CharField(required=False, allow_blank=True, max_length=500)


class CollectOrderSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=40, trim_whitespace=True)


class OrderOwnerNoteSerializer(serializers.Serializer):
    owner_note = serializers.CharField(allow_blank=True, max_length=4000)


class PickupPointSerializer(serializers.ModelSerializer):
    product_ids = serializers.PrimaryKeyRelatedField(
        source="products", many=True, read_only=True
    )

    class Meta:
        model = PickupPoint
        fields = (
            "id",
            "name",
            "address",
            "phone",
            "map_url",
            "hours",
            "notes",
            "is_active",
            "display_order",
            "product_ids",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "product_ids", "created_at", "updated_at")

    def validate_name(self, value):
        if not (value or "").strip():
            raise serializers.ValidationError("Enter a name for this pickup point.")
        return value.strip()

    def validate_address(self, value):
        if not (value or "").strip():
            raise serializers.ValidationError("Enter the pickup address.")
        return value.strip()

    def validate_map_url(self, value):
        value = (value or "").strip()
        if value and not value.lower().startswith(("https://", "http://")):
            raise serializers.ValidationError("Enter a map link that starts with https://.")
        return value


class DeliveryAreaSerializer(serializers.ModelSerializer):
    class Meta:
        model = DeliveryArea
        fields = (
            "id",
            "name",
            "fee",
            "estimated_time",
            "is_active",
            "display_order",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_estimated_time(self, value):
        return (value or "").strip()[:120]

    def validate_name(self, value):
        if not (value or "").strip():
            raise serializers.ValidationError("Enter a name for this delivery area.")
        return value.strip()

    def validate_fee(self, value):
        from decimal import Decimal

        fee = Decimal(str(value))
        if fee < 0:
            raise serializers.ValidationError("Delivery fee cannot be negative.")
        if fee != fee.to_integral_value():
            raise serializers.ValidationError("Enter a whole number of shillings.")
        return fee
