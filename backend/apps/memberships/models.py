from django.conf import settings
from django.contrib.contenttypes.fields import GenericForeignKey
from django.contrib.contenttypes.models import ContentType
from django.db import models
from django.utils import timezone
from django.utils.text import slugify


class MembershipPlan(models.Model):
    class BillingInterval(models.TextChoices):
        MONTHLY = "MONTHLY", "Monthly"
        ANNUAL = "ANNUAL", "Annual"

    name = models.CharField(max_length=150)
    slug = models.SlugField(max_length=150, unique=True)
    description = models.TextField(blank=True)
    price = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="KES")
    duration_days = models.PositiveIntegerField(default=30)
    billing_interval = models.CharField(
        max_length=10,
        choices=BillingInterval.choices,
        default=BillingInterval.MONTHLY,
    )
    benefits = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("billing_interval", "price", "name")

    def save(self, *args, **kwargs):
        if not self.slug:
            base_slug = slugify(self.name)
            slug = base_slug
            counter = 1
            while MembershipPlan.objects.filter(slug=slug).exclude(pk=self.pk).exists():
                slug = f"{base_slug}-{counter}"
                counter += 1
            self.slug = slug
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class Membership(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        ACTIVE = "ACTIVE", "Active"
        CANCELLED = "CANCELLED", "Cancelled"
        EXPIRED = "EXPIRED", "Expired"
        FAILED = "FAILED", "Failed"
        REVOKED = "REVOKED", "Revoked"

    reader = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="memberships",
    )
    plan = models.ForeignKey(
        MembershipPlan,
        on_delete=models.PROTECT,
        related_name="memberships",
    )
    plan_name = models.CharField(max_length=150, blank=True)
    price_paid = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
    )
    duration_days = models.PositiveIntegerField(null=True, blank=True)
    paystack_reference = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        unique=True,
    )
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    start_date = models.DateTimeField(default=timezone.now)
    period_start = models.DateTimeField(null=True, blank=True)
    period_end = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="revoked_memberships",
    )
    revoke_reason = models.CharField(max_length=500, blank=True, default="")
    is_complimentary = models.BooleanField(default=False, db_index=True)
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="granted_memberships",
    )
    granted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("reader", "status", "period_end"), name="mem_reader_status_end"),
            models.Index(fields=("status", "period_end"), name="mem_status_period_end"),
        ]

    def is_currently_active(self, at=None):
        at = at or timezone.now()
        if self.status not in (self.Status.ACTIVE, self.Status.CANCELLED):
            return False
        if self.period_end is None:
            return False
        return self.period_start is None or self.period_start <= at <= self.period_end

    @property
    def starts_at(self):
        return self.period_start or self.start_date

    @starts_at.setter
    def starts_at(self, value):
        self.period_start = value
        if value is not None and self.start_date is None:
            self.start_date = value

    @property
    def expires_at(self):
        return self.period_end

    @expires_at.setter
    def expires_at(self, value):
        self.period_end = value

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        if self.pk:
            from .services import sync_membership_entitlement
            sync_membership_entitlement(self)

    def clean(self):
        super().clean()
        if self.status == self.Status.CANCELLED and not self.cancelled_at:
            raise models.ValidationError(
                {"cancelled_at": "Cancelled memberships must record cancellation date."}
            )

    def __str__(self):
        return f"{self.reader} - {self.plan}"


class ArticlePurchase(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        SUCCESSFUL = "SUCCESSFUL", "Successful"
        FAILED = "FAILED", "Failed"
        ABANDONED = "ABANDONED", "Abandoned"
        MISMATCH = "MISMATCH", "Amount mismatch"
        REFUNDED = "REFUNDED", "Refunded"
        REVOKED = "REVOKED", "Revoked"

    reader = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="article_purchases",
    )
    article = models.ForeignKey(
        "articles.Article",
        on_delete=models.PROTECT,
        related_name="purchases",
    )
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="KES")
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    transaction_reference = models.CharField(max_length=255, unique=True)
    purchased_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    is_complimentary = models.BooleanField(default=False, db_index=True)
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="granted_article_purchases",
    )
    granted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-purchased_at", "-created_at")
        indexes = [
            models.Index(fields=("reader", "created_at"), name="ap_reader_created"),
            models.Index(fields=("article", "status"), name="ap_article_status"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=("reader", "article"),
                condition=models.Q(status="SUCCESSFUL"),
                name="unique_successful_article_purchase",
            )
        ]

    @property
    def amount_paid(self):
        return self.amount

    def is_active_at(self, at=None):
        at = at or timezone.now()
        if self.status != self.Status.SUCCESSFUL:
            return False
        if self.expires_at is not None and self.expires_at <= at:
            return False
        return True

    def __str__(self):
        return f"{self.reader} purchased {self.article}"

    def is_currently_successful(self):
        if self.status != self.Status.SUCCESSFUL:
            return False
        if self.expires_at is not None and self.expires_at <= timezone.now():
            return False
        return not self.payment_transactions.filter(
            status__in=(
                PaymentTransaction.Status.REFUNDED,
                PaymentTransaction.Status.FAILED,
            )
        ).exists()

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        if self.pk:
            from .services import sync_article_purchase_entitlement
            sync_article_purchase_entitlement(self)


class PaymentTransaction(models.Model):
    class TransactionType(models.TextChoices):
        MEMBERSHIP_PURCHASE = "MEMBERSHIP_PURCHASE", "Membership purchase"
        ARTICLE_PURCHASE = "ARTICLE_PURCHASE", "Article purchase"
        PRODUCT_PURCHASE = "PRODUCT_PURCHASE", "Product purchase"
        EVENT_TICKET = "EVENT_TICKET", "Event ticket"
        REFUND = "REFUND", "Refund"
        OTHER = "OTHER", "Other"

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        SUCCESSFUL = "SUCCESSFUL", "Successful"
        FAILED = "FAILED", "Failed"
        ABANDONED = "ABANDONED", "Abandoned"
        MISMATCH = "MISMATCH", "Amount mismatch"
        REFUNDED = "REFUNDED", "Refunded"

    reader = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="payment_transactions",
    )
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="KES")
    transaction_type = models.CharField(
        max_length=20,
        choices=TransactionType.choices,
    )
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    internal_reference = models.CharField(max_length=255, unique=True)
    external_reference = models.CharField(max_length=255, blank=True, null=True, unique=True)
    metadata = models.JSONField(default=dict, blank=True)
    mismatch_reason = models.JSONField(default=dict, blank=True)
    related_membership = models.ForeignKey(
        Membership,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="payment_transactions",
    )
    related_purchase = models.ForeignKey(
        ArticlePurchase,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="payment_transactions",
    )
    related_membership_plan = models.ForeignKey(
        "MembershipPlan",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="payment_transactions",
    )
    related_article = models.ForeignKey(
        "articles.Article",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="payment_transactions",
    )
    related_product_order = models.ForeignKey(
        "products.ProductOrder",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="payment_transactions",
    )
    related_shop_order = models.ForeignKey(
        "products.Order",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="payment_transactions",
    )
    related_ticket_order = models.ForeignKey(
        "events.EventTicketOrder",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="payment_transactions",
    )
    provider_fees = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    refunded_at = models.DateTimeField(null=True, blank=True)
    receipt_code = models.CharField(
        max_length=64, unique=True, null=True, blank=True
    )
    receipt_code = models.CharField(
        max_length=64, unique=True, null=True, blank=True
    )
    short_code = models.CharField(
        max_length=12, unique=True, null=True, blank=True
    )
    verify_reason_code = models.CharField(max_length=40, blank=True, default="")
    verify_message = models.CharField(max_length=255, blank=True, default="")
    last_verify_at = models.DateTimeField(null=True, blank=True)
    verify_attempts = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("status", "created_at"), name="pay_status_created"),
            models.Index(fields=("reader", "created_at"), name="pay_reader_created"),
            models.Index(
                fields=("transaction_type", "status", "created_at"),
                name="pay_type_status_created",
            ),
        ]

    def save(self, *args, **kwargs):
        old_status = None
        if self.pk:
            old_status = type(self).objects.filter(pk=self.pk).values_list("status", flat=True).first()
        super().save(*args, **kwargs)
        if self.status in (self.Status.REFUNDED, self.Status.FAILED) and self.related_purchase_id:
            from .services import refund_article_purchase
            if self.status == self.Status.REFUNDED:
                refund_article_purchase(self.related_purchase)
            elif old_status != self.Status.FAILED:
                from .services import sync_article_purchase_entitlement
                purchase = self.related_purchase
                purchase.status = type(purchase).Status.FAILED
                purchase.save(update_fields=("status", "updated_at"))
                sync_article_purchase_entitlement(purchase)

    def __str__(self):
        return self.internal_reference


class Entitlement(models.Model):
    class Kind(models.TextChoices):
        MEMBERSHIP = "MEMBERSHIP", "Membership"
        ARTICLE_PURCHASE = "ARTICLE_PURCHASE", "Article purchase"
        PRODUCT = "PRODUCT", "Product"
        EVENT = "EVENT", "Event"

    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        EXPIRED = "EXPIRED", "Expired"
        REVOKED = "REVOKED", "Revoked"

    reader = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="entitlements",
    )
    kind = models.CharField(max_length=20, choices=Kind.choices)
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    source_membership = models.ForeignKey(
        Membership,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="entitlements",
    )
    source_purchase = models.ForeignKey(
        ArticlePurchase,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="entitlements",
    )
    source_transaction = models.ForeignKey(
        PaymentTransaction,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="entitlements",
    )
    content_type = models.ForeignKey(
        ContentType,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
    )
    object_id = models.PositiveIntegerField(null=True, blank=True)
    content_object = GenericForeignKey("content_type", "object_id")
    starts_at = models.DateTimeField(default=timezone.now)
    ends_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("reader", "status", "ends_at"), name="ent_reader_status_end"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=("reader", "source_membership"),
                condition=models.Q(source_membership__isnull=False),
                name="unique_membership_entitlement",
            ),
            models.UniqueConstraint(
                fields=("reader", "source_purchase"),
                condition=models.Q(source_purchase__isnull=False),
                name="unique_purchase_entitlement",
            ),
        ]

    def is_active_at(self, at=None):
        at = at or timezone.now()
        if self.status != self.Status.ACTIVE:
            return False
        if self.starts_at and self.starts_at > at:
            return False
        if self.ends_at and self.ends_at < at:
            return False
        if self.source_membership_id:
            membership = self.source_membership
            if not membership.is_currently_active(at):
                return False
        if self.source_purchase_id:
            purchase = self.source_purchase
            if not purchase.is_currently_successful():
                return False
        return True

# Compatibility alias for the pass-based membership purchase model.
MembershipPurchase = Membership


class PaymentRefund(models.Model):
    payment = models.ForeignKey(
        "PaymentTransaction",
        on_delete=models.CASCADE,
        related_name="refunds",
    )
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    note = models.TextField(blank=True)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="recorded_refunds",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at", "-pk")

    def clean(self):
        from django.core.exceptions import ValidationError

        if self.amount <= 0:
            raise ValidationError({"amount": "Refund amount must be more than zero."})
        if self.payment_id and self.amount > self.payment.amount:
            raise ValidationError({"amount": "Refund amount cannot exceed the payment amount."})


class PaymentAuditLog(models.Model):
    class Action(models.TextChoices):
        MANUAL_RESOLVE = "MANUAL_RESOLVE", "Manual resolve"

    payment = models.ForeignKey(
        PaymentTransaction,
        on_delete=models.CASCADE,
        related_name="audit_logs",
    )
    action = models.CharField(max_length=32, choices=Action.choices)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="payment_audit_logs",
    )
    reason = models.TextField(blank=True)
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at", "-pk")

    def __str__(self):
        return f"{self.action} for {self.payment_id}"
