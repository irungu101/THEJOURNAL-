"""Data migrations must be safe to run again (PostgreSQL backfills/idempotence)."""
import importlib
from datetime import timedelta
from decimal import Decimal

from django.apps import apps
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import CreatorProfile, PublicationManager, User
from apps.articles.models import Category
from apps.memberships.models import Membership, MembershipPlan


def run_migration(module_path, function_name):
    module = importlib.import_module(module_path)
    getattr(module, function_name)(apps, None)


class DataMigrationIdempotenceTests(TestCase):
    def test_seed_plans_twice_keeps_existing_plans_and_counts(self):
        monthly = MembershipPlan.objects.get(slug="monthly-pass")
        monthly.price = Decimal("123.00")
        monthly.save(update_fields=["price", "updated_at"])
        before = MembershipPlan.objects.count()
        run_migration("apps.memberships.migrations.0007_seed_membership_plans", "seed_plans")
        run_migration("apps.memberships.migrations.0007_seed_membership_plans", "seed_plans")
        self.assertEqual(MembershipPlan.objects.count(), before)
        monthly.refresh_from_db()
        self.assertEqual(monthly.price, Decimal("123.00"))
        self.assertTrue(MembershipPlan.objects.filter(slug="yearly-pass").exists())

    def test_initial_categories_twice_does_not_overwrite_or_duplicate(self):
        existing = Category.objects.get(slug="culture-society")
        existing.name = "Custom Culture"
        existing.save(update_fields=["name"])
        before = Category.objects.count()
        run_migration("apps.articles.migrations.0002_create_initial_categories", "create_initial_categories")
        run_migration("apps.articles.migrations.0002_create_initial_categories", "create_initial_categories")
        self.assertEqual(Category.objects.count(), before)
        self.assertEqual(Category.objects.get(slug="culture-society").name, "Custom Culture")

    def test_backfill_membership_passes_twice_is_stable(self):
        owner = User.objects.create_user(
            email="mig-owner@example.com", password="Owner-pass-123!", role=User.Role.CREATOR
        )
        reader = User.objects.create_user(
            email="mig-reader@example.com", password="Reader-pass-123!"
        )
        plan = MembershipPlan.objects.create(
            name="Mig Plan", slug="mig-plan", price=Decimal("300.00"), duration_days=30
        )
        membership = Membership.objects.create(
            reader=reader,
            plan=plan,
            plan_name="",
            price_paid=None,
            duration_days=None,
            status=Membership.Status.ACTIVE,
            period_start=timezone.now(),
            period_end=timezone.now() + timedelta(days=30),
        )
        before = Membership.objects.count()
        run_migration(
            "apps.memberships.migrations.0005_articlepurchase_expires_at_membership_duration_days_and_more",
            "backfill_membership_passes",
        )
        membership.refresh_from_db()
        first_pass = (membership.plan_name, membership.price_paid, membership.duration_days)
        run_migration(
            "apps.memberships.migrations.0005_articlepurchase_expires_at_membership_duration_days_and_more",
            "backfill_membership_passes",
        )
        membership.refresh_from_db()
        self.assertEqual(Membership.objects.count(), before)
        self.assertEqual(
            (membership.plan_name, membership.price_paid, membership.duration_days),
            first_pass,
        )
        self.assertEqual(membership.plan_name, "Mig Plan")
        self.assertEqual(membership.price_paid, Decimal("300.00"))
        self.assertEqual(membership.duration_days, 30)
        self.assertIsNotNone(owner.pk)

    def test_migrate_primary_owner_twice_creates_one_manager(self):
        owner = User.objects.create_user(
            email="mig-primary@example.com",
            password="Owner-pass-123!",
            role=User.Role.CREATOR,
        )
        CreatorProfile.objects.update_or_create(
            user=owner, defaults={"is_publication_owner": True}
        )
        run_migration("apps.accounts.migrations.0003_publicationmanager", "migrate_primary_owner")
        run_migration("apps.accounts.migrations.0003_publicationmanager", "migrate_primary_owner")
        self.assertEqual(
            PublicationManager.objects.filter(
                user=owner, is_primary_owner=True, is_active=True
            ).count(),
            1,
        )
