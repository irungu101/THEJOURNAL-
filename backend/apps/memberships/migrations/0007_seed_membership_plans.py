from decimal import Decimal

from django.db import migrations


def seed_plans(apps, schema_editor):
    MembershipPlan = apps.get_model("memberships", "MembershipPlan")
    defaults = [
        {
            "slug": "monthly-pass",
            "name": "Monthly Pass",
            "price": Decimal("500.00"),
            "currency": "KES",
            "duration_days": 30,
            "billing_interval": "MONTHLY",
            "description": "One-time membership pass for 30 days. Pay once, no auto-renewal.",
            "benefits": ["All paid articles", "Members' community", "Message the creator"],
            "is_active": True,
        },
        {
            "slug": "yearly-pass",
            "name": "Yearly Pass",
            "price": Decimal("5000.00"),
            "currency": "KES",
            "duration_days": 365,
            "billing_interval": "ANNUAL",
            "description": "One-time membership pass for 365 days. Pay once, no auto-renewal.",
            "benefits": ["All paid articles", "Members' community", "Message the creator"],
            "is_active": True,
        },
    ]
    for item in defaults:
        # Never overwrite an existing plan with the same slug.
        if MembershipPlan.objects.filter(slug=item["slug"]).exists():
            continue
        if MembershipPlan.objects.filter(name=item["name"]).exists():
            continue
        MembershipPlan.objects.create(**item)


def unseed_plans(apps, schema_editor):
    # Non-destructive: leave plans in place so no existing pass or purchase breaks.
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("memberships", "0006_articlepurchase_granted_at_and_more"),
    ]

    operations = [
        migrations.RunPython(seed_plans, unseed_plans),
    ]
