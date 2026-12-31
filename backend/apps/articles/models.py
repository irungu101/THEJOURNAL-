from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.urls import reverse
from django.utils import timezone
from django.utils.text import slugify

from apps.accounts.models import User


class Category(models.Model):
    name = models.CharField(max_length=100, unique=True)
    slug = models.SlugField(max_length=100, unique=True)
    description = models.TextField(blank=True)
    display_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("display_order", "name")
        verbose_name = "Category"
        verbose_name_plural = "Categories"

    def __str__(self):
        return self.name

    def get_absolute_url(self):
        return reverse("articles:category-detail", kwargs={"slug": self.slug})


class Tag(models.Model):
    name = models.CharField(max_length=50, unique=True)
    slug = models.SlugField(max_length=50, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("name",)

    def __str__(self):
        return self.name


class ArticleQuerySet(models.QuerySet):
    def published(self):
        now = timezone.now()
        return self.filter(
            Q(status=Article.Status.PUBLISHED, published_at__lte=now)
            | Q(
                status=Article.Status.SCHEDULED,
                scheduled_at__isnull=False,
                scheduled_at__lte=now,
            )
        )

    def publicly_accessible(self):
        return self.published().exclude(status=Article.Status.ARCHIVED)

    def for_creator(self, user):
        from apps.accounts.permissions import is_publication_manager
        if is_publication_manager(user):
            return self
        if user.role == User.Role.CREATOR:
            return self.filter(author=user)
        return self.none()


class ArticleManager(models.Manager):
    def get_queryset(self):
        return ArticleQuerySet(self.model, using=self._db)

    def published(self):
        return self.get_queryset().published()

    def publicly_accessible(self):
        return self.get_queryset().publicly_accessible()

    def for_creator(self, user):
        return self.get_queryset().for_creator(user)


class Article(models.Model):
    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        SCHEDULED = "SCHEDULED", "Scheduled"
        PUBLISHED = "PUBLISHED", "Published"
        ARCHIVED = "ARCHIVED", "Archived"

    class AccessType(models.TextChoices):
        FREE = "FREE", "Free"
        PAID = "PAID", "Paid"
        REGISTERED = "REGISTERED", "Registered readers only"
        METERED_PREVIEW = "METERED_PREVIEW", "Free preview then paid"
        ONE_TIME_PURCHASE = "ONE_TIME_PURCHASE", "One-time purchase"
        MEMBERS_ONLY = "MEMBERS_ONLY", "Members only"
        MEMBER_OR_PURCHASE = "MEMBER_OR_PURCHASE", "Members or individual purchase"

    title = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, unique=True)
    subtitle = models.TextField(blank=True)
    content = models.JSONField(default=list, blank=True)
    featured_image_url = models.URLField(blank=True)
    image_caption = models.TextField(blank=True)
    image_attribution = models.TextField(blank=True)

    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="articles",
        limit_choices_to={"role__in": [User.Role.CREATOR, User.Role.ADMIN]},
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.PROTECT,
        related_name="articles",
    )
    tags = models.ManyToManyField(Tag, related_name="articles", blank=True)

    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.DRAFT,
        db_index=True,
    )
    access_type = models.CharField(
        max_length=20,
        choices=AccessType.choices,
        default=AccessType.FREE,
        db_index=True,
    )
    price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
    )
    currency = models.CharField(max_length=3, default="USD")
    access_duration_days = models.PositiveIntegerField(
        null=True,
        blank=True,
        help_text="Null means lifetime access.",
    )

    seo_title = models.CharField(max_length=255, blank=True)
    seo_description = models.TextField(blank=True)
    seo_image_url = models.CharField(max_length=500, blank=True, default="")

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)
    scheduled_at = models.DateTimeField(null=True, blank=True, db_index=True)
    published_at = models.DateTimeField(null=True, blank=True, db_index=True)

    is_featured = models.BooleanField(default=False, db_index=True)
    reading_time_minutes = models.PositiveIntegerField(default=0)

    preview_boundary = models.CharField(
        max_length=100,
        blank=True,
        help_text="Block ID or marker indicating where free preview ends",
    )
    required_membership_plan = models.ForeignKey(
        "memberships.MembershipPlan",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="required_articles",
        help_text="Optional specific plan that qualifies for membership access.",
    )

    objects = ArticleManager()

    class Meta:
        ordering = ("-published_at", "-created_at")
        indexes = [
            models.Index(fields=["status", "published_at"]),
            models.Index(fields=["status", "is_featured"]),
            models.Index(fields=["category", "status", "published_at"]),
        ]

    def __str__(self):
        return self.title

    def get_absolute_url(self):
        return reverse("articles:article-detail", kwargs={"slug": self.slug})

    def effective_status(self):
        if (
            self.status == Article.Status.SCHEDULED
            and self.scheduled_at is not None
            and self.scheduled_at <= timezone.now()
        ):
            return Article.Status.PUBLISHED
        return self.status

    def calculate_reading_time(self):
        import json

        word_count = 0
        for block in self.content:
            if isinstance(block, dict):
                text = block.get("text", "")
                word_count += len(text.split())
        return max(1, round(word_count / 200))

    def save(self, *args, **kwargs):
        if not self.slug:
            base_slug = slugify(self.title)
            slug = base_slug
            counter = 1
            while Article.objects.filter(slug=slug).exclude(pk=self.pk).exists():
                slug = f"{base_slug}-{counter}"
                counter += 1
            self.slug = slug

        if self.access_type == Article.AccessType.FREE:
            self.preview_boundary = ""

        if self.pk is not None:
            try:
                old = Article.objects.get(pk=self.pk)
                if old.status != Article.Status.PUBLISHED and self.status == Article.Status.PUBLISHED:
                    self.published_at = timezone.now()
                elif old.status == Article.Status.PUBLISHED and self.status != Article.Status.PUBLISHED:
                    self.published_at = None
            except Article.DoesNotExist:
                pass
        elif self.status == Article.Status.PUBLISHED:
            self.published_at = timezone.now()

        self.reading_time_minutes = self.calculate_reading_time()
        super().save(*args, **kwargs)

    def is_accessible_to(self, user):
        if user is None or not user.is_authenticated:
            user = None

        if self.effective_status() != Article.Status.PUBLISHED or self.status == Article.Status.ARCHIVED:
            from apps.accounts.permissions import is_publication_manager
            if is_publication_manager(user):
                return True
            if user and (
                user.role == User.Role.CREATOR and self.author_id == user.id
            ):
                return True
            if user:
                from apps.memberships.models import ArticlePurchase

                if ArticlePurchase.objects.filter(
                    reader=user,
                    article=self,
                    status=ArticlePurchase.Status.SUCCESSFUL,
                ).exists():
                    return True
            return False

        if self.access_type == Article.AccessType.FREE:
            return True

        # Non-free content is previewed unless the reader is entitled.
        if self.access_type != Article.AccessType.FREE:
            return True

        return False

    def has_full_content_access(self, user):
        if user is None or not user.is_authenticated:
            user = None

        if self.access_type == Article.AccessType.FREE:
            return True

        if user is None:
            return False

        from apps.accounts.permissions import is_publication_manager
        if is_publication_manager(user):
            return True

        if user.role == User.Role.CREATOR and self.author_id == user.id:
            return True

        if (
            self.access_type == Article.AccessType.REGISTERED
            and user.role == User.Role.READER
        ):
            return True

        if self.access_type != Article.AccessType.FREE:
            from apps.memberships.models import Entitlement

            entitlements = Entitlement.objects.filter(
                reader=user,
                status=Entitlement.Status.ACTIVE,
            ).select_related(
                "source_membership",
                "source_membership__plan",
                "source_purchase",
            )

            # Paid articles can be unlocked by a successful purchase.
            for entitlement in entitlements:
                    if (
                        entitlement.source_purchase_id
                        and entitlement.source_purchase.is_currently_successful()
                        and entitlement.source_purchase.article_id == self.id
                        and entitlement.is_active_at()
                    ):
                        return True

            # Paid articles can be unlocked by an active membership pass.
            for entitlement in entitlements:
                    membership = entitlement.source_membership
                    if (
                        membership
                        and membership.is_currently_active()
                        and entitlement.is_active_at()
                        and (
                            self.required_membership_plan_id is None
                            or membership.plan_id == self.required_membership_plan_id
                        )
                    ):
                        return True

        return False

    def get_visible_content(self, user):
        if user is None or not user.is_authenticated:
            user = None

        if self.access_type == Article.AccessType.FREE:
            return self.content

        if self.has_full_content_access(user):
            return self.content

        if user is None:
            if self.preview_boundary:
                preview_content = []
                for block in self.content:
                    preview_content.append(block)
                    if block.get("id") == self.preview_boundary:
                        break
                return preview_content
            return []

        from apps.accounts.permissions import is_publication_manager
        if is_publication_manager(user):
            return self.content

        if user.role == User.Role.CREATOR and self.author_id == user.id:
            return self.content

        if self.access_type == Article.AccessType.REGISTERED:
            if user.role == User.Role.READER:
                return self.content
            return []

        # For other locked types, no entitlement system yet - preview only
        if self.access_type != Article.AccessType.FREE:
            if self.preview_boundary:
                preview_content = []
                for block in self.content:
                    preview_content.append(block)
                    if block.get("id") == self.preview_boundary:
                        break
                return preview_content
            return []

        return []


class ArticleDailyView(models.Model):
    article = models.ForeignKey(
        Article,
        on_delete=models.CASCADE,
        related_name="daily_views",
    )
    date = models.DateField(db_index=True)
    view_count = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ("-date", "-id")
        constraints = [
            models.UniqueConstraint(
                fields=("article", "date"),
                name="unique_article_daily_view",
            )
        ]

    def __str__(self):
        return f"{self.article_id} on {self.date}: {self.view_count}"


class Bookmark(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="article_bookmarks",
    )
    article = models.ForeignKey(
        Article,
        on_delete=models.CASCADE,
        related_name="bookmarks",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at", "-pk")
        constraints = [
            models.UniqueConstraint(
                fields=("user", "article"),
                name="unique_bookmark_user_article",
            )
        ]

    def __str__(self):
        return f"{self.user_id} saved {self.article_id}"


class ArticleComment(models.Model):
    class Status(models.TextChoices):
        PUBLISHED = "PUBLISHED", "Published"
        HIDDEN = "HIDDEN", "Hidden"

    article = models.ForeignKey(
        Article,
        on_delete=models.CASCADE,
        related_name="comments",
    )
    parent = models.ForeignKey(
        "self",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="replies",
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="article_comments",
    )
    author_name = models.CharField(max_length=150, blank=True)
    content = models.TextField(max_length=4000)
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PUBLISHED,
        db_index=True,
    )
    moderated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="moderated_article_comments",
    )
    moderated_at = models.DateTimeField(null=True, blank=True)
    moderation_note = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "-pk")
        indexes = [
            models.Index(fields=("status", "created_at")),
            models.Index(fields=("article", "status", "created_at")),
        ]

    def __str__(self):
        return f"Comment on {self.article}"