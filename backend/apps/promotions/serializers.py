from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
from rest_framework.reverse import reverse

from .models import Promotion


class PromotionSerializer(serializers.ModelSerializer):
    is_external_destination = serializers.SerializerMethodField()
    click_url = serializers.SerializerMethodField()

    class Meta:
        model = Promotion
        fields = (
            "id",
            "title",
            "slug",
            "description",
            "promotion_type",
            "image_url",
            "destination_url",
            "destination_path",
            "price",
            "currency",
            "status",
            "start_at",
            "end_at",
            "is_featured",
            "show_on_homepage",
            "show_on_offers",
            "view_count",
            "click_count",
            "is_external_destination",
            "click_url",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "view_count",
            "click_count",
            "is_external_destination",
            "click_url",
            "created_at",
            "updated_at",
        )

    def get_is_external_destination(self, obj):
        return bool(obj.destination_url)

    def get_click_url(self, obj):
        request = self.context.get("request")
        return reverse(
            "promotions:promotion-click",
            kwargs={"slug": obj.slug},
            request=request,
        )


class PromotionWriteSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(required=False, allow_blank=True)
    image_url = serializers.CharField(max_length=2048, required=False, allow_blank=True)
    destination_url = serializers.CharField(max_length=2048, required=False, allow_blank=True)
    destination_path = serializers.CharField(max_length=2048, required=False, allow_blank=True)
    price = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=0,
        required=False,
        allow_null=True,
    )
    start_at = serializers.DateTimeField(required=False, allow_null=True)
    end_at = serializers.DateTimeField(required=False, allow_null=True)

    class Meta:
        model = Promotion
        fields = (
            "title",
            "slug",
            "description",
            "promotion_type",
            "image_url",
            "destination_url",
            "destination_path",
            "price",
            "currency",
            "status",
            "start_at",
            "end_at",
            "is_featured",
            "show_on_homepage",
            "show_on_offers",
        )

    def validate_slug(self, value):
        if not value:
            return value
        queryset = Promotion.objects.filter(slug=value)
        if self.instance is not None:
            queryset = queryset.exclude(pk=self.instance.pk)
        if queryset.exists():
            raise serializers.ValidationError("This slug is already in use.")
        return value

    def validate_currency(self, value):
        normalized = value.upper()
        if len(normalized) != 3 or not normalized.isalpha():
            raise serializers.ValidationError("Enter a three-letter currency code.")
        return normalized

    def validate(self, attrs):
        instance = self.instance or Promotion()
        for field, value in attrs.items():
            setattr(instance, field, value)
        try:
            instance.clean()
        except DjangoValidationError as error:
            raise serializers.ValidationError(error.message_dict) from error
        return attrs


class PublicPromotionSerializer(serializers.ModelSerializer):
    is_external_destination = serializers.SerializerMethodField()
    click_url = serializers.SerializerMethodField()

    class Meta:
        model = Promotion
        fields = (
            "id",
            "title",
            "slug",
            "description",
            "promotion_type",
            "image_url",
            "price",
            "currency",
            "start_at",
            "end_at",
            "is_featured",
            "is_external_destination",
            "click_url",
        )
        read_only_fields = fields

    def get_is_external_destination(self, obj):
        return bool(obj.destination_url)

    def get_click_url(self, obj):
        request = self.context.get("request")
        return reverse(
            "promotions:promotion-click",
            kwargs={"slug": obj.slug},
            request=request,
        )
