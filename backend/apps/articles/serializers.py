import re
from decimal import Decimal
from urllib.parse import urlsplit

from django.utils import timezone
from django.contrib.auth import get_user_model
from rest_framework import serializers

from .models import Article, ArticleComment, Bookmark, Category, Tag
from apps.memberships.models import MembershipPlan
from apps.memberships.paystack import PaystackError, amount_to_paystack_subunits


PURCHASABLE_ACCESS_TYPES = {
    Article.AccessType.METERED_PREVIEW,
    Article.AccessType.ONE_TIME_PURCHASE,
    Article.AccessType.MEMBER_OR_PURCHASE,
}


class ArticleCoverImageField(serializers.CharField):
    def __init__(self, **kwargs):
        kwargs.setdefault("max_length", 200)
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
        return serializers.URLField(max_length=self.max_length).to_internal_value(value)


def validate_article_pricing(attrs, instance=None):
    access_type = attrs.get(
        "access_type",
        instance.access_type if instance else Article.AccessType.FREE,
    )
    price = attrs.get("price", instance.price if instance else None)
    currency = attrs.get("currency", instance.currency if instance else "KES")
    duration = attrs.get(
        "access_duration_days",
        instance.access_duration_days if instance else None,
    )

    if "access_duration_days" in attrs or instance is None:
        if duration not in (None, 7, 30, 90):
            raise serializers.ValidationError(
                {"access_duration_days": "Choose 7, 30, 90 days or lifetime access."}
            )

    if access_type in PURCHASABLE_ACCESS_TYPES:
        if price is None:
            raise serializers.ValidationError(
                {"price": "Set a price for articles that allow individual purchase."}
            )
        normalized_currency = currency.strip().upper()
        try:
            decimal_price = Decimal(str(price))
        except Exception:
            raise serializers.ValidationError(
                {"price": "Enter a valid price."}
            ) from None
        if normalized_currency == "KES":
            if decimal_price != decimal_price.to_integral_value():
                raise serializers.ValidationError(
                    {"price": "Enter a whole number of shillings, with no cents."}
                )
            if decimal_price < Decimal("10"):
                raise serializers.ValidationError(
                    {"price": "The minimum price is KES 10."}
                )
        try:
            amount_to_paystack_subunits(price, normalized_currency)
        except PaystackError:
            raise serializers.ValidationError(
                {
                    "price": (
                        "Enter a valid amount in a supported currency that meets "
                        "the payment provider's minimum."
                    )
                }
            ) from None
        attrs["currency"] = normalized_currency
        return attrs

    if "price" in attrs and attrs["price"] is not None:
        raise serializers.ValidationError(
            {"price": "A price is only available for access types that allow individual purchase."}
        )
    attrs["price"] = None
    attrs["access_duration_days"] = None
    return attrs


class ArticleAuthorSerializer(serializers.ModelSerializer):
    email = serializers.SerializerMethodField()

    class Meta:
        model = get_user_model()
        fields = ("id", "email", "display_name", "role", "created_at")
        read_only_fields = fields

    def get_email(self, obj):
        from apps.accounts.permissions import is_publication_manager

        request = self.context.get("request")
        user = request.user if request else None
        if user and user.is_authenticated and (
            user.pk == obj.pk or is_publication_manager(user)
        ):
            return obj.email
        return ""


class TagSerializer(serializers.ModelSerializer):
    class Meta:
        model = Tag
        fields = ("id", "name", "slug")
        read_only_fields = fields


class ArticleCategorySerializer(serializers.ModelSerializer):
    """Compact category representation embedded in article responses."""

    class Meta:
        model = Category
        fields = ("id", "name", "slug", "description")
        read_only_fields = fields


class CategorySerializer(serializers.ModelSerializer):
    article_count = serializers.SerializerMethodField()

    class Meta:
        model = Category
        fields = ("id", "name", "slug", "description", "display_order", "is_active", "article_count")
        read_only_fields = fields

    def get_article_count(self, obj):
        annotated_count = getattr(obj, "public_article_count", None)
        if annotated_count is not None:
            return annotated_count
        return obj.articles.publicly_accessible().count()


class ArticleListSerializer(serializers.ModelSerializer):
    author = ArticleAuthorSerializer(read_only=True)
    category = ArticleCategorySerializer(read_only=True)
    tags = TagSerializer(many=True, read_only=True)
    reading_time_minutes = serializers.IntegerField(read_only=True)
    status = serializers.SerializerMethodField()
    preview_text = serializers.SerializerMethodField()

    def get_status(self, obj):
        return obj.effective_status()

    def get_preview_text(self, obj):
        """Public preview text only, never paid content."""
        try:
            blocks = obj.get_visible_content(None)
        except Exception:
            blocks = []
        parts = []
        for block in blocks or []:
            if isinstance(block, dict) and block.get("type") == "paragraph":
                text = (block.get("text") or "").strip()
                if text:
                    parts.append(text)
            if len(parts) >= 2:
                break
        return " ".join(parts).strip()[:220]

    class Meta:
        model = Article
        fields = (
            "id",
            "slug",
            "title",
            "subtitle",
            "preview_text",
            "featured_image_url",
            "image_caption",
            "author",
            "category",
            "tags",
            "status",
            "access_type",
            "price",
            "currency",
            "published_at",
            "updated_at",
            "is_featured",
            "reading_time_minutes",
        )
        read_only_fields = fields


class BookmarkSerializer(serializers.ModelSerializer):
    article = ArticleListSerializer(read_only=True)

    class Meta:
        model = Bookmark
        fields = ("id", "article", "created_at")
        read_only_fields = fields


class ArticleDetailSerializer(serializers.ModelSerializer):
    author = ArticleAuthorSerializer(read_only=True)
    category = ArticleCategorySerializer(read_only=True)
    tags = TagSerializer(many=True, read_only=True)
    content = serializers.SerializerMethodField()
    has_full_content_access = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()
    toc = serializers.SerializerMethodField()
    prev_article = serializers.SerializerMethodField()
    next_article = serializers.SerializerMethodField()
    related = serializers.SerializerMethodField()

    def get_status(self, obj):
        return obj.effective_status()
    reading_time_minutes = serializers.IntegerField(read_only=True)
    required_membership_plan = serializers.SlugRelatedField(
        slug_field="slug",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = Article
        fields = (
            "id",
            "slug",
            "title",
            "subtitle",
            "content",
            "has_full_content_access",
            "featured_image_url",
            "image_caption",
            "image_attribution",
            "author",
            "category",
            "tags",
            "status",
            "access_type",
            "price",
            "currency",
            "access_duration_days",
            "seo_title",
            "seo_description",
            "seo_image_url",
            "published_at",
            "updated_at",
            "is_featured",
            "reading_time_minutes",
            "required_membership_plan",
            "toc",
            "prev_article",
            "next_article",
            "related",
        )
        read_only_fields = fields

    def get_toc(self, obj):
        """Headings from the visible content only, never from locked body."""
        request = self.context.get("request")
        user = request.user if request else None
        try:
            blocks = obj.get_visible_content(user) or []
        except Exception:
            blocks = []
        sections = []
        for index, block in enumerate(blocks):
            if not isinstance(block, dict) or block.get("type") != "heading":
                continue
            text = str(block.get("text") or "").strip()
            if not text:
                continue
            sections.append(
                {
                    "id": block.get("id") or f"section-{index}",
                    "text": text,
                }
            )
            if len(sections) >= 12:
                break
        return sections

    def _public_siblings(self, obj):
        if not obj.published_at:
            return []
        return list(
            Article.objects.publicly_accessible()
            .exclude(pk=obj.pk)
            .order_by("published_at", "pk")
            .values("slug", "title")
        )

    def get_prev_article(self, obj):
        if not obj.published_at:
            return None
        older = (
            Article.objects.publicly_accessible()
            .exclude(pk=obj.pk)
            .filter(published_at__lt=obj.published_at)
            .order_by("-published_at", "-pk")
            .values("slug", "title")
            .first()
        )
        return older

    def get_next_article(self, obj):
        if not obj.published_at:
            return None
        newer = (
            Article.objects.publicly_accessible()
            .exclude(pk=obj.pk)
            .filter(published_at__gt=obj.published_at)
            .order_by("published_at", "pk")
            .values("slug", "title")
            .first()
        )
        return newer

    def get_related(self, obj):
        if not obj.category_id:
            return []
        return list(
            Article.objects.publicly_accessible()
            .exclude(pk=obj.pk)
            .filter(category_id=obj.category_id)
            .order_by("-published_at", "-pk")[:3]
            .values("slug", "title")
        )

    def get_content(self, obj):
        request = self.context.get("request")
        user = request.user if request else None
        return obj.get_visible_content(user)

    def get_has_full_content_access(self, obj):
        request = self.context.get("request")
        user = request.user if request else None
        return obj.has_full_content_access(user)


class ArticleCreateSerializer(serializers.ModelSerializer):
    currency = serializers.CharField(max_length=3, required=False, default="KES")
    featured_image_url = ArticleCoverImageField(required=False, allow_blank=True)
    category = serializers.SlugRelatedField(
        queryset=Category.objects.filter(is_active=True),
        slug_field="slug",
    )
    tags = serializers.SlugRelatedField(
        queryset=Tag.objects.all(),
        slug_field="slug",
        many=True,
        required=False,
    )
    required_membership_plan = serializers.SlugRelatedField(
        queryset=MembershipPlan.objects.filter(is_active=True),
        slug_field="slug",
        required=False,
        allow_null=True,
    )

    class Meta:
        model = Article
        fields = (
            "id",
            "title",
            "slug",
            "subtitle",
            "content",
            "featured_image_url",
            "image_caption",
            "image_attribution",
            "category",
            "tags",
            "status",
            "access_type",
            "price",
            "currency",
            "access_duration_days",
            "seo_title",
            "seo_description",
            "seo_image_url",
            "scheduled_at",
            "is_featured",
            "preview_boundary",
            "required_membership_plan",
        )
        read_only_fields = ("id", "slug", "published_at")

    def validate(self, attrs):
        status = attrs.get("status", Article.Status.DRAFT)
        access_type = attrs.get("access_type", Article.AccessType.FREE)
        scheduled_at = attrs.get("scheduled_at")
        preview_boundary = attrs.get("preview_boundary", "")

        if status == Article.Status.SCHEDULED and not scheduled_at:
            raise serializers.ValidationError(
                {"scheduled_at": "Scheduled articles must have a publication date."}
            )

        if status in (Article.Status.PUBLISHED, Article.Status.SCHEDULED) and not attrs.get("content"):
            raise serializers.ValidationError(
                {"content": "Articles must have content before they are published or scheduled."}
            )

        if status == Article.Status.SCHEDULED and scheduled_at <= timezone.now():
            raise serializers.ValidationError(
                {"scheduled_at": "Choose a future publication date and time."}
            )

        if access_type != Article.AccessType.FREE and not preview_boundary:
            if access_type in (
                Article.AccessType.REGISTERED,
                Article.AccessType.METERED_PREVIEW,
                Article.AccessType.ONE_TIME_PURCHASE,
                Article.AccessType.MEMBERS_ONLY,
                Article.AccessType.MEMBER_OR_PURCHASE,
            ):
                raise serializers.ValidationError(
                    {"preview_boundary": "Preview boundary is required for locked content types."}
                )

        return validate_article_pricing(attrs)

    def create(self, validated_data):
        tags = validated_data.pop("tags", [])
        article = Article.objects.create(
            author=self.context["request"].user,
            **validated_data,
        )
        article.tags.set(tags)
        return article


class ArticleUpdateSerializer(serializers.ModelSerializer):
    currency = serializers.CharField(max_length=3, required=False)
    featured_image_url = ArticleCoverImageField(required=False, allow_blank=True)
    category = serializers.SlugRelatedField(
        queryset=Category.objects.filter(is_active=True),
        slug_field="slug",
        required=False,
    )
    tags = serializers.SlugRelatedField(
        queryset=Tag.objects.all(),
        slug_field="slug",
        many=True,
        required=False,
    )
    required_membership_plan = serializers.SlugRelatedField(
        queryset=MembershipPlan.objects.filter(is_active=True),
        slug_field="slug",
        required=False,
        allow_null=True,
    )

    class Meta:
        model = Article
        fields = (
            "title",
            "slug",
            "subtitle",
            "content",
            "featured_image_url",
            "image_caption",
            "image_attribution",
            "category",
            "tags",
            "status",
            "access_type",
            "price",
            "currency",
            "access_duration_days",
            "seo_title",
            "seo_description",
            "seo_image_url",
            "scheduled_at",
            "is_featured",
            "preview_boundary",
            "required_membership_plan",
        )
        read_only_fields = ("published_at",)

    def validate(self, attrs):
        instance = self.instance
        status = attrs.get("status", instance.status)
        access_type = attrs.get("access_type", instance.access_type)
        scheduled_at = attrs.get("scheduled_at", instance.scheduled_at)
        preview_boundary = attrs.get("preview_boundary", instance.preview_boundary)

        if status == Article.Status.SCHEDULED and not scheduled_at:
            raise serializers.ValidationError(
                {"scheduled_at": "Scheduled articles must have a publication date."}
            )

        if status in (Article.Status.PUBLISHED, Article.Status.SCHEDULED) and not attrs.get(
            "content",
            instance.content,
        ):
            raise serializers.ValidationError(
                {"content": "Articles must have content before they are published or scheduled."}
            )

        if status == Article.Status.SCHEDULED:
            if not scheduled_at:
                raise serializers.ValidationError(
                    {"scheduled_at": "Scheduled articles must have a publication date."}
                )
            if scheduled_at <= timezone.now():
                raise serializers.ValidationError(
                    {"scheduled_at": "Choose a future publication date and time."}
                )

        if access_type != Article.AccessType.FREE and not preview_boundary:
            if access_type in (
                Article.AccessType.REGISTERED,
                Article.AccessType.METERED_PREVIEW,
                Article.AccessType.ONE_TIME_PURCHASE,
                Article.AccessType.MEMBERS_ONLY,
                Article.AccessType.MEMBER_OR_PURCHASE,
            ):
                raise serializers.ValidationError(
                    {"preview_boundary": "Preview boundary is required for locked content types."}
                )

        return validate_article_pricing(attrs, instance)

    def update(self, instance, validated_data):
        tags = validated_data.pop("tags", None)

        if "status" in validated_data and validated_data["status"] == Article.Status.PUBLISHED:
            if instance.status != Article.Status.PUBLISHED:
                validated_data["published_at"] = timezone.now()
            elif instance.status == Article.Status.SCHEDULED and validated_data["status"] == Article.Status.PUBLISHED:
                pass
        elif "status" in validated_data and validated_data["status"] == Article.Status.SCHEDULED:
            if instance.status == Article.Status.PUBLISHED:
                validated_data["published_at"] = None

        for attr, value in validated_data.items():
            setattr(instance, attr, value)

        instance.save()

        if tags is not None:
            instance.tags.set(tags)

        return instance


class ArticleManageListSerializer(serializers.ModelSerializer):
    category = ArticleCategorySerializer(read_only=True)
    tags = TagSerializer(many=True, read_only=True)
    views = serializers.SerializerMethodField()

    class Meta:
        model = Article
        fields = (
            "id",
            "slug",
            "title",
            "subtitle",
            "category",
            "tags",
            "status",
            "access_type",
            "price",
            "currency",
            "published_at",
            "scheduled_at",
            "updated_at",
            "is_featured",
            "reading_time_minutes",
            "views",
        )
        read_only_fields = fields

    def get_views(self, obj):
        from datetime import timedelta
        from zoneinfo import ZoneInfo

        from django.db.models import Sum
        from django.utils import timezone

        since = timezone.localdate(timezone=ZoneInfo("Africa/Nairobi")) - timedelta(days=29)
        total = obj.daily_views.filter(date__gte=since).aggregate(
            total=Sum("view_count")
        )["total"]
        return int(total or 0)


class ArticleManageDetailSerializer(ArticleDetailSerializer):
    scheduled_at = serializers.DateTimeField(read_only=True, allow_null=True)
    preview_boundary = serializers.CharField(read_only=True, allow_blank=True)
    buyers_count = serializers.SerializerMethodField()
    total_earnings = serializers.SerializerMethodField()

    class Meta(ArticleDetailSerializer.Meta):
        fields = ArticleDetailSerializer.Meta.fields + (
            "scheduled_at",
            "preview_boundary",
            "buyers_count",
            "total_earnings",
        )
        read_only_fields = fields

    def _paid_purchases(self, obj):
        from apps.memberships.models import ArticlePurchase

        return ArticlePurchase.objects.filter(
            article=obj,
            status=ArticlePurchase.Status.SUCCESSFUL,
            is_complimentary=False,
            payment_transactions__status="SUCCESSFUL",
            payment_transactions__refunded_at__isnull=True,
        ).distinct()

    def get_buyers_count(self, obj):
        return self._paid_purchases(obj).values("reader_id").distinct().count()

    def get_total_earnings(self, obj):
        from django.db.models import Sum

        total = self._paid_purchases(obj).aggregate(total=Sum("amount"))["total"]
        return f"{(total or Decimal('0.00')):.2f}"


class ArticleCommentSerializer(serializers.ModelSerializer):
    parent_id = serializers.PrimaryKeyRelatedField(
        source="parent",
        queryset=ArticleComment.objects.select_related("article"),
        required=False,
        allow_null=True,
    )
    author_name = serializers.SerializerMethodField()

    class Meta:
        model = ArticleComment
        fields = (
            "id",
            "parent_id",
            "author_name",
            "content",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "author_name", "created_at", "updated_at")

    def get_author_name(self, comment):
        if comment.author_id:
            return comment.author.display_name or comment.author_name or "Reader"
        return comment.author_name or "Reader"

    def validate(self, attrs):
        parent = attrs.get("parent")
        if parent is None:
            return attrs

        article = self.context["article"]
        if parent.article_id != article.id:
            raise serializers.ValidationError(
                {"parent_id": "Choose a comment from this article."}
            )
        if parent.status != ArticleComment.Status.PUBLISHED:
            raise serializers.ValidationError(
                {"parent_id": "Replies can only be added to visible comments."}
            )
        if parent.parent_id is not None:
                        raise serializers.ValidationError(
                {"parent_id": "Replies can only be added to a top-level comment."}
            )
        return attrs


class CommunityDiscussionSerializer(serializers.ModelSerializer):
    author_name = serializers.SerializerMethodField()
    reply_count = serializers.IntegerField(read_only=True)
    article = serializers.SerializerMethodField()

    class Meta:
        model = ArticleComment
        fields = (
            "id",
            "author_name",
            "content",
            "created_at",
            "reply_count",
            "article",
        )
        read_only_fields = fields

    def get_author_name(self, comment):
        if comment.author_id:
            return comment.author.display_name or comment.author_name or "Reader"
        return comment.author_name or "Reader"

    def get_article(self, comment):
        article = comment.article
        return {
            "slug": article.slug,
            "title": article.title,
            "category": {
                "name": article.category.name,
                "slug": article.category.slug,
            },
        }
