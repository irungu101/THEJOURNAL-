"""Seed a local SQLite database for the load test (500 articles, 2,000 users, 50,000 messages).

Refuses to run against any non-SQLite database and only seeds missing rows, so
it is safe to run twice.
"""
from __future__ import annotations

import random
import string

from django.core.management.base import BaseCommand, CommandError
from django.db import connection
from django.utils import timezone

from apps.accounts.models import User
from apps.articles.models import Article, Category
from apps.community.models import CommunityChannel, CommunityMessage

TARGET_ARTICLES = 500
TARGET_USERS = 2000
TARGET_MESSAGES = 50000


def random_word(length: int = 8) -> str:
    return "".join(random.choices(string.ascii_lowercase, k=length))


class Command(BaseCommand):
    help = "Seed a local SQLite database for scripts/loadtest.py."

    def add_arguments(self, parser):
        parser.add_argument("--password", default="Loadtest-password-123!")
        parser.add_argument("--email", default="loadtest-reader@example.test")

    def handle(self, *args, **options):
        if connection.vendor != "sqlite":
            raise CommandError("seed_loadtest only runs against local SQLite.")
        random.seed(7)
        now = timezone.now()

        owner = User.objects.filter(email__iexact="loadtest-owner@example.test").first()
        if not owner:
            owner = User.objects.create_superuser(
                email="loadtest-owner@example.test",
                password=options["password"],
                display_name="Load Test Owner",
                username="loadtestowner",
            )

        category, _ = Category.objects.get_or_create(slug="loadtest", defaults={"name": "Load Test"})

        existing_articles = Article.objects.filter(slug__startswith="loadtest-").count()
        if existing_articles < TARGET_ARTICLES:
            articles = []
            for index in range(existing_articles, TARGET_ARTICLES):
                articles.append(
                    Article(
                        title=f"Load test story {index}",
                        slug=f"loadtest-story-{index}",
                        subtitle="Local load-test article.",
                        content=[{"type": "paragraph", "text": "Local load-test content."}],
                        author=owner,
                        category=category,
                        status=Article.Status.PUBLISHED,
                        access_type=Article.AccessType.FREE,
                        published_at=now,
                    )
                )
            Article.objects.bulk_create(articles, batch_size=200)
            self.stdout.write(f"Seeded {len(articles)} articles")

        reader = User.objects.filter(email__iexact=options["email"]).first()
        existing_users = User.objects.filter(email__startswith="loadtest-user-").count()
        if existing_users < TARGET_USERS:
            users = []
            for index in range(existing_users, TARGET_USERS):
                user = User(
                    email=f"loadtest-user-{index}@example.test",
                    username=f"loadtest{index}",
                    username_normalized=f"loadtest{index}",
                    display_name=f"Load Test Reader {index}",
                    role=User.Role.READER,
                )
                user.set_unusable_password()
                users.append(user)
            User.objects.bulk_create(users, batch_size=200)
            self.stdout.write(f"Seeded {len(users)} users")
        if not reader:
            reader = User.objects.create_user(
                email=options["email"],
                password=options["password"],
                display_name="Load Test Reader",
                username="loadtestreader",
                role=User.Role.READER,
            )
        reader.set_password(options["password"])
        reader.is_active = True
        reader.banned_at = None
        reader.save(update_fields=["password", "is_active", "banned_at"])
        from datetime import timedelta
        from decimal import Decimal

        from apps.memberships.models import Membership, MembershipPlan

        plan, _ = MembershipPlan.objects.get_or_create(
            slug="loadtest-pass",
            defaults={
                "name": "Load test pass",
                "price": Decimal("500"),
                "currency": "KES",
                "duration_days": 3650,
                "is_active": True,
            },
        )
        now = timezone.now()
        if not Membership.objects.filter(reader=reader, status=Membership.Status.ACTIVE).exists():
            Membership.objects.create(
                reader=reader,
                plan=plan,
                plan_name=plan.name,
                price_paid=Decimal("0"),
                status=Membership.Status.ACTIVE,
                period_start=now - timedelta(days=1),
                period_end=now + timedelta(days=365),
            )

        channel, _ = CommunityChannel.objects.get_or_create(
            slug="general",
            defaults={"name": "General", "kind": CommunityChannel.Kind.GENERAL},
        )
        existing_messages = CommunityMessage.objects.filter(channel=channel).count()
        if existing_messages < TARGET_MESSAGES:
            authors = list(User.objects.filter(email__startswith="loadtest-user-")[:200])
            messages = []
            for index in range(existing_messages, TARGET_MESSAGES):
                messages.append(
                    CommunityMessage(
                        channel=channel,
                        author=authors[index % len(authors)] if authors else reader,
                        body=f"Load test message {index} {random_word(12)}",
                    )
                )
            CommunityMessage.objects.bulk_create(messages, batch_size=2000)
            self.stdout.write(f"Seeded {len(messages)} messages")
        self.stdout.write(self.style.SUCCESS("Load-test seed complete."))
