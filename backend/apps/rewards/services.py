import secrets
import uuid
from decimal import Decimal

from django.core.cache import cache
from django.db import transaction
from django.db.models import Count, F, Max, Q, Sum
from django.utils import timezone

from apps.articles.models import Article
from apps.core.notifications import notify
from apps.memberships.models import ArticlePurchase, Membership, MembershipPlan
from .models import GiftCode, GiftCodeRedemption, RewardCreditUse, RewardGrant

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


class RewardError(ValueError):
    pass


class GiftCodeError(RewardError):
    pass


class CreditError(RewardError):
    pass


def _article_expiry(article, now):
    days = getattr(article, "access_duration_days", None)
    if days:
        return now + timezone.timedelta(days=days)
    return None


def _grant_pass(user, actor, *, plan=None, days=None, note="", reason=""):
    now = timezone.now()
    if days is None and plan is not None:
        days = plan.duration_days
    if not days or int(days) < 1 or int(days) > 3650:
        raise RewardError("Enter a pass length between 1 and 3650 days.")
    days = int(days)
    active = (
        Membership.objects.filter(
            reader=user,
            status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
            period_end__gt=now,
        )
        .order_by("-period_end")
        .first()
    )
    if active is not None:
        active.period_end = active.period_end + timezone.timedelta(days=days)
        active.is_complimentary = active.is_complimentary or plan is None or active.price_paid in (None, Decimal("0"))
        active.save(update_fields=["period_end", "is_complimentary", "updated_at"])
        membership = active
    else:
        chosen_plan = plan or MembershipPlan.objects.filter(is_active=True).order_by("price", "pk").first()
        if chosen_plan is None:
            chosen_plan = MembershipPlan.objects.create(
                name="Complimentary Pass",
                slug="complimentary-pass",
                price=Decimal("0"),
                currency="KES",
                duration_days=days,
                is_active=False,
            )
        membership = Membership.objects.create(
            reader=user,
            plan=chosen_plan,
            plan_name=chosen_plan.name,
            price_paid=Decimal("0"),
            duration_days=days,
            status=Membership.Status.ACTIVE,
            period_start=now,
            period_end=now + timezone.timedelta(days=days),
            is_complimentary=True,
            granted_by=actor,
            granted_at=now,
        )
    return RewardGrant.objects.create(
        user=user,
        kind=RewardGrant.Kind.PASS,
        plan=plan,
        membership=membership,
        pass_days=days,
        note=note,
        reason=reason,
        granted_by=actor,
    )


def _grant_articles(user, actor, article_ids, *, note="", reason=""):
    now = timezone.now()
    articles = list(Article.objects.filter(pk__in=article_ids))
    if not articles:
        raise RewardError("Choose at least one article.")
    grant = RewardGrant.objects.create(
        user=user, kind=RewardGrant.Kind.ARTICLES, note=note, reason=reason, granted_by=actor
    )
    for article in articles:
        exists = ArticlePurchase.objects.filter(
            reader=user, article=article, status=ArticlePurchase.Status.SUCCESSFUL
        ).exists()
        if exists:
            continue
        ArticlePurchase.objects.create(
            reader=user,
            article=article,
            amount=Decimal("0"),
            currency="KES",
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference=f"REWARD-{uuid.uuid4().hex[:26]}",
            purchased_at=now,
            expires_at=_article_expiry(article, now),
            is_complimentary=True,
            granted_by=actor,
            granted_at=now,
        )
    grant.articles.set(articles)
    return grant


def _grant_credits(user, actor, credits, *, expires_at=None, note="", reason=""):
    now = timezone.now()
    if not credits or int(credits) < 1 or int(credits) > 1000:
        raise RewardError("Enter between 1 and 1000 credits.")
    if expires_at is not None and expires_at <= now:
        raise RewardError("The expiry date must be in the future.")
    return RewardGrant.objects.create(
        user=user,
        kind=RewardGrant.Kind.CREDITS,
        credits_granted=int(credits),
        credits_remaining=int(credits),
        expires_at=expires_at,
        note=note,
        reason=reason,
        granted_by=actor,
    )


@transaction.atomic
def grant_reward(user, actor, kind, *, plan=None, days=None, article_ids=None, credits=0, expires_at=None, note="", reason=""):
    kind = str(kind or "").upper()
    note = (note or "")[:300]
    reason = (reason or "")[:300]
    if kind == RewardGrant.Kind.PASS:
        grant = _grant_pass(user, actor, plan=plan, days=days, note=note, reason=reason)
        message = f"You received a complimentary pass for {grant.pass_days} day{'s' if grant.pass_days != 1 else ''}."
    elif kind == RewardGrant.Kind.ARTICLES:
        grant = _grant_articles(user, actor, article_ids or [], note=note, reason=reason)
        message = "You received complimentary access to an article."
    elif kind == RewardGrant.Kind.CREDITS:
        grant = _grant_credits(user, actor, credits, expires_at=expires_at, note=note, reason=reason)
        message = f"You received {grant.credits_granted} article credit{'s' if grant.credits_granted != 1 else ''}."
    else:
        raise RewardError("Choose a valid reward type.")
    if note:
        message = f"{message} {note}"
    notify(user, "REWARD_RECEIVED", message, "/account?tab=rewards")
    return grant


@transaction.atomic
def revoke_grant(grant, actor=None):
    if grant.revoked_at is not None:
        return grant
    now = timezone.now()
    if grant.kind == RewardGrant.Kind.PASS and grant.membership_id:
        membership = Membership.objects.select_for_update().get(pk=grant.membership_id)
        if membership.is_complimentary and membership.period_end and membership.period_end > now:
            membership.period_end = now
            membership.save(update_fields=["period_end", "updated_at"])
    if grant.kind == RewardGrant.Kind.CREDITS:
        grant.credits_remaining = 0
    grant.revoked_at = now
    grant.save(update_fields=["credits_remaining", "revoked_at"])
    return grant


@transaction.atomic
def use_credit(user, article_id):
    now = timezone.now()
    article = Article.objects.filter(pk=article_id).first()
    if article is None:
        raise CreditError("Article not found.")
    if article.access_type in (Article.AccessType.FREE, Article.AccessType.REGISTERED):
        raise CreditError("This article does not need a credit.")
    if RewardCreditUse.objects.filter(user=user, article=article).exists():
        raise CreditError("You already used a credit for this article.")
    existing = ArticlePurchase.objects.filter(
        reader=user, article=article, status=ArticlePurchase.Status.SUCCESSFUL
    ).first()
    if existing and existing.is_active_at(now):
        raise CreditError("You already have access to this article.")
    active_pass = Membership.objects.filter(
        reader=user,
        status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
        period_end__gt=now,
    ).filter(Q(period_start__isnull=True) | Q(period_start__lte=now)).exists()
    if active_pass and article.access_type == Article.AccessType.MEMBERS_ONLY:
        raise CreditError("Your pass already includes this article.")
    grants = list(
        RewardGrant.objects.select_for_update()
        .filter(
            user=user,
            kind=RewardGrant.Kind.CREDITS,
            revoked_at__isnull=True,
            credits_remaining__gt=0,
        )
        .filter(Q(expires_at__isnull=True) | Q(expires_at__gt=now))
        .order_by(F("expires_at").asc(nulls_last=True), "created_at")
    )
    grant = grants[0] if grants else None
    if grant is None:
        raise CreditError("You have no article credits available right now.")
    grant.credits_remaining -= 1
    grant.save(update_fields=["credits_remaining"])
    RewardCreditUse.objects.create(grant=grant, user=user, article=article)
    if existing is not None:
        purchase = existing
        purchase.status = ArticlePurchase.Status.SUCCESSFUL
        purchase.purchased_at = now
        purchase.expires_at = _article_expiry(article, now)
        purchase.is_complimentary = True
        purchase.granted_by = grant.granted_by
        purchase.granted_at = now
        purchase.save()
    else:
        purchase = ArticlePurchase.objects.create(
            reader=user,
            article=article,
            amount=Decimal("0"),
            currency="KES",
            status=ArticlePurchase.Status.SUCCESSFUL,
            transaction_reference=f"CREDIT-{uuid.uuid4().hex[:26]}",
            purchased_at=now,
            expires_at=_article_expiry(article, now),
            is_complimentary=True,
            granted_by=grant.granted_by,
            granted_at=now,
        )
    return purchase


def generate_gift_code():
    for _attempt in range(30):
        raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(10))
        code = f"{raw[:4]}-{raw[4:8]}-{raw[8:]}"
        if not GiftCode.objects.filter(code__iexact=code).exists():
            return code
    raise RewardError("A gift code could not be generated. Please try again.")


@transaction.atomic
def create_gift_code(actor, kind, *, plan=None, days=None, credits=0, max_uses=1, expires_at=None, label="", custom_code=""):
    kind = str(kind or "").upper()
    custom_code = str(custom_code or "").strip().upper()
    if custom_code:
        import re

        if not re.match(r"^[A-Z0-9][A-Z0-9-]{2,23}$", custom_code):
            raise RewardError(
                "Use 3 to 24 letters, numbers or hyphens for a custom code."
            )
        if GiftCode.objects.filter(code__iexact=custom_code).exists():
            raise RewardError("That gift code is already in use. Choose another.")
    if kind not in (GiftCode.Kind.PASS, GiftCode.Kind.CREDITS):
        raise RewardError("Choose a gift code type.")
    if kind == GiftCode.Kind.PASS and days is None and plan is not None:
        days = plan.duration_days
    if kind == GiftCode.Kind.PASS and (not days or int(days) < 1 or int(days) > 3650):
        raise RewardError("Enter a pass length between 1 and 3650 days.")
    if kind == GiftCode.Kind.CREDITS and (not credits or int(credits) < 1 or int(credits) > 1000):
        raise RewardError("Enter between 1 and 1000 credits.")
    try:
        max_uses = int(max_uses)
    except (TypeError, ValueError):
        raise RewardError("Enter how many times the code can be used.")
    if max_uses < 1 or max_uses > 100000:
        raise RewardError("Usage limit must be between 1 and 100000.")
    if expires_at is not None and expires_at <= timezone.now():
        raise RewardError("The expiry date must be in the future.")
    return GiftCode.objects.create(
        code=custom_code or generate_gift_code(),
        kind=kind,
        plan=plan,
        pass_days=int(days) if kind == GiftCode.Kind.PASS and days else None,
        credits=int(credits) if kind == GiftCode.Kind.CREDITS else 0,
        max_uses=max_uses,
        expires_at=expires_at,
        label=(label or "")[:120],
        created_by=actor,
    )


def redeem_gift_code(user, raw_code):
    from django.conf import settings

    key = f"gift_redeem:{user.id}"
    if settings.REWARD_REDEEM_PER_HOUR:
        attempts = cache.get(key, 0)
        if attempts >= settings.REWARD_REDEEM_PER_HOUR:
            raise GiftCodeError("Too many code attempts. Please wait a little before trying again.")
        cache.set(key, attempts + 1, timeout=3600)
    code_value = str(raw_code or "").strip().upper()
    if not code_value:
        raise GiftCodeError("Enter a gift code.")
    now = timezone.now()
    with transaction.atomic():
        code = GiftCode.objects.select_for_update().filter(code__iexact=code_value).first()
        if code is None:
            raise GiftCodeError("That gift code was not found. Check the code and try again.")
        if not code.is_active:
            raise GiftCodeError("This gift code is no longer active.")
        if code.expires_at is not None and code.expires_at <= now:
            raise GiftCodeError("This gift code has expired.")
        if GiftCodeRedemption.objects.filter(code=code, user=user).exists():
            raise GiftCodeError("You have already used this gift code.")
        if code.used_count >= code.max_uses:
            raise GiftCodeError("This gift code has reached its usage limit.")
        code.used_count += 1
        code.save(update_fields=["used_count"])
        reason = f"Gift code {code.code}"
        if code.kind == GiftCode.Kind.PASS:
            grant = _grant_pass(user, None, plan=code.plan, days=code.pass_days, note=code.label, reason=reason)
        else:
            grant = _grant_credits(user, None, code.credits, expires_at=None, note=code.label, reason=reason)
        GiftCodeRedemption.objects.create(code=code, user=user, grant=grant)
    notify(
        user,
        "REWARD_RECEIVED",
        "Your gift code was redeemed. Your reward is ready.",
        "/account?tab=rewards",
    )
    return grant


def value_given_away():
    """Estimate of complimentary value at list prices (never revenue)."""
    total = Decimal("0")
    now = timezone.now()
    grants = RewardGrant.objects.filter(kind=RewardGrant.Kind.PASS, revoked_at__isnull=True).select_related("plan", "membership")
    for grant in grants:
        days = grant.pass_days or 0
        price = grant.plan.price if grant.plan_id and grant.plan else Decimal("0")
        if price and grant.plan and grant.plan.duration_days:
            total += (price * Decimal(days) / Decimal(grant.plan.duration_days)).quantize(Decimal("0.01"))
        elif price:
            total += price
    free_purchases = ArticlePurchase.objects.filter(
        status=ArticlePurchase.Status.SUCCESSFUL, is_complimentary=True
    ).select_related("article")
    paid_prices = list(
        ArticlePurchase.objects.filter(status=ArticlePurchase.Status.SUCCESSFUL, is_complimentary=False).values_list(
            "article_id", "article__price"
        )
    )
    price_by_article = {article_id: price for article_id, price in paid_prices}
    for purchase in free_purchases:
        if purchase.transaction_reference.startswith("CREDIT-"):
            continue
        total += purchase.article.price or Decimal("0")
    remaining_credits = sum(
        RewardGrant.objects.filter(
            kind=RewardGrant.Kind.CREDITS, revoked_at__isnull=True, credits_remaining__gt=0
        )
        .filter(Q(expires_at__isnull=True) | Q(expires_at__gt=now))
        .values_list("credits_remaining", flat=True)
    )
    avg_price = (
        ArticlePurchase.objects.filter(status=ArticlePurchase.Status.SUCCESSFUL, is_complimentary=False).aggregate(
            avg=Sum("amount")
        )["avg"]
        or Decimal("0")
    )
    if remaining_credits and avg_price:
        total += (Decimal(avg_price) * Decimal(remaining_credits) / Decimal(max(1, ArticlePurchase.objects.filter(status=ArticlePurchase.Status.SUCCESSFUL, is_complimentary=False).count()))).quantize(Decimal("0.01"))
    del price_by_article
    return total.quantize(Decimal("0.01"))


def _period_start(period):
    now = timezone.now()
    period = (period or "all").lower()
    if period == "month":
        from zoneinfo import ZoneInfo

        local = now.astimezone(ZoneInfo("Africa/Nairobi"))
        start_local = local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        return start_local.astimezone(now.tzinfo)
    if period == "30d":
        return now - timezone.timedelta(days=30)
    return None


def top_members(period="month"):
    from django.contrib.auth import get_user_model
    from apps.community.models import CommunityMessage, MessageReaction

    User = get_user_model()
    start = _period_start(period)
    message_filter = {"deleted_at__isnull": True}
    reaction_filter = {"message__deleted_at__isnull": True}
    purchase_filter = {"status": ArticlePurchase.Status.SUCCESSFUL}
    if start is not None:
        message_filter["created_at__gte"] = start
        reaction_filter["created_at__gte"] = start
        purchase_filter["purchased_at__gte"] = start
    message_counts = dict(
        CommunityMessage.objects.filter(**message_filter)
        .exclude(author__isnull=True)
        .values("author_id")
        .annotate(total=Count("id"))
        .values_list("author_id", "total")
    )
    reaction_counts = dict(
        MessageReaction.objects.filter(**reaction_filter)
        .exclude(message__author__isnull=True)
        .values("message__author_id")
        .annotate(total=Count("id"))
        .values_list("message__author_id", "total")
    )
    purchase_rows = {
        row["reader_id"]: row
        for row in ArticlePurchase.objects.filter(**purchase_filter)
        .values("reader_id")
        .annotate(count=Count("id"), spent=Sum("amount"))
    }
    membership_spend = dict(
        Membership.objects.filter(status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED), is_complimentary=False)
        .exclude(price_paid__isnull=True)
        .values("reader_id")
        .annotate(spent=Sum("price_paid"))
        .values_list("reader_id", "spent")
    )
    last_rewards = dict(
        RewardGrant.objects.values("user_id").annotate(last=Max("created_at")).values_list("user_id", "last")
    )
    user_ids = set(message_counts) | set(reaction_counts) | set(purchase_rows) | set(membership_spend)
    users = {user.id: user for user in User.objects.filter(id__in=user_ids)}
    rows = []
    for user_id in user_ids:
        user = users.get(user_id)
        if user is None:
            continue
        row = purchase_rows.get(user_id, {})
        spent = (row.get("spent") or Decimal("0")) + (membership_spend.get(user_id) or Decimal("0"))
        rows.append(
            {
                "user_id": user_id,
                "username": user.username or user.display_name,
                "display_name": user.username or user.display_name or user.email,
                "email": user.email,
                "messages": message_counts.get(user_id, 0),
                "reactions_received": reaction_counts.get(user_id, 0),
                "articles_bought": row.get("count", 0),
                "total_spent": str(spent.quantize(Decimal("0.01"))),
                "member_since": user.created_at,
                "last_reward_date": last_rewards.get(user_id),
            }
        )
    rows.sort(key=lambda item: (-item["messages"], -Decimal(item["total_spent"]), item["display_name"].lower()))
    return rows[:25]
