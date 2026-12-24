from django.db import migrations


def seed_first_pickup_point(apps, schema_editor):
    """Turn the old shop collection address into the first pickup point.

    Idempotent: it does nothing when a pickup point already exists or when the
    old settings have no address. The old fields are kept untouched.
    """
    ShopSettings = apps.get_model("products", "ShopSettings")
    PickupPoint = apps.get_model("products", "PickupPoint")
    settings = ShopSettings.objects.filter(pk=1).first()
    if settings is None:
        return
    address = (settings.collection_address or "").strip()
    if not address:
        return
    if PickupPoint.objects.exists():
        return
    PickupPoint.objects.create(
        name="Main pickup point",
        address=address,
        hours=(settings.collection_hours or "").strip()[:200],
        notes="",
        is_active=True,
        display_order=0,
    )


def noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("products", "0007_deliveryarea_pickuppoint_order_delivery_area_fee_and_more"),
    ]

    operations = [
        migrations.RunPython(seed_first_pickup_point, noop),
    ]
