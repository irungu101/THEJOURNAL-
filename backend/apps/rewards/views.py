from django.contrib.auth import get_user_model
from django.utils.dateparse import parse_datetime
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import HasConfirmedUsername, IsPublicationOwnerOrSuperuser
from apps.articles.models import Article
from apps.memberships.models import Membership, MembershipPlan
from apps.core.query_params import clean_search
from .models import GiftCode, RewardGrant
from .services import (
    CreditError,
    GiftCodeError,
    RewardError,
    create_gift_code,
    grant_reward,
    redeem_gift_code,
    revoke_grant,
    top_members,
    use_credit,
)


def _parse_dt(value):
    if not value:
        return None
    from django.utils import timezone

    parsed = parse_datetime(str(value))
    if parsed is None:
        raise RewardError("Enter a valid date and time.")
    if timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed, timezone.utc)
    return parsed


def _grant_status(grant, now=None):
    from django.utils import timezone

    now = now or timezone.now()
    if grant.revoked_at is not None:
        return "REVOKED"
    if grant.kind == RewardGrant.Kind.CREDITS:
        if grant.credits_remaining <= 0:
            return "USED_UP"
        if grant.expires_at is not None and grant.expires_at <= now:
            return "EXPIRED"
        return "ACTIVE"
    if grant.kind == RewardGrant.Kind.PASS:
        membership = grant.membership if grant.membership_id else None
        if membership is not None:
            if membership.status in (Membership.Status.ACTIVE, Membership.Status.CANCELLED) and (
                membership.period_end is None or membership.period_end > now
            ):
                return "ACTIVE"
            return "EXPIRED"
        if grant.expires_at is not None and grant.expires_at <= now:
            return "EXPIRED"
        return "ACTIVE"
    if grant.expires_at is not None and grant.expires_at <= now:
        return "EXPIRED"
    return "ACTIVE"


def _grant_payload(grant):
    return {
        "id": grant.id,
        "kind": grant.kind,
        "status": _grant_status(grant),
        "pass_days": grant.pass_days,
        "plan": grant.plan.name if grant.plan_id and grant.plan else None,
        "articles": [{"id": article.id, "title": article.title, "slug": article.slug} for article in grant.articles.all()],
        "credits_granted": grant.credits_granted,
        "credits_remaining": grant.credits_remaining,
        "expires_at": grant.expires_at,
        "note": grant.note,
        "reason": grant.reason,
        "granted_by": (
            f"@{grant.granted_by.username}"
            if grant.granted_by_id and grant.granted_by and grant.granted_by.username
            else (grant.granted_by.email if grant.granted_by_id and grant.granted_by else "Gift code")
        ),
        "created_at": grant.created_at,
        "revoked_at": grant.revoked_at,
    }


class OwnerGrantView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        grants = RewardGrant.objects.select_related("user", "plan", "granted_by", "membership").prefetch_related("articles")
        user_id = request.query_params.get("user")
        if user_id:
            grants = grants.filter(user_id=user_id)
        return Response(
            {
                "results": [
                    {
                        **_grant_payload(grant),
                        "user_id": grant.user_id,
                        "user_username": grant.user.username,
                        "user_display_name": grant.user.display_name,
                        "user_email": grant.user.email,
                    }
                    for grant in grants[:100]
                ]
            }
        )

    def post(self, request):
        data = request.data
        User = get_user_model()
        raw_user_ids = list(data.get("user_ids") or [])
        if data.get("user_id"):
            raw_user_ids.append(data["user_id"])
        try:
            target_ids = set(int(value) for value in raw_user_ids)
        except (TypeError, ValueError):
            return Response({"detail": "Choose valid members."}, status=400)
        usernames = data.get("usernames") or []
        if isinstance(usernames, str):
            usernames = [
                part.strip().lstrip("@")
                for part in usernames.replace("\n", ",").split(",")
                if part.strip()
            ]
        if isinstance(usernames, list):
            usernames = [str(part).strip().lstrip("@") for part in usernames if str(part).strip()]
        if usernames:
            found = {
                user.username_normalized: user
                for user in User.objects.exclude(username_normalized__isnull=True)
            }
            missing = [name for name in usernames if name.lower() not in found]
            if missing:
                return Response(
                    {"detail": f"No reader account for: {', '.join('@' + name for name in missing)}."},
                    status=400,
                )
            target_ids.update(found[name.lower()].id for name in usernames)
        emails = data.get("emails") or []
        if isinstance(emails, str):
            emails = [part.strip() for part in emails.replace("\n", ",").split(",") if part.strip()]
        if emails:
            found = {user.email.lower(): user for user in User.objects.all()}
            missing = [email for email in emails if email.lower() not in found]
            if missing:
                return Response({"detail": f"No reader account for: {', '.join(missing)}."}, status=400)
            target_ids.update(found[email.lower()].id for email in emails)
        users = list(User.objects.filter(pk__in=target_ids))
        if not users:
            return Response({"detail": "Choose at least one reader."}, status=400)
        plan = None
        if data.get("plan_id"):
            plan = MembershipPlan.objects.filter(pk=data["plan_id"]).first()
            if plan is None:
                return Response({"detail": "Choose a valid pass plan."}, status=400)
        article_ids = data.get("article_ids") or []
        try:
            expires_at = _parse_dt(data.get("expires_at"))
            grants = []
            for user in users:
                grants.append(
                    grant_reward(
                        user,
                        request.user,
                        data.get("kind"),
                        plan=plan,
                        days=data.get("days") or None,
                        article_ids=article_ids,
                        credits=data.get("credits") or 0,
                        expires_at=expires_at,
                        note=data.get("note", ""),
                        reason=data.get("reason", ""),
                    )
                )
        except RewardError as error:
            return Response({"detail": str(error)}, status=400)
        return Response({"results": [_grant_payload(grant) for grant in grants]}, status=201)


class OwnerGrantRevokeView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def post(self, request, pk):
        grant = RewardGrant.objects.filter(pk=pk).first()
        if grant is None:
            return Response({"detail": "Reward not found."}, status=404)
        revoke_grant(grant, request.user)
        grant.refresh_from_db()
        return Response(_grant_payload(grant))


class OwnerReadersView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    ALLOWED_FILTERS = ("all", "not_rewarded", "rewarded", "members_only")

    def get(self, request):
        from decimal import Decimal
        from django.db.models import Count, Max, Q, Sum
        from django.utils import timezone
        from apps.memberships.models import ArticlePurchase
        from apps.community.models import CommunityMessage

        filter_key = (request.query_params.get("filter") or "all").strip().lower()
        if filter_key not in self.ALLOWED_FILTERS:
            return Response(
                {"detail": "Choose all, not yet rewarded, rewarded, or members only."},
                status=400,
            )
        search = clean_search(request, strip_at=True, lower=True)
        now = timezone.now()
        user_model = get_user_model()
        users = list(
            user_model.objects.filter(role=getattr(user_model, "Role", user_model).READER)
            .order_by("-created_at", "-pk")
        )
        user_ids = [user.id for user in users]
        message_counts = dict(
            CommunityMessage.objects.filter(author_id__in=user_ids, deleted_at__isnull=True)
            .values("author_id")
            .annotate(total=Count("id"))
            .values_list("author_id", "total")
        )
        purchase_rows = {
            row["reader_id"]: row
            for row in ArticlePurchase.objects.filter(
                reader_id__in=user_ids, status=ArticlePurchase.Status.SUCCESSFUL
            )
            .values("reader_id")
            .annotate(count=Count("id"), spent=Sum("amount"))
        }
        membership_spend = dict(
            Membership.objects.filter(
                reader_id__in=user_ids,
                status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                is_complimentary=False,
            )
            .exclude(price_paid__isnull=True)
            .values("reader_id")
            .annotate(spent=Sum("price_paid"))
            .values_list("reader_id", "spent")
        )
        member_ids = set(
            Membership.objects.filter(
                reader_id__in=user_ids,
                status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                period_end__gt=now,
            )
            .filter(Q(period_start__isnull=True) | Q(period_start__lte=now))
            .values_list("reader_id", flat=True)
        )
        latest_grants = {}
        for grant in RewardGrant.objects.filter(user_id__in=user_ids).select_related("membership", "plan").order_by("-created_at", "-pk"):
            latest_grants.setdefault(grant.user_id, grant)
        rows = []
        for user in users:
            label = user.username or user.display_name or user.email
            grant = latest_grants.get(user.id)
            last_reward = grant.created_at if grant else None
            days_since = int((now - last_reward).total_seconds() // 86400) if last_reward else None
            purchase = purchase_rows.get(user.id, {})
            spent = (purchase.get("spent") or Decimal("0")) + (membership_spend.get(user.id) or Decimal("0"))
            rewarded = grant is not None
            is_member = user.id in member_ids
            if filter_key == "not_rewarded" and rewarded:
                continue
            if filter_key == "rewarded" and not rewarded:
                continue
            if filter_key == "members_only" and not is_member:
                continue
            haystack = " ".join(filter(None, [user.username, user.display_name, user.email])).lower()
            if search and search not in haystack:
                continue
            rows.append(
                {
                    "user_id": user.id,
                    "username": user.username or "",
                    "display_name": user.display_name or label,
                    "email": user.email,
                    "rewarded": rewarded,
                    "last_reward_date": last_reward,
                    "last_reward_kind": grant.kind if grant else None,
                    "last_reward_label": self._reward_label(grant) if grant else "",
                    "days_since_last_reward": days_since,
                    "recent_reward": bool(days_since is not None and days_since < 30),
                    "is_member": is_member,
                    "messages": message_counts.get(user.id, 0),
                    "articles_bought": purchase.get("count", 0),
                    "total_spent": str(spent.quantize(Decimal("0.01"))),
                    "member_since": user.created_at,
                }
            )
        rows.sort(
            key=lambda row: (
                row["last_reward_date"] is None,
                -(row["last_reward_date"].timestamp() if row["last_reward_date"] else 0),
                (row["display_name"] or "").lower(),
            )
        )
        return Response({"results": rows[:500], "count": len(rows), "filter": filter_key})

    @staticmethod
    def _reward_label(grant):
        if grant.kind == RewardGrant.Kind.PASS:
            return f"{grant.pass_days or 0} membership day{'s' if (grant.pass_days or 0) != 1 else ''}"
        if grant.kind == RewardGrant.Kind.CREDITS:
            return f"{grant.credits_granted} free article{'s' if grant.credits_granted != 1 else ''}"
        return "Free article access"


class OwnerGiftCodeView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        codes = GiftCode.objects.select_related("plan")
        return Response(
            {
                "results": [
                    {
                        "id": code.id,
                        "code": code.code,
                        "kind": code.kind,
                        "plan": code.plan.name if code.plan_id and code.plan else None,
                        "pass_days": code.pass_days,
                        "credits": code.credits,
                        "max_uses": code.max_uses,
                        "used_count": code.used_count,
                        "expires_at": code.expires_at,
                        "label": code.label,
                        "is_active": code.is_active,
                        "created_at": code.created_at,
                    }
                    for code in codes[:200]
                ]
            }
        )

    def post(self, request):
        data = request.data
        plan = None
        if data.get("plan_id"):
            plan = MembershipPlan.objects.filter(pk=data["plan_id"]).first()
            if plan is None:
                return Response({"detail": "Choose a valid pass plan."}, status=400)
        try:
            code = create_gift_code(
                request.user,
                data.get("kind"),
                plan=plan,
                days=data.get("days") or None,
                credits=data.get("credits") or 0,
                max_uses=data.get("max_uses") or 1,
                expires_at=_parse_dt(data.get("expires_at")),
                label=                data.get("label", ""),
                custom_code=data.get("custom_code") or data.get("code") or "",
            )
        except RewardError as error:
            return Response({"detail": str(error)}, status=400)
        return Response(
            {
                "id": code.id,
                "code": code.code,
                "kind": code.kind,
                "pass_days": code.pass_days,
                "credits": code.credits,
                "max_uses": code.max_uses,
                "used_count": code.used_count,
                "expires_at": code.expires_at,
                "label": code.label,
                "is_active": code.is_active,
            },
            status=201,
        )


class OwnerGiftCodeDetailView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def patch(self, request, pk):
        code = GiftCode.objects.filter(pk=pk).first()
        if code is None:
            return Response({"detail": "Gift code not found."}, status=404)
        if "is_active" in request.data:
            code.is_active = bool(request.data["is_active"])
            code.save(update_fields=["is_active"])
        return Response({"id": code.id, "is_active": code.is_active})


class OwnerTopMembersView(APIView):
    permission_classes = (IsPublicationOwnerOrSuperuser,)

    def get(self, request):
        period = request.query_params.get("period", "month")
        if period not in ("month", "30d", "all"):
            return Response({"detail": "Choose this month, last 30 days, or all time."}, status=400)
        return Response({"period": period, "results": top_members(period)})


class MyRewardsView(APIView):
    permission_classes = (IsAuthenticated, HasConfirmedUsername)

    def get(self, request):
        from django.db.models import Q
        from django.utils import timezone

        user = request.user
        now = timezone.now()
        active_pass = (
            Membership.objects.filter(
                reader=user,
                status__in=(Membership.Status.ACTIVE, Membership.Status.CANCELLED),
                period_end__gt=now,
            )
            .order_by("-period_end")
            .first()
        )
        grants = RewardGrant.objects.filter(user=user).prefetch_related("articles").select_related("plan", "membership")
        credit_grants = grants.filter(
            kind=RewardGrant.Kind.CREDITS, revoked_at__isnull=True, credits_remaining__gt=0
        ).filter(Q(expires_at__isnull=True) | Q(expires_at__gt=now)).order_by("expires_at")
        credit_balance = sum(grant.credits_remaining for grant in credit_grants)
        next_expiry = next((grant.expires_at for grant in credit_grants if grant.expires_at), None)
        pass_days_granted = sum(
            grant.pass_days or 0 for grant in grants.filter(kind=RewardGrant.Kind.PASS, revoked_at__isnull=True)
        )
        return Response(
            {
                "pass_days_granted": pass_days_granted,
                "active_pass_expires_at": active_pass.period_end if active_pass else None,
                "active_pass_complimentary": bool(active_pass and active_pass.is_complimentary),
                "credit_balance": credit_balance,
                "credit_expires_at": next_expiry,
                "history": [
                    {
                        "id": grant.id,
                        "kind": grant.kind,
                        "status": _grant_status(grant, now),
                        "pass_days": grant.pass_days,
                        "plan": grant.plan.name if grant.plan_id and grant.plan else None,
                        "articles": [article.title for article in grant.articles.all()],
                        "credits_granted": grant.credits_granted,
                        "credits_remaining": grant.credits_remaining,
                        "expires_at": grant.expires_at,
                        "note": grant.note,
                        "created_at": grant.created_at,
                        "revoked_at": grant.revoked_at,
                    }
                    for grant in grants[:100]
                ],
                "credit_uses": [
                    {
                        "article_title": use.article.title,
                        "article_slug": use.article.slug,
                        "used_at": use.created_at,
                    }
                    for use in user.reward_credit_uses.select_related("article")[:100]
                ],
            }
        )


class RedeemGiftCodeView(APIView):
    permission_classes = (IsAuthenticated, HasConfirmedUsername)

    def post(self, request):
        try:
            grant = redeem_gift_code(request.user, request.data.get("code", ""))
        except GiftCodeError as error:
            return Response({"detail": str(error)}, status=400)
        except RewardError as error:
            return Response({"detail": str(error)}, status=400)
        if grant.kind == grant.Kind.PASS:
            days = grant.pass_days or 0
            detail = (
                f"Code applied: you received {days} day{'s' if days != 1 else ''} "
                "of membership."
            )
        else:
            credits = grant.credits_granted or 0
            detail = (
                f"Code applied: you received {credits} free article "
                f"credit{'s' if credits != 1 else ''}."
            )
        return Response(
            {
                "kind": grant.kind,
                "pass_days": grant.pass_days,
                "credits": grant.credits_granted,
                "detail": detail,
            },
            status=201,
        )


class UseCreditView(APIView):
    permission_classes = (IsAuthenticated, HasConfirmedUsername)

    def post(self, request):
        try:
            purchase = use_credit(request.user, request.data.get("article_id"))
        except CreditError as error:
            return Response({"detail": str(error)}, status=400)
        return Response(
            {
                "unlocked": True,
                "article_slug": purchase.article.slug,
                "expires_at": purchase.expires_at,
                "detail": "Article unlocked with one credit.",
            },
            status=201,
        )
